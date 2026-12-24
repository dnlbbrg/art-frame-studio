"""Rotation scheduler: shuffles albums onto frames within rules, sleep and the budget."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import replace
from datetime import datetime, timedelta
import logging
import random
from typing import TYPE_CHECKING, Any

from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .battery_model import Estimate
from .battery_what_if import BASE_MIN_DWELL as MIN_DWELL, LOW_BATTERY, min_dwell
from .const import DEFAULT_DAILY_SHARE, DOMAIN
from .models import Orientation
from .models_schedule import Rotation
from .scheduler_conditions import ConditionsMixin
from .scheduler_fitting import FittingMixin, InsightsLike
from .scheduler_manual import ManualMixin
from .scheduler_planning import PlanningMixin
from .scheduler_run import RunMixin
from .scheduler_store import StoreMixin
from .scheduler_tick import TickMixin
from .scheduler_timing import TimingMixin
from .scheduler_wake import WakeMixin
from .scheduler_windows import (
    TICK_INTERVAL,
    AlbumSource,
    DeliveryQueueLike,
    validate,
)

if TYPE_CHECKING:
    from .conditions import ConditionEngine
    from .places import Places
    from .sleep import SleepManager

_LOGGER = logging.getLogger(__name__)


class RotationScheduler(
    StoreMixin,
    RunMixin,
    TickMixin,
    TimingMixin,
    PlanningMixin,
    WakeMixin,
    FittingMixin,
    ManualMixin,
    ConditionsMixin,
):
    """Own all rotations of the account and feed the per-frame delivery queues."""

    # PLR0917: built in one place (setup) with named collaborators.
    def __init__(  # noqa: PLR0917
        self,
        hass: HomeAssistant,
        rotations_store: Store[dict[str, Any]],
        queues: dict[str, DeliveryQueueLike],
        library: AlbumSource,
        limiter: Any,
        places: Places,
        *,
        sleep: SleepManager,
        daily_share: int = DEFAULT_DAILY_SHARE,
        battery: Callable[[str], int | None] | None = None,
        runtime: Callable[[str], Estimate | None] | None = None,
        orientation: Callable[[str], Orientation | None] | None = None,
        rng: random.Random | None = None,
        step: Callable[[str], Awaitable[None]] | None = None,
        album_count: Callable[[str], int | None] | None = None,
        can_step: Callable[[str], bool] | None = None,
        conditions: ConditionEngine | None = None,
        insights: InsightsLike | None = None,
    ) -> None:
        """Wire the scheduler; call load() to restore rotations, then start() to tick."""
        self._hass = hass
        self._store = rotations_store
        self._queues = queues
        self._library = library
        self._limiter = limiter
        self._places = places
        self._sleep = sleep
        self._conditions = conditions
        self._insights = insights
        self._reasons: dict[str, list[dict[str, Any]]] = {}
        self._picked: dict[str, dict[str, Any]] = {}
        self._share = daily_share
        self._battery = battery or (lambda _device_id: None)
        # The forecast made without a plan: the battery dwell reads it.
        self._runtime = runtime or (lambda _device_id: None)
        # How a frame hangs now: a shuffle prefers pictures that hang the same way.
        self._orientation = orientation or (lambda _device_id: None)
        # OS entropy: a shuffle must not be predictable or fall into a seeded generator's habits.
        self._rng = rng or random.SystemRandom()
        # The frame's own next command (no upload), the pictures it holds (None when unknown)
        # and whether it can step at all.
        self._step_frame = step
        self._album_count = album_count or (lambda _device_id: None)
        self._can_step = can_step or (lambda _device_id: False)
        self._rotations: dict[str, Rotation] = {}
        self._played: dict[str, list[str]] = {}
        # Frame to the picture a rotation last chose for it (the queue adds hand sends).
        self._shown: dict[str, str] = {}
        self._last_run: dict[str, datetime] = {}
        self._paused: dict[str, datetime | None] = {}
        self._seen_manual: dict[str, datetime] = {}
        # Rotation:frame keys whose last pick found no picture to send (nothing is planned).
        self._idle: set[str] = set()
        self._started = dt_util.utcnow()
        self._members: dict[str, list[str]] = {}
        # Sleep state per frame: when the sleep began, the wake minute and who claimed it.
        self._slept: dict[str, datetime] = {}
        self._wake: dict[str, tuple[datetime, dict[str, tuple[int, int]]]] = {}
        self._woke: dict[str, datetime] = {}
        self._wake_sent: dict[str, set[str]] = {}
        # Rotation:frame to (delivery id, last run before it): a queued one is undone on sleep.
        self._pending: dict[str, tuple[str, datetime | None]] = {}
        # Counting caches, valid while the rotations, places and sleep stay as they were.
        self._rot_version = 0
        self._plan_cache: dict[tuple[Any, ...], int] = {}
        self._dead_cache: dict[tuple[str, str, int, int], bool] = {}
        self._own_cache: tuple[int, frozenset[str]] | None = None
        self._allowed_cache: dict[tuple[Any, ...], list[int]] = {}
        self._unsub: CALLBACK_TYPE | None = None
        self._unsub_start: CALLBACK_TYPE | None = None
        # The minute tick in progress: a slow cloud call can outlast the next minute.
        self._tick_task: asyncio.Task[None] | None = None
        self._listeners: list[CALLBACK_TYPE] = []
        # A tick runs whole: the minute tick and a woken one (a save, a condition) never overlap.
        self._tick_lock = asyncio.Lock()
        self._tick_waiting = False
        # Every woken tick: more than one can live, a second is made once the first holds the lock.
        self._woken_tasks: set[asyncio.Task[None]] = set()
        self._unsub_albums: CALLBACK_TYPE | None = None

    @property
    def sleep(self) -> SleepManager:
        """Return the sleep manager this scheduler gates on."""
        return self._sleep

    # ------------------------------------------------------------ persistence

    def start(self) -> None:
        """Begin the minute tick once Home Assistant has started, at once when it already has.

        Every delivery queue has loaded by now. Before the start the persons and entities are not
        known: a tick would read a frame that nobody home keeps asleep as awake and end its sleep.
        """
        if self._unsub is None and self._unsub_start is None:
            self._unsub_start = async_at_started(self._hass, self._begin_ticking)

    @callback
    def _begin_ticking(self, _hass: HomeAssistant) -> None:
        self._unsub = async_track_time_interval(self._hass, self._on_tick, TICK_INTERVAL)

    def unload(self) -> None:
        """Stop ticking and cancel the tick in progress (also when ``start`` never ran)."""
        if self._unsub_start is not None:
            self._unsub_start()
            self._unsub_start = None
        if self._unsub is not None:
            self._unsub()
            self._unsub = None
        if self._tick_task is not None and not self._tick_task.done():
            self._tick_task.cancel()
        self._stop_conditions()

    async def async_unload(self) -> None:
        """Stop ticking and wait until every tick in progress has ended, so nothing runs on."""
        self.unload()
        tasks = [t for t in (self._tick_task, *self._woken_tasks) if t is not None]
        await asyncio.gather(*tasks, return_exceptions=True)

    async def _refresh_members(self) -> None:
        members = {p.id: [pl.device_id for pl in p.placements] for p in await self._places.list()}
        if members != self._members:
            self._members = members
            self._rot_version += 1
        await self._sleep.refresh_members()

    # ------------------------------------------------------------- public API

    def rotations(self) -> list[Rotation]:
        """Return all rotations."""
        return list(self._rotations.values())

    def rotation_for_frame(self, device_id: str) -> Rotation | None:
        """Return the rotation that targets exactly this frame (the entities edit it).

        The frame's own setting comes first, else the first frame rotation.
        """
        mine = [
            r
            for r in self._rotations.values()
            if r.target_type == "frame" and r.target_id == device_id
        ]
        return next((r for r in mine if r.replaces_place), mine[0] if mine else None)

    def async_add_listener(self, listener: CALLBACK_TYPE) -> CALLBACK_TYPE:
        """Call the listener after any rotation changed; return the unsubscribe."""
        self._listeners.append(listener)

        def remove() -> None:
            if listener in self._listeners:
                self._listeners.remove(listener)

        return remove

    def _changed(self) -> None:
        self._rot_version += 1
        for listener in list(self._listeners):
            listener()

    def set_share(self, share: int) -> None:
        """Use a new daily share for the budget check of later changes."""
        self._share = share

    async def upsert(self, rotation: Rotation, *, check_rules: bool = True) -> Rotation:
        """Validate, store and return a rotation; refuse it when it would exceed the budget.

        A change that does not raise the load is always accepted; `check_rules` False skips rules.
        """
        if check_rules:
            validate(rotation)
        await self._refresh_members()
        candidate = {**self._rotations, rotation.id: rotation}
        # An own setting decides alone: it replaces every other rotation of that frame in this
        # very step, so the budget check sees the final state and no second one can exist.
        replaced = [
            r.id
            for r in self._rotations.values()
            if rotation.replaces_place
            and r.id != rotation.id
            and r.target_type == "frame"
            and r.target_id == rotation.target_id
        ]
        for rotation_id in replaced:
            del candidate[rotation_id]
        load = self._projection(candidate)
        if (
            load["projected"] > load["limit"]
            and load["projected"] > self._projection(self._rotations)["projected"]
        ):
            raise ServiceValidationError(
                translation_domain=DOMAIN,
                translation_key="budget_exceeded",
                translation_placeholders={
                    "projected": str(load["projected"]),
                    "limit": str(load["limit"]),
                },
            )
        self._rotations = candidate
        self._clear_idle(rotation.id)
        # Enabling, editing or creating a rotation ends the pause a manual send put on its frames.
        # A send from before it is no takeover either: the next tick must not pause for it.
        if rotation.runs:
            for device_id in self._targets(rotation):
                self._paused.pop(device_id, None)
                if (queue := self._queues.get(device_id)) is not None and (
                    sent := self._newest_manual(queue)
                ):
                    self._seen_manual[device_id] = sent
        await self._cancel_undriven()
        for rotation_id in replaced:
            self._forget_run_state(rotation_id)
        await self._save()
        self._watch_conditions()
        self._changed()
        self._request_tick()
        return rotation

    def _clear_idle(self, rotation_id: str) -> None:
        self._idle = {k for k in self._idle if not k.startswith(f"{rotation_id}:")}

    def _forget_run_state(self, rotation_id: str) -> None:
        self._clear_idle(rotation_id)
        prefix = f"{rotation_id}:"
        self._last_run = {k: v for k, v in self._last_run.items() if not k.startswith(prefix)}
        self._played = {k: v for k, v in self._played.items() if not k.startswith(prefix)}
        self._pending = {k: v for k, v in self._pending.items() if not k.startswith(prefix)}

    async def delete(self, rotation_id: str) -> None:
        """Remove a rotation and its run state."""
        self._rotations.pop(rotation_id, None)
        await self._cancel_undriven()
        self._forget_run_state(rotation_id)
        await self._save()
        self._watch_conditions()
        self._changed()

    async def set_enabled(self, rotation_id: str, enabled: bool) -> None:
        """Switch a rotation on or off; enabling re-checks budget and rules, off never fails."""
        rotation = self._rotations.get(rotation_id)
        if rotation is None:
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="rotation_not_found"
            )
        await self.upsert(replace(rotation, enabled=enabled), check_rules=enabled)

    # ---------------------------------------------------------------- helpers

    def _own_frames(self, rotations: dict[str, Rotation] | None = None) -> frozenset[str]:
        """Return the frames that have an own setting (a frame rotation that replaces its walls).

        Enabled or not, static or not: a paused own setting still decides alone.
        """
        if rotations is not None and rotations is not self._rotations:
            return frozenset(r.target_id for r in rotations.values() if r.replaces_place)
        if self._own_cache is None or self._own_cache[0] != self._rot_version:
            own = frozenset(r.target_id for r in self._rotations.values() if r.replaces_place)
            self._own_cache = (self._rot_version, own)
        return self._own_cache[1]

    def _targets(self, rotation: Rotation, own: frozenset[str] | None = None) -> list[str]:
        skip = self._own_frames() if own is None else own
        if rotation.target_type == "frame":
            # An own setting drives its frame alone (a legacy rotation from an entity or service
            # stays inert), a frame the account does not list drives nothing and counts no load.
            if rotation.target_id in skip and not rotation.replaces_place:
                return []
            return [rotation.target_id] if rotation.target_id in self._queues else []
        return [d for d in self._members.get(rotation.target_id, []) if d not in skip]

    def _dwell(self, rotation: Rotation, device_id: str) -> timedelta:
        battery = self._battery(device_id)
        factor = 2 if battery is not None and battery < LOW_BATTERY else 1
        dwell = max(timedelta(minutes=rotation.interval_minutes), MIN_DWELL * factor)
        est = self._runtime(device_id)
        if est is None:
            return dwell
        # The configured rate, never the throttled one: the dwell would feed back into itself.
        configured = 1440 / rotation.interval_minutes
        return max(dwell, min_dwell(est, battery, configured))

    def targets_of(self, rotation: Rotation) -> list[str]:
        """Return the frames a rotation drives."""
        return self._targets(rotation)

    def dwell_of(self, rotation: Rotation, device_id: str) -> timedelta:
        """Return the least time between two image changes of a frame under a rotation."""
        return self._dwell(rotation, device_id)

    # ------------------------------------------------------------------- tick

    async def tick(self, now: datetime | None = None) -> None:
        """Submit the next image to every frame whose rotation is due."""
        async with self._tick_lock:
            now = dt_util.as_local(now or dt_util.now())
            await self._refresh_members()
            await self._sleep.async_expire(now)
            rotations = sorted((r for r in self._rotations.values() if r.runs), key=lambda r: r.id)
            # Spot manual sends first, also outside windows, so the pause starts at the send.
            # Every frame is looked at: a send to a frame nothing drives is seen (and no pause set),
            # or it would pause the rotation that is set up on that frame later.
            for device_id, queue in self._queues.items():
                await self._detect_manual(device_id, queue)
            await self._track_sleep(now, rotations)
            for snapshot in rotations:
                for device_id in self._targets(snapshot):
                    # Read again per frame: a step of an earlier frame awaits the cloud, and an
                    # edit, a switch off or a delete in that time counts at once.
                    if (rotation := self._driving(snapshot.id, device_id)) is None:
                        continue
                    if self._allowed(rotation, now) and self._condition_met(rotation):
                        await self._run(rotation, device_id, now)
                    else:
                        await self._cancel_pending(rotation, device_id)
            self._finish_wakes(now)
