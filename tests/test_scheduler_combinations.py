"""Combination matrix for the rotation scheduler.

Pure properties Q1..Q4 against brute-force oracles, DST days, matrix A (interval x battery x
target, full), matrix B (rotation fields, 3-wise, WebSocket and service paths) and a stateful
machine run through the hypothesis-with-hass bridge. Known gaps stay as strict xfails.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Coroutine, Generator
from dataclasses import replace
from datetime import datetime, timedelta
from functools import partial
from itertools import product
import os
from pathlib import Path
from typing import Any
import uuid
from zoneinfo import ZoneInfo

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
from hypothesis import HealthCheck, given, settings, strategies as st
from hypothesis.stateful import (
    RuleBasedStateMachine,
    initialize,
    invariant,
    rule,
    run_state_machine_as_test,
)
import pytest
import voluptuous as vol

from custom_components.artframe_studio.api.limiter import RequestLimiter
from custom_components.artframe_studio.const import DOMAIN, PRIORITY_MANUAL, PRIORITY_SCHEDULE
from custom_components.artframe_studio.models_places import Placement
from custom_components.artframe_studio.models_schedule import Rotation, SleepPlan
from custom_components.artframe_studio.scheduler import RotationScheduler
from custom_components.artframe_studio.scheduler_windows import _minutes, window_album
from custom_components.artframe_studio.services import async_setup_services
from custom_components.artframe_studio.sleep import sleep_window_covers
from tests.allpairs import covering, missing
from tests.panel_support import setup_panel
from tests.rule_support import times, times_payload, window, windows_of
from tests.scheduler_combinations_support import (
    MatrixLibrary,
    MatrixPlaces,
    MatrixQueue,
    inside,
    make_scheduler,
    new_store_key,
    oracle_base,
    oracle_dwell,
    oracle_fits,
    oracle_next_window_start,
    oracle_projected,
    oracle_quiet,
    oracle_sequential,
    oracle_window_album,
    rotation,
    submission_gaps,
)
from tests.sleep_support import make_sleep

# ARTFRAME_MATRIX_FULL=1 adds the full products and a longer machine run.
FULL = bool(os.environ.get("ARTFRAME_MATRIX_FULL"))
BERLIN = "Europe/Berlin"
TZ = ZoneInfo(BERLIN)
# 2026-12-14 is a Monday; 12:00 local in Berlin.
MONDAY_NOON_LOCAL = datetime(2026, 12, 14, 12, 0, tzinfo=TZ)

PURE = settings(
    max_examples=200,
    deadline=None,
    derandomize=True,
    database=None,
    suppress_health_check=[HealthCheck.function_scoped_fixture, HealthCheck.too_slow],
)

_created: list[RotationScheduler] = []


@pytest.fixture(autouse=True)
def _unload_schedulers() -> Generator[None]:
    yield
    for scheduler in _created:
        scheduler.unload()
    _created.clear()


@pytest.fixture
def berlin_default() -> Generator[None]:
    """Make Berlin the default zone for the tests that call the pure scheduler code."""
    dt_util.set_default_time_zone(TZ)
    yield
    dt_util.set_default_time_zone(dt_util.UTC)


async def _berlin(hass: HomeAssistant) -> None:
    await hass.config.async_set_time_zone(BERLIN)


async def _scheduler(
    hass: HomeAssistant,
    *,
    devices: tuple[str, ...] = ("F1",),
    places: dict[str, list[str]] | None = None,
    albums: dict[str, list[str]] | None = None,
    share: int = 5000,
    battery: dict[str, int | None] | None = None,
) -> tuple[RotationScheduler, dict[str, MatrixQueue], MatrixLibrary]:
    queues = {d: MatrixQueue(d) for d in devices}
    library = MatrixLibrary(albums or {"A": ["i1", "i2", "i3"]})
    scheduler = make_scheduler(
        hass,
        new_store_key(),
        queues,
        library,
        MatrixPlaces(places),
        share=share,
        battery=battery,
    )
    await scheduler.load()
    # Only explicit tick() calls run in these tests.
    scheduler.unload()
    _created.append(scheduler)
    return scheduler, queues, library


# ------------------------------------------------------------------ strategies

hours = st.integers(0, 23)
mins = st.integers(0, 59)


@st.composite
def hhmm(draw: st.DrawFn) -> str:
    return f"{draw(hours):02d}:{draw(mins):02d}"


@st.composite
def local_times(draw: st.DrawFn) -> datetime:
    # Two weeks of December: no DST transition, every weekday twice.
    base = datetime(2026, 12, 7, tzinfo=TZ)
    return base + timedelta(minutes=draw(st.integers(0, 14 * 24 * 60 - 1)))


@st.composite
def windows_lists(draw: st.DrawFn) -> list[dict[str, object]]:
    out: list[dict[str, object]] = []
    for _ in range(draw(st.integers(0, 4))):
        spec: dict[str, object] = window(
            sorted(draw(st.sets(st.integers(0, 6), min_size=1))), draw(hhmm()), draw(hhmm())
        )
        album = draw(st.sampled_from([None, "", "W1", "W2", "absent"]))
        if album != "absent":
            spec["album_id"] = album
        out.append(spec)
    return out


# ------------------------------------------------------------ Q1 sleep window on every day


def _every_day(start: str, end: str) -> dict[str, Any]:
    return {"days": ALL_DAYS, "start": start, "end": end}


@PURE
@given(start=hhmm(), end=hhmm(), now=local_times())
def test_q1_sleep_window_matches_brute_force(start: str, end: str, now: datetime) -> None:
    assert sleep_window_covers(_every_day(start, end), now) == oracle_quiet((start, end), now)


def test_q1_sleep_window_table() -> None:
    day = datetime(2026, 12, 14, tzinfo=TZ)
    cases = [
        (("22:00", "07:00"), "21:59", False),
        (("22:00", "07:00"), "22:00", True),
        (("22:00", "07:00"), "00:00", True),
        (("22:00", "07:00"), "06:59", True),
        (("22:00", "07:00"), "07:00", False),
        (("08:00", "08:00"), "08:00", True),
        (("08:00", "08:00"), "12:00", True),
        (("12:00", "13:00"), "12:59", True),
        (("12:00", "13:00"), "13:00", False),
    ]
    assert len(cases) == 9
    mismatches = []
    for quiet, at, expected in cases:
        now = day.replace(hour=int(at[:2]), minute=int(at[3:]))
        actual = sleep_window_covers(_every_day(*quiet), now)
        if actual != expected:
            mismatches.append((quiet, at, expected, actual))
    assert mismatches == []


# -------------------------------------------------------------- Q2 windows


@pytest.mark.usefixtures("berlin_default")
@PURE
@given(windows=windows_lists(), now=local_times())
def test_q2_window_album_matches_minute_of_week(
    windows: list[dict[str, object]], now: datetime
) -> None:
    r = rotation(album_id="A", **times(*windows))
    assert window_album(r, now) == oracle_window_album(windows, "A", now)


@pytest.mark.usefixtures("berlin_default")
def test_q2_window_table() -> None:
    """Hand rows: wrap belongs to the previous weekday, start == end never, first wins."""
    monday = datetime(2026, 12, 14, tzinfo=TZ)
    wrap_fri = window([4], "22:00", "06:00", "N")
    empty = window([0], "08:00", "08:00", "E")
    first = window([0], "08:00", "12:00", "X")
    second = window([0], "10:00", "14:00", "Y")
    no_album = window([0], "15:00", "16:00")
    cases = [
        ([], monday, "A"),
        ([wrap_fri], monday.replace(day=18, hour=23), "N"),  # Friday 23:00
        ([wrap_fri], monday.replace(day=19, hour=5, minute=59), "N"),  # Saturday 05:59
        ([wrap_fri], monday.replace(day=19, hour=6), None),  # Saturday 06:00
        ([wrap_fri], monday.replace(hour=5), None),  # Monday 05:00: Sunday not in days
        ([empty], monday.replace(hour=8), None),
        ([first, second], monday.replace(hour=11), "X"),  # first wins (documented)
        ([second, first], monday.replace(hour=11), "Y"),
        ([no_album], monday.replace(hour=15, minute=30), "A"),
    ]
    assert len(cases) == 9
    mismatches = []
    for windows, now, expected in cases:
        actual = window_album(rotation(album_id="A", **times(*windows)), now)
        oracle = oracle_window_album(windows, "A", now)
        if not actual == oracle == expected:
            mismatches.append((windows, now.isoformat(), expected, oracle, actual))
    assert mismatches == []


# ------------------------------------------------------------- Q3 _minutes


@PURE
@given(h=hours, m=mins, pad=st.booleans())
def test_q3_minutes_accepts_every_valid_time(h: int, m: int, pad: bool) -> None:
    text = f"{h:02d}:{m:02d}" if pad else f"{h}:{m:02d}"
    assert _minutes(text) == h * 60 + m


@pytest.mark.parametrize(
    "text", ["24:00", "7", "07:60", "-1:00", "", "ab:cd", "12:00:00", "25:00", "07:-1", ":"]
)
def test_q3_minutes_rejects(text: str) -> None:
    with pytest.raises(ServiceValidationError):
        _minutes(text)


@pytest.mark.xfail(
    strict=True,
    reason="_minutes accepts forms other than H:MM/HH:MM ('7:5', ' 7:00')",
)
@pytest.mark.parametrize("text", ["7:5", " 7:00", "+7:00", "007:00", "-0:30", "07:0 "])
def test_q3_minutes_rejects_lenient_forms(text: str) -> None:
    with pytest.raises(ServiceValidationError):
        _minutes(text)


# ----------------------------------------------------------- Q4 projection


async def test_q4_projection_formula(hass: HomeAssistant) -> None:
    await _berlin(hass)
    limiter = RequestLimiter(hass, 5000)

    @PURE
    @given(interval=st.integers(1, 1440), frames=st.integers(1, 8), enabled=st.booleans())
    def check(interval: int, frames: int, enabled: bool) -> None:
        r = rotation(interval_minutes=interval, enabled=enabled)
        assert limiter.rotation_load([r], frames) == oracle_projected(interval, frames, enabled)
        assert limiter.projected([r], frames) == oracle_base(frames) + oracle_projected(
            interval, frames, enabled
        )

    check()


def _call[T](hass: HomeAssistant, coro: Coroutine[Any, Any, T]) -> T:
    """Bridge: run a coroutine on the hass loop from the hypothesis worker thread."""
    return asyncio.run_coroutine_threadsafe(coro, hass.loop).result(timeout=30)


async def test_q4_upsert_accepts_iff_total_within_share(hass: HomeAssistant) -> None:
    """Bridge: hypothesis in a worker thread, every coroutine on the hass loop."""
    await _berlin(hass)
    places = {"P2": ["F2", "F3"], "P4": ["F4", "F5", "F6", "F7"]}
    sizes = {"F1": 1, "P2": 2, "P4": 4}
    specs = st.tuples(st.integers(15, 1440), st.sampled_from(["F1", "P2", "P4"]), st.booleans())

    @PURE
    @given(share=st.integers(1000, 9500), items=st.lists(specs, min_size=1, max_size=5))
    def check(share: int, items: list[tuple[int, str, bool]]) -> None:
        async def run() -> None:
            scheduler, _, _ = await _scheduler(hass, devices=("F1",), places=places, share=share)
            total = 0
            for n, (interval, target, enabled) in enumerate(items):
                r = rotation(
                    id=f"q{n}",
                    target_type="frame" if target == "F1" else "place",
                    target_id=target,
                    interval_minutes=interval,
                    enabled=enabled,
                )
                cost = oracle_projected(interval, sizes[target], enabled)
                before = list(scheduler.rotations())
                try:
                    await scheduler.upsert(r)
                    accepted = True
                except ServiceValidationError:
                    accepted = False
                # Only F1 has a queue here: the idle polls count one frame.
                assert accepted == oracle_fits(1, total + cost, share), (share, items, n)
                if accepted:
                    total += cost
                else:
                    assert scheduler.rotations() == before
            scheduler.unload()

        _call(hass, run())

    await hass.async_add_executor_job(check)


# --------------------------------------------------------------------- DST

ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]


async def _tick_through(
    scheduler: RotationScheduler,
    freezer: FrozenDateTimeFactory,
    start_utc: str,
    minutes: int,
) -> None:
    freezer.move_to(start_utc)
    for _ in range(minutes):
        await scheduler.tick()
        freezer.tick(timedelta(minutes=1))


SPRING = "2026-03-29 00:20:00+00:00"
FALL = "2026-10-25 00:20:00+00:00"


@pytest.mark.parametrize(
    "start_utc",
    [pytest.param(SPRING, id="spring"), pytest.param(FALL, id="fall")],
)
async def test_dst_no_double_run_inside_one_dwell(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, start_utc: str
) -> None:
    """A 15 min rotation ticked every minute across the switch never runs twice in 15 min."""
    await _berlin(hass)
    scheduler, queues, _ = await _scheduler(hass)
    await scheduler.upsert(rotation(interval_minutes=15))
    await _tick_through(scheduler, freezer, start_utc, 180)
    gaps = submission_gaps(queues["F1"])
    assert len(gaps) >= 6
    assert min(gaps) >= timedelta(minutes=15), [g.total_seconds() / 60 for g in gaps]


@pytest.mark.parametrize(
    "start_utc", [pytest.param(SPRING, id="spring"), pytest.param(FALL, id="fall")]
)
async def test_dst_no_run_skipped(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, start_utc: str
) -> None:
    """Ticked every minute and always allowed, runs follow each other within one dwell."""
    await _berlin(hass)
    scheduler, queues, _ = await _scheduler(hass)
    await scheduler.upsert(rotation(interval_minutes=15))
    await _tick_through(scheduler, freezer, start_utc, 180)
    gaps = submission_gaps(queues["F1"])
    assert len(gaps) >= 6
    assert max(gaps) <= timedelta(minutes=15), [g.total_seconds() / 60 for g in gaps]


DST_WINDOW = window(ALL_DAYS, "02:00", "03:00")
DST_QUIET = ("01:30", "03:30")


@pytest.mark.parametrize(
    ("start_utc", "kind"),
    [
        pytest.param("2026-03-28 22:00:00+00:00", "window", id="spring-window"),
        pytest.param("2026-03-28 22:00:00+00:00", "quiet", id="spring-quiet"),
        pytest.param("2026-10-24 22:00:00+00:00", "window", id="fall-window"),
        pytest.param("2026-10-24 22:00:00+00:00", "quiet", id="fall-quiet"),
    ],
)
async def test_dst_next_runs_match_ticks(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, start_utc: str, kind: str
) -> None:
    """Window 02:00-03:00 and quiet 01:30-03:30 on both switch days.

    Each minute: next_runs() says 'now or earlier' exactly when the tick then submits, and no
    submit falls inside quiet hours or outside the window (local wall time of the instant).
    The first prediction (what the panel shows at the start) is when the first run happens.
    """
    await _berlin(hass)
    scheduler, queues, _ = await _scheduler(hass)
    if kind == "window":
        r = rotation(interval_minutes=15, **times(DST_WINDOW))
    else:
        r = rotation(interval_minutes=15)
        await scheduler.sleep.upsert_plan(
            SleepPlan("q", None, None, "frame", "F1", [_every_day(*DST_QUIET)])
        )
    await scheduler.upsert(r)
    freezer.move_to(start_utc)
    first_prediction = scheduler.next_runs().get("r1")
    mismatches = []
    for _ in range(6 * 60):
        now = dt_util.utcnow()
        predicted = scheduler.next_runs().get("r1")
        before = len(queues["F1"].submitted)
        await scheduler.tick()
        ran = len(queues["F1"].submitted) > before
        due = predicted is not None and predicted.timestamp() <= now.timestamp()
        local = dt_util.as_local(now)
        forbidden = oracle_window_album(windows_of(r), "A", local) is None or (
            kind == "quiet" and oracle_quiet(DST_QUIET, local)
        )
        if ran != due or (ran and forbidden):
            mismatches.append((local.isoformat(), str(predicted), ran))
        freezer.tick(timedelta(minutes=1))
    assert mismatches == []
    first_run = queues["F1"].submitted[0]["at"] if queues["F1"].submitted else None
    assert first_prediction is not None
    if first_run is not None or first_prediction <= dt_util.utcnow():
        # Compare instants: PEP 495 makes an ambiguous local time unequal to every UTC time.
        assert first_run is not None, (str(first_prediction), None)
        assert first_run.timestamp() == first_prediction.timestamp(), str(first_prediction)


async def test_dst_manual_takeover_waits_for_a_window_that_opens(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    """On the spring switch day the 02:00-03:00 window never opens, so a manual send at 01:30
    pauses the frame until the next day's 02:00, not until the skipped 02:00 (03:00 CEST)."""
    await _berlin(hass)
    scheduler, queues, _ = await _scheduler(hass)
    await scheduler.upsert(rotation(id="r1", **times(DST_WINDOW)))
    freezer.move_to("2026-03-29 00:30:00+00:00")  # 01:30 CET
    await scheduler.manual_takeover("F1")
    await _tick_through(scheduler, freezer, "2026-03-29 00:31:00+00:00", 4 * 60)
    assert queues["F1"].submitted == []


