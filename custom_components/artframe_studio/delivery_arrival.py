"""Proving that a frame which fetches on wake really holds the picture the cloud reports for it.

Measured on two Gen 1 frames on 2026-12-22: the cloud selects and reports an upload within a
minute, whether or not the frame has it, and about half of the uploads never got there. A wake
makes the frame fetch the selected picture and no other one, so a wake before the upload does not
help. Hence the order here: wait until the cloud selected the picture, wake the frame, and
believe only the album entry or the frame's own storage list.

Measured the same day: when the frame fetches an older selected picture around an upload, the cloud
files the upload in the album and never selects it. So the frame fetches the older one before.
"""

from __future__ import annotations

import asyncio
from datetime import datetime
import logging
from typing import TYPE_CHECKING, Any

from homeassistant.util import dt as dt_util

from .api.app_frame import STORAGE_SLOTS
from .api.errors import ApiError
from .api.openapi import object_key
from .const import CONFIRM_STEP_TIMEOUT_SECONDS
from .frame_delete import FrameRemoval
from .models import AlbumEntry, Capability, Delivery, DeliveryPhase, FrameInfo, log_id

if TYPE_CHECKING:
    from .api.app import AppClient
    from .api.app_frame import FrameStorage
    from .coordinator import FrameCoordinator
    from .frame_sync import FrameSync

_LOGGER = logging.getLogger(__name__)

# Seconds after each wake before the next one. A frame can miss several wakes in a row, and every
# wake costs battery and app calls, so they get rarer and end after the last.
WAKE_AGAIN_AFTER = (120, 900, 3600)

# The cloud may call a frame offline that only sleeps (issue #11), so a picture gets a few wakes
# then too. They count apart: a frame that comes back is woken at once, with all of its wakes left.
OFFLINE_WAKES = 2
OFFLINE_WAKE_AGAIN_AFTER = 900

# After this many wakes for one picture a frame that answers but takes nothing counts as full.
FULL_AFTER_WAKES = 3

# Seconds a woken frame gets to fetch the picture before the one look at it. Measured: 7 and 18.
FETCH_SECONDS = 30

# Seconds between the looks at a frame that was woken for the picture selected before an upload.
OPEN_LOOKS = (10, 20)

# Why a picture the cloud selected is not confirmed as shown (``Delivery.error``).
CLOUD_ONLY = "cloud_only"  # no app account: nothing can wake the frame or look into it
WAITING = "waiting"  # the frame has not fetched it
MEMORY_FULL = "memory_full"  # the frame has no free slot to fetch it into


async def _pause(seconds: float) -> None:
    """Wait for the frame (a module level hook so tests can skip it)."""
    await asyncio.sleep(seconds)


def _since(iso: str) -> float:
    """Return the seconds since a stored time."""
    return (dt_util.utcnow() - datetime.fromisoformat(iso)).total_seconds()


