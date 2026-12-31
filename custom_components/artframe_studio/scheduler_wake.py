"""Sleep and wake bookkeeping of the rotation scheduler: what a frame skipped while it slept."""

from __future__ import annotations

from datetime import datetime, timedelta
import logging
from typing import TYPE_CHECKING

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.util import dt as dt_util

from .const import EVENT_SLEEP_ENDED, EVENT_SLEEP_STARTED, PRIORITY_AUTOMATION
from .delivery_restore import SOURCE_RESTORE, SOURCE_SCHEDULE, SOURCE_TURN
from .models import Delivery, DeliveryPhase, log_id
from .models_schedule import Rotation
from .scheduler_windows import NOT_ON_FRAME, DeliveryQueueLike, window_source

if TYPE_CHECKING:
    from .sleep import SleepManager

_LOGGER = logging.getLogger(__name__)


class WakeMixin:
    """Sleep tracking methods of RotationScheduler; they read and write its run state."""

    _hass: HomeAssistant
    _queues: dict[str, DeliveryQueueLike]
    _sleep: SleepManager
    _last_run: dict[str, datetime]
    _paused: dict[str, datetime | None]
    _slept: dict[str, datetime]
    _started: datetime
    _wake: dict[str, tuple[datetime, dict[str, tuple[int, int]]]]
    _woke: dict[str, datetime]
    _wake_sent: dict[str, set[str]]
    _missed: dict[str, tuple[int, int]]
    _pending: dict[str, tuple[str, datetime | None]]

    if TYPE_CHECKING:

        async def _save(self) -> None: ...

        def _condition_met(self, rotation: Rotation) -> bool: ...

        def _dwell(self, rotation: Rotation, device_id: str) -> timedelta: ...

        def _targets(self, rotation: Rotation) -> list[str]: ...

        def never_runs(self, rotation: Rotation, device_id: str) -> bool:
            """Return True when the sleep plans cover every allowed minute of the next 8 days."""

    async def _track_sleep(self, now: datetime, rotations: list[Rotation]) -> None:
        """Notice frames that fell asleep or woke at this tick."""
        changed = False
        for device_id in self._queues:
            asleep = self._sleep.asleep(device_id, now)
            self._sleep.track_alone(device_id, now)
            since = self._slept.get(device_id)
            if asleep and since is None:
                self._slept[device_id] = now
                changed = True
                await self._cancel_queued(device_id, now)
                reason = self._sleep.reason(device_id, now)
                self._hass.bus.async_fire(
                    EVENT_SLEEP_STARTED,
                    {
                        "device_id": device_id,
                        "reasons": list(reason.kinds) if reason else [],
                        "until": reason.until.isoformat() if reason and reason.until else None,
                    },
                )
            elif not asleep and since is not None:
                del self._slept[device_id]
                changed = True
                end = self._sleep_end(device_id, since, now)
                grid = {
                    r.id: self._skipped_slots(r, device_id, since, end)
                    for r in rotations
                    if device_id in self._targets(r) and not self.never_runs(r, device_id)
                }
                self._missed = {
                    k: v for k, v in self._missed.items() if not k.endswith(f":{device_id}")
                }
                self._sleep.forget_alone(device_id)
                self._wake[device_id] = (since, grid)
                self._woke[device_id] = now.replace(second=0, microsecond=0)
                self._wake_sent[device_id] = set()
            if not asleep:
                await self._send_kept(device_id)
        if changed:
            await self._save()
            self._sleep.changed()

    def _sleep_end(self, device_id: str, since: datetime, now: datetime) -> datetime:
        """Return up to when a sleep that began at `since` counts skipped changes.

        A sleep restored after a restart: the awake hours Home Assistant spent down are no
        skipped changes, the count ends at the planned wake.
        """
        if since < self._started:
            planned = self._sleep.next_wake(device_id, dt_util.as_local(since))
            if planned is not None and planned < now:
                return planned
        return now

    def _bank_skipped(self, rotation: Rotation, device_id: str, now: datetime) -> None:
        """Keep what a sleeping frame skipped before a change on request moves the grid.

        A slot in the minute of the request is served by it, so the count ends one before.
        """
        since = self._slept.get(device_id)
        if since is None or self.never_runs(rotation, device_id):
            return
        end = self._sleep_end(device_id, since, now - timedelta(minutes=1))
        key = f"{rotation.id}:{device_id}"
        self._missed[key] = self._skipped_slots(rotation, device_id, since, end)

    def _skipped_slots(
        self, rotation: Rotation, device_id: str, start: datetime, end: datetime
    ) -> tuple[int, int]:
        """Return the grid slots of a sleep, with those kept from before a change on request."""
        count, alone = self._grid_slots(rotation, device_id, start, end)
        before = self._missed.get(f"{rotation.id}:{device_id}", (0, 0))
        return count + before[0], alone + before[1]

    async def _cancel_queued(self, device_id: str, now: datetime) -> None:
        """Undo the scheduled changes that still wait in the queue when the frame falls asleep.

        An upload already running finishes. The cancelled change gives its dwell back and
        counts as skipped, also as skipped by nobody home when that alone puts the frame to sleep.
        """
        queue = self._queues[device_id]
        queued = {d.id for d in queue.history() if d.phase is DeliveryPhase.QUEUED}
        for key, (delivery_id, previous) in list(self._pending.items()):
            if not key.endswith(f":{device_id}") or delivery_id not in queued:
                continue
            if await queue.cancel(delivery_id, error="asleep"):
                del self._pending[key]
                if previous is None:
                    self._last_run.pop(key, None)
                else:
                    self._last_run[key] = previous
                self._sleep.record_skipped(device_id, now.date(), 1)
                if self._sleep.alone(device_id, now):
                    self._sleep.record_skipped_nobody_home(device_id, now.date(), 1)
                await self._save()

    async def _send_kept(self, device_id: str) -> None:
        """Send the picture an automation sent while nobody was home, now that the frame is awake.

        It is the frame's one change at wake: a rotation due at the same minute only restarts its
        dwell. Like any hand send it pauses the rotation for one dwell. A picture sent to the
        frame for good since it was kept, by a person or an automation, replaces it. A temporary
        show is never cut short: the kept picture becomes what follows it. While a hand send
        newer than it is still on its way, it waits: only one that reaches the frame replaces it.
        """
        queue = self._queues[device_id]
        if not self._sleep.keeps_picture(device_id) or queue.show_starting():
            return
        sends = self._hand_sends(queue)
        at = self._sleep.kept_at(device_id)
        if any(not d.phase.is_final and (at is None or d.created_at >= at) for d in sends):
            return
        chosen = max((d.created_at for d in sends if d.phase not in NOT_ON_FRAME), default=None)
        if (kept := await self._sleep.take_kept(device_id, chosen)) is None:
            return
        image_id, fit = kept
        seen = {d.id for d in sends}
        if any(d.id not in seen for d in self._hand_sends(queue)):
            return  # sent while the take was stored: the later one wins
        try:
            if await queue.restore_to(image_id, fit):
                self._sleep.changed()  # the panel names the picture that follows the show
                return
            await queue.submit(image_id, fit=fit, priority=PRIORITY_AUTOMATION, source="service")
        except HomeAssistantError as err:
            _LOGGER.warning(
                "The picture kept for %s while nobody was home could not be sent: %s",
                log_id(device_id),
                err,
            )
            return
        if (sent := self._wake_sent.get(device_id)) is not None:
            sent.add("kept")

    @staticmethod
    def _hand_sends(queue: DeliveryQueueLike) -> list[Delivery]:
        """Return the pictures sent for good to this queue by a person or an automation.

        A temporary show, its restore, a rotation's change and a picture sent again after a turn
        choose nothing.

        shortcut: reads the delivery history, which keeps the last sends only; keep the time in
        the queue's store if that many rotation changes can follow a send before a wake.
        """
        return [
            d
            for d in [queue.current(), *queue.history()]
            if d
            and not d.temporary_seconds
            and d.source not in (SOURCE_SCHEDULE, SOURCE_RESTORE, SOURCE_TURN)
        ]

    def _grid_slots(
        self, rotation: Rotation, device_id: str, start: datetime, end: datetime
    ) -> tuple[int, int]:
        """Count the slots of the uninterrupted grid `last + k * dwell` in [start, end].

        Only slots inside the rotation's rules count, and none while the frame is paused or a
        condition does not hold. Returns all of them and those inside the stretches in which
        nobody home alone held the frame.
        """
        if device_id in self._paused or not self._condition_met(rotation):
            return 0, 0
        dwell = self._dwell(rotation, device_id)
        last = self._last_run.get(f"{rotation.id}:{device_id}")
        anchor = dt_util.as_utc(last if last is not None else start).replace(
            second=0, microsecond=0
        )
        first = dt_util.as_utc(start).replace(second=0, microsecond=0)
        stop = dt_util.as_utc(end).replace(second=0, microsecond=0)
        # The grid begins one dwell after the last run, or at the start without one.
        k = max(1 if last is not None else 0, -((anchor - first) // dwell))
        count = alone = 0
        slot = anchor + dwell * k
        while slot <= stop:
            if window_source(rotation, dt_util.as_local(slot)) is not None:
                count += 1
                alone += self._sleep.held_alone(device_id, slot)
            slot += dwell
        return count, alone

    def _finish_wakes(self, now: datetime) -> None:
        """Count what each frame that woke at this tick skipped, and tell the world."""
        for device_id, (since, grid) in list(self._wake.items()):
            sent = self._wake_sent.pop(device_id, set())
            skipped, alone = (
                sum(max(0, n[part] - (rotation_id in sent)) for rotation_id, n in grid.items())
                for part in (0, 1)
            )
            self._sleep.record_skipped(device_id, now.date(), skipped)
            self._sleep.record_skipped_nobody_home(device_id, now.date(), alone)
            self._hass.bus.async_fire(
                EVENT_SLEEP_ENDED,
                {
                    "device_id": device_id,
                    "slept_from": dt_util.as_utc(since).isoformat(),
                    "skipped": skipped,
                    "wake_change": bool(sent),
                },
            )
            del self._wake[device_id]