# ------------------------------------------------- matrix A: interval x battery x target

MATRIX_A_PLACES = {"P2": ["F2", "F3"], "P4": ["F4", "F5", "F6", "F7"]}
MATRIX_A_DEVICES = ("F1", "F2", "F3", "F4", "F5", "F6", "F7")
MATRIX_A_TARGETS = {
    "frame": ("frame", "F1", 1),
    "place2": ("place", "P2", 2),
    "place4": ("place", "P4", 4),
}
MATRIX_A = [
    (interval, battery, target)
    for interval in (15, 60, 1440)
    for battery in (None, 29, 30, 100)
    for target in MATRIX_A_TARGETS
]
MATRIX_A_SHARE = 5000


async def _matrix_a_row(
    hass: HomeAssistant,
    freezer: FrozenDateTimeFactory,
    interval: int,
    battery: int | None,
    target: str,
) -> list[tuple[str, object, object]]:
    """Run one row; return (check, expected, actual) for every check that disagrees."""
    target_type, target_id, size = MATRIX_A_TARGETS[target]
    members = [target_id] if target_type == "frame" else MATRIX_A_PLACES[target_id]
    t0 = datetime(2026, 12, 14, 12, 0, tzinfo=dt_util.get_default_time_zone())
    freezer.move_to(t0)
    scheduler, queues, _ = await _scheduler(
        hass,
        devices=MATRIX_A_DEVICES,
        places=MATRIX_A_PLACES,
        share=MATRIX_A_SHARE,
        battery=dict.fromkeys(MATRIX_A_DEVICES, battery),
    )
    dwell = oracle_dwell(interval, battery)
    projected = oracle_projected(interval, size)
    bad: list[tuple[str, object, object]] = []

    def fits(total: int) -> bool:
        return oracle_fits(len(MATRIX_A_DEVICES), total, MATRIX_A_SHARE)

    def check(name: str, expected: object, actual: object) -> None:
        if expected != actual:
            bad.append((name, expected, actual))

    def counts() -> list[int]:
        return [len(queues[d].submitted) for d in members]

    r1 = rotation(id="r1", target_type=target_type, target_id=target_id, interval_minutes=interval)
    try:
        await scheduler.upsert(r1)
        check("first accepted", fits(projected), True)
    except ServiceValidationError:
        check("first accepted", fits(projected), False)
        return bad
    await scheduler.tick()
    check("first run on every member", [1] * size, counts())
    freezer.move_to(t0 + dwell - timedelta(minutes=1))
    await scheduler.tick()
    check("nothing before the dwell", [1] * size, counts())
    freezer.move_to(t0 + dwell)
    await scheduler.tick()
    check("second run at the dwell", [2] * size, counts())
    check("next run one dwell later", t0 + 2 * dwell, scheduler.next_runs().get("r1"))
    others = sum(len(q.submitted) for d, q in queues.items() if d not in members)
    check("no other frame touched", 0, others)
    r2 = rotation(id="r2", target_type=target_type, target_id=target_id, interval_minutes=interval)
    try:
        await scheduler.upsert(r2)
        accepted = True
    except ServiceValidationError:
        accepted = False
    check("second identical accepted", fits(2 * projected), accepted)
    check(
        "rotations after second",
        ["r1", "r2"] if accepted else ["r1"],
        [r.id for r in scheduler.rotations()],
    )
    return bad


