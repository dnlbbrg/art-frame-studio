"""Bringing an uploaded picture onto a first generation frame over Bluetooth.

The cloud wakes such a frame only while it calls it online, and passes over some uploads for good
(issue #11). Asked over Bluetooth, the frame fetches the picture it is told to, selected or not.
Whatever goes wrong here ends nothing: the delivery then goes on the way it does without Bluetooth.
"""

from __future__ import annotations

import asyncio
from datetime import datetime
import logging
from typing import TYPE_CHECKING, Any

from homeassistant.util import dt as dt_util

from .api.app_frame import FrameStorage
from .api.bluetooth import FrameMemory, Outcome
from .api.errors import ApiError
from .api.openapi import object_key
from .const import CONFIRM_STEP_TIMEOUT_SECONDS, PRIORITY_MANUAL
from .delivery_late import LateReportMixin
from .delivery_resend import RESEND_WITHIN
from .frame_delete import FrameRemoval, RemovalError
from .imaging import InvalidImageError
from .models import AlbumEntry, Delivery, DeliveryPhase, FrameInfo, log_id

if TYPE_CHECKING:
    from .api.app import AppClient
    from .bluetooth_client import FrameBluetooth
    from .coordinator import FrameCoordinator
    from .frame_sync import FrameSync

_LOGGER = logging.getLogger(__name__)

# Seconds before each look for the upload in the album.
ALBUM_LOOKS = (2, 5, 10)
# Seconds before each look for the new picture in the cloud's report, which the panel shows.
REPORT_LOOKS = (0, 10)
# After these looks for the cloud's way, in seconds, a frame Bluetooth missed is tried once more:
# it can be out of reach for a moment, while it uses its Wi-Fi or talks to a phone.
AGAIN_AFTER = (30, 90)
# A picture asked for may also have arrived after the last look.
_WORTH_ANOTHER = frozenset({Outcome.UNREACHED, Outcome.FAILED})
# Lists in a row without a picture before its number is free: a single one can be incomplete.
GONE_LISTS = 2


async def _pause(seconds: float) -> None:
    """Wait for the cloud (a module level hook so tests can skip it)."""
    await asyncio.sleep(seconds)


