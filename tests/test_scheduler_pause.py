"""Tests for how a hand send, a temporary show and a new slideshow pause the rotation."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
import pytest

from custom_components.artframe_studio.const import PRIORITY_MANUAL, PRIORITY_SCHEDULE
from custom_components.artframe_studio.models import DeliveryPhase

from .rule_support import times, window
from .test_scheduler import (
    ALL_DAYS,
    FakeQueue,
    _make,
    _rotation,
    _unload_schedulers,  # noqa: F401
)


def _show(queue: FakeQueue, shown: tuple[datetime, str] | None) -> None:
    """Play a temporary show on the queue: (when it ends, the picture it restores), or none."""
    queue.show_until = lambda: shown[0] if shown else None  # type: ignore[method-assign]


async def test_manual_takeover_inside_a_rule_pauses_one_interval(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(_rotation(**times(window([0, 1], "08:00", "18:00", "A"))))
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 1
    # A manual send shows up in the queue history.
    freezer.tick(timedelta(minutes=20))
    queues["F1"].add_history("manual", PRIORITY_MANUAL)
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 1
    # The rule runs for hours: the pause is one interval, not the way to the next start.
    freezer.tick(timedelta(minutes=10))
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 1
    freezer.tick(timedelta(minutes=6))
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 2


async def test_manual_takeover_outside_a_rule_pauses_until_it_starts(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(_rotation(**times(window([0, 1], "08:00", "18:00", "A"))))
    freezer.move_to("2026-12-14 20:00:00+00:00")
    queues["F1"].add_history("manual", PRIORITY_MANUAL)
    await scheduler.tick()
    freezer.move_to("2026-12-15 07:59:00+00:00")
    await scheduler.tick()
    assert queues["F1"].submitted == []
    # Tuesday 08:00 opens the next window.
    freezer.move_to("2026-12-15 08:00:00+00:00")
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 1


def _day(hour: int, minute: int = 0, day: int = 14) -> datetime:
    return datetime(2026, 12, day, hour, minute, tzinfo=dt_util.UTC)


@pytest.mark.parametrize(
    ("windows", "sent", "until"),
    [
        # Touching rules: a send inside holds one interval, also when the next rule starts sooner.
        (
            [("08:00", "12:00"), ("12:00", "22:00")],
            _day(9, 30),
            _day(10, 30),
        ),
        # Between two rules the pause ends when the next one starts.
        (
            [("08:00", "10:00"), ("12:00", "22:00")],
            _day(10, 30),
            _day(12),
        ),
        # Back to back around the clock there is no gap: one interval.
        (
            [("06:00", "18:00"), ("18:00", "06:00")],
            _day(9, 58),
            _day(10, 58),
        ),
        # The earliest start counts, whatever the order of the rules.
        (
            [("10:00", "12:00"), ("08:00", "09:00")],
            _day(7),
            _day(8),
        ),
    ],
)
async def test_manual_takeover_waits_for_the_next_rule_start(
    hass: HomeAssistant,
    freezer: FrozenDateTimeFactory,
    windows: list[tuple[str, str]],
    sent: datetime,
    until: datetime,
) -> None:
    scheduler, _ = await _make(hass, freezer)
    spans = [window(ALL_DAYS, s, e, "A") for s, e in windows]
    await scheduler.upsert(_rotation(**times(*spans), interval_minutes=60))
    await scheduler.manual_takeover("F1", sent)
    assert scheduler.paused_until("F1", sent) == until


async def test_a_temporary_show_outlasts_the_rotation_interval(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(_rotation(interval_minutes=60))
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 1
    # The user shows a picture for three hours: the frame holds it for as long.
    ends = dt_util.utcnow() + timedelta(hours=3)
    freezer.tick(timedelta(minutes=10))
    queues["F1"].add_history("service", PRIORITY_MANUAL)
    _show(queues["F1"], (ends, "before"))
    await scheduler.tick()
    next_change = scheduler.next_run_for_frame("F1")
    assert next_change is not None
    assert next_change[0] == ends
    for _ in range(3 * 60 - 20):
        freezer.tick(timedelta(minutes=1))
        await scheduler.tick()
    assert len(queues["F1"].submitted) == 1
    # Even at and after the end the hold stays until the restore removed the show.
    freezer.move_to(ends + timedelta(minutes=2))
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 1
    _show(queues["F1"], None)
    freezer.tick(timedelta(minutes=1))
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 2


async def test_a_window_that_opens_during_a_temporary_show_waits_for_it(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(
        _rotation(interval_minutes=60, **times(window(ALL_DAYS, "13:00", "18:00", "A")))
    )
    queues["F1"].add_history("service", PRIORITY_MANUAL)
    _show(queues["F1"], (dt_util.utcnow() + timedelta(hours=2), "before"))
    await scheduler.tick()
    freezer.move_to("2026-12-14 13:00:00+00:00")
    await scheduler.tick()
    freezer.move_to("2026-12-14 13:59:00+00:00")
    await scheduler.tick()
    assert queues["F1"].submitted == []
    _show(queues["F1"], None)
    freezer.tick(timedelta(minutes=1))
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 1


@pytest.mark.parametrize("ticks_between", [True, False])
async def test_a_send_from_before_a_slideshow_is_set_up_pauses_nothing(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, ticks_between: bool
) -> None:
    scheduler, queues = await _make(hass, freezer)
    freezer.tick(timedelta(minutes=1))
    queues["F1"].add_history("service", PRIORITY_MANUAL)
    if ticks_between:
        await scheduler.tick()
    freezer.tick(timedelta(hours=1))
    await scheduler.upsert(
        _rotation(interval_minutes=60, **times(window(ALL_DAYS, "08:00", "22:00", "A")))
    )
    await scheduler.tick()
    assert scheduler.paused_until("F1") is None
    assert len(queues["F1"].submitted) == 1


async def test_a_frame_with_an_old_send_joins_a_running_wall_without_a_pause(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer, devices=("F1", "F2"), places={"P": ["F1"]})
    await scheduler.upsert(_rotation(target_type="place", target_id="P"))
    freezer.tick(timedelta(minutes=1))
    queues["F2"].add_history("service", PRIORITY_MANUAL)
    await scheduler.tick()
    freezer.tick(timedelta(minutes=4))
    scheduler._places._members["P"] = ["F1", "F2"]  # type: ignore[attr-defined]
    await scheduler.tick()
    assert len(queues["F2"].submitted) == 1


async def test_a_resend_after_a_turn_does_not_pause_the_rotation(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(
        _rotation(interval_minutes=60, **times(window(ALL_DAYS, "08:00", "22:00", "A")))
    )
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 1
    freezer.tick(timedelta(minutes=20))
    queues["F1"].add_history("turn", PRIORITY_SCHEDULE)
    await scheduler.tick()
    assert scheduler.paused_until("F1") is None
    freezer.tick(timedelta(minutes=41))
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 2


@pytest.mark.parametrize(
    "sent_utc",
    [
        # The day before the spring switch (23 wall clock hours) and before the autumn one (25).
        datetime(2027, 3, 27, 11, 0, tzinfo=UTC),
        datetime(2027, 10, 30, 10, 0, tzinfo=UTC),
    ],
    ids=["spring", "autumn"],
)
async def test_a_manual_pause_lasts_one_dwell_in_real_time_across_a_dst_switch(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, sent_utc: datetime
) -> None:
    scheduler, _ = await _make(hass, freezer)
    await hass.config.async_set_time_zone("Europe/Berlin")
    await scheduler.upsert(_rotation(interval_minutes=1440))
    await scheduler.manual_takeover("F1", sent_utc)
    until = scheduler._paused["F1"]
    assert until is not None
    assert dt_util.as_utc(until) - sent_utc == timedelta(days=1)


@pytest.mark.parametrize(
    "phase", [DeliveryPhase.FAILED, DeliveryPhase.CANCELLED, DeliveryPhase.EXPIRED]
)
async def test_a_hand_send_that_never_reached_the_frame_pauses_nothing(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, phase: DeliveryPhase
) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(_rotation(interval_minutes=60))
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 1
    freezer.tick(timedelta(minutes=61))
    queues["F1"]._history.append(
        replace(queues["F1"]._delivery("x", PRIORITY_MANUAL, "panel"), phase=phase)
    )
    await scheduler.tick()
    assert scheduler.paused_until("F1") is None
    assert len(queues["F1"].submitted) == 2
