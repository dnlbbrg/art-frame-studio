"""Choosing what leaves a full frame before an upload: the oldest picture that is not on display."""

from __future__ import annotations

import logging

from .api.app_frame import FrameStorage
from .api.errors import ApiError
from .const import FRAME_ALBUM_LIMIT
from .frame_delete import FrameRemoval, RemovalError
from .models import AlbumEntry, log_id

_LOGGER = logging.getLogger(__name__)

# The wake of a release can let a waiting picture take the freed slot, so a second may have to go.
MOST_RELEASES = 2
# The error of a delivery that found no room because of the pictures its owner keeps.
ONLY_KEPT = "only_kept"


def _no_room(refused: set[str], where: str) -> ApiError:
    """Return the error when nothing could go; ``refused`` holds the reason of each picture.

    The kept pictures are named only when they alone are in the way: the one on display goes as
    soon as another is shown, but a damaged backup is the owner's to look at.
    """
    only_kept = refused - {"picture_on_display"} == {"picture_kept"}
    return ApiError(ONLY_KEPT if only_kept else f"no picture could be removed from the {where}")


class Eviction(FrameRemoval):
    """Frees one album entry, and on Gen 1 one slot of the frame, for the next upload."""

    # The album without what this eviction removed for certain.
    _rest: list[AlbumEntry]
    # The picture a Gen 2 frame reports, kept besides the one the app says is selected.
    _reported: int | None = None

    @property
    def quiet(self) -> bool:
        """Return True while the frame is left alone after a release it did not answer."""
        return self._map.quiet

    async def may_show(self, album: list[AlbumEntry], reported: int | None) -> set[int]:
        """Return the indexes that may be on display, by the best reading there is.

        ``reported`` is the index of the picture the frame reports: it can be another one than it
        shows, so it counts besides the reading, never instead of it.
        """
        if self.seen is None:
            try:
                await self.storage()
            except ApiError as err:
                _LOGGER.debug("Storage of %s not read: %s", log_id(self._id), err)
        shown = self._map.on_display(self._best_reading(), album)
        if reported:
            shown.add(reported)
        # An old reading still protects what it names, but the newest picture may be shown by now.
        if not self._map.recently_read and (held := [e for e in album if e.on_frame]):
            shown.add(max(held, key=lambda e: e.album_id).image_index)
        return shown

    def _best_reading(self) -> FrameStorage:
        return self.seen or self._map.storage or FrameStorage(0, None)

    async def make_room(
        self, album: list[AlbumEntry], reported: int | None = None
    ) -> list[AlbumEntry]:
        """Remove what stands in the way and return the album after it.

        Every entry of ``album`` is backed up. Raises ApiError when nothing was removed: once the
        album has room, what the frame does not let go of is no reason to take another picture.
        """
        self._rest = album
        self._reported = reported if self._frame.generation == 2 else None
        try:
            await self._make_room()
        except ApiError as err:
            if len(self._rest) == len(album):
                raise
            _LOGGER.debug("A slot of %s stays taken: %s", log_id(self._id), err)
        return self._rest

    async def _make_room(self) -> None:
        # Something has to go in any case, so a Gen 1 frame is woken first and read once.
        storage = await (self.wake() if self._frame.generation == 1 else self.storage())
        if storage.full and len(self._rest) >= FRAME_ALBUM_LIMIT:
            await self._drop_waiting(storage, most=1)
        for _ in range(MOST_RELEASES):
            storage = self.seen or storage
            if len(self._rest) < FRAME_ALBUM_LIMIT and not storage.full:
                break
            await self._remove_oldest(storage)
            if storage.full:
                # The frame lets go, so the others would take the slot meant for the new picture.
                await self._drop_waiting(self.seen or storage)

    async def drop_from_cloud(self, album: list[AlbumEntry], shown: set[int]) -> list[AlbumEntry]:
        """Remove the oldest entry that is not ``shown`` without asking the frame for anything.

        One that only waits goes first. Raises ApiError when none can go, and after an answer that
        leaves open whether one went: then a second one must not follow.
        """
        self._rest = album
        storage = self._best_reading()
        held = storage.stored or frozenset()
        refused: set[str] = set()
        for entry in sorted(album, key=lambda e: (e.on_frame or e.image_index in held, e.album_id)):
            if entry.image_index in shown:
                continue
            try:
                await self._take(entry, storage, cloud_only=True)
            except RemovalError as err:
                _LOGGER.debug("A picture of %s stays: %s", log_id(self._id), err)
                refused.add(err.key)
            else:
                return self._rest
        raise _no_room(refused, "album")

    async def _take(
        self, entry: AlbumEntry, storage: FrameStorage, *, cloud_only: bool = False
    ) -> bool:
        """Remove one entry and keep the album after it. False: the frame did not let go."""
        removed = await self.take(entry, self._rest, storage, evicting=True, cloud_only=cloud_only)
        if self.unsure:
            raise ApiError("nothing tells whether the picture was removed")
        self._rest = removed.album
        return entry not in removed.album

    async def _drop_waiting(self, storage: FrameStorage, *, most: int = FRAME_ALBUM_LIMIT) -> None:
        """Drop pictures that only wait in the cloud: they would take the slot freed next."""
        enough = len(self._rest) - most
        held = storage.stored or frozenset()
        waiting = [e for e in self._rest if not e.on_frame and e.image_index not in held]
        for entry in sorted(waiting, key=lambda e: e.album_id):
            if len(self._rest) <= enough:
                break
            try:
                await self._take(entry, self.seen or storage)
            except RemovalError as err:
                _LOGGER.debug("A waiting picture of %s stays: %s", log_id(self._id), err)

    async def _remove_oldest(self, storage: FrameStorage) -> None:
        """Remove the oldest picture that may go; with room in the album also one it lost."""
        album = self._rest
        entries = {e.album_id: e for e in album}
        held = storage.stored or frozenset()
        # Only a removed entry makes room in a full album, only a held picture in a full frame.
        oldest = [
            a
            for a, e in entries.items()
            if (not storage.full or e.image_index in held) and e.image_index != self._reported
        ]
        lost = self.left_behind(album, storage) if len(album) < FRAME_ALBUM_LIMIT else {}
        refused: set[str] = set()
        for album_id in sorted([*oldest, *lost]):
            try:
                if (entry := entries.get(album_id)) is None:
                    if await self.release_lost(lost[album_id], album, storage):
                        return
                elif await self._take(entry, storage):
                    return
                # A silent frame answers for no other picture either.
                refused.add("no answer")
                break
            except RemovalError as err:
                _LOGGER.debug("A picture of %s stays: %s", log_id(self._id), err)
                refused.add(err.key)
        raise _no_room(refused, "frame")