@pytest.mark.parametrize("zone", [BERLIN, "UTC"])
async def test_matrix_a_dwell_and_budget(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, zone: str
) -> None:
    """Full 36 rows; the table runs in Berlin and once more in UTC."""
    await hass.config.async_set_time_zone(zone)
    assert len(MATRIX_A) == 36
    mismatches = []
    for interval, battery, target in MATRIX_A:
        for problem in await _matrix_a_row(hass, freezer, interval, battery, target):
            mismatches.append((interval, battery, target, *problem))
    assert mismatches == []


async def test_matrix_a_budget_anchor_rows(hass: HomeAssistant) -> None:
    """Numbers with 7 frames: idle polls 672, 15 min on a place of 4 is 4 224 more.

    4 896 exceed the share of 5 000 minus the reserve of 500; 30 min (2 112) fits once,
    a second one (5 568) does not.
    """
    await _berlin(hass)
    scheduler, _, _ = await _scheduler(
        hass, devices=MATRIX_A_DEVICES, places=MATRIX_A_PLACES, share=MATRIX_A_SHARE
    )
    assert oracle_base(7) == 672
    assert oracle_projected(15, 4) == 4224
    with pytest.raises(ServiceValidationError) as fast:
        await scheduler.upsert(rotation(id="r0", target_type="place", target_id="P4"))
    assert fast.value.translation_placeholders == {"projected": "4896", "limit": "4500"}
    slow = {"target_type": "place", "target_id": "P4", "interval_minutes": 30}
    await scheduler.upsert(rotation(id="r1", **slow))
    preview = await scheduler.preview(rotation(id="r2", **slow))
    assert preview == {"projected": 672 + 2 * 2112, "base_load": 672, "limit": 4500}
    with pytest.raises(ServiceValidationError) as second:
        await scheduler.upsert(rotation(id="r2", **slow))
    assert second.value.translation_placeholders == {"projected": "4896", "limit": "4500"}
    assert [r.id for r in scheduler.rotations()] == ["r1"]


