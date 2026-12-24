"""Tests for the rotation scheduler."""

from __future__ import annotations

from collections.abc import Generator
from dataclasses import replace
from datetime import datetime, timedelta
import json
from pathlib import Path
import random
from typing import Any, ClassVar

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
import pytest

from custom_components.artframe_studio.api.limiter import RequestLimiter
from custom_components.artframe_studio.battery_what_if import min_dwell
from custom_components.artframe_studio.const import (
    PRIORITY_MANUAL,
    PRIORITY_SCHEDULE,
)
from custom_components.artframe_studio.models import Album, Delivery, DeliveryPhase
from custom_components.artframe_studio.models_places import Placement
from custom_components.artframe_studio.models_rules import TimeRule
from custom_components.artframe_studio.models_schedule import Rotation, SleepPlan
from custom_components.artframe_studio.scheduler import RotationScheduler
from custom_components.artframe_studio.scheduler_windows import preferred_pool

from .conditions_support import make_engine
from .rule_support import times, window
from .sleep_support import make_sleep
from .test_battery_runtime import split_history

# 2026-12-14 is a Monday.
MONDAY_NOON = "2026-12-14 12:00:00+00:00"


_created: list[RotationScheduler] = []


@pytest.fixture(autouse=True)
def _unload_schedulers() -> Generator[None]:
    yield
    for scheduler in _created:
        scheduler.unload()
    _created.clear()


class FakeQueue:
    def __init__(self, device_id: str) -> None:
        self.device_id = device_id
        self.submitted: list[tuple[str, int, str]] = []
        self._history: list[Delivery] = []

    async def submit(
        self,
        image_id: str,
        *,
        fit: str = "cover",
        priority: int,
        source: str,
        temporary_seconds: int | None = None,
    ) -> Delivery:
        self.submitted.append((image_id, priority, source))
        return self._delivery(image_id, priority, source)

    def _delivery(self, image_id: str, priority: int, source: str) -> Delivery:
        now = dt_util.utcnow()
        return Delivery(
            "d", self.device_id, image_id, "v", priority, DeliveryPhase.SHOWN, now, now, source
        )

    def add_history(self, source: str, priority: int) -> None:
        self._history.append(self._delivery("x", priority, source))

    async def cancel(self, delivery_id: str, *, error: str = "cancelled") -> bool:
        return False

    async def restore(self) -> Delivery | None:
        return None

    def current(self) -> Delivery | None:
        return None

    def show_until(self) -> None:
        return None

    def history(self) -> list[Delivery]:
        return list(self._history)


class FakeLibrary:
    def __init__(self, albums: dict[str, list[str]]) -> None:
        self._albums = albums

    async def albums(self) -> list[Album]:
        now = dt_util.utcnow()
        return [Album(k, k, None, v, now) for k, v in self._albums.items()]

    async def get(self, image_id: str) -> Any:
        return type("Img", (), {"trashed_at": None})()


class FakePlaces:
    def __init__(self, members: dict[str, list[str]] | None = None) -> None:
        self._members = members or {}

    async def list(self) -> list[Any]:
        return [
            type(
                "P",
                (),
                {"id": pid, "placements": [Placement(d, 0, 0, 0.1) for d in devs]},
            )()
            for pid, devs in self._members.items()
        ]


def _rotation(**kw: Any) -> Rotation:
    base: dict[str, Any] = {
        "id": "r1",
        "target_type": "frame",
        "target_id": "F1",
        "album_id": "A",
        "interval_minutes": 15,
        **times(),
        "order": "shuffle",
        "enabled": True,
    }
    base.update(kw)
    return Rotation(**base)


ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]


def _night(start: str = "22:00", end: str = "07:00", **kw: Any) -> SleepPlan:
    base: dict[str, Any] = {
        "id": "night",
        "name": "Nacht",
        "origin_rotation_id": None,
        "target_type": "home",
        "target_id": None,
        "windows": [{"days": ALL_DAYS, "start": start, "end": end}],
        "enabled": True,
    }
    base.update(kw)
    return SleepPlan(**base)


class QueuedQueue(FakeQueue):
    """A queue that keeps what it was given, so a test can leave deliveries queued or uploading."""

    def __init__(self, device_id: str) -> None:
        super().__init__(device_id)
        self.deliveries: list[Delivery] = []
        self.cancelled: list[tuple[str, str]] = []

    async def submit(self, image_id: str, **kw: Any) -> Delivery:
        await super().submit(image_id, **kw)
        delivery = replace(
            self._delivery(image_id, kw["priority"], kw["source"]),
            id=f"d{len(self.deliveries)}",
            phase=DeliveryPhase.QUEUED,
        )
        self.deliveries.append(delivery)
        return delivery

    def set_phase(self, index: int, phase: DeliveryPhase) -> None:
        self.deliveries[index] = replace(self.deliveries[index], phase=phase)

    async def cancel(self, delivery_id: str, *, error: str = "cancelled") -> bool:
        for index, delivery in enumerate(self.deliveries):
            if delivery.id == delivery_id and delivery.phase is DeliveryPhase.QUEUED:
                self.cancelled.append((delivery_id, error))
                self.set_phase(index, DeliveryPhase.CANCELLED)
                return True
        return False

    def history(self) -> list[Delivery]:
        return [*self.deliveries, *super().history()]


