"""The announced next change further ahead than the lookahead: the sleep plans count there too."""

from __future__ import annotations

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
import pytest

from .test_scheduler import _make, _night, _rotation, _unload_schedulers  # noqa: F401
from .test_scheduler_rules import _at, _rule


@pytest.mark.parametrize(
    ("start", "expected"),
    [("06:00", "2027-01-13 07:00"), ("22:30", None)],
)
async def test_next_run_beyond_the_lookahead_follows_the_sleep_plan(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, start: str, expected: str | None
) -> None:
    scheduler, _ = await _make(hass, freezer)
    end = "10:00" if expected else "23:30"
    monthly = _rule(repeat="monthly", month_day=13, weekdays=[], start=start, end=end)
    await scheduler.upsert(_rotation(interval_minutes=60, rules=[monthly]))
    await scheduler.sleep.upsert_plan(_night(start="22:00", end="07:00"))
    assert scheduler.next_runs() == ({"r1": _at(expected)} if expected else {})


async def test_next_run_looks_past_a_near_occurrence_that_is_asleep(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _ = await _make(hass, freezer)
    monthly = _rule(repeat="monthly", month_day=21, weekdays=[], start="10:00", end="11:00")
    await scheduler.upsert(_rotation(rules=[monthly]))
    # 21 December is a Monday and asleep all day, 21 January a Thursday.
    mondays = [{"days": [0], "start": "00:00", "end": "23:59"}]
    await scheduler.sleep.upsert_plan(_night(windows=mondays))
    assert scheduler.next_runs() == {"r1": _at("2027-01-21 10:00")}