async def test_g_sch_6_projection_includes_polling_and_reserve(hass: HomeAssistant) -> None:
    """'so that the budget holds'; '4 frames ~ 1 150 requests/day' of idle polling.

    3 840 rotation calls + ~1 150 polling + 500 reserve exceed the share of 5 000, so a 15 min
    rotation on four frames must be refused.
    """
    await _berlin(hass)
    scheduler, _, _ = await _scheduler(
        hass, devices=MATRIX_A_DEVICES, places=MATRIX_A_PLACES, share=MATRIX_A_SHARE
    )
    with pytest.raises(ServiceValidationError):
        await scheduler.upsert(rotation(id="r1", target_type="place", target_id="P4"))


# --------------------------------------- matrix B: rotation fields, 3-wise, every entry path

B_FACTORS: dict[str, list[Any]] = {
    "target_type": ["frame", "place", "wall"],
    "interval": [0, 1, 14, 15, 10080, 10081],
    "order": ["shuffle", "sequential", "random"],
    "quiet": [None, ("22:00", "07:00"), ("08:00", "08:00"), ("25:00", "07:00")],
    "windows": ["none", "one", "wrapping", "unknown_album", "missing_days"],
    "enabled": [True, False],
    "id": ["uuid", "a:b"],
}
B_ROWS = covering(B_FACTORS, 3)
B_SHARE = 5000
# Target frame or place, order shuffle or sequential; the service
# range 15..10080 is the minimum interval that keeps the budget up to a week.
INTERVAL_RANGE = range(15, 10081)
# Reasons a row must be refused. Those the code does not enforce yet are registered gaps.
GAP_REASONS = {"rotation id with colon"}


def _b_windows(kind: str, album_id: str) -> list[dict[str, Any]]:
    windows: dict[str, list[dict[str, Any]]] = {
        "none": [],
        "one": [window([0, 1, 2, 3, 4], "08:00", "18:00", album_id)],
        "wrapping": [window([5, 6], "22:00", "06:00")],
        "unknown_album": [window([0], "08:00", "10:00", "ghost")],
        "missing_days": [{"start": "08:00", "end": "10:00", "album_id": album_id}],
    }
    return windows[kind]


def _b_spans(row: dict[str, Any]) -> list[dict[str, Any]]:
    """The row's windows for the budget oracle."""
    if row["windows"] == "missing_days":
        return []
    return _b_windows(row["windows"], "A")


def _b_reasons_ws(row: dict[str, Any]) -> set[str]:
    """Why the WebSocket path must refuse this row (empty set: it must accept it)."""
    reasons: set[str] = set()
    if row["target_type"] not in ("frame", "place"):
        reasons.add("target type not frame or place")
    if row["interval"] < 1:
        reasons.add("interval below one minute")
    elif row["interval"] not in INTERVAL_RANGE:
        reasons.add("interval outside range")
    if row["order"] not in ("shuffle", "sequential"):
        reasons.add("order not shuffle or sequential")
    if row["windows"] == "missing_days":
        reasons.add("malformed window")
    if row["windows"] == "unknown_album":
        reasons.add("unknown window album")
    if row["id"] == "a:b":
        reasons.add("rotation id with colon")
    size = {"frame": 1, "place": 2}.get(row["target_type"], 0)
    if (
        size
        and row["interval"] >= 1
        and row["enabled"]
        # The panel knows two frames, both polled idle.
        and not oracle_fits(
            2, oracle_projected(row["interval"], size, windows=_b_spans(row)), B_SHARE
        )
    ):
        reasons.add("budget")
    return reasons


