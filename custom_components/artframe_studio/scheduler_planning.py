"""Forecast counting of the rotation scheduler: changes per day under rules, sleep and dwell."""

from __future__ import annotations

from dataclasses import replace
from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Any

from homeassistant.util import dt as dt_util

from .local_zone import local_zone
from .models_schedule import Rotation
from .scheduler_windows import LOOKAHEAD, DeliveryQueueLike, window_source
from .time_rules_zone import merged_next, next_start

if TYPE_CHECKING:
    from .sleep import SleepManager


# The average of a forecast covers this many days: a rule every second week needs more than one.
PLAN_DAYS = 28


class PlanningMixin:
    """Counting methods of RotationScheduler; they read the scheduler's rotations and sleep."""

    _rotations: dict[str, Rotation]
    _queues: dict[str, DeliveryQueueLike]
    _limiter: Any
    _share: int
    _sleep: SleepManager
    _rot_version: int
    _plan_cache: dict[tuple[Any, ...], int]
    _dead_cache: dict[tuple[str, str, int, int], bool]
    _allowed_cache: dict[tuple[Any, ...], list[int]]

    if TYPE_CHECKING:

        def _dwell(self, rotation: Rotation, device_id: str) -> timedelta: ...

        def _targets(self, rotation: Rotation, own: frozenset[str] | None = None) -> list[str]: ...

        def _own_frames(self, rotations: dict[str, Rotation] | None = None) -> frozenset[str]: ...

        async def _refresh_members(self) -> None: ...

    def _projection(self, rotations: dict[str, Rotation]) -> dict[str, int]:
        """Estimate a day with these rotations: idle polls of every frame plus each rotation.

        The limit is the share minus the reserve kept for manual commands.
        """
        base = self._limiter.base_load(len(self._queues))
        # A wall rotation skips the frames that have an own setting, in this very candidate.
        own = self._own_frames(rotations)
        today, zone = dt_util.now().date(), local_zone()
        steps = sum(
            self._limiter.rotation_load([r], len(self._targets(r, own)), today, zone)
            for r in rotations.values()
        )
        return {
            "projected": base + steps,
            "base_load": base,
            "limit": self._share - self._limiter.reserve,
        }

    def _with(self, rotation: Rotation) -> dict[str, Rotation]:
        """Return the rotations with this one added or changed.

        An own setting decides alone: it replaces every other rotation of its frame.
        """
        kept = {
            r.id: r
            for r in self._rotations.values()
            if r.id == rotation.id
            or not rotation.replaces_place
            or r.target_type != "frame"
            or r.target_id != rotation.target_id
        }
        return {**kept, rotation.id: rotation}

    async def preview(self, rotation: Rotation) -> dict[str, int]:
        """Return the day estimate with ``rotation`` added or replaced, without storing it."""
        await self._refresh_members()
        return self._projection(self._with(rotation))

    def changes_per_day(
        self, rotation: Rotation, device_id: str, interval_minutes: int | None = None
    ) -> float:
        """Estimate the changes a day a rotation would make on a frame at an interval.

        Over the next 28 local days: the minutes the rules allow and no sleep plan covers form
        runs, and each run changes once at its start and then once per dwell (the battery
        dwell included). The runs do not depend on the interval and are cached, so every preset
        costs one scan.
        """
        draft = replace(rotation, interval_minutes=interval_minutes or rotation.interval_minutes)
        dwell = max(1, int(self._dwell(draft, device_id).total_seconds() // 60))
        today = dt_util.now().date()
        zone = local_zone()
        key = (
            tuple(r.key() for r in rotation.rules),
            rotation.outside,
            zone.key,
            device_id,
            self._sleep.version,
            today,
        )
        runs = self._allowed_cache.get(key)
        if runs is None:
            runs = self._allowed_runs(rotation, device_id)
            if len(self._allowed_cache) > 64:
                self._allowed_cache.clear()
            self._allowed_cache[key] = runs
        return sum(1 + (length - 1) // dwell for length in runs) / PLAN_DAYS

    def _allowed_runs(self, rotation: Rotation, device_id: str) -> list[int]:
        """Return the lengths in minutes of the uninterrupted allowed spans of the next 28 days."""
        at = dt_util.as_utc(dt_util.start_of_local_day())
        end = at + timedelta(days=PLAN_DAYS)
        zone = local_zone()
        runs: list[int] = []
        length = 0
        while at < end:
            local = dt_util.as_local(at)
            if window_source(rotation, local) is None:
                # Closed until the next rule starts: end the run and jump there.
                if length:
                    runs.append(length)
                    length = 0
                nxt = next_start(rotation.rules, local, zone)
                at = end if nxt is None else max(nxt, at + timedelta(minutes=1))
                continue
            if self._sleep.asleep(device_id, local, plans_only=True):
                if length:
                    runs.append(length)
                length = 0
            else:
                length += 1
            at += timedelta(minutes=1)
        if length:
            runs.append(length)
        return runs

    def planned_per_day(self, device_id: str) -> float:
        """Return the image changes per day the active rotations really run for a frame.

        It is the rate after the low battery rule and the battery dwell, not the interval
        as set, rules and sleep included: a frame that sleeps every night is forecast at the
        rate it runs. The 28 day average of planned_changes, so the frame card, the sensor and
        the sleep section read one number.
        """
        return self.planned_changes(device_id, dt_util.now(), PLAN_DAYS) / PLAN_DAYS

    def planned_changes(
        self, device_id: str, start: datetime, days: int = 7, *, ignore_sleep: bool = False
    ) -> int:
        """Count the changes the enabled rotations of a frame run in the next `days` days.

        The same minute scan as _next_run, with the dwell, the wake rule (one change per
        frame at wake) and sleep. Rotations a plan kills (never_runs) are left out, so the
        difference with `ignore_sleep` is a real saving. Pauses and conditions are ignored:
        this is the steady rate, not a prediction of one night.
        """
        rotations = sorted(
            (
                r
                for r in self._rotations.values()
                if r.runs and device_id in self._targets(r) and not self.never_runs(r, device_id)
            ),
            key=lambda r: r.id,
        )
        at = dt_util.as_utc(start).replace(second=0, microsecond=0)
        dwells = {r.id: self._dwell(r, device_id) for r in rotations}
        key = (
            device_id,
            days,
            ignore_sleep,
            at.replace(minute=0),
            self._sleep.version,
            self._rot_version,
            tuple(sorted(dwells.items())),
        )
        if key in self._plan_cache:
            return self._plan_cache[key]
        end = at + timedelta(days=days)
        due = dict.fromkeys(dwells, at)
        count = 0
        step = timedelta(minutes=1)
        while at < end and rotations:
            local = dt_util.as_local(at)
            ready = [r for r in rotations if due[r.id] <= at and window_source(r, local)]
            if not ready:
                # Nothing can send yet: jump to the first dwell that ends with a rule open.
                at = self._first_ready(rotations, due, at) or end
                continue
            if not ignore_sleep and self._sleep.asleep(device_id, local):
                at += step
                continue
            wake = not ignore_sleep and self._sleep.asleep(device_id, dt_util.as_local(at - step))
            for index, rotation in enumerate(ready):
                if not (wake and index):
                    count += 1
                # At the wake minute the other rotations restart their dwell without sending.
                due[rotation.id] = at + dwells[rotation.id]
            at += step
        if len(self._plan_cache) > 256:
            self._plan_cache.clear()
        self._plan_cache[key] = count
        return count

    @staticmethod
    def _first_ready(
        rotations: list[Rotation], due: dict[str, datetime], at: datetime
    ) -> datetime | None:
        """Return the first instant after `at` a rotation is due and its rules are open, if any."""
        zone = local_zone()
        first: datetime | None = None
        for rotation in rotations:
            due_at = max(due[rotation.id], at + timedelta(minutes=1))
            open_at: datetime | None = due_at
            if window_source(rotation, dt_util.as_local(due_at)) is None:
                open_at = next_start(rotation.rules, due_at, zone)
            if open_at is not None and (first is None or open_at < first):
                first = open_at
        return first

    def never_runs(self, rotation: Rotation, device_id: str) -> bool:
        """Return True when the sleep plans cover every allowed minute that is left to look at.

        That is the next 8 spans of the rotation's rules, or 8 days for a rotation without
        rules or one that keeps running outside them. Plans only: a hold ends, a plan repeats.
        A rotation whose rules have all ended is not "never": it ended.
        """
        key = (rotation.id, device_id, self._sleep.version, self._rot_version)
        if key in self._dead_cache:
            return self._dead_cache[key]
        now = dt_util.as_utc(dt_util.now()).replace(second=0, microsecond=0)
        zone = local_zone()
        if rotation.rules and rotation.outside == "hold":
            # Ended rules have no span left: not "never".
            found = merged_next(rotation.rules, now, 8, zone)
            dead = bool(found) and all(
                self._covered(device_id, max(s.start, now), s.end) for s in found
            )
        else:
            dead = self._covered(device_id, now, now + LOOKAHEAD)
        if len(self._dead_cache) > 256:
            self._dead_cache.clear()
        self._dead_cache[key] = dead
        return dead

    def _covered(self, device_id: str, start: datetime, end: datetime) -> bool:
        """Return True when a sleep plan covers every minute of [start, end)."""
        # shortcut: minute scan that stops at the first minute the frame is awake, upgrade
        # if profiling shows the dead case (a scan of the whole range) matters.
        at = start
        while at < end:
            if not self._sleep.asleep(device_id, dt_util.as_local(at), plans_only=True):
                return False
            at += timedelta(minutes=1)
        return True
