"""Removing one chosen picture from a frame, never without a verified copy in the library.

A chosen delete, the eviction before an upload and the sweep all go through ``FrameRemoval``. It
reads album and storage itself, so an index never comes from a caller, and it runs under the
frame's lock. What cannot be proven gone is answered as pending, not as done.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
import logging
from typing import TYPE_CHECKING, Any, Literal

from .api.errors import ApiError, ApiUnavailableError
from .frame_sync_copy import DiskFullSyncError, FrameSyncError
from .models import AlbumEntry, FrameInfo, log_id

if TYPE_CHECKING:
    from .api.app import AppClient
    from .api.app_frame import FrameStorage
    from .frame_sync import FrameSync

_LOGGER = logging.getLogger(__name__)

# A Gen 1 frame that is awake lets go within seconds; after the last look it counts as silent.
LOOK_AFTER_SECONDS = (5, 10, 20)
# A Gen 2 frame reports no storage, so it gets this long before the cloud forgets the picture.
GEN2_SETTLE_SECONDS = 4

type State = Literal["done", "pending"]


async def _pause(seconds: float) -> None:
    """Wait for the frame (a module level hook so tests can skip it)."""
    await asyncio.sleep(seconds)


class RemovalError(ApiError):
    """The picture may not be removed; ``key`` is the translated reason."""

    def __init__(self, key: str) -> None:
        """Store the translation key."""
        super().__init__(key)
        self.key = key


@dataclass(frozen=True, slots=True)
class Removed:
    """How a delete ended: the index it was about, the album after it and whether it is done."""

    index: int
    album: list[AlbumEntry]
    state: State

    def wire(self) -> dict[str, Any]:
        """Return the answer of the panel command and the action."""
        return {
            "deleted_index": self.index,
            "remaining": len(self.album),
            "state": self.state,
        }


class FrameRemoval:
    """Removes pictures from one frame. The caller holds ``sync.frame_lock``."""

    def __init__(self, app: AppClient, sync: FrameSync, frame: FrameInfo) -> None:
        """Bind the app session, the frame's sync (its map and lock) and the frame."""
        self._app = app
        self._sync = sync
        self._map = sync.map
        self._frame = frame
        self._id = frame.device_id
        # The last storage reading of this operation.
        self.seen: FrameStorage | None = None
        # The reading made right after a wake no release used up yet.
        self._woken: FrameStorage | None = None
        # Set only for a delete that may take a kept picture too. It covers the mark there was:
        # once that ended, a picture somebody keeps again stays.
        self.kept_too = False
        # Set only while the same picture is sent again: its mark moves on, so no delete ends it.
        self.mark_moves = False
        # True when the cloud was told to drop an entry and nothing proves whether it did.
        self.unsure = False

    async def album(self) -> list[AlbumEntry]:
        """List the frame's album now."""
        album = await self._app.list_album(self._id)
        self._map.see_album(album)
        return album

    async def storage(self) -> FrameStorage:
        """Read what the frame holds now and remember it."""
        storage = self._map.limited(await self._app.frame_storage(self._id))
        if self._frame.generation == 1 and storage.stored is None:
            raise ApiError("the frame reports no storage list")
        self.seen = storage
        if self._map.see_storage(storage):
            await self._map.save()
        return storage

    async def wake(self) -> FrameStorage:
        """Wake a Gen 1 frame and read it again: what it shows may have changed."""
        await self._app.wake_frame(self._id)
        self._woken = await self.storage()
        return self._woken

    async def verify(self, album_id: int) -> None:
        """Prove that the library copy of an entry is protected and its file is undamaged."""
        if not await self._sync.copy_intact(album_id):
            raise RemovalError("backup_failed")

    async def remove(self, entry: AlbumEntry) -> Removed:
        """Back up and remove one album entry; a delete that has to wait is kept as pending."""
        try:
            await self._sync.import_entries([entry], strict=True)
        except DiskFullSyncError as err:
            raise RemovalError("disk_full") from err
        except FrameSyncError as err:
            raise RemovalError("backup_failed") from err
        # Only what album and storage say now counts: the copy may have taken a while.
        album = await self.album()
        current = next((e for e in album if e.album_id == entry.album_id), None)
        if current is None:
            return await self._unlisted(entry.album_id, entry.image_index, album)
        return await self.take(current, album, await self.storage())

    async def _unlisted(self, album_id: int, index: int, album: list[AlbumEntry]) -> Removed:
        """Answer for an entry that is not in the album. Nothing is sent: the sweep finishes it.

        One listing may be empty or partial, and a Gen 1 frame can hold what its album lost.
        """
        if index and any(e.on_frame and e.image_index == index for e in album):
            # The frame holds a newer picture under its number.
            state: State = "done"
        else:
            held = self._frame.generation == 1 and index in ((await self.storage()).stored or ())
            state = "done" if self._map.left(album_id) and not held else "pending"
        await self._settle(album_id, pending=state == "pending")
        return Removed(index, album, state)

    async def take(
        self,
        entry: AlbumEntry,
        album: list[AlbumEntry],
        storage: FrameStorage,
        *,
        evicting: bool = False,
        cloud_only: bool = False,
    ) -> Removed:
        """Remove a backed up entry of a fresh ``album``, judged by the ``storage`` just read.

        The delete is noted before anything is sent, so the sweep finishes it when the frame
        sleeps, a reply is lost or Home Assistant restarts on the way. Not while ``evicting``:
        that has another way, and what the cloud confirmed it does not list again. With
        ``cloud_only`` the frame is not asked: the entry goes, and the number stays noted so the
        sweep frees the slot later.
        """
        album_id, index = entry.album_id, entry.image_index
        held = await self._check(entry, album, storage, cloud_only=cloud_only)
        was_pending, was_kept = album_id in self._map.pending, album_id in self._map.kept
        places = self._map.places()
        if not evicting:
            await self._settle(album_id, pending=True)
        try:
            try:
                if cloud_only:
                    gone = True
                elif self._frame.generation == 2:
                    gone = await self._release_gen2(index)
                else:
                    # Not held: it waits in the cloud only, or the frame dropped it already.
                    gone = not held or await self._release_gen1(index, album)
            except ApiError:
                # A refusal: nothing was removed.
                if was_kept:
                    self._map.keep_again(album_id, places)
                await self._settle(album_id, pending=was_pending)
                raise
            if not gone:
                return Removed(index, album, "pending")
            after, proven = await self._forget(entry, album, relist=not evicting)
        finally:
            self._map.going.clear()
        if not proven:
            return Removed(index, after, "pending")
        self._map.note_gone(album_id)
        landed = not held and await self._landed(album_id, index, storage, look=not cloud_only)
        await self._settle(album_id, pending=landed and not cloud_only)
        if not landed and not (cloud_only and held):
            await self._map.free_index(index)
        return Removed(index, after, "pending" if landed and not cloud_only else "done")

    async def _forget(
        self, entry: AlbumEntry, album: list[AlbumEntry], *, relist: bool
    ) -> tuple[list[AlbumEntry], bool]:
        """Let the cloud drop an entry. Returns the album after it and whether the entry is gone."""
        self._last_call([entry.album_id])
        confirmed = True
        try:
            await self._app.forget_image(self._id, entry.image_index)
        except ApiUnavailableError as err:
            # The reply was lost: the listing below tells what happened.
            _LOGGER.debug("No reply while removing a picture of %s: %s", log_id(self._id), err)
            confirmed = False
        self.unsure = not confirmed
        others = [e for e in album if e.album_id != entry.album_id]
        if confirmed and not relist:
            return others, True
        try:
            after = await self.album()
        except ApiError as err:
            _LOGGER.debug("Album of %s not read: %s", log_id(self._id), err)
            return (others if confirmed else album), False
        left = {e.album_id for e in after}
        # A listing that lost other pictures too is a partial one, and an empty one proves
        # nothing without the reply of the cloud.
        if entry.album_id in left or {e.album_id for e in others} - left:
            return after, False
        if not (after or confirmed):
            return after, False
        self.unsure = False
        return after, True

    async def _landed(
        self, album_id: int, index: int, storage: FrameStorage, *, look: bool
    ) -> bool:
        """Return True when a Gen 1 frame may hold a picture it did not hold in ``storage``.

        It can take a waiting picture right before the cloud drops it. The number is then known to
        be that picture's, but only a ``storage`` of this operation proves it was free before.
        Without a ``look`` the answer stays open, and the next sweep finds out.
        """
        if self._frame.generation != 1:
            return False
        free_before = storage is self.seen
        try:
            now = await self.storage() if look else None
        except ApiError as err:
            _LOGGER.debug("Storage of %s not read: %s", log_id(self._id), err)
            now = None
        self._woken = self._woken and now
        if now is not None and index not in (now.stored or ()):
            return False
        if free_before:
            self._map.entries[album_id].update(image_index=index, on_frame=True)
            await self._map.save()
        return True

    async def _check(
        self,
        entry: AlbumEntry,
        album: list[AlbumEntry],
        storage: FrameStorage,
        *,
        cloud_only: bool,
    ) -> bool:
        """Refuse what may not be removed. Returns whether the frame's storage holds the index."""
        generation, index = self._frame.generation, entry.image_index
        if generation not in (1, 2):
            raise ApiError("removing a picture is not known for this model")
        if index <= 0:
            raise RemovalError("delete_not_found")
        if index in self._map.on_display(storage, album):
            raise RemovalError("picture_on_display")
        self._spare_kept([entry.album_id])
        held = storage.stored is not None and index in storage.stored
        shared = [e.image_index for e in album].count(index) > 1
        clear = index not in storage.twice and self._map.explained(index, album)
        if shared or (held and not clear and not cloud_only):
            # The number also stands for another picture, one this delete proves no copy of.
            raise RemovalError("backup_failed")
        # A waiting entry can share its number with an older picture the frame still holds.
        for album_id in {entry.album_id, *self._map.holders(index)}:
            await self.verify(album_id)
        return held

    def _spare_kept(self, album_ids: list[int]) -> None:
        if not self.kept_too and self._map.holds_kept(album_ids):
            raise RemovalError("picture_kept")

    def _last_call(self, album_ids: list[int]) -> None:
        """Refuse what was kept meanwhile, else note it as going. The command follows at once."""
        self._spare_kept(album_ids)
        self._map.going.update(album_ids)

    async def _settle(self, album_id: int, *, pending: bool) -> None:
        """Note whether the delete of an entry waits. Kept and waiting exclude each other."""
        ended = pending and self.kept_too and not self.mark_moves and album_id in self._map.kept
        if ended:
            self._map.kept.discard(album_id)
            self.kept_too = False
        pending = pending and album_id not in self._map.kept
        if not ended and pending == (album_id in self._map.pending):
            return
        (self._map.pending.add if pending else self._map.pending.discard)(album_id)
        await self._map.save()

    async def _release_gen1(self, index: int, album: list[AlbumEntry]) -> bool:
        """Make a Gen 1 frame drop one stored index and watch it go. False: it still holds it.

        The caller verified the copy of every picture the index may stand for.
        """
        if not self._sync.online:
            return False
        storage = self._woken or await self.wake()
        self._woken = None
        if index in self._map.on_display(storage, album):
            raise RemovalError("picture_on_display")
        if index not in (storage.stored or ()):
            return True
        if index in storage.twice:
            raise RemovalError("backup_failed")
        # Somebody may have chosen to keep it while the frame woke up.
        self._last_call(self._map.holders(index))
        try:
            await self._app.release_image(self._id, 1, index)
        except ApiUnavailableError as err:
            # The reply was lost: the storage below tells what happened.
            _LOGGER.debug("No reply to the release on %s: %s", log_id(self._id), err)
        gone = False
        for seconds in LOOK_AFTER_SECONDS:
            await _pause(seconds)
            try:
                gone = index not in ((await self.storage()).stored or ())
            except ApiError as err:
                _LOGGER.debug("Storage of %s not read: %s", log_id(self._id), err)
            if gone:
                break
        await self._map.note_answer(answered=gone, index=index)
        return gone

    def left_behind(self, album: list[AlbumEntry], storage: FrameStorage) -> dict[int, int]:
        """Return the stored indexes whose picture left the album, by its newest album id.

        An unknown index, one the frame holds twice and one the map still expects in the album are
        not among them.
        """
        found: dict[int, int] = {}
        listed = {e.image_index for e in album}
        for index in (storage.stored or frozenset()) - storage.twice - listed:
            holders = self._map.holders(index)
            if self._map.explained(index, album) and all(self._map.left(a) for a in holders):
                found[holders[-1]] = index
        return found

    async def release_lost(
        self, index: int, album: list[AlbumEntry], storage: FrameStorage
    ) -> bool:
        """Release a picture ``left_behind`` found. False: the frame did not let go."""
        if index in self._map.on_display(storage, album):
            raise RemovalError("picture_on_display")
        self._spare_kept(self._map.holders(index))
        for album_id in self._map.holders(index):
            await self.verify(album_id)
        try:
            if not await self._release_gen1(index, album):
                return False
        finally:
            self._map.going.clear()
        await self._map.free_index(index)
        return True

    async def _release_gen2(self, index: int) -> bool:
        if not self._sync.online:
            return False
        self._last_call(self._map.holders(index))
        answered = True
        try:
            await self._app.release_image(self._id, 2, index)
        except ApiUnavailableError as err:
            # Nothing tells whether the frame took it: the cloud keeps the entry, so the next
            # sweep can ask again.
            _LOGGER.debug("No reply to the release on %s: %s", log_id(self._id), err)
            answered = False
        await self._map.note_answer(answered=answered)
        if answered:
            await _pause(GEN2_SETTLE_SECONDS)
        return answered
