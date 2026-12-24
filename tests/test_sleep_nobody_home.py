"""Tests for Niemand zu Hause: the fourth sleep reason, what it keeps and what it counts."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
import random
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
import pytest
from pytest_homeassistant.common import async_fire_time_changed

from custom_components.artframe_studio.api.limiter import RequestLimiter
from custom_components.artframe_studio.conditions import ConditionEngine
from custom_components.artframe_studio.const import (
    PRIORITY_AUTOMATION,
)
from custom_components.artframe_studio.models import Delivery
from custom_components.artframe_studio.scheduler import RotationScheduler
from custom_components.artframe_studio.sleep import HOME, SleepManager

from .conditions_support import make_engine
from .rule_support import times, window
from .sleep_support import make_sleep
from .test_scheduler import (
    ALL_DAYS,
    MONDAY_NOON,
    FakeLibrary,
    FakePlaces,
    FakeQueue,
    QueuedQueue,
    _created,
    _night,
    _rotation,
    _unload_schedulers,  # noqa: F401
)

TODAY = date(2026, 12, 14)  # a Monday


class FitQueue(FakeQueue):
    """A queue that also remembers the fit of each send."""

    def __init__(self, device_id: str) -> None:
        super().__init__(device_id)
        self.fits: list[str] = []

    async def submit(self, image_id: str, *, fit: str = "cover", **kw: Any) -> Delivery:
        self.fits.append(fit)
        return await super().submit(image_id, fit=fit, **kw)

    def show_until(self) -> None:
        return None

    def show_starting(self) -> bool:
        return False

    async def restore_to(self, image_id: str, fit: str) -> bool:
        return False


@dataclass
class Home:
    """A real scheduler, sleep manager and condition engine on fake queues."""

    scheduler: RotationScheduler
    queues: dict[str, Any]
    sleep: SleepManager
    engine: ConditionEngine
    hass: HomeAssistant
    freezer: FrozenDateTimeFactory

    def leave(self, person: str = "person.kim") -> None:
        self.hass.states.async_set(person, "not_home")

    def come_home(self, person: str = "person.kim") -> None:
        self.hass.states.async_set(person, "home")

    async def move(self, text: str, *, tick: bool = True) -> None:
        """Go to a time, let due timers fire and, by default, run the minute tick."""
        self.freezer.move_to(f"{text}+00:00")
        async_fire_time_changed(self.hass, dt_util.utcnow())
        await self.hass.async_block_till_done()
        if tick:
            await self.scheduler.tick()

    def skipped(self, device_id: str = "F1", today: date = TODAY) -> tuple[int, int]:
        """Return the changes sleep skipped and those nobody home alone held back."""
        return (
            self.sleep.skipped(device_id, 7, today),
            self.sleep.skipped_nobody_home(device_id, 30, today),
        )


async def _home(
    hass: HomeAssistant,
    freezer: FrozenDateTimeFactory,
    *,
    devices: tuple[str, ...] = ("F1",),
    covered: tuple[str, ...] = ("F1",),
    queue: Callable[[str], Any] = FakeQueue,
    started: bool = False,
    person_state: str = "home",
) -> Home:
    """Build the scheduler with one person; the covered frames pause while that person is away."""
    await hass.config.async_set_time_zone("UTC")
    freezer.move_to(MONDAY_NOON)
    hass.states.async_set("person.kim", person_state)
    queues = {d: queue(d) for d in devices}
    store: Store[dict[str, Any]] = Store(hass, 1, "artframe_studio.rotations_nobody_home")
    places = FakePlaces()
    engine = make_engine(hass)
    sleep = make_sleep(
        hass,
        store,
        places,
        queues,
        is_away=engine.presence_away,
        watch_presence=engine.watch_presence,
    )
    await sleep.async_load()
    scheduler = RotationScheduler(
        hass,
        store,
        queues,
        FakeLibrary({"A": ["i1", "i2", "i3"]}),
        RequestLimiter(hass, 5000),
        places,
        sleep=sleep,
        conditions=engine,
        daily_share=5000,
        battery=lambda _d: None,
        rng=random.Random(1),
    )
    await scheduler.load()
    if started:
        scheduler.start()
    _created.append(scheduler)
    await sleep.set_nobody_home(list(covered), [])
    return Home(scheduler, queues, sleep, engine, hass, freezer)


# ------------------------------------------------------------------------- the pause itself


async def test_nobody_home_pauses_covered_frames_after_15_minutes(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    home = await _home(hass, freezer, devices=("F1", "F2"))
    for frame in ("F1", "F2"):
        await home.scheduler.upsert(_rotation(id=f"r_{frame}", target_id=frame))
    await home.scheduler.tick()
    home.leave()
    await home.move("2026-12-14 12:14:59", tick=False)
    assert not home.sleep.asleep("F1", dt_util.now())
    await home.move("2026-12-14 12:15:00")
    now = dt_util.now()
    reason = home.sleep.reason("F1", now)
    assert reason is not None
    assert (reason.kinds, reason.until) == (("nobody_home",), None)
    assert home.sleep.next_wake("F1", now) is None
    assert home.sleep.reason("F2", now) is None  # not covered, still awake
    # F1 gets no change while paused, F2 keeps its schedule.
    assert (len(home.queues["F1"].submitted), len(home.queues["F2"].submitted)) == (1, 2)


async def test_nobody_home_ends_at_once_with_one_change_per_frame(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    home = await _home(hass, freezer, started=True)
    pushed: list[int] = []
    home.sleep.async_add_listener(lambda: pushed.append(1))
    for rotation_id in ("r1", "r2"):
        await home.scheduler.upsert(_rotation(id=rotation_id, interval_minutes=60))
    await hass.async_block_till_done()
    assert len(home.queues["F1"].submitted) == 2
    home.leave()
    await hass.async_block_till_done()
    await home.move("2026-12-14 12:15:00", tick=False)
    assert pushed  # the panel hears that the pause began
    assert home.sleep.asleep("F1", dt_util.now())
    pushed.clear()
    freezer.move_to("2026-12-14 13:20:00+00:00")
    home.come_home()
    await hass.async_block_till_done()
    # No minute tick ran: the return itself woke the scheduler.
    assert pushed
    assert not home.sleep.asleep("F1", dt_util.now())
    assert len(home.queues["F1"].submitted) == 3
    last = home.scheduler._last_run
    assert last["r1:F1"] == last["r2:F1"] == datetime.fromisoformat("2026-12-14T13:20:00+00:00")


@pytest.mark.parametrize("state", ["unknown", "unavailable"])
async def test_nobody_home_unknown_person_counts_as_home(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, state: str
) -> None:
    home = await _home(hass, freezer, person_state=state)
    await home.move("2026-12-14 12:30:00", tick=False)
    assert not home.sleep.asleep("F1", dt_util.now())
    assert not home.sleep.nobody_home()[2]


async def test_nobody_home_union_with_night_and_away(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    home = await _home(hass, freezer)
    await home.sleep.upsert_plan(_night())
    await home.sleep.add_hold(HOME, dt_util.utcnow() + timedelta(days=2), "away")
    await home.sleep.add_hold(HOME, None, "switch")
    home.leave()
    await home.move("2026-12-14 12:15:00", tick=False)
    night = datetime.fromisoformat("2026-12-14T23:00:00+00:00")
    reason = home.sleep.reason("F1", night)
    assert reason is not None
    assert reason.kinds == ("away", "nobody_home", "hold", "plan")
    # The frame starts again when the last reason ends: each one that ends leaves the rest.
    await home.sleep.wake(HOME)
    reason = home.sleep.reason("F1", night)
    assert reason is not None and reason.kinds == ("nobody_home", "plan")
    morning = datetime.fromisoformat("2026-12-15T07:00:00+00:00")
    reason = home.sleep.reason("F1", morning)
    assert reason is not None and (reason.kinds, reason.until) == (("nobody_home",), None)
    home.come_home()
    assert home.sleep.reason("F1", morning) is None


# ---------------------------------------------------------------------------- the counters


async def test_nobody_home_skipped_counts_only_changes_it_alone_held(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    home = await _home(hass, freezer)
    await home.scheduler.upsert(_rotation(interval_minutes=60))
    await home.sleep.upsert_plan(_night())
    await home.scheduler.tick()
    await home.move("2026-12-14 20:00:00")
    home.freezer.move_to("2026-12-14 20:30:00+00:00")
    home.leave()
    await hass.async_block_till_done()
    await home.move("2026-12-14 20:45:00")  # nobody home alone holds the frame
    await home.move("2026-12-14 22:00:00")  # the night joins: not alone any more
    await home.move("2026-12-15 07:00:00")  # the night ends: alone again
    home.freezer.move_to("2026-12-15 08:00:00+00:00")
    home.come_home()
    await hass.async_block_till_done()
    await home.scheduler.tick()
    # Slots 21:00 to 08:00 are 12, the wake change takes one. Alone held 21:00 and 07:00 (two),
    # the same wake change is taken off them.
    assert home.skipped("F1", date(2026, 12, 15)) == (11, 1)


@pytest.mark.parametrize(
    ("end", "expected"), [("20:00", (1, 1)), ("10:00", (0, 0))], ids=["inside", "outside"]
)
async def test_nobody_home_outside_every_rule_counts_nothing(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, end: str, expected: tuple[int, int]
) -> None:
    home = await _home(hass, freezer)
    rule = times(window(ALL_DAYS, "08:00", end))
    await home.scheduler.upsert(_rotation(interval_minutes=60, **rule))
    await home.scheduler.tick()
    home.leave()
    await home.move("2026-12-14 12:45:00")
    home.freezer.move_to("2026-12-14 14:45:00+00:00")
    home.come_home()
    await hass.async_block_till_done()
    await home.scheduler.tick()
    assert home.skipped() == expected


async def test_nobody_home_skipped_30d_sums_the_last_thirty_days(
    hass: HomeAssistant,
) -> None:
    sleep = make_sleep(hass, Store(hass, 1, "artframe_studio.rotations_thirty"), FakePlaces())
    for ago, count in ((0, 2), (29, 3), (30, 100), (45, 100)):
        sleep.record_skipped_nobody_home("F1", TODAY - timedelta(days=ago), count)
    assert sleep.skipped_nobody_home("F1", 30, TODAY) == 5
    assert sleep.skipped_nobody_home("F1", 1, TODAY) == 2
    assert sleep.skipped_nobody_home("F2", 30, TODAY) == 0
    # Counts older than 90 days go when a newer one is written, like the total.
    later = TODAY + timedelta(days=75)
    sleep.record_skipped_nobody_home("F1", later, 1)
    assert sleep.skipped_nobody_home("F1", 365, later) == 2 + 1


@pytest.mark.parametrize(
    ("with_plan", "alone"), [(False, 1), (True, 0)], ids=["alone", "with_plan"]
)
async def test_nobody_home_cancel_at_falling_asleep_counts_for_nobody_home_only_when_alone(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, with_plan: bool, alone: int
) -> None:
    home = await _home(hass, freezer, queue=QueuedQueue)
    await home.scheduler.upsert(_rotation(interval_minutes=60))
    await home.scheduler.tick()  # one change waits in the queue
    if with_plan:
        await home.sleep.upsert_plan(_night("12:30", "13:30"))
    home.leave()
    await home.move("2026-12-14 12:45:00")
    assert home.queues["F1"].cancelled == [("d0", "asleep")]
    assert home.skipped() == (1, alone)


async def test_kept_picture_is_sent_when_someone_returns(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    home = await _home(hass, freezer, queue=FitQueue)
    await home.scheduler.upsert(_rotation(interval_minutes=60))
    await home.scheduler.tick()
    home.leave()
    await home.move("2026-12-14 12:15:00")
    await home.sleep.keep_picture("F1", "kept", "contain")
    await home.sleep.keep_picture("F1", "newest", "contain")
    await home.move("2026-12-14 13:30:00")
    home.come_home()
    await hass.async_block_till_done()
    await home.scheduler.tick()
    queue = home.queues["F1"]
    # The newest kept picture is the frame's one change at wake: the rotation, due again, waits.
    assert queue.submitted[1:] == [("newest", PRIORITY_AUTOMATION, "service")]
    assert queue.fits[1:] == ["contain"]
    assert await home.sleep.take_kept("F1") is None