def _b_reasons_service(row: dict[str, Any]) -> set[str]:
    """start_rotation has no windows, enabled or id fields: those factors do not apply."""
    reasons: set[str] = set()
    if row["target_type"] not in ("frame", "place"):
        reasons.add("unknown target")
    if row["interval"] not in INTERVAL_RANGE:
        reasons.add("interval")
    if row["order"] not in ("shuffle", "sequential"):
        reasons.add("order")
    if row["quiet"] == ("25:00", "07:00"):
        reasons.add("malformed quiet hours")
    return reasons


@pytest.fixture
async def panel(hass: HomeAssistant, tmp_path: Path) -> AsyncIterator[dict[str, Any]]:
    """Panel runtime with the real scheduler, a place of F1+F2, an album and the services."""
    await _berlin(hass)
    rt = await setup_panel(hass, tmp_path)
    album = await rt.library.create_album("A")
    place = await rt.places.create("Wall", "wand-akustik")
    await rt.places.set_placements(
        place.id, [Placement("F1", 0.1, 0.1, 0.2), Placement("F2", 0.5, 0.1, 0.2)]
    )
    rotations_store = Store(hass, 1, new_store_key())
    scheduler = RotationScheduler(
        hass,
        rotations_store,
        rt.queues,  # type: ignore[arg-type]
        rt.library,
        RequestLimiter(hass, B_SHARE),
        rt.places,
        sleep=make_sleep(hass, rotations_store, rt.places, rt.queues),
        daily_share=B_SHARE,
    )
    await scheduler.load()
    scheduler.unload()
    rt.scheduler = scheduler
    async_setup_services(hass)
    entry = hass.config_entries.async_entries(DOMAIN)[0]
    registry = dr.async_get(hass)
    devices = {
        frame: registry.async_get_or_create(
            config_entry_id=entry.entry_id, identifiers={(DOMAIN, frame)}, name=frame
        ).id
        for frame in rt.frames
    }
    yield {"rt": rt, "album": album.id, "place": place.id, "devices": devices}
    scheduler.unload()


async def _ws(client: Any, payload: dict[str, Any]) -> dict[str, Any]:
    await client.send_json_auto_id(payload)
    return await client.receive_json()  # type: ignore[no-any-return]


def _b_payload(row: dict[str, Any], panel: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": uuid.uuid4().hex if row["id"] == "uuid" else row["id"],
        "target_type": row["target_type"],
        "target_id": "F1" if row["target_type"] == "frame" else panel["place"],
        "album_id": panel["album"],
        "interval_minutes": row["interval"],
        **times_payload(*_b_windows(row["windows"], panel["album"])),
        "order": row["order"],
        "enabled": row["enabled"],
    }


async def _b_run_ws(
    hass: HomeAssistant, panel: dict[str, Any], client: Any, row: dict[str, Any]
) -> tuple[bool, str | None, list[str]]:
    """Upsert one row over the WebSocket API; return (accepted, problem, ids before)."""
    scheduler: RotationScheduler = panel["rt"].scheduler
    for existing in scheduler.rotations():
        await scheduler.delete(existing.id)
    payload = _b_payload(row, panel)
    reply = await _ws(client, {"type": f"{DOMAIN}/rotation/upsert", "rotation": payload})
    stored = scheduler.rotations()
    if not reply["success"]:
        problem = None
        if reply["error"]["code"] == "unknown_error":
            problem = f"crash: {reply['error']}"
        elif stored:
            problem = "refused but stored"
        return False, problem, []
    saved = next((r for r in stored if r.id == payload["id"]), None)
    problem = None
    # An older panel's payload gets the defaults of the source fields.
    expected = {
        **payload,
        "name": None,
        "conditions": [],
        "source": "albums",
        "album_ids": [payload["album_id"]],
        "mode": "rotate",
        "replaces_place": False,
    }
    if saved is None or saved.to_dict() != expected:
        problem = f"stored {saved.to_dict() if saved else None} != sent"
    return True, problem, [r.id for r in stored]


async def _b_ws_outcomes(
    hass: HomeAssistant, panel: dict[str, Any], hass_ws_client: Any
) -> list[tuple[dict[str, Any], set[str], bool, str | None]]:
    assert len(B_ROWS) == 125
    assert missing(B_FACTORS, B_ROWS, 3) == []
    client = await hass_ws_client(hass)
    out = []
    for row in B_ROWS:
        accepted, problem, _ = await _b_run_ws(hass, panel, client, row)
        out.append((row, _b_reasons_ws(row), accepted, problem))
    return out


async def test_matrix_b_ws_conforming_rows(
    hass: HomeAssistant, panel: dict[str, Any], hass_ws_client: Any
) -> None:
    """Rows without a gap reason: valid rows are stored as sent, enforced refusals refuse."""
    mismatches = []
    checked = 0
    for row, reasons, accepted, problem in await _b_ws_outcomes(hass, panel, hass_ws_client):
        if reasons and reasons <= GAP_REASONS:
            continue
        checked += 1
        if accepted != (not reasons) or problem:
            mismatches.append((row, sorted(reasons), accepted, problem))
    assert checked >= 60
    assert mismatches == []


def _gap_param(gap: str, title: str) -> Any:
    return pytest.param(gap, id=gap, marks=pytest.mark.xfail(strict=True, reason=f"{gap}: {title}"))


@pytest.mark.parametrize("gap", [_gap_param("rotation id with colon", "id with ':' accepted")])
async def test_matrix_b_ws_gap_rows_refused(
    hass: HomeAssistant, panel: dict[str, Any], hass_ws_client: Any, gap: str
) -> None:
    """Rows whose only refusal reasons are registered gaps, at least one of them `gap`."""
    rows = [
        (row, accepted)
        for row, reasons, accepted, _ in await _b_ws_outcomes(hass, panel, hass_ws_client)
        if gap in reasons and reasons <= GAP_REASONS
    ]
    assert rows
    assert [row for row, accepted in rows if accepted] == []


