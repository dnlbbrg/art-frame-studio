"""What the rest of the integration asks one frame sync about the copies it keeps."""

from __future__ import annotations

from typing import TYPE_CHECKING

from .frame_sync_copy import copy_intact

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from .coordinator import FrameCoordinator
    from .frame_sync_map import SyncMap
    from .library import Library


class CopiesMixin:
    """The lookups of ``FrameSync`` in its map."""

    _hass: HomeAssistant
    _coordinator: FrameCoordinator
    _library: Library
    _map: SyncMap

    @property
    def map(self) -> SyncMap:
        """The map of album entries, stored indexes and unfinished deletes."""
        return self._map

    @property
    def online(self) -> bool:
        """Return False only while the coordinator reports the frame offline."""
        status = self._coordinator.data
        return status is None or status.online is not False

    def has_entry(self, album_id: int, *, protected: bool = False) -> bool:
        """Return True when the album entry has a copy in the library (see ``SyncMap``)."""
        return self._map.has_entry(album_id, protected=protected)

    def library_copy(self, album_id: int) -> tuple[str, bool] | None:
        """Return the library copy of an album entry and whether it lies in the trash."""
        return self._map.library_copy(album_id)

    def image_for_key(self, key: str | None) -> str | None:
        """Return the library copy of a reported picture, if there is one."""
        return self._map.image_for_key(key)

    async def repoint(self, old: str, new: str) -> None:
        """Point the album entries and reported pictures kept as ``old`` at ``new``."""
        await self._map.repoint(old, new)

    async def copy_intact(self, album_id: int) -> bool:
        """Return True when a protected copy of the entry exists and its file is undamaged."""
        image_id = self._map.protected_copy(album_id)
        return image_id is not None and await copy_intact(self._hass, self._library, image_id)
