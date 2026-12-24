"""Tests for sleep: windows, plans and holds."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
import pytest

from custom_components.artframe_studio.models_rules import TimeRule
from custom_components.artframe_studio.models_schedule import Rotation, SleepPlan
from custom_components.artframe_studio.scheduler_windows import window_album
from custom_components.artframe_studio.sleep import (
    HOME,
    SleepManager,
    sleep_window_covers,
)
from custom_components.artframe_studio.sleep_windows import validate_window

from .sleep_support import make_sleep
from .test_scheduler import FakePlaces

ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]
BERLIN = ZoneInfo("Europe/Berlin")


def _window(start: str, end: str, days: list[int] | None = None) -> dict[str, Any]:
    return {"days": days if days is not None else ALL_DAYS, "start": start, "end": end}


def _plan(
    plan_id: str = "p",
    windows: list[dict[str, Any]] | None = None,
    target: tuple[str, str | None] = HOME,
    **kw: Any,
) -> SleepPlan:
    return SleepPlan(
        id=plan_id,
        name=None,
        origin_rotation_id=None,
        target_type=target[0],  # type: ignore[arg-type]
        target_id=target[1],
        windows=windows if windows is not None else [_window("22:00", "07:00")],
        **kw,
    )


def _local(text: str, tz: ZoneInfo = UTC) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=tz)


async def _manager(
    hass: HomeAssistant,
    frames: tuple[str, ...] = ("F1", "F2", "F3"),
    places: dict[str, list[str]] | None = None,
    rotations: list[dict[str, Any]] | None = None,
    key: str = "artframe_studio.sleep_rotations_test",
) -> SleepManager:
    await hass.config.async_set_time_zone("UTC")
    store: Store[dict[str, Any]] = Store(hass, 1, key)
    if rotations is not None:
        await store.async_save({"rotations": rotations})
    sleep = make_sleep(hass, store, FakePlaces(places), frames)
    await sleep.async_load()
    return sleep


# ------------------------------------------------------------------------------- windows


def test_window_same_day_sleeps_inside_only() -> None:
    window = _window("09:00", "17:00", [0])
    assert sleep_window_covers(window, _local("2026-12-14 09:00"))
    assert sleep_window_covers(window, _local("2026-12-14 16:59"))
    assert not sleep_window_covers(window, _local("2026-12-14 17:00"))
    assert not sleep_window_covers(window, _local("2026-12-14 08:59"))
    assert not sleep_window_covers(window, _local("2026-12-15 10:00"))


def test_window_crossing_midnight_belongs_to_start_day() -> None:
    friday = _window("22:00", "07:00", [4])
    assert sleep_window_covers(friday, _local("2026-12-18 23:00"))
    assert sleep_window_covers(friday, _local("2026-12-19 03:00"))
    assert not sleep_window_covers(friday, _local("2026-12-19 07:00"))
    assert not sleep_window_covers(friday, _local("2026-12-19 23:00"))
    assert not sleep_window_covers(friday, _local("2026-12-18 03:00"))


def test_window_equal_times_is_whole_day_from_start() -> None:
    friday = _window("07:00", "07:00", [4])
    assert sleep_window_covers(friday, _local("2026-12-18 07:00"))
    assert sleep_window_covers(friday, _local("2026-12-18 23:59"))
    assert sleep_window_covers(friday, _local("2026-12-19 03:00"))
    assert not sleep_window_covers(friday, _local("2026-12-19 07:00"))
    # Thursday night belongs to no window: the day starts at 07:00 on Friday.
    assert not sleep_window_covers(friday, _local("2026-12-18 03:00"))
    assert not sleep_window_covers(friday, _local("2026-12-17 23:00"))


def test_rotation_rule_with_equal_times_never_covers_a_minute() -> None:
    equal = TimeRule(id="e", start_date="2026-01-05", weekdays=[0], start="07:00", end="07:00")
    rotation = Rotation.from_dict(_stored("r", None, rules=[equal.to_dict()]))
    for hour in ("07:00", "12:00"):
        assert window_album(rotation, _local(f"2026-12-14 {hour}")) is None


async def test_home_place_and_frame_plans_combine_by_union(hass: HomeAssistant) -> None:
    sleep = await _manager(hass, places={"P": ["F1", "F2"]})
    await sleep.upsert_plan(_plan("home", [_window("22:00", "07:00")]))
    await sleep.upsert_plan(_plan("place", [_window("12:00", "13:00")], ("place", "P")))
    await sleep.upsert_plan(_plan("frame", [_window("14:00", "15:00")], ("frame", "F3")))
    noon, afternoon, night = (_local(f"2026-12-14 {t}") for t in ("12:30", "14:30", "23:00"))
    assert [sleep.asleep(d, noon) for d in ("F1", "F2", "F3")] == [True, True, False]
    assert [sleep.asleep(d, afternoon) for d in ("F1", "F2", "F3")] == [False, False, True]
    assert all(sleep.asleep(d, night) for d in ("F1", "F2", "F3"))
    reason = sleep.reason("F1", noon)
    assert reason is not None
    assert (reason.kinds, reason.plan_ids) == (("plan",), ("place",))


async def test_frame_on_two_places_sleeps_for_either(hass: HomeAssistant) -> None:
    sleep = await _manager(hass, places={"A": ["F1"], "B": ["F1", "F2"]})
    await sleep.upsert_plan(_plan("a", [_window("08:00", "09:00")], ("place", "A")))
    await sleep.upsert_plan(_plan("b", [_window("10:00", "11:00")], ("place", "B")))
    assert sleep.asleep("F1", _local("2026-12-14 08:30"))
    assert sleep.asleep("F1", _local("2026-12-14 10:30"))
    assert not sleep.asleep("F2", _local("2026-12-14 08:30"))
    assert sleep.asleep("F2", _local("2026-12-14 10:30"))


async def test_frame_added_to_place_inherits_place_plan(hass: HomeAssistant) -> None:
    places = FakePlaces({"P": ["F1"]})
    store: Store[dict[str, Any]] = Store(hass, 1, "artframe_studio.sleep_rotations_test")
    sleep = make_sleep(hass, store, places, ("F1", "F3"))
    await sleep.async_load()
    await sleep.upsert_plan(_plan("p", [_window("08:00", "09:00")], ("place", "P")))
    at = _local("2026-12-14 08:30")
    assert not sleep.asleep("F3", at)
    places._members["P"].append("F3")
    await sleep.refresh_members()
    assert sleep.asleep("F3", at)


async def test_disabled_plan_does_not_sleep(hass: HomeAssistant) -> None:
    sleep = await _manager(hass)
    await sleep.upsert_plan(_plan(enabled=False))
    assert not sleep.asleep("F1", _local("2026-12-14 23:00"))
    await sleep.set_plan_enabled("p", True)
    assert sleep.asleep("F1", _local("2026-12-14 23:00"))


@pytest.mark.parametrize(
    "window",
    [
        {"days": [9], "start": "08:00", "end": "10:00"},
        {"days": [], "start": "08:00", "end": "10:00"},
        {"days": [0], "start": "25:00", "end": "07:00"},
        {"days": [0], "start": "08:00", "end": "7"},
        {"start": "08:00", "end": "10:00"},
    ],
)
async def test_invalid_window_rejected(hass: HomeAssistant, window: dict[str, Any]) -> None:
    sleep = await _manager(hass)
    with pytest.raises(ServiceValidationError):
        validate_window(window)
    with pytest.raises(ServiceValidationError):
        await sleep.upsert_plan(_plan(windows=[window]))
    assert sleep.plans() == []
    # Targets must match their type.
    with pytest.raises(ServiceValidationError):
        await sleep.upsert_plan(_plan(target=("home", "F1")))
    with pytest.raises(ServiceValidationError):
        await sleep.upsert_plan(_plan(target=("frame", None)))


# ------------------------------------------------------------------------------------ DST


async def test_spring_forward_window_start_in_missing_hour_starts_at_three(
    hass: HomeAssistant,
) -> None:
    sleep = await _manager(hass)
    await sleep.upsert_plan(_plan(windows=[_window("02:30", "07:00")]))
    # 2027-03-28 02:00 to 03:00 does not exist in Berlin: the window opens at 03:00.
    first = datetime(2027, 3, 28, 3, 0, tzinfo=BERLIN)
    assert not sleep.asleep("F1", datetime(2027, 3, 28, 1, 59, tzinfo=BERLIN))
    assert sleep.asleep("F1", first)
    assert sleep.asleep("F1", datetime(2027, 3, 28, 6, 59, tzinfo=BERLIN))
    assert not sleep.asleep("F1", datetime(2027, 3, 28, 7, 0, tzinfo=BERLIN))


async def test_fall_back_repeated_hour_does_not_flip_back(hass: HomeAssistant) -> None:
    sleep = await _manager(hass)
    await hass.config.async_set_time_zone("Europe/Berlin")
    await sleep.upsert_plan(_plan(windows=[_window("02:30", "04:00")]))
    # 2026-10-25: 02:00 to 03:00 happens twice. Asleep from 02:30 CEST (00:30 UTC) to 04:00 CET.
    at = datetime(2026, 10, 25, 0, 30, tzinfo=UTC)
    flips = []
    for _ in range(150):
        flips.append(sleep.asleep("F1", dt_util.as_local(at)))
        at += timedelta(minutes=1)
    assert flips == [True] * 150
    assert not sleep.asleep("F1", dt_util.as_local(datetime(2026, 10, 25, 3, 0, tzinfo=UTC)))
    assert not sleep.asleep("F1", dt_util.as_local(datetime(2026, 10, 25, 0, 29, tzinfo=UTC)))


async def test_next_wake_scans_real_minutes_across_dst(hass: HomeAssistant) -> None:
    sleep = await _manager(hass)
    await hass.config.async_set_time_zone("Europe/Berlin")
    await sleep.upsert_plan(_plan(windows=[_window("22:00", "02:30")]))
    # The night of 2027-03-28 skips 02:00 to 03:00: the first awake minute is 03:00 CEST.
    start = dt_util.as_local(datetime(2027, 3, 27, 22, 30, tzinfo=UTC))
    wake = sleep.next_wake("F1", start)
    assert wake == datetime(2027, 3, 28, 1, 0, tzinfo=UTC)


# -------------------------------------------------------------------------- away and holds


async def test_away_wakes_at_midnight_of_return_day(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    freezer.move_to("2026-12-14 12:00:00+00:00")
    sleep = await _manager(hass)
    back = _local("2026-12-24 00:00")
    await sleep.add_hold(HOME, back, "away")
    assert sleep.asleep("F1", _local("2026-12-23 23:59"))
    assert not sleep.asleep("F1", back)
    assert sleep.next_wake("F1", _local("2026-12-20 12:00")) == back


async def test_away_wakes_at_plan_end_when_plan_active_at_midnight(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    freezer.move_to("2026-12-14 12:00:00+00:00")
    sleep = await _manager(hass)
    await sleep.upsert_plan(_plan())
    await sleep.add_hold(HOME, _local("2026-12-24 00:00"), "away")
    reason = sleep.reason("F1", _local("2026-12-23 23:00"))
    assert reason is not None
    assert reason.kinds == ("away", "plan")
    assert reason.until == _local("2026-12-24 07:00")


async def test_until_in_past_or_beyond_a_year_rejected(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    freezer.move_to("2026-12-14 12:00:00+00:00")
    sleep = await _manager(hass)
    with pytest.raises(ServiceValidationError) as err:
        await sleep.add_hold(HOME, _local("2026-12-14 11:00"), "service")
    assert err.value.translation_key == "sleep_until_past"
    with pytest.raises(ServiceValidationError) as err:
        await sleep.add_hold(HOME, _local("2027-12-15 12:00"), "away")
    assert err.value.translation_key == "sleep_until_far"
    assert sleep.holds() == []
    # A year to the minute is still allowed.
    await sleep.add_hold(HOME, _local("2027-12-14 12:00"), "away")


@pytest.mark.parametrize(
    ("now", "last", "too_far"),
    [
        # The year ahead holds a 29 February, so the same date next year is 366 days away.
        ("2027-03-10 09:00", "2028-03-10 00:00", "2028-03-11 00:00"),
        # On a 29 February itself the last date is the 28th.
        ("2028-02-29 09:00", "2029-02-28 00:00", "2029-03-01 00:00"),
    ],
)
async def test_a_year_is_a_calendar_year(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, now: str, last: str, too_far: str
) -> None:
    freezer.move_to(_local(now))
    sleep = await _manager(hass)
    with pytest.raises(ServiceValidationError) as err:
        await sleep.add_hold(HOME, _local(too_far), "away")
    assert err.value.translation_key == "sleep_until_far"
    await sleep.add_hold(HOME, _local(last), "away")


async def test_expired_hold_removed_on_tick(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    freezer.move_to("2026-12-14 12:00:00+00:00")
    sleep = await _manager(hass)
    await sleep.add_hold(HOME, _local("2026-12-14 13:00"), "service")
    await sleep.async_expire(_local("2026-12-14 12:59"))
    assert len(sleep.holds()) == 1
    await sleep.async_expire(_local("2026-12-14 13:00"))
    assert sleep.holds() == []


async def test_switch_off_keeps_away_hold(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    freezer.move_to("2026-12-14 12:00:00+00:00")
    sleep = await _manager(hass)
    await sleep.add_hold(HOME, _local("2026-12-24 00:00"), "away")
    await sleep.add_hold(HOME, None, "switch")
    assert await sleep.remove_holds(HOME, "switch") == 1
    assert [h.source for h in sleep.holds()] == ["away"]


async def test_wake_removes_all_holds_for_target_not_plans(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    freezer.move_to("2026-12-14 12:00:00+00:00")
    sleep = await _manager(hass)
    await sleep.upsert_plan(_plan())
    await sleep.add_hold(HOME, _local("2026-12-24 00:00"), "away")
    await sleep.add_hold(("frame", "F1"), None, "service")
    await sleep.add_hold(("frame", "F2"), None, "switch")
    # Waking F1 ends every hold that reaches it, the away hold included, but not F2's own.
    assert await sleep.wake(("frame", "F1")) == 2
    assert [(h.target_id, h.source) for h in sleep.holds()] == [("F2", "switch")]
    assert [p.id for p in sleep.plans()] == ["p"]


async def test_until_is_first_instant_no_source_holds(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    freezer.move_to("2026-12-14 12:00:00+00:00")
    sleep = await _manager(hass)
    await sleep.upsert_plan(_plan())
    await sleep.add_hold(HOME, _local("2026-12-15 03:00"), "service")
    night = _local("2026-12-14 23:00")
    # The hold ends first, the plan holds the frame until 07:00.
    reason = sleep.reason("F1", night)
    assert reason is not None
    assert reason.until == _local("2026-12-15 07:00")
    await sleep.add_hold(("frame", "F1"), _local("2026-12-15 09:00"), "service")
    reason = sleep.reason("F1", night)
    assert reason is not None
    assert reason.until == _local("2026-12-15 09:00")
    await sleep.add_hold(("frame", "F2"), None, "switch")
    open_hold = sleep.reason("F2", night)
    assert open_hold is not None
    assert open_hold.until is None


def _stored(rotation_id: str, quiet: Any, target: str = "F1", **kw: Any) -> dict[str, Any]:
    return {
        "id": rotation_id,
        "target_type": "frame",
        "target_id": target,
        "album_id": "A",
        "interval_minutes": 60,
        "windows": [],
        "order": "shuffle",
        "quiet_hours": quiet,
        "enabled": True,
        **kw,
    }
