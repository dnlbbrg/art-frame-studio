"""Library state and its persistence: the index Store, the JSON sidecars, the disk usage."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import replace
import json
import logging
from pathlib import Path
import shutil
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store

from .const import BACKUP_WARN_BYTES, STORAGE_WARN_FREE_BYTES
from .library_errors import AlbumNotFoundError, LibraryError
from .library_hints import hints_from_bytes
from .library_io import ALBUMS_SIDECAR, scan_usage, write_atomic
from .library_origins import collapse_origins
from .models import Album, LibraryImage
from .storage import VersionedStore
from .store_data import stored_dict

_LOGGER = logging.getLogger(__name__)

INDEX_KEY = "artframe_studio.library_index"


class LibraryIndex:
    """What a library holds (images, albums, pins) and how it is saved and loaded."""

    def __init__(self, hass: HomeAssistant, root: Path) -> None:
        """Create the library; call ``load`` before use."""
        self._hass = hass
        self._root = root
        self._store: Store[dict[str, Any]] = VersionedStore(
            hass, "library_index", key=INDEX_KEY, atomic_writes=True
        )
        self._images: dict[str, LibraryImage] = {}
        self._by_sha: dict[str, str] = {}
        # Keeper id -> id of the protected frame copy merged into it, kept in the trash as the
        # frame's backup (filled by _rebuild_sha_map).
        self._backups: dict[str, str] = {}
        # Pairs of picture ids a person kept apart (each sorted), and the merges in flight
        # (loser id -> keeper id): both are saved in the index.
        self._apart: set[tuple[str, str]] = set()
        self._merging: dict[str, str] = {}
        self._albums: dict[str, Album] = {}
        self._pins: dict[str, set[str]] = {}
        self._lock = asyncio.Lock()
        # One rebuild of old thumbnails at a time (library_files._ensure_renders).
        self._render_lock = asyncio.Lock()
        # True once the starter pictures were offered (starter.py); persisted in the index.
        self._seeded = False

    def _dir(self, image_id: str) -> Path:
        return self._root / image_id[:2] / image_id

    def variants_dir(self, image_id: str) -> Path:
        """Return the folder of one image's cached frame variants (what frames were sent)."""
        return self._dir(image_id) / "variants"

    def _read_sidecars(self) -> list[LibraryImage]:
        """Scan the whole tree; remove directories that never got a sidecar."""
        images = []
        for folder in sorted(self._root.glob("??/*")):
            path = folder / "meta.json"
            if folder.is_dir() and not path.exists():
                _LOGGER.warning("Removing incomplete image directory %s", folder)
                shutil.rmtree(folder, ignore_errors=True)
                continue
            try:
                image = LibraryImage.from_dict(json.loads(path.read_text()))
                if (origins := collapse_origins(image.origins)) != image.origins:
                    # One repair of sidecars from before an origin was one per frame and picture.
                    image = replace(image, origins=origins)
                    try:
                        self._write_sidecar(image)
                    except OSError as err:  # kept in memory, repaired again on the next start
                        _LOGGER.warning("Could not repair the origins in %s: %s", path, err)
                images.append(image)
            except (OSError, ValueError, TypeError, KeyError) as err:
                _LOGGER.warning("Skipping unreadable sidecar %s: %s", path, err)
        return images

    def _read_album_sidecar(self) -> dict[str, Album]:
        try:
            raw = json.loads((self._root / ALBUMS_SIDECAR).read_text())
            return {a["id"]: Album.from_dict(a) for a in raw}
        except OSError, ValueError, TypeError, KeyError:
            return {}

    def _write_album_sidecar(self, albums: list[dict[str, Any]]) -> None:
        self._root.mkdir(parents=True, exist_ok=True)
        write_atomic(self._root / ALBUMS_SIDECAR, json.dumps(albums).encode())

    def _write_sidecar(self, image: LibraryImage) -> None:
        write_atomic(self._dir(image.id) / "meta.json", json.dumps(image.to_dict()).encode())

    async def _save_index(self) -> None:
        albums = [a.to_dict() for a in self._albums.values()]
        await self._hass.async_add_executor_job(self._write_album_sidecar, albums)
        await self._store.async_save(
            {
                "images": {
                    i.id: {
                        "sha256": i.sha256,
                        "created": i.created_at.isoformat(),
                        "albums": i.albums,
                    }
                    for i in self._images.values()
                },
                "albums": albums,
                "seeded": self._seeded,
                "apart": sorted(self._apart),
                "merging": self._merging,
            }
        )

    async def load(self) -> None:
        """Load the index, then reconcile it with the sidecars found on disk.

        Sidecars are the truth for images and album membership, so orphan
        directories are adopted and a lost index is rebuilt: the albums come back from
        albums.json with their order, cover and empty ones, and an album keeps only the
        pictures whose sidecar names it.
        """
        index = stored_dict(await self._store.async_load(), self._store.key)
        images = await self._hass.async_add_executor_job(self._read_sidecars)
        known = await self._hass.async_add_executor_job(self._read_album_sidecar)
        self._images = {i.id: i for i in images}
        self._rebuild_sha_map()
        self._albums = (
            {a["id"]: Album.from_dict(a) for a in index.get("albums", [])} if index else dict(known)
        )
        self._seeded = bool(index.get("seeded", False))
        self._apart = {
            (a, b)
            for a, b in (sorted(pair) for pair in index.get("apart", []))
            if a in self._images and b in self._images
        }
        self._merging = dict(index.get("merging", {}))
        stored = {album_id: album.image_ids for album_id, album in self._albums.items()}
        self._reconcile_albums(images, known)
        rebuilt = {album_id: album.image_ids for album_id, album in self._albums.items()}
        orphans = bool(images) and (
            not index or any(i.id not in index.get("images", {}) for i in images)
        )
        if orphans or rebuilt != stored or (not index and self._albums):
            await self._save_index()
        await self._fill_hints()
        await self.check_storage()

    def _reconcile_albums(self, images: list[LibraryImage], known: dict[str, Album]) -> None:
        """Make album membership follow the sidecars, keeping the stored order."""
        for album_id, album in list(self._albums.items()):
            members = [
                i
                for i in album.image_ids
                if i in self._images and album_id in self._images[i].albums
            ]
            self._albums[album_id] = replace(album, image_ids=members)
        for image in sorted(images, key=lambda i: i.created_at):
            for album_id in image.albums:
                entry = self._albums.get(album_id)
                if entry is None:
                    saved = known.get(album_id)
                    entry = (
                        replace(saved, image_ids=[])
                        if saved
                        else Album(album_id, album_id, None, [], image.created_at)
                    )
                if image.id not in entry.image_ids:
                    entry = replace(entry, image_ids=[*entry.image_ids, image.id])
                self._albums[album_id] = entry
        self._refresh_covers()

    async def _fill_hints(self) -> None:
        """Give images from before the display hints their colour and edge flag."""
        missing = [i for i in self._images.values() if i.avg_color is None]
        if not missing:
            return

        def compute() -> list[LibraryImage]:
            done = []
            for image in missing:
                try:
                    data = (self._dir(image.id) / "thumb.webp").read_bytes()
                except OSError:
                    continue
                color, light = hints_from_bytes(data)
                updated = replace(image, avg_color=color, edge_light=light)
                self._write_sidecar(updated)
                done.append(updated)
            return done

        for image in await self._hass.async_add_executor_job(compute):
            self._images[image.id] = image

    def _rebuild_sha_map(self) -> None:
        """Rebuild the hash to picture map and the frame backups from the pictures.

        Four passes, each later one overwriting: received hashes of trashed pictures, own hashes
        of trashed pictures, received hashes of live pictures, own hashes of live pictures. So a
        live keeper beats a trashed loser holding the same bytes, and a live picture's own hash
        beats another picture's received one.
        """
        trashed = [i for i in self._images.values() if i.trashed_at is not None]
        live = [i for i in self._images.values() if i.trashed_at is None]
        self._by_sha = {}
        for pictures in (trashed, live):
            for image in pictures:
                self._by_sha |= dict.fromkeys(image.received_sha256, image.id)
            for image in pictures:
                self._by_sha[image.sha256] = image.id
        self._backups = {
            i.merged_into: i.id for i in trashed if i.protected and i.merged_into in self._images
        }

    def backup_of(self, image_id: str) -> str | None:
        """Return the id of the trashed protected frame copy merged into this picture, if any."""
        return self._backups.get(image_id)

    def kept_apart(self, first: str, second: str) -> bool:
        """Return True when a person kept this pair of pictures apart."""
        return (min(first, second), max(first, second)) in self._apart

    async def keep_apart(self, first: str, second: str) -> None:
        """Remember that a person keeps two pictures apart: no merge proposes them again."""
        async with self._lock:
            self._require(first)
            self._require(second)
            if first == second:
                raise LibraryError("A picture cannot be kept apart from itself")
            pair = (min(first, second), max(first, second))
            if pair not in self._apart:
                self._apart.add(pair)
                await self._save_index()

    @property
    def seeded(self) -> bool:
        """Return True once the starter pictures were offered to this library."""
        return self._seeded

    @property
    def empty(self) -> bool:
        """Return True while the library holds no image at all (the trash counts)."""
        return not self._images

    async def mark_seeded(self) -> None:
        """Persist that the starter pictures were offered, so they never come back."""
        async with self._lock:
            self._seeded = True
            try:
                await self._save_index()
            except BaseException:
                self._seeded = False
                raise

    def _refresh_covers(self) -> None:
        for album_id, album in list(self._albums.items()):
            cover = album.cover_image_id
            if cover not in album.image_ids:
                cover = album.image_ids[0] if album.image_ids else None
            self._albums[album_id] = replace(album, cover_image_id=cover)

    def _require(self, image_id: str) -> LibraryImage:
        try:
            return self._images[image_id]
        except KeyError:
            raise LibraryError(f"Image {image_id} not found", "image_not_found") from None

    def image(self, image_id: str) -> LibraryImage:
        """Return one image or raise LibraryError (sync, for building wire records)."""
        return self._require(image_id)

    async def get(self, image_id: str) -> LibraryImage:
        """Return one image or raise LibraryError."""
        return self._require(image_id)

    async def live_images(self) -> list[LibraryImage]:
        """Return every picture that is not in the trash, oldest first (then by id)."""
        return sorted(
            (i for i in self._images.values() if i.trashed_at is None),
            key=lambda i: (i.created_at, i.id),
        )

    def _set_albums(self, image_id: str, album_ids: list[str]) -> None:
        """Make album membership of one image exactly album_ids."""
        for album_id, album in list(self._albums.items()):
            if album_id in album_ids:
                if image_id in album.image_ids:
                    continue  # stays: keep its place in the album order (D:134)
                members = [*album.image_ids, image_id]
            else:
                members = [i for i in album.image_ids if i != image_id]
            self._albums[album_id] = replace(album, image_ids=members)
        self._images[image_id] = replace(self._images[image_id], albums=list(album_ids))
        self._refresh_covers()

    async def _persist(self, *image_ids: str) -> None:
        def write() -> None:
            for image_id in image_ids:
                if image_id in self._images:
                    self._write_sidecar(self._images[image_id])

        await self._hass.async_add_executor_job(write)
        await self._save_index()

    @asynccontextmanager
    async def _rollback(self, *image_ids: str) -> AsyncIterator[None]:
        """Hand the records back when a change cannot be saved, so memory matches what the user saw.

        Use it inside the lock around the change and its ``_persist``; check everything that can
        refuse before entering it. A failed write may leave sidecars of image_ids written (the
        albums file comes after them), so those are put back as they were, best effort, and the
        folder of an id that did not exist before (a failed add) is removed. Not for the purge:
        its folders are gone already.
        """
        images, albums, by_sha = dict(self._images), dict(self._albums), dict(self._by_sha)
        apart, merging, backups = set(self._apart), dict(self._merging), dict(self._backups)
        try:
            yield
        except BaseException as err:
            self._images, self._albums, self._by_sha = images, albums, by_sha
            self._apart, self._merging, self._backups = apart, merging, backups
            if isinstance(err, Exception):
                await self._hass.async_add_executor_job(self._restore_files, images, image_ids)
            raise

    def _restore_files(self, images: dict[str, LibraryImage], image_ids: tuple[str, ...]) -> None:
        for image_id in image_ids:
            try:
                if image_id in images:
                    self._write_sidecar(images[image_id])
                else:
                    shutil.rmtree(self._dir(image_id), ignore_errors=True)
            except OSError as err:
                _LOGGER.warning("Could not put back the record of %s: %s", image_id, err)

    def _require_album(self, album_id: str) -> Album:
        try:
            return self._albums[album_id]
        except KeyError:
            raise AlbumNotFoundError(f"Album {album_id} not found") from None

    async def usage(self) -> dict[str, int]:
        """Return bytes on disk per kind (original, variant, thumb) and in the trash."""
        return (await self.usage_detail())[0]

    async def usage_detail(self) -> tuple[dict[str, int], dict[str, int]]:
        """Return bytes per kind and the counts the Settings storage readout names.

        Counts are pictures with an original on disk, variant and thumbnail files, and
        pictures in the trash.
        """
        trashed = {i.id for i in self._images.values() if i.trashed_at is not None}
        result: tuple[dict[str, int], dict[str, int]] = await self._hass.async_add_executor_job(
            scan_usage, self._root, trashed
        )
        return result

    def free_bytes(self) -> int:
        """Return the free bytes on the disk that holds the library (blocking)."""
        self._root.mkdir(parents=True, exist_ok=True)
        return shutil.disk_usage(self._root).free

    async def check_storage(self) -> None:
        """Raise or clear the low storage and large backup repairs.

        shortcut: runs at setup and after each new image, no timer, so space freed outside Home
        Assistant clears the issue only at the next add or restart; add a daily timer if owners
        report a stale issue.
        """
        # PLC0415: repairs imports runtime, which needs the library at import time (cycle).
        from .repairs import (  # noqa: PLC0415
            async_clear_library_large_for_backup,
            async_clear_storage_low,
            async_raise_library_large_for_backup,
            async_raise_storage_low,
        )

        free = await self._hass.async_add_executor_job(self.free_bytes)
        if free < STORAGE_WARN_FREE_BYTES:
            async_raise_storage_low(self._hass)
        else:
            async_clear_storage_low(self._hass)
        total = sum((await self.usage()).values())
        if total > BACKUP_WARN_BYTES:
            async_raise_library_large_for_backup(self._hass, round(total / 1e9))
        else:
            async_clear_library_large_for_backup(self._hass)

    @property
    def root(self) -> Path:
        """Return the directory the library lives in."""
        return self._root