class ArrivalMixin:
    """Wakes the frame for a picture the cloud selected and looks whether it got there."""

    _app: AppClient | None
    _coordinator: FrameCoordinator
    _ctx: dict[str, dict[str, Any]]
    sync: FrameSync
    frame: FrameInfo

    if TYPE_CHECKING:

        async def _save(self) -> None: ...

        def history(self) -> list[Delivery]:
            """Return the last deliveries, oldest first."""
            ...

        async def _list_album(self) -> list[AlbumEntry]: ...

    def _can_look(self) -> bool:
        """Return True when the frame's album, storage and wake are within reach."""
        return self._app is not None and self.frame.offers(Capability.ALBUM_LIST)

    def _cloud_selected(self, delivery: Delivery) -> bool:
        """Return True when the cloud selected the picture, so the frame shows it once it wakes."""
        return bool(self._ctx.get(delivery.id, {}).get("selected_key"))

    def _why_unproven(self, delivery: Delivery) -> str | None:
        """Return why a selected picture is not confirmed, None when nothing is known."""
        reason = self._ctx.get(delivery.id, {}).get("unproven")
        return str(reason) if reason else None

    def arrivals(self) -> list[dict[str, Any]]:
        """Return how often each kept delivery woke the frame and what is missing (diagnostics)."""
        return [
            {
                "id": delivery_id,
                "selected": bool(ctx.get("selected_key")),
                "resent": bool(ctx.get("resent")),
                "wakes": ctx.get("wakes", 0),
                "woken_at": ctx.get("woken_at"),
                "offline_wakes": ctx.get("offline_wakes", 0),
                "offline_woken_at": ctx.get("offline_woken_at"),
                "unproven": ctx.get("unproven"),
            }
            for delivery_id, ctx in self._ctx.items()
        ]

    def _last_one_arrived(self) -> bool:
        """Return True when the frame was seen with the picture that is still the selected one."""
        last = next((d for d in reversed(self.history()) if d.phase.is_final), None)
        status, known = self._coordinator.data, self.sync.map.storage
        if last is None or last.phase is not DeliveryPhase.SHOWN or known is None:
            return False
        # Another selection may come from the SwitchBot app or from the buttons of the frame.
        key = self._ctx.get(last.id, {}).get("selected_key")
        same = status is not None and status.reported and status.reported.object_key == key
        return bool(same) and not known.open_selection

    async def _fetch_open_selection(self) -> bool:
        """Let the frame fetch the picture selected last, or the next upload may not be selected.

        Returns True when the frame is full, so it can fetch that one only after a release. The
        upload goes ahead whatever happens here. The caller holds the frame lock.
        """
        if not self.frame.fetches_on_wake or not self._can_look() or not self.sync.online:
            return False
        assert self._app is not None
        if not self._app.calls_to_spare or self.sync.map.quiet or self._last_one_arrived():
            return False
        removal = FrameRemoval(self._app, self.sync, self.frame)
        try:
            async with asyncio.timeout(CONFIRM_STEP_TIMEOUT_SECONDS):
                storage = await removal.storage()
                if not storage.open_selection or storage.full:
                    return storage.open_selection
                await self._app.wake_frame(self.frame.device_id)
                for seconds in OPEN_LOOKS:
                    await _pause(seconds)
                    try:
                        if not (await removal.storage()).open_selection:
                            break
                    except ApiError as err:
                        # The woken frame may still be fetching: a lost look must not end the wait.
                        _LOGGER.debug("No look into %s: %s", log_id(self.frame.device_id), err)
        except (ApiError, TimeoutError) as err:
            _LOGGER.debug("Open picture of %s: %s", log_id(self.frame.device_id), err)
        return False

    async def _arrived(self, delivery: Delivery) -> bool:
        """Return True when the frame holds the picture the cloud just reported as ours.

        A frame that reports what it shows needs no proof. For the others this wakes the frame
        when it does not hold the picture yet and a wake is due. A failure proves nothing.
        """
        if not self.frame.fetches_on_wake:
            return True
        status = self._coordinator.data
        assert status is not None
        assert status.reported is not None  # the caller compared it
        key = status.reported.object_key
        if self._ctx[delivery.id].get("selected_key") != key:
            await self._note(delivery, selected_key=key)
        if not self._can_look():
            await self._note(delivery, unproven=CLOUD_ONLY)
            return False
        if (entry := self._listed(key)) is not None and entry.on_frame:
            await self._note(delivery, unproven=None)
            return True
        if self._why_unproven(delivery) in (None, CLOUD_ONLY) or not self.sync.online:
            await self._note(delivery, unproven=WAITING)
        try:
            arrived = await self._look(delivery, key)
        except (ApiError, TimeoutError) as err:
            _LOGGER.debug("No look into %s: %s", log_id(self.frame.device_id), err)
            return False
        if arrived:
            await self._note(delivery, unproven=None)
        return arrived

    async def _look(self, delivery: Delivery, key: str) -> bool:
        """Wake the frame when that is due and return True when it holds the picture then.

        The album is asked only around a wake: the cloud reports the picture at every poll, and
        an album that never lists it would eat the app calls of the day.
        """
        # A delete or the sweep may be talking to the frame: the next poll comes soon enough.
        # Read once: a frame that comes back during the look may not have heard this wake.
        offline = not self.sync.online
        if not self._wake_due(delivery, offline=offline) or self.sync.frame_lock.locked():
            return False
        async with asyncio.timeout(CONFIRM_STEP_TIMEOUT_SECONDS):
            entry = self._listed(key) or await self._list(key)
            if entry is not None and entry.on_frame:
                return True
            # Nobody looks into an offline frame before an upload, so the last reading may be old.
            before = await self._read() if offline else self.sync.map.storage
            await self._wake(delivery, offline=offline)
        await _pause(FETCH_SECONDS)
        async with asyncio.timeout(CONFIRM_STEP_TIMEOUT_SECONDS):
            return await self._fetched(delivery, entry, key, before, offline=offline)

    async def _wake(self, delivery: Delivery, *, offline: bool) -> None:
        """Wake the frame, counting the wake first: a lost reply may have woken it."""
        assert self._app is not None
        async with self.sync.frame_lock:
            kind = "offline_" if offline else ""
            wakes = self._ctx[delivery.id].get(f"{kind}wakes", 0) + 1
            noted = {f"{kind}wakes": wakes, f"{kind}woken_at": dt_util.utcnow().isoformat()}
            await self._note(delivery, **noted)
            await self._app.wake_frame(self.frame.device_id)

    async def _fetched(
        self,
        delivery: Delivery,
        entry: AlbumEntry | None,
        key: str,
        before: FrameStorage | None,
        *,
        offline: bool,
    ) -> bool:
        """Return True when the woken frame holds the entry, by its storage or by its album."""
        storage = await self._read() if entry is not None else None
        if entry is not None and storage is not None:
            if entry.image_index not in (storage.stored or ()):
                if not offline and await self._takes_nothing(delivery, storage, before):
                    # For the next upload. It may also only sleep, so this one still waits.
                    await self.sync.map.note_full(storage)
                # A silent frame may still owe a release that frees a slot: it only has to wake.
                reachable = not offline and not self.sync.map.quiet
                full = storage.taken >= STORAGE_SLOTS and reachable
                await self._note(delivery, unproven=MEMORY_FULL if full else WAITING)
                return False
            # Without a reading from before the wake the index may be an older picture's.
            known = before is not None or not offline
            if known and self._only_ours(storage, entry, before):
                self._coordinator.note_on_frame(entry.album_id)
                return True
        listed = await self._list(key)
        await self._note(delivery, unproven=WAITING)
        return listed is not None and listed.on_frame

    async def _takes_nothing(
        self, delivery: Delivery, storage: FrameStorage, before: FrameStorage | None
    ) -> bool:
        """Return True when wake after wake left the frame's memory as it was.

        Only a wake with a reading after it counts, and none of an offline frame: it may not have
        heard it. A frame that owes a release or did not use a
        slot freed for this picture only sleeps. With a single picture there is nothing to
        release: that one is on display.
        """
        same = before is not None and before.stored == storage.stored
        unmoved = self._ctx[delivery.id].get("unmoved", 0) + 1 if same else 0
        await self._note(delivery, unmoved=unmoved)
        known, freed_at = self.sync.map, self.sync.map.freed_at
        return (
            unmoved >= FULL_AFTER_WAKES
            and storage.taken > 1
            and known.slots is None
            and not known.unanswered
            and (freed_at is None or freed_at < delivery.created_at)
        )

    def _listed(self, key: str) -> AlbumEntry | None:
        """Return the entry of the reported picture in the album as last listed."""
        album = self._coordinator.album or ()
        return next((e for e in album if object_key(e.main_url) == key), None)

    async def _list(self, key: str) -> AlbumEntry | None:
        """List the album and return the entry; None when the album does not tell."""
        try:
            self._coordinator.set_album(await self._list_album())
        except ApiError as err:
            _LOGGER.debug("Album of %s not listed: %s", log_id(self.frame.device_id), err)
            return None
        return self._listed(key)

    async def _read(self) -> FrameStorage | None:
        """Read the frame's storage; None when it cannot be read or few calls are left.

        The album says the same a little later, so nothing depends on this reading.
        """
        assert self._app is not None
        if not self._app.calls_to_spare:
            return None
        try:
            return await FrameRemoval(self._app, self.sync, self.frame).storage()
        except ApiError as err:
            _LOGGER.debug("Storage of %s not read: %s", log_id(self.frame.device_id), err)
            return None

    def _only_ours(
        self, storage: FrameStorage, entry: AlbumEntry, before: FrameStorage | None
    ) -> bool:
        """Return True when the stored index of the entry can stand for no other picture.

        The frame gives numbers out again, so one that may also be an older picture proves
        nothing, and neither does one the frame already held when it was last read ``before``.
        """
        index, sync_map = entry.image_index, self.sync.map
        return (
            index not in storage.twice
            and index not in sync_map.unknown
            and index not in ((before and before.stored) or ())
            and set(sync_map.holders(index)) <= {entry.album_id}
        )

    def _wake_due(self, delivery: Delivery, *, offline: bool) -> bool:
        """Return True when it is time for a wake: the first one is due at once.

        No picture arrives without it, so only the repeats need calls to spare and a frame that is
        not known to be silent. A wake of an offline frame is a mere try, so it always needs them.
        """
        assert self._app is not None
        ctx = self._ctx[delivery.id]
        if offline:
            tries = ctx.get("offline_wakes", 0)
            if tries >= OFFLINE_WAKES or not self._app.calls_to_spare:
                return False
            return not tries or _since(ctx["offline_woken_at"]) >= OFFLINE_WAKE_AGAIN_AFTER
        wakes = ctx.get("wakes", 0)
        if not wakes:
            return True
        if wakes > len(WAKE_AGAIN_AFTER) or not self._app.calls_to_spare or self.sync.map.quiet:
            return False
        return _since(ctx["woken_at"]) >= WAKE_AGAIN_AFTER[wakes - 1]

    async def _note(self, delivery: Delivery, **ctx: Any) -> None:
        """Keep facts with the stored delivery, so a restart goes on where this stopped.

        Not a change of the delivery: the panel counts its wait from ``updated_at``.
        """
        if any(self._ctx[delivery.id].get(name) != value for name, value in ctx.items()):
            self._ctx[delivery.id].update(ctx)
            await self._save()

    def _arrived_late(self, delivery: Delivery) -> bool:
        """Return True when the album, as last listed, has the picture of an ended delivery."""
        status = self._coordinator.data
        key = self._ctx.get(delivery.id, {}).get("selected_key")
        if not key or status is None or status.reported is None:
            return False
        return status.reported.object_key == key and any(
            e.on_frame and object_key(e.main_url) == key for e in self._coordinator.album or ()
        )

    def _counts_as_reached(self, delivery: Delivery) -> bool:
        """Return True when an ended delivery decides what the frame shows from now on.

        A picture the cloud selected replaces the last one at the frame's next wake, so a
        temporary show must restore that one also when nobody saw the change.
        """
        return delivery.phase is DeliveryPhase.SHOWN or (
            delivery.phase is DeliveryPhase.UNCONFIRMED and self._cloud_selected(delivery)
        )