SERVICE_FACTORS = ("target_type", "interval", "order", "quiet")
SERVICE_ROWS = [
    dict(zip(SERVICE_FACTORS, values, strict=True))
    for values in product(*(B_FACTORS[f] for f in SERVICE_FACTORS))
]


async def test_matrix_b_service_rows(hass: HomeAssistant, panel: dict[str, Any]) -> None:
    """start_rotation, full product of the factors it has (target, interval, order, quiet).

    It has no windows, enabled or id fields; it always builds the id '<type>:<target>'.
    """
    assert len(SERVICE_ROWS) == 216
    scheduler: RotationScheduler = panel["rt"].scheduler
    mismatches = []
    for row in SERVICE_ROWS:
        for existing in scheduler.rotations():
            await scheduler.delete(existing.id)
        for plan in scheduler.sleep.plans():
            await scheduler.sleep.delete_plan(plan.id)
        data: dict[str, Any] = {"album_id": panel["album"], "interval_minutes": row["interval"]}
        data["order"] = row["order"]
        if row["target_type"] == "frame":
            data["device_id"] = panel["devices"]["F1"]
        elif row["target_type"] == "place":
            data["place_id"] = panel["place"]
        else:
            data["wall_id"] = panel["place"]
        if row["quiet"]:
            data["quiet_hours_start"], data["quiet_hours_end"] = row["quiet"]
        reasons = _b_reasons_service(row)
        try:
            await hass.services.async_call(
                DOMAIN, "start_rotation", data, blocking=True, return_response=True
            )
            accepted = True
        except ServiceValidationError, vol.Invalid:
            accepted = False
        stored = scheduler.rotations()
        problem = None
        if accepted:
            want_target = "F1" if row["target_type"] == "frame" else panel["place"]
            got = [(r.target_type, r.target_id, r.interval_minutes, r.order) for r in stored]
            want = [(row["target_type"], want_target, row["interval"], row["order"])]
            plans = [(w["start"], w["end"]) for p in scheduler.sleep.plans() for w in p.windows]
            # Old quiet hours become a sleep plan; equal times make none.
            want_plans = (
                [row["quiet"]] if row["quiet"] and row["quiet"][0] != row["quiet"][1] else []
            )
            if got != want or plans != want_plans:
                problem = f"stored {got} {plans}"
        elif stored:
            problem = "refused but stored"
        if accepted != (not reasons) or problem:
            mismatches.append((row, sorted(reasons), accepted, problem))
    assert mismatches == []


B_FULL = [dict(zip(B_FACTORS, values, strict=True)) for values in product(*B_FACTORS.values())]


@pytest.mark.skipif(not FULL, reason="full product only with ARTFRAME_MATRIX_FULL=1")
async def test_matrix_b_ws_full_product(
    hass: HomeAssistant, panel: dict[str, Any], hass_ws_client: Any
) -> None:
    """Every one of the 4 320 combinations over WebSocket; gap-only rows are left to the xfails."""
    assert len(B_FULL) == 4320
    client = await hass_ws_client(hass)
    mismatches = []
    for row in B_FULL:
        reasons = _b_reasons_ws(row)
        accepted, problem, _ = await _b_run_ws(hass, panel, client, row)
        if reasons and reasons <= GAP_REASONS:
            continue
        if accepted != (not reasons) or problem:
            mismatches.append((row, sorted(reasons), accepted, problem))
    assert mismatches == []


# ----------------------------------------------------- stateful machine (hypothesis bridge)

M_DEVICES = ("F1", "F2", "F3", "F4")
M_PLACE = {"P": ["F2", "F3"]}
# Each rotation id has a fixed target so every submit names its rotation.
M_TARGETS = {"r1": ("frame", "F1"), "r2": ("place", "P"), "r3": ("frame", "F4")}
M_WINDOWS: dict[str, list[dict[str, Any]]] = {
    "none": [],
    "weekday_day": [window([0, 1, 2, 3, 4], "08:00", "20:00")],
    "evening_wrap_b": [window(ALL_DAYS, "21:00", "01:00", "B")],
    "overlap": [window([0, 2, 4], "10:00", "11:00", "B"), window(ALL_DAYS, "09:00", "13:00")],
}
M_START = "2026-12-14 07:00:00+00:00"  # Monday 08:00 in Berlin


