"""The next change of a frame costs no minute by minute walk through a sleeping week."""

from __future__ import annotations

from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
import pytest

from custom_components.artframe_studio.sleep_windows import windows_cover_week

from .test_scheduler import _make, _night, _rotation, _unload_schedulers  # noqa: F401
from .test_scheduler_rules import _rule


@pytest.mark.parametrize(
    ("sleep", "rules", "most"),
    [
        (("00:00", "00:00"), [], 0),
        (("22:00", "07:00"), [_rule(start="23:00", end="23:30")], 8 * 30),
    ],
)
async def test_a_frame_that_never_wakes_for_a_rotation_is_told_cheaply(
    hass: HomeAssistant,
    freezer: FrozenDateTimeFactory,
    sleep: tuple[str, str],
    rules: list[Any],
    most: int,
) -> None:
    scheduler, _ = await _make(hass, freezer)
    await scheduler.upsert(_rotation(interval_minutes=60, rules=rules))
    await scheduler.sleep.upsert_plan(_night(*sleep))
    real, asked = scheduler.sleep.asleep, []

    def asleep(*args: Any, **kwargs: Any) -> bool:
        asked.append(None)
        return real(*args, **kwargs)

    scheduler.sleep.asleep = asleep  # type: ignore[method-assign]
    assert scheduler.next_runs() == {}
    assert len(asked) <= most


@pytest.mark.parametrize(
    ("windows", "covered"),
    [
        ([([0, 1, 2, 3, 4, 5, 6], "00:00", "00:00")], True),
        ([([0, 1, 2, 3, 4, 5, 6], "07:00", "07:00")], True),
        (
            [([0, 1, 2, 3, 4, 5, 6], "07:00", "22:00"), ([0, 1, 2, 3, 4, 5, 6], "22:00", "07:00")],
            True,
        ),
        ([([0, 1, 2, 3, 4, 5, 6], "00:00", "23:59")], False),
        ([([0, 1, 2, 3, 4, 5], "00:00", "00:00")], False),
        # Sunday night runs into Monday morning.
        ([([0, 1, 2, 3, 4, 5], "12:00", "12:00"), ([6], "12:00", "12:00")], True),
        ([], False),
    ],
)
def test_windows_cover_week(windows: list[tuple[list[int], str, str]], covered: bool) -> None:
    plan = [{"days": d, "start": s, "end": e} for d, s, e in windows]
    assert windows_cover_week(plan) is covered
