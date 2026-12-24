"""Albums: their names, membership, order and cover."""

from __future__ import annotations

from dataclasses import replace
import uuid

from homeassistant.util import dt as dt_util

from .library_errors import LibraryError
from .library_index import LibraryIndex
from .models import Album, LibraryImage


class LibraryAlbums(LibraryIndex):
    """Create, rename, delete and fill albums."""

    async def set_image_albums(self, image_id: str, album_ids: list[str]) -> LibraryImage:
        """Make one image a member of exactly album_ids."""
        async with self._lock:
            self._require(image_id)
            for album_id in album_ids:
                self._require_album(album_id)
            async with self._rollback(image_id):
                self._set_albums(image_id, list(dict.fromkeys(album_ids)))
                await self._persist(image_id)
            return self._images[image_id]

    async def albums(self) -> list[Album]:
        """Return all albums, oldest first."""
        return sorted(self._albums.values(), key=lambda a: a.created_at)

    def album_names(self) -> dict[str, str]:
        """Return the name of every album by id, read now (a callback cannot await)."""
        return {a.id: a.name for a in self._albums.values()}

    def live_album(self, album: Album) -> Album:
        """Return the album as the panel sees it: members in the trash left out.

        The stored membership keeps trashed ids, so a restore puts the picture back.
        """
        live = [i for i in album.image_ids if (img := self._images.get(i)) and not img.trashed_at]
        cover = album.cover_image_id if album.cover_image_id in live else None
        return replace(album, image_ids=live, cover_image_id=cover or (live[0] if live else None))

    def _album_name(self, name: str, album_id: str | None = None) -> str:
        """Return the trimmed name, refusing a blank one and one another album has (any case)."""
        clean = name.strip()
        if not clean:
            raise LibraryError("Album name is empty")
        wanted = clean.casefold()
        own = self._albums.get(album_id) if album_id else None
        if own is not None and own.name.strip().casefold() == wanted:
            # its own name (in another case) stays allowed,
            # even where an older library holds it twice
            return clean
        others = (a for a in self._albums.values() if a.id != album_id)
        if any(a.name.strip().casefold() == wanted for a in others):
            raise LibraryError(
                f"An album named {clean!r} already exists", "album_name_taken", name=clean
            )
        return clean

    async def create_album(self, name: str) -> Album:
        """Create an empty album with a name no other album has."""
        async with self._lock:
            album = Album(uuid.uuid4().hex, self._album_name(name), None, [], dt_util.utcnow())
            async with self._rollback():
                self._albums[album.id] = album
                await self._save_index()
            return album

    async def rename_album(self, album_id: str, name: str) -> Album:
        """Rename an album to a name no other album has."""
        async with self._lock:
            album = self._require_album(album_id)
            renamed = replace(album, name=self._album_name(name, album_id))
            async with self._rollback():
                self._albums[album_id] = renamed
                await self._save_index()
            return self._albums[album_id]

    async def delete_album(self, album_id: str, *, with_images: bool = False) -> list[str]:
        """Delete an album; its images stay in the library unless with_images.

        With images, every image that is in no other album and not protected goes to the
        trash (restorable); the ids of those are returned.
        """
        async with self._lock:
            album = self._require_album(album_id)
            trashed: list[str] = []
            now = dt_util.utcnow()
            async with self._rollback(*album.image_ids):
                del self._albums[album_id]
                for image_id in album.image_ids:
                    image = self._images[image_id]
                    albums = [a for a in image.albums if a != album_id]
                    image = replace(image, albums=albums)
                    if (
                        with_images
                        and not albums
                        and not image.protected
                        and not self._pins.get(image_id)
                    ):
                        image = replace(image, trashed_at=now)
                        trashed.append(image_id)
                    self._images[image_id] = image
                await self._persist(*album.image_ids)
            return trashed

    async def set_album_cover(self, album_id: str, image_id: str | None) -> Album:
        """Pick the album's cover; None falls back to its first image."""
        async with self._lock:
            album = self._require_album(album_id)
            if image_id is not None and image_id not in album.image_ids:
                raise LibraryError(
                    f"Image {image_id} is not in album {album_id}", "image_not_in_album"
                )
            async with self._rollback():
                self._albums[album_id] = replace(album, cover_image_id=image_id)
                self._refresh_covers()
                await self._save_index()
            return self._albums[album_id]

    async def set_album_images(self, album_id: str, image_ids: list[str]) -> Album:
        """Make the album contain exactly image_ids, in that order.

        Trashed members are not in the panel's list and stay (after the others), so a
        restore from the trash puts them back into the album.
        """
        async with self._lock:
            album = self._require_album(album_id)
            for image_id in image_ids:
                self._require(image_id)
            kept = [
                i
                for i in album.image_ids
                if i not in image_ids and (img := self._images.get(i)) and img.trashed_at
            ]
            image_ids = [*image_ids, *kept]
            changed = set(album.image_ids) ^ set(image_ids)
            async with self._rollback(*changed):
                for image_id in changed:
                    image = self._images[image_id]
                    albums = [a for a in image.albums if a != album_id]
                    if image_id in image_ids:
                        albums.append(album_id)
                    self._images[image_id] = replace(image, albums=albums)
                self._albums[album_id] = replace(album, image_ids=list(dict.fromkeys(image_ids)))
                self._refresh_covers()
                await self._persist(*changed)
            return self._albums[album_id]
