"""Change now and the run state: what a restart, a sleep and an empty album keep (#18)."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import Event, HomeAssistant
from homeassistant.util import dt as dt_util
import pytest

from custom_components.artframe_studio.const import EVENT_SLEEP_ENDED

from .test_scheduler import (
    _make,
    _night,
    _rotation,
    _unload_schedulers,  # noqa: F401
)
from .test_scheduler_change_now import _ok
from .test_scheduler_sleep import _tick_at


async def test_the_new_interval_and_the_ended_pause_survive_a_restart(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _ = await _make(hass, freezer)
    await scheduler.upsert(_rotation(interval_minutes=60))
    await scheduler.tick()
    await scheduler.pause_frame("F1", dt_util.utcnow() + timedelta(hours=3))
    freezer.tick(timedelta(minutes=10))
    asked = dt_util.utcnow()
    assert await scheduler.change_now("r1") == _ok("F1")
    restarted, _ = await _make(hass, freezer, started=False)
    assert restarted._last_run == {"r1:F1": asked}
    assert restarted.paused_until("F1") is None


@pytest.mark.parametrize("calls", [0, 1, 2])
async def test_changes_skipped_before_the_request_still_count_at_wake(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, calls: int
) -> None:
    scheduler, _ = await _make(hass, freezer)
    await scheduler.sleep.upsert_plan(_night("22:00", "08:00"))
    await scheduler.upsert(_rotation(interval_minutes=60))
    ended: list[Event] = []
    hass.bus.async_listen(EVENT_SLEEP_ENDED, ended.append)
    await _tick_at(scheduler, freezer, "2026-12-14 21:30:00")
    await _tick_at(scheduler, freezer, "2026-12-14 22:00:00")
    # The slots 22:30 to 07:30 are ten. A change at wake or on request serves one of them.
    for text in ("2026-12-15 03:30:00", "2026-12-15 07:30:00")[2 - calls :]:
        freezer.move_to(f"{text}+00:00")
        assert await scheduler.change_now("r1") == _ok("F1")
    missed = dict(scheduler._missed)
    await _tick_at(scheduler, freezer, "2026-12-15 08:00:00")
    await hass.async_block_till_done()
    # calls 1: 9 before 07:30. calls 2: 22:30 to 02:30 (5), then 04:30 to 06:30 (3).
    assert [e.data["skipped"] for e in ended] == [{0: 9, 1: 9, 2: 8}[calls]]
    assert bool(missed) is bool(calls)
    assert scheduler._missed == {}


async def test_the_count_kept_before_a_request_survives_a_restart(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _ = await _make(hass, freezer)
    await scheduler.sleep.upsert_plan(_night("10:00", "14:00"))
    await scheduler.upsert(_rotation(interval_minutes=30))
    await scheduler.tick()
    freezer.tick(timedelta(hours=1))
    await scheduler.change_now("r1")
    assert scheduler._missed["r1:F1"][0] > 0
    restarted, _ = await _make(hass, freezer, started=False)
    assert restarted._missed == scheduler._missed


async def test_a_slideshow_without_a_picture_has_a_next_change_again(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    albums: dict[str, list[str]] = {"A": []}
    scheduler, _ = await _make(hass, freezer, albums=albums)
    await scheduler.upsert(_rotation(interval_minutes=60))
    await scheduler.tick()
    assert scheduler.next_runs().get("r1") is None
    albums["A"].append("i1")
    assert await scheduler.change_now("r1") == _ok("F1")
    assert scheduler.next_runs().get("r1") is not None


async def test_a_wall_changed_on_request_stays_in_step(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    devices = ("F1", "F2")
    scheduler, queues = await _make(hass, freezer, devices=devices, places={"w": list(devices)})
    await scheduler.upsert(_rotation(target_type="place", target_id="w", interval_minutes=60))
    submit = queues["F1"].submit

    async def slow(*args: Any, **kwargs: Any) -> Any:
        sent = await submit(*args, **kwargs)
        freezer.tick(timedelta(seconds=4))  # past the second of the minute tick
        return sent

    queues["F1"].submit = slow  # type: ignore[method-assign]
    freezer.move_to("2026-12-14 12:00:18+00:00")
    assert await scheduler.change_now("r1") == _ok(*devices)
    await _tick_at(scheduler, freezer, "2026-12-14 13:00:20")
    assert [len(queues[d].submitted) for d in devices] == [2, 2]
