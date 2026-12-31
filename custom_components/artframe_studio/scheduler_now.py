"""The change on request of a slideshow: one change at once on every frame it drives."""

from __future__ import annotations

import asyncio
from dataclasses import replace
from datetime import datetime
import logging
from typing import TYPE_CHECKING, Any

from homeassistant.exceptions import HomeAssistantError
from homeassistant.util import dt as dt_util

from .const import PRIORITY_MANUAL
from .models import log_id
from .models_schedule import Rotation
from .scheduler_windows import SOURCE, DeliveryQueueLike, _refuse, window_source

if TYPE_CHECKING:
    from .sleep import SleepManager

_LOGGER = logging.getLogger(__name__)


class NowMixin:
    """The change on request of RotationScheduler; it reads and writes its run state.

    It ignores what holds a tick back (times, conditions, interval, pause, sleep) and is not
    kept in `_pending`, so no later tick takes it back.
    """

    _queues: dict[str, DeliveryQueueLike]
    _rotations: dict[str, Rotation]
    _sleep: SleepManager
    _tick_lock: asyncio.Lock
    _last_run: dict[str, datetime]
    _paused: dict[str, datetime | None]
    _pending: dict[str, tuple[str, datetime | None]]
    _idle: set[str]

    if TYPE_CHECKING:

        async def _refresh_members(self) -> None: ...

        async def _save(self) -> None: ...

        def _changed(self) -> None: ...

        def _bank_skipped(self, rotation: Rotation, device_id: str, now: datetime) -> None: ...

        def _targets(self, rotation: Rotation) -> list[str]: ...

        def _driving(self, rotation_id: str, device_id: str) -> Rotation | None: ...

        @staticmethod
        def _newest_manual(queue: DeliveryQueueLike) -> datetime | None: ...

        async def _detect_manual(self, device_id: str, queue: DeliveryQueueLike) -> None: ...

        def _stale(self, rotation: Rotation, device_id: str, queue: DeliveryQueueLike) -> bool: ...

        async def _pick(self, rotation: Rotation, now: datetime, device_id: str) -> str | None: ...

        def _note_sent(self, device_id: str, image_id: str) -> None: ...

        def _steppable(self, device_id: str) -> bool: ...

        async def _step(self, device_id: str) -> bool: ...

    async def change_now(self, rotation_id: str) -> list[dict[str, Any]]:
        """Change the picture once on every frame the rotation drives.

        Returns one {device_id, sent, reason} per frame; the reason is None for a sent one,
        else "no_picture", "busy", "cannot_step" or "failed". Settings stay as they are.
        """
        asked = dt_util.utcnow()
        async with self._tick_lock:
            await self._refresh_members()
            rotation = self._rotations.get(rotation_id)
            if rotation is None:
                raise _refuse("rotation_not_found")
            if not rotation.runs:
                raise _refuse("slideshow_not_running")
            # One time for all frames, as in a tick: a wall changed together stays in step.
            now = dt_util.now()
            frames: list[dict[str, Any]] = []
            for device_id in self._targets(rotation):
                if (queue := self._queues.get(device_id)) is None:
                    continue
                try:
                    reason = await self._change_frame(rotation_id, device_id, queue, asked, now)
                except HomeAssistantError as err:
                    _LOGGER.warning("Could not change %s now: %s", log_id(device_id), err)
                    reason = "failed"
                except Exception:
                    # One failing frame never stops the others.
                    _LOGGER.exception("Could not change %s now", log_id(device_id))
                    reason = "failed"
                frames.append({"device_id": device_id, "sent": reason is None, "reason": reason})
            if any(frame["sent"] for frame in frames):
                self._changed()
            return frames

    async def _change_frame(
        self,
        rotation_id: str,
        device_id: str,
        queue: DeliveryQueueLike,
        asked: datetime,
        now: datetime,
    ) -> str | None:
        """Change one frame; return why not, None when it was sent."""
        # A hand send nobody has looked at yet and older than the request: seen here, it neither
        # pauses nor repeats at the next tick.
        await self._detect_manual(device_id, queue)
        sent = self._newest_manual(queue)
        if sent is not None and sent > asked:
            # Made while the request waited for a tick or an earlier frame: the newer choice wins.
            return "busy"
        # Read again per frame: an earlier one awaited, and an edit or delete counts at once.
        if (rotation := self._driving(rotation_id, device_id)) is None:
            return "failed"
        if rotation.source == "frame":
            reason = await self._step_now(device_id, queue)
        else:
            reason = await self._send_now(rotation, device_id, queue, now)
        if reason is not None:
            return reason
        key = f"{rotation_id}:{device_id}"
        # Before the pause ends and the last run moves: both shape what the sleep skipped so far.
        self._bank_skipped(rotation, device_id, now)
        # The interval starts anew.
        self._last_run[key] = now
        self._pending.pop(key, None)
        self._paused.pop(device_id, None)
        self._idle.discard(key)
        # What an automation left for the frame before this request gives way for good.
        kept_at = self._sleep.kept_at(device_id)
        if kept_at is None or kept_at <= asked:
            await self._sleep.take_kept(device_id)
        await self._save()
        return None

    async def _send_now(
        self, rotation: Rotation, device_id: str, queue: DeliveryQueueLike, now: datetime
    ) -> str | None:
        # Outside all its times the slideshow draws from its own source, the round goes on.
        active = window_source(rotation, now)
        source = rotation if active else replace(rotation, outside="source")
        image_id = await self._pick(source, now, device_id)
        if self._stale(rotation, device_id, queue):
            # A hand send made meanwhile wins; an edited or deleted slideshow sends nothing.
            return "busy" if self._driving(rotation.id, device_id) == rotation else "failed"
        if image_id is None:
            return "no_picture"
        # A person's priority ends a temporary show; the source stays the schedule's, so this
        # never counts as a hand send.
        await queue.submit(image_id, priority=PRIORITY_MANUAL, source=SOURCE)
        self._note_sent(device_id, image_id)
        return None

    async def _step_now(self, device_id: str, queue: DeliveryQueueLike) -> str | None:
        if not self._steppable(device_id):
            return "cannot_step"
        if queue.current() is not None:
            return "busy"
        # A step goes past the queue: no restore may slip in meanwhile, and a temporary show has
        # to be told that it is over (also one that has no time left to show).
        with queue.holding_restore():
            if not await self._step(device_id):
                return "failed"
            await queue.end_show()
        return None