class SchedulerMachine(RuleBasedStateMachine):
    """Real scheduler on fakes next to a plain reference model of the rules.

    The machine thread drives every coroutine on the hass loop (`_call`); freezer moves happen
    inside those coroutines. The model follows the rules: the pause survives a restart,
    and a sequential rotation continues after the position of its last image in the
    full album order, even when that image was trashed.
    """

    hass: HomeAssistant
    freezer: FrozenDateTimeFactory
    examples = 0

    def __init__(self) -> None:
        super().__init__()
        type(self).examples += 1
        self.store_key = new_store_key()
        self.queues = {d: MatrixQueue(d) for d in M_DEVICES}
        self.library = MatrixLibrary({"A": ["a1", "a2", "a3"], "B": ["b1", "b2"]})
        self.places = MatrixPlaces({k: list(v) for k, v in M_PLACE.items()})
        self.battery: dict[str, int | None] = dict.fromkeys(M_DEVICES)
        self.share = 5000
        self.rot: dict[str, Rotation] = {}
        self.last: dict[tuple[str, str], datetime] = {}
        self.played: dict[tuple[str, str], list[str]] = {}
        self.shown: dict[tuple[str, str], str] = {}
        self.paused: dict[str, datetime | None] = {}
        self.seen_manual: dict[str, datetime] = {}
        self.manual: dict[str, list[datetime]] = {d: [] for d in M_DEVICES}
        self.new_images = 0
        self.counted = dict.fromkeys(M_DEVICES, 0)
        self.ticks = 0
        self.submits = 0
        self.takeovers = 0
        self.sched = self._run(self._start())
        self.started = dt_util.utcnow()

    # ------------------------------------------------------------ plumbing

    def _run[T](self, coro: Coroutine[Any, Any, T]) -> T:
        return _call(self.hass, coro)

    async def _start(self) -> RotationScheduler:
        self.freezer.move_to(M_START)
        return await self._new_scheduler()

    async def _new_scheduler(self) -> RotationScheduler:
        sched = make_scheduler(
            self.hass, self.store_key, self.queues, self.library, self.places,
            share=self.share, battery=self.battery, seed=1,
        )  # fmt: skip
        await sched.load()
        # Started like in setup, so a save asks for its tick; a stand-in for the minute timer,
        # which would tick by itself while the model steps the clock.
        sched._unsub = lambda: None
        return sched

    def _targets(self, r: Rotation) -> list[str]:
        return [r.target_id] if r.target_type == "frame" else M_PLACE[r.target_id]

    def _total(self, rotations: dict[str, Rotation]) -> int:
        return sum(
            oracle_projected(r.interval_minutes, len(self._targets(r)), r.enabled, windows_of(r))
            for r in rotations.values()
        )

    def _fits(self, rotations: dict[str, Rotation]) -> bool:
        return oracle_fits(len(M_DEVICES), self._total(rotations), self.share)

    async def _try(self, coro: Coroutine[Any, Any, Any]) -> bool:
        try:
            await coro
        except ServiceValidationError:
            return False
        return True

    def _store(self, candidate: Rotation) -> None:
        """I4: accepted iff the total fits the share or does not rise; refusal changes nothing."""
        rotations = {**self.rot, candidate.id: candidate}
        expected = self._fits(rotations) or self._total(rotations) <= self._total(self.rot)
        accepted = self._run(self._try(self.sched.upsert(candidate)))
        assert accepted == expected, (candidate, self.share, self._total(rotations))
        if accepted:
            self.rot = rotations
            self._after_save(candidate)

    def _after_save(self, rotation: Rotation) -> None:
        """I6: a save ends the pause of its frames, sees earlier sends and ticks at once (wake)."""
        for device in self._targets(rotation) if rotation.enabled else ():
            self.paused.pop(device, None)
            if self.manual[device]:
                self.seen_manual[device] = max(self.manual[device])
        self._run(self.hass.async_block_till_done())
        self._model_tick(dt_util.utcnow(), self._new())

    def _new(self) -> dict[str, list[dict[str, Any]]]:
        new = {d: q.submitted[self.counted[d] :] for d, q in self.queues.items()}
        self.counted = {d: len(q.submitted) for d, q in self.queues.items()}
        return new

    # --------------------------------------------------------------- rules

    @initialize(
        order=st.sampled_from(["shuffle", "sequential"]),
        interval=st.sampled_from([15, 30, 60]),
        windows=st.sampled_from(sorted(M_WINDOWS)),
    )
    def seed_rotations(self, order: str, interval: int, windows: str) -> None:
        """Start every example with two enabled rotations so ticks have work to do."""
        self._store(rotation(id="r1", order=order, interval_minutes=interval))
        self._store(
            rotation(
                id="r2", target_type="place", target_id="P", album_id="B",
                interval_minutes=interval, **times(*M_WINDOWS[windows]),
            )
        )  # fmt: skip

    @rule(
        rid=st.sampled_from(sorted(M_TARGETS)),
        album=st.sampled_from(["A", "B"]),
        interval=st.sampled_from([15, 30, 60, 240, 1440]),
        order=st.sampled_from(["shuffle", "sequential"]),
        windows=st.sampled_from(sorted(M_WINDOWS)),
        enabled=st.booleans(),
    )
    def upsert(
        self,
        rid: str,
        album: str,
        interval: int,
        order: str,
        windows: str,
        enabled: bool,
    ) -> None:
        target_type, target_id = M_TARGETS[rid]
        self._store(
            rotation(
                id=rid, target_type=target_type, target_id=target_id, album_id=album,
                interval_minutes=interval, order=order,
                **times(*M_WINDOWS[windows]), enabled=enabled,
            )
        )  # fmt: skip

    @rule(rid=st.sampled_from(sorted(M_TARGETS)), enabled=st.booleans())
    def enable(self, rid: str, enabled: bool) -> None:
        if rid not in self.rot:
            assert not self._run(self._try(self.sched.set_enabled(rid, enabled)))
            return
        candidate = replace(self.rot[rid], enabled=enabled)
        rotations = {**self.rot, rid: candidate}
        expected = self._fits(rotations) or self._total(rotations) <= self._total(self.rot)
        assert self._run(self._try(self.sched.set_enabled(rid, enabled))) == expected
        if expected:
            self.rot = rotations
            self._after_save(candidate)

    @rule(rid=st.sampled_from(sorted(M_TARGETS)))
    def delete(self, rid: str) -> None:
        self._run(self.sched.delete(rid))
        self.rot.pop(rid, None)
        self.last = {k: v for k, v in self.last.items() if k[0] != rid}
        self.played = {k: v for k, v in self.played.items() if k[0] != rid}

    @rule(minutes=st.integers(1, 180))
    def advance(self, minutes: int) -> None:
        self._run(self._advance(minutes))

    @rule(device=st.sampled_from(M_DEVICES), then=st.integers(0, 30))
    def manual_send(self, device: str, then: int) -> None:
        """A user send shows up in the queue history; `then` minutes pass afterwards."""
        # One second on: a send at the very instant the scheduler started counts as before it.
        self.freezer.tick(timedelta(seconds=1))
        now = dt_util.utcnow()
        self.queues[device].add_manual("manual", PRIORITY_MANUAL, now)
        self.manual[device].append(now)
        self._run(self._advance(then))

    @rule(device=st.sampled_from(M_DEVICES))
    def resume(self, device: str) -> None:
        self._run(self.sched.resume_frame(device))
        self.paused.pop(device, None)

    @rule(device=st.sampled_from(M_DEVICES), minutes=st.integers(1, 600))
    def pause(self, device: str, minutes: int) -> None:
        until = dt_util.now() + timedelta(minutes=minutes)
        self._run(self.sched.pause_frame(device, until))
        self.paused[device] = until

    @rule(device=st.sampled_from(M_DEVICES), level=st.sampled_from([None, 10, 29, 30, 100]))
    def battery_level(self, device: str, level: int | None) -> None:
        self.battery[device] = level

    @rule(album=st.sampled_from(["A", "B"]))
    def album_add(self, album: str) -> None:
        self.new_images += 1
        self.library.album_images[album].append(f"n{self.new_images}")

    @rule(data=st.data())
    def album_trash(self, data: st.DataObject) -> None:
        live = sorted(i for ids in self.library.album_images.values() for i in ids
                      if i not in self.library.trashed)  # fmt: skip
        if live:
            self.library.trashed.add(data.draw(st.sampled_from(live)))

    @rule()
    def restart(self) -> None:
        """I5: rotations, last runs, played lists and pauses survive a restart."""
        self.sched.unload()
        self.sched = self._run(self._new_scheduler())
        self.started = dt_util.utcnow()
        self.seen_manual = {}

    @rule(share=st.integers(1000, 9500))
    def set_share(self, share: int) -> None:
        self.sched.set_share(share)
        self.share = share

    # ----------------------------------------------------------- the clock

    async def _advance(self, minutes: int) -> None:
        for _ in range(minutes):
            self.freezer.tick(timedelta(minutes=1))
            now = dt_util.utcnow()
            self._new()
            await self.sched.tick()
            self.ticks += 1
            self._model_tick(now, self._new())

    def _detect_manual(self, now: datetime) -> None:
        """I6: a hand send pauses one dwell inside a window and until the next start outside."""
        enabled = [r for r in self.rot.values() if r.enabled]
        for device in M_DEVICES:
            sent = self.manual[device]
            if not sent or max(sent) <= self.seen_manual.get(device, self.started):
                continue
            self.seen_manual[device] = max(sent)
            local = dt_util.as_local(max(sent))
            starts = [
                s
                for w in enabled
                if windows_of(w) and device in self._targets(w)
                if not inside(windows_of(w), local)
                if (s := oracle_next_window_start(windows_of(w), local)) is not None
            ] + [
                local + oracle_dwell(w.interval_minutes, self.battery[device])
                for w in enabled
                if (not windows_of(w) or inside(windows_of(w), local))
                and device in self._targets(w)
            ]
            if starts:
                self.paused[device] = min(starts)
                self.takeovers += 1

    def _model_tick(self, now: datetime, new: dict[str, list[dict[str, Any]]]) -> None:
        self._detect_manual(now)
        local = dt_util.as_local(now)
        expected: set[str] = set()
        for r in [r for r in self.rot.values() if r.enabled]:
            album = oracle_window_album(windows_of(r), r.album_id, local)
            if album is None:
                continue  # I1: outside every window
            for device in self._targets(r):
                if device in self.paused:
                    until = self.paused[device]
                    if until is None or now < until:
                        continue  # I1: paused
                    del self.paused[device]
                last = self.last.get((r.id, device))
                dwell = oracle_dwell(r.interval_minutes, self.battery[device])
                if last is not None and now - last < dwell:
                    continue  # I1: dwell not over
                live = self.library.live(album)
                if not live:
                    continue
                expected.add(device)
                got = new[device]
                assert len(got) == 1, (local, r, device, got)
                self._check_pick(r, device, album, live, got[0])
                self.last[(r.id, device)] = now
                self.submits += 1
        actual = {d for d, items in new.items() if items}
        assert actual == expected, (local.isoformat(), actual, expected, self.paused)

    def _check_pick(
        self, r: Rotation, device: str, album: str, live: list[str], sub: dict[str, Any]
    ) -> None:
        """I2 source, priority, active album, never trashed; I3 the order."""
        assert (sub["source"], sub["priority"]) == ("schedule", PRIORITY_SCHEDULE)
        chosen = sub["image_id"]
        assert chosen in live, (chosen, album, live)
        history = self.played.get((r.id, album), [])
        played = [i for i in history if i in live]
        if r.order == "sequential":
            on_frame = "manual" if self.manual[device] else self.shown.get((r.id, device))
            want = oracle_sequential(self.library.album_images[album], live, history, on_frame)
            assert chosen == want, (chosen, want, history, live)
            self.played[(r.id, album)] = [chosen]
            self.shown[(r.id, device)] = chosen
            return
        shown = self.shown.get((r.id, device))
        remaining = [i for i in live if i not in played]
        # I3: a picture on another frame of the wall waits while others are free.
        others = {d: self.shown.get((r.id, d)) for d in self._targets(r) if d != device}
        hanging = {*others.values()}
        free = [i for i in live if i not in hanging and i != shown]
        if free:
            assert chosen in free, ("twice on the wall", chosen, free, hanging)
            remaining = [] if set(remaining) <= hanging else remaining
        else:  # a picture that a hand send covered is free, too
            on = {i for d, i in {**others, device: shown}.items() if not self.manual[d]}
            assert chosen not in on or set(live) <= on, ("on a frame", chosen, on)
        if remaining:
            if chosen in remaining:
                self.played[(r.id, album)] = [*played, chosen]
            else:
                # Only pictures on the wall were left: another one, the round stays as is.
                assert set(remaining) <= {shown, *hanging}, (chosen, remaining, shown)
        else:
            if [i for i in free if i not in (shown, played[-1])]:
                assert chosen != played[-1], (chosen, played)
            self.played[(r.id, album)] = [chosen]
        self.shown[(r.id, device)] = chosen

    # ---------------------------------------------------------- invariants

    @invariant()
    def state_matches_model(self) -> None:
        """I4, I5, I7: stored rotations, run keys and played lists equal the model."""
        assert {r.id: r for r in self.sched.rotations()} == self.rot
        last_run = {k: v.timestamp() for k, v in self.sched._last_run.items()}
        assert last_run == {f"{r}:{d}": v.timestamp() for (r, d), v in self.last.items()}
        assert self.sched._played == {f"{r}:{a}": v for (r, a), v in self.played.items()}
        assert self.sched._paused == self.paused

    def teardown(self) -> None:
        self.sched.unload()


