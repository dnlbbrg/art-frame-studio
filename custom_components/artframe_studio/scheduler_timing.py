"""Timing of the rotation scheduler: when the next change of a frame comes."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import TYPE_CHECKING

from homeassistant.util import dt as dt_util

from .local_zone import local_zone
from .models_schedule import Rotation
from .scheduler_windows import LOOKAHEAD, DeliveryQueueLike, window_source
from .time_rules_zone import next_occurrences

if TYPE_CHECKING:
    from .sleep import SleepManager


class TimingMixin:
    """Next-run methods of RotationScheduler; they read its rotations and run state."""

    _rotations: dict[str, Rotation]
    _sleep: SleepManager
    _last_run: dict[str, datetime]
    _paused: dict[str, datetime | None]
    _idle: set[str]
    _queues: dict[str, DeliveryQueueLike]

    if TYPE_CHECKING:

        def _condition_met(self, rotation: Rotation) -> bool: ...

        def _steppable(self, device_id: str) -> bool: ...

        def _dwell(self, rotation: Rotation, device_id: str) -> timedelta: ...

        def _targets(self, rotation: Rotation) -> list[str]: ...

    def next_runs(self) -> dict[str, datetime]:
        """Return the earliest next run per running rotation."""
        now = dt_util.as_local(dt_util.now())
        runs: dict[str, datetime] = {}
        for rotation in self._rotations.values():
            if not rotation.runs:
                continue
            times = [t for d in self._targets(rotation) if (t := self._next_run(rotation, d, now))]
            if times:
                runs[rotation.id] = min(times)
        return runs

    def next_run_for_frame(self, device_id: str) -> tuple[datetime, Rotation] | None:
        """Return the next image change a rotation plans for a frame, and that rotation."""
        now = dt_util.as_local(dt_util.now())
        best: tuple[datetime, Rotation] | None = None
        for rotation in self._rotations.values():
            if not rotation.runs or device_id not in self._targets(rotation):
                continue
            at = self._next_run(rotation, device_id, now)
            if at is not None and (best is None or at < best[0]):
                best = (at, rotation)
        return best

    def _allowed(self, rotation: Rotation, now: datetime) -> bool:
        return window_source(rotation, now) is not None

    def _next_run(self, rotation: Rotation, device_id: str, now: datetime) -> datetime | None:
        # Arithmetic and comparisons run in UTC: aware datetimes sharing one zone subtract and
        # compare by wall clock, which is off by an hour across a DST switch.
        # Nothing is planned while a condition holds the rotation, while the last pick
        # found no picture or while the frame cannot step; a delivery in flight is no reason.
        if (
            not self._condition_met(rotation)
            or f"{rotation.id}:{device_id}" in self._idle
            or (rotation.source == "frame" and not self._steppable(device_id))
        ):
            return None
        last = self._last_run.get(f"{rotation.id}:{device_id}")
        at = dt_util.as_utc(now)
        if last is not None:
            at = max(at, dt_util.as_utc(last) + self._dwell(rotation, device_id))
        if device_id in self._paused:
            until = self._paused[device_id]
            if until is None:
                return None
            at = max(at, dt_util.as_utc(until))
        # A temporary show holds the rotation until its picture is restored or replaced.
        if (queue := self._queues.get(device_id)) is not None and (until := queue.show_until()):
            at = max(at, dt_util.as_utc(until))
        at = at.replace(second=0, microsecond=0)
        # Asleep without an end (an open hold, nobody home, plans without a gap): nothing to
        # scan for. A hold with an end keeps the frame asleep until then.
        held = self._sleep.holds_end(device_id, at)
        if held is None or self._sleep.plans_cover_week(device_id):
            return None
        return self._first_awake(rotation, device_id, max(at, dt_util.as_utc(held)))

    def _first_awake(self, rotation: Rotation, device_id: str, start: datetime) -> datetime | None:
        """Return the first awake minute from `start` in the next 8 spans of each rule.

        Only the minutes inside a span are looked at: outside them the rotation is off anyway.
        A rotation that runs at any time (no rules, or on outside them) has one span from `start`.

        shortcut: a sleep that covers all 8 announces nothing, take more if a rarer awake one
        has to show.
        """
        zone = local_zone()
        later = [
            (s.start, s.end)
            for rule in rotation.rules
            for s in next_occurrences(rule, start, 8, zone)
        ]
        if not rotation.rules or rotation.outside == "source":
            later.append((start, start + LOOKAHEAD))
        best: datetime | None = None
        for opens, closes in sorted(later):
            at = max(opens, start)
            end = closes if best is None else min(closes, best)
            # shortcut: minute scan, a sleep that leaves a few minutes a week costs up to 0.2 s
            # per frame; jump from sleep end to sleep end if such plans turn up.
            while at < end:
                if not self._sleep.asleep(device_id, dt_util.as_local(at)):
                    best = at
                    break
                at += timedelta(minutes=1)
        return None if best is None else dt_util.as_local(best)
