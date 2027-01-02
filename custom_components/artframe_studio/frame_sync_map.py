"""The persisted map of one frame's sync: which library copy stands for which album entry.

Holds nothing but the map, what the frame's memory means for it (``StoredMixin``) and its storage.
Downloading, scheduling and telling the panel are ``FrameSync``'s.
"""

from __future__ import annotations

from datetime import datetime, timedelta
import re
from typing import TYPE_CHECKING, Any

from homeassistant.util import dt as dt_util

from .coordinator import ALBUM_REFRESH_SECONDS
from .frame_stored import MISSING_LISTINGS, StoredMixin
from .library_errors import LibraryError
from .models import AlbumEntry
from .runtime import async_notify_changed
from .storage import VersionedStore
from .store_data import stored_dict

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant
    from homeassistant.helpers.storage import Store

    from .library import Library


class SyncMap(StoredMixin):
    """Album entry id and reported picture to library image id, kept in one store per frame."""

    def __init__(self, hass: HomeAssistant, library: Library, device_id: str) -> None:
        """Create the map; ``load`` reads it."""
        self._hass = hass
        self._library = library
        self.device_id = device_id
        slug = re.sub(r"[^a-z0-9]+", "_", device_id.lower())
        self._store: Store[dict[str, Any]] = VersionedStore(
            hass, f"frame_sync_{slug}", atomic_writes=True
        )
        # album entry id -> {"image_id", "object_key", "missing", "missing_at", "image_index",
        # "on_frame"} (older records have no index until the next listing)
        self.entries: dict[int, dict[str, Any]] = {}
        self._init_stored()
        self._told_kept = self.kept_state()
        # object key of a reported picture -> library image id
        self.current: dict[str, str] = {}
        self.synced_at: datetime | None = None
        # True once copies kept before the mounting was noted were classified (see follow_mounting).
        self.mounting_repaired = False

    async def load(self) -> None:
        """Read the stored map."""
        data = stored_dict(await self._store.async_load(), self._store.key)
        self.entries = {int(k): dict(v) for k, v in data.get("entries", {}).items()}
        self.current = {str(k): str(v) for k, v in data.get("current", {}).items()}
        synced = data.get("synced_at")
        self.synced_at = datetime.fromisoformat(synced) if synced else None
        self.mounting_repaired = bool(data.get("mounting_repaired"))
        self._load_stored(data)
        self._told_kept = self.kept_state()

    async def save(self) -> None:
        """Write the map."""
        await self._store.async_save(
            {
                "entries": {str(k): v for k, v in self.entries.items()},
                "current": self.current,
                "synced_at": self.synced_at.isoformat() if self.synced_at else None,
                "mounting_repaired": self.mounting_repaired,
                **self._stored_data(),
            }
        )
        if (kept := self.kept_state()) != self._told_kept:
            self._told_kept = kept
            async_notify_changed(self._hass, "frames", {"device_id": self.device_id})

    async def adopt(self, imported: dict[str, str]) -> None:
        """Take over the album map the delivery queue kept before this sync existed."""
        added = False
        for album_id, image_id in imported.items():
            if int(album_id) not in self.entries:
                self.entries[int(album_id)] = {
                    "image_id": image_id,
                    "object_key": None,
                    "missing": 0,
                    "missing_at": None,
                }
                added = True
        if added:
            await self.save()

    def exists(self, image_id: str | None, *, protected: bool = False) -> bool:
        """Return True when the library still has the image (and it is protected, if asked).

        A picture with a frame copy merged into it counts as protected: the trashed protected copy
        is its backup.
        """
        if image_id is None:
            return False
        try:
            image = self._library.image(image_id)
        except LibraryError:
            return False
        return image.protected or not protected or self._library.backup_of(image_id) is not None

    def has_entry(self, album_id: int, *, protected: bool = False) -> bool:
        """Return True when the album entry has a copy in the library.

        ``protected`` asks for a copy that cannot be trashed: only such a copy may stand in
        for a picture that is about to be deleted from the frame. A linked delivery is the
        owner's own library image and stays trashable.
        """
        image_id = (self.entries.get(album_id) or {}).get("image_id")
        return self.exists(image_id, protected=protected)

    def protected_copy(self, album_id: int) -> str | None:
        """Return the protected library image that backs an album entry up, if there is one."""
        if not self.has_entry(album_id, protected=True):
            return None
        image_id: str = self.entries[album_id]["image_id"]
        if self._library.image(image_id).protected:
            return image_id
        return self._library.backup_of(image_id)

    def library_copy(self, album_id: int) -> tuple[str, bool] | None:
        """Return the library copy of an album entry and whether it lies in the trash.

        The trash only takes the copy out of the library: the picture stays on the frame
        until it is deleted there, so the album still lists it.
        """
        image_id = (self.entries.get(album_id) or {}).get("image_id")
        if image_id is None:
            return None
        try:
            image = self._library.image(image_id)
        except LibraryError:
            return None
        return image.id, image.trashed_at is not None

    def image_for_key(self, key: str | None) -> str | None:
        """Return the library copy of a reported picture, if there is one."""
        if key is None:
            return None
        image_id = self.current.get(key)
        return image_id if self.exists(image_id) else None

    def image_ids(self) -> set[str]:
        """Return every library image this map points at."""
        return {r["image_id"] for r in self.entries.values()} | set(self.current.values())

    def removed_count(self) -> int:
        """Return how many album entries count as gone from the frame."""
        return sum(1 for r in self.entries.values() if r.get("missing", 0) >= MISSING_LISTINGS)

    async def repoint(self, old: str, new: str) -> None:
        """Point the album entries and reported pictures kept as ``old`` at ``new``."""
        for record in self.entries.values():
            record["image_id"] = new if record["image_id"] == old else record["image_id"]
        self.current = {k: new if v == old else v for k, v in self.current.items()}
        self.wanted = {new if i == old else i: w for i, w in self.wanted.items()}
        self.follow_kept()
        await self.save()

    async def record(
        self,
        album_id: int,
        image_id: str,
        key: str,
        image_index: int | None = None,
        *,
        on_frame: bool = False,
    ) -> None:
        """Remember the entry and save at once, so a restart only fetches what is missing."""
        self.entries[album_id] = {
            "image_id": image_id,
            "object_key": key,
            "missing": 0,
            "missing_at": None,
            "image_index": image_index,
            "on_frame": on_frame,
        }
        self.follow_kept()
        await self.save()

    async def mark_missing(self, album: list[AlbumEntry]) -> list[str]:
        """Note entries that left the album or came back, and the index each one has.

        Returns the images whose mark changed.
        """
        self.see_album(album)
        listed = {e.album_id for e in album}
        now = dt_util.utcnow()
        changed: list[str] = []
        for album_id, record in self.entries.items():
            image_id = record["image_id"]
            if album_id in listed:
                if record.get("missing"):
                    record["missing"], record["missing_at"] = 0, None
                    if await self._library.mark_origin_removed(
                        image_id, self.device_id, album_id, removed=False
                    ):
                        changed.append(image_id)
                continue
            first = record.get("missing_at")
            since = datetime.fromisoformat(first) if first else now
            if not first:
                record["missing_at"] = now.isoformat()
            if record.get("missing", 0) >= MISSING_LISTINGS:
                continue
            # A second listing counts only once a whole refresh interval has passed, so
            # one empty or partial reply marks nothing.
            if record.get("missing", 0) == 0 or now - since >= timedelta(
                seconds=ALBUM_REFRESH_SECONDS
            ):
                record["missing"] = record.get("missing", 0) + 1
            if record["missing"] >= MISSING_LISTINGS and await self._library.mark_origin_removed(
                image_id, self.device_id, album_id, removed=True
            ):
                changed.append(image_id)
        self.follow_kept(listed)
        await self.save()
        return changed