async def _make(
    hass: HomeAssistant,
    freezer: FrozenDateTimeFactory,
    *,
    albums: dict[str, list[str]] | None = None,
    devices: tuple[str, ...] = ("F1",),
    places: dict[str, list[str]] | None = None,
    battery: int | None = None,
    share: int = 5000,
    queued: bool = False,
    library: Any = None,
    started: bool = True,
    **hooks: Any,
) -> tuple[RotationScheduler, dict[str, FakeQueue]]:
    await hass.config.async_set_time_zone("UTC")
    freezer.move_to(MONDAY_NOON)
    queues = {d: (QueuedQueue if queued else FakeQueue)(d) for d in devices}
    store: Store[dict[str, Any]] = Store(hass, 1, "artframe_studio.rotations_test")
    fake_places = FakePlaces(places)
    scheduler = RotationScheduler(
        hass,
        store,
        queues,  # type: ignore[arg-type]
        library or FakeLibrary(albums or {"A": ["i1", "i2", "i3"]}),
        RequestLimiter(hass, share),
        fake_places,  # type: ignore[arg-type]
        sleep=make_sleep(hass, store, fake_places, queues),
        conditions=hooks.pop("conditions", None) or make_engine(hass),
        daily_share=share,
        battery=lambda _d: battery,
        rng=random.Random(1),
        **hooks,
    )
    await scheduler.load()
    if started:
        scheduler.start()
    _created.append(scheduler)
    return scheduler, queues


ORIENTATION_VECTORS = json.loads(
    (Path(__file__).parent / "fixtures" / "orientation_pick_vectors.json").read_text()
)["cases"]


@pytest.mark.parametrize("case", ORIENTATION_VECTORS, ids=lambda c: c["name"])
def test_preferred_pool_vectors(case: dict[str, Any]) -> None:
    images = [(str(i), w, h) for i, (w, h) in enumerate(case["images"])]
    assert preferred_pool(images, case["frame"]) == [str(i) for i in case["pool"]]


class SizedLibrary(FakeLibrary):
    """Album "A": i1 to i4 portrait, l1 and l2 landscape."""

    SIZES: ClassVar[dict[str, tuple[int, int]]] = {
        "i1": (3, 4),
        "i2": (3, 4),
        "i3": (3, 4),
        "i4": (3, 4),
        "l1": (4, 3),
        "l2": (4, 3),
    }

    def __init__(self) -> None:
        super().__init__({"A": ["i1", "l1", "i2", "i3", "l2", "i4"]})

    async def get(self, image_id: str) -> Any:
        w, h = self.SIZES[image_id]
        return type("Img", (), {"trashed_at": None, "width": w, "height": h})()


