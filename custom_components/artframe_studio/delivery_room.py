"""Making room on a full frame: back every image up into the library, then remove the oldest."""

from __future__ import annotations

from datetime import datetime, timedelta
import logging
from typing import TYPE_CHECKING, Any

from homeassistant.util import dt as dt_util

from .api.errors import ApiError, ApiUnavailableError, FrameFullError
from .api.openapi import object_key
from .const import ALBUM_FRESHNESS_SECONDS, FRAME_ALBUM_LIMIT
from .delivery_evict import ONLY_KEPT, Eviction
from .frame_delete import RemovalError
from .frame_sync_copy import DiskFullSyncError, FrameSyncError
from .models import AlbumEntry, Delivery, DeliveryPhase, FrameInfo, log_id

if TYPE_CHECKING:
    from .api.app import AppClient
    from .api.openapi import OpenApiClient
    from .coordinator import FrameCoordinator
    from .frame_sync import FrameSync
    from .models import LibraryImage

_LOGGER = logging.getLogger(__name__)


class BackupError(ApiError):
    """A frame image could not be copied into the library, so nothing may be deleted."""


class DiskFullBackupError(BackupError):
    """The server is below its disk reserve, so the frame backup and the delivery stop."""


class RoomMixin:
    """Frees one album slot before an upload, deleting only images that are backed up."""

    _ctx: dict[str, dict[str, Any]]
    _app: AppClient | None
    _openapi: OpenApiClient
    _coordinator: FrameCoordinator
    _album_listed_at: datetime | None
    sync: FrameSync
    frame: FrameInfo

    if TYPE_CHECKING:

        async def _set(self, delivery: Delivery, **changes: Any) -> Delivery: ...

        def _timing(self, delivery: Delivery, name: str, since: datetime) -> dict[str, float]: ...

        def _checkpoint(self, delivery: Delivery) -> None: ...

        def _can_evict(self) -> bool: ...

        async def _remake_for_turn(
            self, delivery: Delivery, image: LibraryImage, variant: bytes
        ) -> tuple[Delivery, bytes]: ...

        async def _fetch_open_selection(self) -> bool: ...

        async def _upload(self, delivery: Delivery, variant: bytes) -> Delivery: ...

    async def _make_room_and_upload(
        self, delivery: Delivery, image: LibraryImage, variant: bytes
    ) -> tuple[Delivery, bytes]:
        """Send the picture, freeing a slot first when the frame is full."""
        full = await self._fetch_open_selection()
        self._checkpoint(delivery)
        if self._can_evict():
            delivery = await self._make_room_if_full(delivery, force=False)
            if full and self._ctx[delivery.id].get("evicted"):
                # The older picture takes the slot just freed, so the new one needs another.
                self._checkpoint(delivery)
                await self._fetch_open_selection()
                delivery = await self._free_slot(delivery, again=True)
        self._checkpoint(delivery)
        delivery, variant = await self._remake_for_turn(delivery, image, variant)
        self._checkpoint(delivery)
        try:
            delivery = await self._upload(delivery, variant)
        except FrameFullError:
            if not self._can_evict() or self._ctx[delivery.id].get("evicted"):
                raise
            # 402 although the last listing looked free: the listing was stale, make room.
            delivery = await self._make_room_if_full(delivery, force=True)
            self._checkpoint(delivery)
            delivery, variant = await self._remake_for_turn(delivery, image, variant)
            self._checkpoint(delivery)
            delivery = await self._upload(delivery, variant)
        return delivery, variant

    async def _list_album(self) -> list[AlbumEntry]:
        assert self._app is not None
        entries = await self._app.list_album(self.frame.device_id)
        self._album_listed_at = dt_util.utcnow()
        self.sync.map.see_album(entries)
        return entries

    async def _make_room_if_full(self, delivery: Delivery, *, force: bool) -> Delivery:
        """Free one album slot when the album is full, deleting only backed up images."""
        try:
            entries = await self._list_album()
        except ApiError as err:
            if force:
                raise
            # The app API is optional: without a listing the upload goes ahead, and a 402
            # then asks again (with force) before anything is deleted.
            _LOGGER.debug("Album listing failed on %s: %s", log_id(self.frame.device_id), err)
            return delivery
        ctx = self._ctx[delivery.id]
        # Whatever is newer than this after the upload came with it or later.
        ctx["newest_before"] = max((e.album_id for e in entries), default=0)
        before = ctx.get("album_before")
        if before is not None and not ctx.get("evicted") and len(entries) < before:
            # A delete before the restart (or with a lost reply) already took effect.
            ctx["evicted"] = True
            return delivery
        if self._has_room(entries, force=force):
            return await self._free_slot(delivery)
        return await self._evict_one(delivery, entries, force=force)

    async def _evict_one(
        self, delivery: Delivery, entries: list[AlbumEntry], *, force: bool
    ) -> Delivery:
        """Back the whole album up, then remove one picture from it."""
        t0 = dt_util.utcnow()
        delivery = await self._set(delivery, phase=DeliveryPhase.BACKING_UP)
        covered = await self._cover(delivery, entries, force=force)
        if covered is None:
            return delivery
        delivery = await self._set(
            delivery,
            phase=DeliveryPhase.EVICTING,
            timings=self._timing(delivery, "backup", t0),
            ctx={"album_before": len(covered)},
        )
        t1 = dt_util.utcnow()
        after = await self._evict(delivery, covered, force=force)
        if len(after) >= len(covered):
            raise BackupError("the frame did not delete an image")
        self._ctx[delivery.id]["evicted"] = True
        # The cloud alone may have dropped it: over Bluetooth the frame can still be told.
        gone = {e.album_id for e in covered} - {e.album_id for e in after}
        self._ctx[delivery.id]["evicted_id"] = gone.pop() if len(gone) == 1 else None
        return await self._set(delivery, timings=self._timing(delivery, "evict", t1))

    async def _free_slot(self, delivery: Delivery, *, again: bool = False) -> Delivery:
        """Free a slot of a Gen 1 frame that is full although its album has room.

        The upload works without it, the picture then only waits longer. So nothing that goes
        wrong here stops it, except that only kept pictures could go: it would wait for good.
        """
        if self.frame.generation != 1 or (self._ctx[delivery.id].get("evicted") and not again):
            return delivery
        eviction = self._eviction()
        if not self._targeted(eviction):
            return delivery
        try:
            if not (await eviction.storage()).full:
                return delivery
            delivery = await self._set(delivery, phase=DeliveryPhase.BACKING_UP)
            await self._back_up(await self._list_album())
            self._checkpoint(delivery)
            # The backup may have taken a while.
            entries = await self._list_album()
            delivery = await self._set(
                delivery, phase=DeliveryPhase.EVICTING, ctx={"album_before": len(entries)}
            )
            if len(await eviction.make_room(entries)) < len(entries):
                self._ctx[delivery.id]["evicted"] = True
        except ApiError as err:
            if str(err) == ONLY_KEPT:
                raise
            _LOGGER.debug("No slot freed on %s: %s", log_id(self.frame.device_id), err)
        return delivery

    async def _cover(
        self, delivery: Delivery, entries: list[AlbumEntry], *, force: bool
    ) -> list[AlbumEntry] | None:
        """Back the album up and return a listing that is still fresh; None when it got room."""
        for _ in range(2):
            await self._back_up(entries)
            self._checkpoint(delivery)
            if self._listing_fresh():
                return entries
            entries = await self._list_album()
            if self._has_room(entries, force=force):
                return None
        raise BackupError("the album listing stayed stale")

    def _listing_fresh(self) -> bool:
        age = dt_util.utcnow() - (self._album_listed_at or dt_util.utcnow())
        return age <= timedelta(seconds=ALBUM_FRESHNESS_SECONDS)

    def _eviction(self) -> Eviction:
        assert self._app is not None
        return Eviction(self._app, self.sync, self.frame)

    def _targeted(self, eviction: Eviction) -> bool:
        """Return True when asking the frame itself is worth it: reachable, and calls left."""
        assert self._app is not None
        return self._app.calls_to_spare and self.sync.online and not eviction.quiet

    async def _evict(
        self, delivery: Delivery, entries: list[AlbumEntry], *, force: bool
    ) -> list[AlbumEntry]:
        """Remove the oldest picture that is not on display and return the album after it.

        When the frame does not take the targeted way, the public delete of the oldest picture
        makes room in the album, so the upload can go ahead; the sweep frees the slot later.
        """
        eviction = self._eviction()
        if self._targeted(eviction):
            try:
                return await eviction.make_room(entries, self._reported(entries))
            except ApiError as err:
                _LOGGER.debug("Targeted eviction on %s: %s", log_id(self.frame.device_id), err)
            # The try may have taken a while, and the frame alone decides which picture is its
            # oldest: list again and prove every copy.
            try:
                after = await self._list_album()
            except ApiError:
                if eviction.unsure:
                    raise
                after = entries  # judged by its age below
            if len(after) < len(entries):
                return after
            covered = await self._cover(delivery, after, force=force)
            if covered is None:
                return await self._list_album()
            entries = covered
        return await self._public_delete(delivery, entries, eviction)

    async def _public_delete(
        self, delivery: Delivery, covered: list[AlbumEntry], eviction: Eviction
    ) -> list[AlbumEntry]:
        """Let the public API delete the oldest picture.

        It chooses itself, so when the oldest may be on display, the copy of any picture is
        damaged or any is kept, a chosen one is dropped from the cloud instead.
        """
        shown = await eviction.may_show(covered, self._reported(covered))
        oldest = min(covered, key=lambda e: e.album_id)
        # The marks are read last: one can be set while the copies are checked.
        chosen = oldest.image_index in shown or not await self._all_intact(covered, eviction)
        if chosen or self.sync.map.kept:
            return await eviction.drop_from_cloud(covered, shown)
        self.sync.map.going.add(oldest.album_id)
        try:
            after, gone = await self._delete_oldest(delivery, covered, oldest)
            if gone:
                self.sync.map.note_gone(oldest.album_id)
        finally:
            self.sync.map.going.clear()
        if gone:
            await self.sync.map.save()
        return after

    async def _delete_oldest(
        self, delivery: Delivery, covered: list[AlbumEntry], oldest: AlbumEntry
    ) -> tuple[list[AlbumEntry], bool]:
        """Ask for the delete. Returns the album after it and whether ``oldest`` is gone."""
        others = [e for e in covered if e is not oldest]
        # Whether the reply says one went; it stays False when the reply was lost.
        went = False
        try:
            _index, remaining = await self._openapi.delete(self.frame.device_id, "oldest")
            if remaining == len(others):
                return others, True
            went = remaining < len(covered)
        except ApiUnavailableError:
            _LOGGER.debug("Delete reply lost for %s, relisting", delivery.id)
        try:
            after = await self._list_album()
        except ApiError:
            if not went:
                raise
            return others, True
        # An empty listing may be a failed reply and says nothing by itself.
        gone = all(e.album_id != oldest.album_id for e in after) if after else went
        return after, gone

    @staticmethod
    async def _all_intact(covered: list[AlbumEntry], eviction: Eviction) -> bool:
        try:
            for entry in covered:
                await eviction.verify(entry.album_id)
        except RemovalError:
            return False
        return True

    def _reported(self, entries: list[AlbumEntry]) -> int | None:
        """Return the index of the picture the frame reports, when the album has it."""
        if not (self._coordinator.data and (reported := self._coordinator.data.reported)):
            return None
        keys = {object_key(e.main_url): e.image_index for e in entries}
        return keys.get(reported.object_key)

    @staticmethod
    def _has_room(entries: list[AlbumEntry], *, force: bool) -> bool:
        """Return True when the fresh listing shows a free slot, so nothing may be deleted.

        After a 402 (``force``) a listing that is not full contradicts the frame: the picture
        to delete may be one the listing left out, without a copy, so the delivery stops.
        """
        if len(entries) >= FRAME_ALBUM_LIMIT:
            return False
        if force:
            raise FrameFullError("the frame answered full but the album listing is not")
        return True

    async def _back_up(self, entries: list[AlbumEntry]) -> None:
        """Copy every album image into the library, verified by sha256.

        The frame sync does the copying (unpaced, since the listing must stay fresh) and
        saves its map after every entry.
        """
        try:
            await self.sync.import_entries(entries, strict=True)
        except DiskFullSyncError as err:
            raise DiskFullBackupError(str(err)) from err
        except FrameSyncError as err:
            raise BackupError(str(err)) from err
