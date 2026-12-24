"""What the rotation scheduler does for one rotation on one frame: due, pick, send or step."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta
import logging
from typing import TYPE_CHECKING

from homeassistant.exceptions import HomeAssistantError
from homeassistant.util import dt as dt_util

from .api.errors import ApiError
from .const import PRIORITY_SCHEDULE
from .models import log_id
from .models_schedule import Rotation
from .scheduler_windows import SOURCE, DeliveryQueueLike, window_source

if TYPE_CHECKING:
    from .sleep import SleepManager

_LOGGER = logging.getLogger(__name__)


class RunMixin:
    """Run methods of RotationScheduler; they read and write its run state."""

    _queues: dict[str, DeliveryQueueLike]
    _sleep: SleepManager
    _last_run: dict[str, datetime]
    _paused: dict[str, datetime | None]
    _seen_manual: dict[str, datetime]
    _started: datetime
    _idle: set[str]
    _wake: dict[str, tuple[datetime, dict[str, tuple[int, int]]]]
    _woke: dict[str, datetime]
    _wake_sent: dict[str, set[str]]
    _pending: dict[str, tuple[str, datetime | None]]
    _step_frame: Callable[[str], Awaitable[None]] | None
    _album_count: Callable[[str], int | None]
    _can_step: Callable[[str], bool]

    if TYPE_CHECKING:

        async def _save(self) -> None: ...

        async def resume_frame(self, device_id: str) -> None:
            """End a pause."""

        async def _detect_manual(self, device_id: str, queue: DeliveryQueueLike) -> None: ...

        @staticmethod
        def _newest_manual(queue: DeliveryQueueLike) -> datetime | None: ...

        async def _pick(self, rotation: Rotation, now: datetime, device_id: str) -> str | None: ...

        def _dwell(self, rotation: Rotation, device_id: str) -> timedelta: ...

        def _driving(self, rotation_id: str, device_id: str) -> Rotation | None: ...

        def _note_sent(self, device_id: str, image_id: str) -> None: ...

    async def _due(
        self, rotation: Rotation, device_id: str, now: datetime, queue: DeliveryQueueLike
    ) -> bool:
        """Return True when nothing holds the rotation back on this frame now.

        Not while a temporary show runs (until its picture is restored or replaced, whatever
        the clock says), while the frame is paused, asleep (`_last_run` stays, so the dwell
        is over once awake) or inside its dwell, and for a step not while it cannot step.
        """
        if queue.show_until() is not None:
            return False
        if device_id in self._paused:
            until = self._paused[device_id]
            if until is None or dt_util.as_utc(now) < dt_util.as_utc(until):
                return False
            await self.resume_frame(device_id)
        if self._sleep.asleep(device_id, now):
            return False
        last = self._last_run.get(f"{rotation.id}:{device_id}")
        # Elapsed time in UTC: a same-zone subtraction would use wall clock across DST.
        if last is not None and dt_util.as_utc(now) - dt_util.as_utc(last) < self._dwell(
            rotation, device_id
        ):
            return False
        if rotation.source == "frame":
            return window_source(rotation, now) is not None and self._can_step_now(device_id, queue)
        return True

    def _stale(self, rotation: Rotation, device_id: str, queue: DeliveryQueueLike) -> bool:
        """Return True when something changed while this run awaited, so it must not go on.

        A tick works on what it read first and every pick, save and cloud step lets others in:
        the rotation was edited, switched off, deleted or moved off the frame, or a person sent a
        picture by hand. The next tick starts from the new state.
        """
        if self._driving(rotation.id, device_id) != rotation:
            return True
        sent = self._newest_manual(queue)
        return sent is not None and sent > self._seen_manual.get(device_id, self._started)

    async def _give_back(self, key: str, ran: datetime, previous: datetime | None) -> None:
        """Take back the run of `key` at `ran` that was not sent, so its dwell is not spent."""
        # Gone with a deleted rotation, or already a newer run: nothing of this one is left.
        if self._last_run.get(key) != ran:
            return
        if previous is None:
            del self._last_run[key]
        else:
            self._last_run[key] = previous
        await self._save()

    async def _run(self, rotation: Rotation, device_id: str, now: datetime) -> None:
        queue = self._queues.get(device_id)
        if queue is None:
            return
        # A hand send that came while an earlier frame of this tick was busy pauses this one first.
        await self._detect_manual(device_id, queue)
        if not await self._due(rotation, device_id, now, queue):
            return
        key = f"{rotation.id}:{device_id}"
        stepping = rotation.source == "frame"
        image_id = None if stepping else await self._pick(rotation, now, device_id)
        if self._stale(rotation, device_id, queue):
            return
        if image_id is None and not stepping:
            self._idle.add(key)
            return
        self._idle.discard(key)
        minute = now.replace(second=0, microsecond=0)
        previous = self._last_run.get(key)
        # One change per frame at wake: the first rotation claims it, the rest restart their dwell.
        at_wake = self._woke.get(device_id) == minute and device_id in self._wake_sent
        if at_wake and self._wake_sent[device_id]:
            self._last_run[key] = now
            await self._save()
            return
        # A failed submit or step still counts as a run so a budget problem is not retried
        # every minute.
        self._last_run[key] = now
        await self._save()
        if self._stale(rotation, device_id, queue):
            await self._give_back(key, now, previous)
            return
        if stepping:
            if await self._step(device_id) and at_wake:
                self._wake_sent[device_id].add(rotation.id)
            return
        assert image_id is not None
        if await self._submit(rotation, device_id, image_id, previous) and at_wake:
            self._wake_sent[device_id].add(rotation.id)

    async def _submit(
        self, rotation: Rotation, device_id: str, image_id: str, previous: datetime | None
    ) -> bool:
        """Queue the picture; return False (after a warning) when the queue refused it."""
        try:
            delivery = await self._queues[device_id].submit(
                image_id, priority=PRIORITY_SCHEDULE, source=SOURCE
            )
        except HomeAssistantError as err:
            _LOGGER.warning(
                "A rotation could not queue an image for %s: %s",
                log_id(device_id),
                err,
            )
            return False
        self._note_sent(device_id, image_id)
        # Kept in the store: a restart must still be able to undo the change while it waits.
        self._pending[f"{rotation.id}:{device_id}"] = (delivery.id, previous)
        await self._save()
        return True

    def _steppable(self, device_id: str) -> bool:
        """Return True when the frame can step at all: it has the command and two pictures.

        A count of None means unknown (no app account) and still steps.
        """
        if self._step_frame is None or not self._can_step(device_id):
            return False
        count = self._album_count(device_id)
        return count is None or count >= 2

    def _can_step_now(self, device_id: str, queue: DeliveryQueueLike) -> bool:
        """Return True when the frame can step to its next picture now.

        Not while a delivery is in flight (a step never races an upload, the next tick
        retries), not when the frame's pictures are known to be fewer than two, not
        without the next command.
        """
        return self._steppable(device_id) and queue.current() is None

    async def _step(self, device_id: str) -> bool:
        """Send the frame's next command; return False (after a warning) when it failed."""
        assert self._step_frame is not None
        try:
            await self._step_frame(device_id)
        except (HomeAssistantError, ApiError) as err:
            _LOGGER.warning(
                "Rotation could not step %s to its next picture: %s", log_id(device_id), err
            )
            return False
        return True