class BluetoothMixin(LateReportMixin):
    """Has a frame in reach fetch and show the upload of a delivery."""

    # Set once Home Assistant's Bluetooth runs (sync_start); None: everything goes via the cloud.
    bluetooth: FrameBluetooth | None = None
    # The delivery whose upload went out since the start; any other one was cut off by a restart.
    _uploaded_now: str | None = None
    # The album entry of the delivery at work, so that a new try lists nothing again.
    _entry_of: tuple[str, AlbumEntry] | None = None

    _app: AppClient | None
    _coordinator: FrameCoordinator
    _deliveries: dict[str, Delivery]
    _ctx: dict[str, dict[str, Any]]
    sync: FrameSync
    frame: FrameInfo

    if TYPE_CHECKING:

        async def _set(self, delivery: Delivery, **changes: Any) -> Delivery: ...

        async def _note(self, delivery: Delivery, **ctx: Any) -> None: ...

        def _timing(self, delivery: Delivery, name: str, since: datetime) -> dict[str, float]: ...

        async def _finish(
            self, delivery: Delivery, phase: DeliveryPhase, error: str | None = None
        ) -> None: ...

        async def _list_album(self) -> list[AlbumEntry]: ...

        async def _our_upload(
            self, entries: list[AlbumEntry], variant: bytes
        ) -> AlbumEntry | None: ...

    async def _shown_over_bluetooth(self, delivery: Delivery, variant: bytes) -> bool:
        """Return True when this ended the delivery, False to go on without Bluetooth."""
        link = self.bluetooth
        if link is None or self._app is None or not self.frame.fetches_on_wake:
            return False
        started = self._ctx[delivery.id].get("confirm_started")
        # Not the first try, or a restart cut it off: the picture may not be wanted any more.
        resumed = bool(started) or self._uploaded_now != delivery.id
        if not started:
            since = (delivery.work_started_at or delivery.updated_at) if resumed else None
            started = (since or dt_util.utcnow()).isoformat()
            # Saved in any case: it also keeps an old picture from being uploaded once more.
            await self._note(delivery, confirm_started=started)
        if not link.reachable:
            await self._note(delivery, bluetooth_missed=True)
            return False
        if resumed and not self._still_next(started):
            return False
        t0 = datetime.fromisoformat(started)
        if delivery.phase is not DeliveryPhase.CONFIRMING:
            delivery = await self._set(
                delivery, phase=DeliveryPhase.CONFIRMING, ctx={"confirming": True}
            )
        self._coordinator.expect(variant)
        try:
            entry = await self._uploaded_entry(delivery, variant)
            if entry is None or (resumed and not self._nothing_chosen_since(delivery, entry)):
                return False
            async with self.sync.frame_lock:
                outcome = await self._fetch_entry(link, delivery, entry)
        except ApiError as err:
            _LOGGER.debug("No Bluetooth for %s: %s", log_id(self.frame.device_id), err)
            return False
        except Exception:
            # Whatever breaks here, the cloud can still bring the picture.
            _LOGGER.exception("Bluetooth of %s failed", log_id(self.frame.device_id))
            return False
        await self._note(delivery, bluetooth_missed=outcome in _WORTH_ANOTHER)
        if outcome is not Outcome.SHOWN:
            return False
        self._coordinator.note_on_frame(entry.album_id)
        delivery = self._deliveries[delivery.id]
        await self._see_report(delivery)
        await self._note(delivery, **self._late_after(object_key(entry.main_url)))
        delivery = await self._set(delivery, timings=self._timing(delivery, "confirm", t0))
        await self._finish(delivery, DeliveryPhase.SHOWN)
        return True

    async def _again_over_bluetooth(self, delivery: Delivery, variant: bytes) -> bool:
        """Try a frame that Bluetooth missed once more; True when this ended the delivery."""
        if not self._ctx[delivery.id].get("bluetooth_missed"):
            return False
        return await self._shown_over_bluetooth(delivery, variant)

    def _still_next(self, started: str) -> bool:
        """Return True while a picture from before a restart is recent and nothing waits for it."""
        age = dt_util.utcnow() - datetime.fromisoformat(started)
        return age <= RESEND_WITHIN and not any(
            d.phase is DeliveryPhase.QUEUED for d in self._deliveries.values()
        )

    def _nothing_chosen_since(self, delivery: Delivery, entry: AlbumEntry) -> bool:
        """Return True when the cloud names this picture or the one from before the upload."""
        status = self._coordinator.data
        if status is None or not self._coordinator.last_update_success:
            return False
        key = self._reported_key()
        known = (self._ctx[delivery.id].get("baseline_key"), object_key(entry.main_url))
        return key in known or self._known_key(key)

    async def _see_report(self, delivery: Delivery) -> None:
        """Read the status once the frame shows the picture, or the panel keeps the old one."""
        before = self._ctx[delivery.id].get("baseline_key")
        for seconds in REPORT_LOOKS:
            await _pause(seconds)
            status = await self._coordinator.poll(confirm=True)
            if status is not None and status.reported and status.reported.object_key != before:
                return

    async def _fetch_entry(
        self, link: FrameBluetooth, delivery: Delivery, entry: AlbumEntry
    ) -> Outcome:
        index = entry.image_index

        async def on_request(shown: int) -> None:
            await self._note(delivery, bluetooth_index=index, bluetooth_over=shown)

        ctx = self._ctx[delivery.id]
        asked_before = ctx.get("bluetooth_index") == index

        async def spare(memory: FrameMemory) -> int | None:
            found = await self._may_go(memory)
            asked = self._ctx[delivery.id].get("bluetooth_freed")
            if asked is not None:
                # One picture for one delivery: only the same again, if the frame never heard it.
                return found if found == asked else None
            if found is not None:
                await self._note(delivery, bluetooth_freed=found)
            return found

        gone = 0

        async def on_memory(memory: FrameMemory) -> None:
            nonlocal gone
            freed = self._ctx[delivery.id].get("bluetooth_freed")
            if freed is None or freed == index or freed in memory.stored:
                gone = 0
                return
            gone += 1
            if gone == GONE_LISTS:
                await self._give_back(freed)

        outcome = await link.fetch_and_show(
            index,
            known=entry.on_frame or asked_before,
            on_request=on_request,
            over=ctx.get("bluetooth_over") if asked_before else None,
            spare=spare,
            on_memory=on_memory,
        )
        if outcome in (Outcome.SHOWN, Outcome.TAKEN) and 0 < gone < GONE_LISTS:
            # That list has the new picture, so it is complete.
            await self._give_back(self._ctx[delivery.id]["bluetooth_freed"])
        return outcome

    async def _give_back(self, index: int) -> None:
        """Forget the picture that had this number: the frame lists it no more."""
        if self.sync.map.holders(index):
            _LOGGER.info("Freed a slot of %s over Bluetooth", log_id(self.frame.device_id))
            await self.sync.map.free_index(index)

    async def _may_go(self, memory: FrameMemory) -> int | None:
        """Return the oldest stored picture that is not wanted any more, None for none.

        Nothing is chosen here: its album entry is gone, by two listings or because a delivery
        made room in the album, and its copy in the library was just proven undamaged.
        """
        assert self._app is not None
        # Listed now: only an entry that is really gone lets a picture go.
        album = await self._list_album()
        sync_map = self.sync.map
        storage = FrameStorage(memory.shown, memory.stored, memory.twice)
        removal = FrameRemoval(self._app, self.sync, self.frame)
        lost = removal.left_behind(album, storage)
        # Two listings take a while, but the cloud confirmed what the deliveries made it drop.
        dropped = {c["evicted_id"] for c in self._ctx.values() if c.get("evicted_id") is not None}
        free = memory.stored - memory.twice - {e.image_index for e in album}
        for album_id in dropped:
            index = (sync_map.entries.get(album_id) or {}).get("image_index")
            if index not in free or not sync_map.explained(index, album):
                continue
            if all(a in dropped or sync_map.left(a) for a in sync_map.holders(index)):
                lost[album_id] = index
        for _album_id, index in sorted(lost.items()):
            if index == memory.shown or sync_map.holds_kept(sync_map.holders(index)):
                continue
            try:
                for holder in sync_map.holders(index):
                    await removal.verify(holder)
            except RemovalError as err:
                _LOGGER.debug("A picture of %s stays: %s", log_id(self.frame.device_id), err)
                continue
            return index
        return None

    async def _uploaded_entry(self, delivery: Delivery, variant: bytes) -> AlbumEntry | None:
        """Return the album entry of this upload; the cloud lists it a few seconds later."""
        if self._entry_of is not None and self._entry_of[0] == delivery.id:
            return self._entry_of[1]
        assert self._app is not None
        if not (self._app.calls_to_spare or delivery.priority >= PRIORITY_MANUAL):
            return None
        before = self._ctx[delivery.id].get("newest_before") or 0
        for seconds in ALBUM_LOOKS:
            await _pause(seconds)
            try:
                async with asyncio.timeout(CONFIRM_STEP_TIMEOUT_SECONDS):
                    entries = await self._list_album()
                    self._coordinator.set_album(entries)
                    entry = await self._our_upload(entries, variant)
            except (InvalidImageError, TimeoutError) as err:
                _LOGGER.debug("Upload on %s not found: %s", log_id(self.frame.device_id), err)
                continue
            if entry is not None and entry.album_id > before:
                self._entry_of = (delivery.id, entry)
                return entry
        return None