async def test_shuffle_prefers_the_frames_orientation(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    hangs = {"F1": "landscape", "F2": "portrait"}
    scheduler, queues = await _make(
        hass,
        freezer,
        devices=("F1", "F2"),
        places={"P": ["F1", "F2"]},
        library=SizedLibrary(),
        orientation=hangs.get,
    )
    await scheduler.upsert(_rotation(target_type="place", target_id="P"))
    for _ in range(8):
        await scheduler.tick()
        freezer.tick(timedelta(minutes=15))
    landscape = [s[0] for s in queues["F1"].submitted]
    portrait = [s[0] for s in queues["F2"].submitted]
    assert len(landscape) == 8
    assert len(portrait) == 8
    assert set(landscape) == {"l1", "l2"}
    assert set(portrait) == {"i1", "i2", "i3", "i4"}
    # each orientation walks its own round: no repeat before the round is through
    assert sorted(portrait[:4]) == ["i1", "i2", "i3", "i4"]


async def test_sequential_keeps_the_album_order_whatever_the_orientation(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(
        hass, freezer, library=SizedLibrary(), orientation=lambda _d: "landscape"
    )
    await scheduler.upsert(_rotation(order="sequential"))
    for _ in range(3):
        await scheduler.tick()
        freezer.tick(timedelta(minutes=15))
    assert [s[0] for s in queues["F1"].submitted] == ["i1", "l1", "i2"]


async def test_shuffle_no_repeat_until_exhausted(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(_rotation())
    for _ in range(6):
        await scheduler.tick()
        freezer.tick(timedelta(minutes=15))
    sent = [s[0] for s in queues["F1"].submitted]
    assert len(sent) == 6
    assert sorted(sent[:3]) == ["i1", "i2", "i3"]
    assert sorted(sent[3:]) == ["i1", "i2", "i3"]
    assert sent[2] != sent[3]
    assert all(s[1:] == (PRIORITY_SCHEDULE, "schedule") for s in queues["F1"].submitted)


async def test_window_selects_album(hass: HomeAssistant, freezer: FrozenDateTimeFactory) -> None:
    scheduler, queues = await _make(hass, freezer, albums={"A": ["a1"], "B": ["b1"], "C": ["c1"]})
    morning = window([0], "08:00", "11:00", "A")
    await scheduler.upsert(
        _rotation(**times(morning, window([0], "11:00", "18:00", "B")), album_id="C")
    )
    freezer.move_to("2026-12-14 09:00:00+00:00")
    await scheduler.tick()
    assert queues["F1"].submitted[-1][0] == "a1"
    freezer.move_to("2026-12-14 12:00:00+00:00")
    await scheduler.tick()
    assert queues["F1"].submitted[-1][0] == "b1"
    freezer.move_to("2026-12-14 20:00:00+00:00")
    # Outside every window nothing is sent.
    count = len(queues["F1"].submitted)
    await scheduler.tick()
    assert len(queues["F1"].submitted) == count


async def test_sleep_plan_skip(hass: HomeAssistant, freezer: FrozenDateTimeFactory) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(_rotation())
    await scheduler.sleep.upsert_plan(_night())
    freezer.move_to("2026-12-14 23:30:00+00:00")
    await scheduler.tick()
    freezer.move_to("2026-12-15 06:59:00+00:00")
    await scheduler.tick()
    assert queues["F1"].submitted == []
    assert scheduler.next_runs()["r1"] == datetime.fromisoformat("2026-12-15 07:00:00+00:00")
    freezer.move_to("2026-12-15 07:00:00+00:00")
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 1


async def test_manual_send_never_pauses_a_rotation_without_windows_for_good(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(_rotation(interval_minutes=60))
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 1
    freezer.tick(timedelta(minutes=10))
    queues["F1"].add_history("manual", PRIORITY_MANUAL)
    await scheduler.tick()
    until = scheduler.paused_until("F1")
    assert until == dt_util.now() + timedelta(minutes=60)
    freezer.tick(timedelta(minutes=59))
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 1
    freezer.tick(timedelta(minutes=2))
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 2
    assert scheduler.paused_until("F1") is None


async def test_enable_and_edit_end_a_pause(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _ = await _make(hass, freezer)
    rotation = await scheduler.upsert(_rotation(interval_minutes=60))
    await scheduler.manual_takeover("F1")
    assert scheduler.paused_until("F1") is not None
    await scheduler.upsert(replace(rotation, interval_minutes=120))
    assert scheduler.paused_until("F1") is None
    await scheduler.manual_takeover("F1")
    await scheduler.set_enabled(rotation.id, False)
    assert scheduler.paused_until("F1") is not None
    await scheduler.set_enabled(rotation.id, True)
    assert scheduler.paused_until("F1") is None


async def test_pause_and_resume(hass: HomeAssistant, freezer: FrozenDateTimeFactory) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(_rotation())
    await scheduler.pause_frame("F1", None)
    await scheduler.tick()
    assert queues["F1"].submitted == []
    await scheduler.resume_frame("F1")
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 1


async def test_budget_rejects_too_fast_rotation(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    devices = ("F1", "F2", "F3", "F4")
    scheduler, _ = await _make(hass, freezer, devices=devices, places={"P": list(devices)})
    # 4 frames: 384 idle polls. 15 min on all four (4 224) leaves no room for the reserve.
    with pytest.raises(ServiceValidationError) as refused:
        await scheduler.upsert(_rotation(id="r0", target_type="place", target_id="P"))
    assert refused.value.translation_key == "budget_exceeded"
    assert refused.value.translation_placeholders == {"projected": "4608", "limit": "4500"}
    slow = {"target_type": "place", "target_id": "P", "interval_minutes": 30}
    await scheduler.upsert(_rotation(id="r1", **slow))
    with pytest.raises(ServiceValidationError, match="budget_exceeded"):
        await scheduler.upsert(_rotation(id="r2", **slow))
    assert [r.id for r in scheduler.rotations()] == ["r1"]


async def test_low_battery_doubles_dwell(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer, battery=20)
    await scheduler.upsert(_rotation(interval_minutes=15))
    await scheduler.tick()
    freezer.tick(timedelta(minutes=16))
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 1
    freezer.tick(timedelta(minutes=15))
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 2


async def test_state_survives_reload(hass: HomeAssistant, freezer: FrozenDateTimeFactory) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(_rotation())
    await scheduler.tick()
    scheduler.unload()
    store: Store[dict[str, Any]] = Store(hass, 1, "artframe_studio.rotations_test")
    again = RotationScheduler(
        hass,
        store,
        queues,  # type: ignore[arg-type]
        FakeLibrary({"A": ["i1", "i2", "i3"]}),
        RequestLimiter(hass, 5000),
        FakePlaces(),  # type: ignore[arg-type]
        sleep=make_sleep(hass, store, FakePlaces(), queues),
    )
    await again.load()
    _created.append(again)
    await again.tick()
    assert len(queues["F1"].submitted) == 1


async def test_rule_with_a_weekday_out_of_range_is_refused(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _ = await _make(hass, freezer)
    with pytest.raises(ServiceValidationError, match="rule_invalid"):
        await scheduler.upsert(_rotation(**times(window([9], "08:00", "10:00", "A"))))


async def test_manual_send_outside_window_resumes_at_next_window(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(_rotation(**times(window([0, 1], "08:00", "18:00", "A"))))
    freezer.move_to("2026-12-14 20:00:00+00:00")
    queues["F1"].add_history("manual", PRIORITY_MANUAL)
    await scheduler.tick()
    assert queues["F1"].submitted == []
    freezer.move_to("2026-12-15 08:00:00+00:00")
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 1


@pytest.mark.parametrize(
    ("rule", "key"),
    [
        ({"weekdays": []}, "rule_no_days"),
        ({"start": "10:00", "end": "10:00"}, "rule_empty"),
        ({"start": "22:00", "end": "06:00", "end_day": 0}, "rule_ends_before_start"),
        ({"end_date": "2026-01-01"}, "rule_dates"),
        ({"repeat": "daily", "every": 400}, "rule_invalid"),
        ({"album_id": "A"}, "rule_album_source"),
    ],
)
async def test_a_rule_that_cannot_happen_is_refused(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, rule: dict[str, Any], key: str
) -> None:
    scheduler, _ = await _make(hass, freezer)
    bad = TimeRule(id="r", start_date="2026-12-14", **{"weekdays": [0], **rule})
    source = "frame" if "album_id" in rule else "albums"  # the frame's own pictures have no albums
    with pytest.raises(ServiceValidationError, match=key):
        await scheduler.upsert(_rotation(source=source, rules=[bad]))


# ------------------------------------------------------------------ battery dwell


async def test_dwell_uses_configured_rate_not_throttled(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    est = split_history(24)
    rotation = _rotation(interval_minutes=15)
    scheduler, _ = await _make(hass, freezer, battery=est.level, runtime=lambda _d: est)
    # 15 minutes is 96 changes a day as set; the low battery rule would throttle that to 48.
    assert scheduler.dwell_of(rotation, "F1") == min_dwell(est, est.level, 96)
    assert scheduler.dwell_of(rotation, "F1") == timedelta(hours=3)
    # Every 2 hours is 12 a day as set: still too often for two weeks, so the dwell lifts it.
    assert scheduler.dwell_of(_rotation(interval_minutes=120), "F1") == timedelta(hours=3)


async def test_dwell_never_shorter_than_low_battery_rule(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    est = split_history(24)
    for battery, rule in ((50, 15), (20, 30)):
        scheduler, _ = await _make(hass, freezer, battery=battery, runtime=lambda _d: est)
        # A rotation that is already slower than any dwell keeps its own interval.
        assert scheduler.dwell_of(_rotation(interval_minutes=1440), "F1") == timedelta(days=1)
        assert scheduler.dwell_of(_rotation(interval_minutes=1), "F1") >= timedelta(minutes=rule)
    scheduler, _ = await _make(hass, freezer, battery=20)  # no forecast: today's rule only
    assert scheduler.dwell_of(_rotation(interval_minutes=15), "F1") == timedelta(minutes=30)


async def test_planned_per_day_sums_active_rotations(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _ = await _make(hass, freezer, devices=("F1", "F2"))
    await scheduler.upsert(_rotation(id="r1", interval_minutes=15))
    await scheduler.upsert(_rotation(id="r2", interval_minutes=60, album_id="A"))
    await scheduler.upsert(_rotation(id="r3", interval_minutes=15, enabled=False))
    await scheduler.upsert(_rotation(id="r4", target_id="F2", interval_minutes=1440))
    assert scheduler.planned_per_day("F1") == 96 + 24
    assert scheduler.planned_per_day("F2") == 1
    assert scheduler.planned_per_day("F3") == 0


async def test_planned_per_day_follows_the_low_battery_rule(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _ = await _make(hass, freezer, battery=19)
    await scheduler.upsert(_rotation(interval_minutes=15))
    assert scheduler.planned_per_day("F1") == 48