@pytest.mark.exhaustive
async def test_stateful_scheduler_machine(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    """Bridge variant (no seeded-walk fallback needed): machine thread, coroutines on hass."""
    await _berlin(hass)
    SchedulerMachine.hass = hass
    SchedulerMachine.freezer = freezer
    SchedulerMachine.examples = 0
    totals = {"ticks": 0, "submits": 0, "takeovers": 0}
    original_teardown = SchedulerMachine.teardown

    def counting_teardown(self: SchedulerMachine) -> None:
        totals["ticks"] += self.ticks
        totals["submits"] += self.submits
        totals["takeovers"] += self.takeovers
        original_teardown(self)

    SchedulerMachine.teardown = counting_teardown  # type: ignore[method-assign]
    try:
        await hass.async_add_executor_job(
            partial(
                run_state_machine_as_test,
                SchedulerMachine,
                settings=settings(
                    max_examples=500 if FULL else 100,
                    stateful_step_count=50,
                    deadline=None,
                    derandomize=True,
                    database=None,
                    suppress_health_check=list(HealthCheck),
                ),
            )
        )
    finally:
        SchedulerMachine.teardown = original_teardown  # type: ignore[method-assign]
    assert SchedulerMachine.examples >= 100
    # The walk must reach the interesting part: real ticks with real submits.
    assert totals["submits"] >= 250, totals
    assert totals["takeovers"] >= 50, totals
