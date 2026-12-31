"""Change now with a queue: temporary shows, later ticks and the frame's own pictures (#18)."""

from __future__ import annotations

import asyncio
from datetime import timedelta
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store
import pytest
from pytest_homeassistant.common import async_fire_time_changed

from custom_components.artframe_studio.api.limiter import RequestLimiter
from custom_components.artframe_studio.const import (
    PRIORITY_SCHEDULE,
)
from custom_components.artframe_studio.models import DeliveryPhase as P
from custom_components.artframe_studio.scheduler import RotationScheduler

from .conditions_support import make_engine
from .delivery_support import Env, delivery_env, delivery_fast_sleep  # noqa: F401
from .fakes import pattern
from .rule_support import entity_condition, times, window
from .sleep_support import make_sleep
from .test_scheduler import (
    ALL_DAYS,
    FakePlaces,
    QueuedQueue,
    _make,
    _night,
    _rotation,
    _unload_schedulers,  # noqa: F401
)
from .test_scheduler_change_now import MORNING, _ok

# ------------------------------------------- rules 5 and 6 with the real delivery queue


async def _real(
    hass: HomeAssistant, env: Env, **fields: Any
) -> tuple[RotationScheduler, str, list[str]]:
    """Return a scheduler on the real queue of one frame, with two pictures to draw."""
    await hass.config.async_set_time_zone("UTC")
    album = await env.library.create_album("A")
    ids = [
        (await env.library.add(pattern(seed), title=None, source="test", albums=[album.id])).id
        for seed in (10, 11)
    ]
    places = FakePlaces()
    store: Store[dict[str, Any]] = Store(hass, 1, "artframe_studio.rotations_now")
    device = env.info.device_id
    scheduler = RotationScheduler(
        hass,
        store,
        {device: env.queue},
        env.library,
        RequestLimiter(hass, 5000),
        places,  # type: ignore[arg-type]
        sleep=make_sleep(hass, store, places, [device]),
        conditions=make_engine(hass),
    )
    await scheduler.load()
    await scheduler.upsert(_rotation(target_id=device, album_id=album.id, **fields))
    return scheduler, device, ids


async def test_a_temporary_show_ends_and_nothing_old_comes_back(
    hass: HomeAssistant,
    env: Env,
    freezer: FrozenDateTimeFactory,
) -> None:
    freezer.move_to("2026-12-14 12:00:00+00:00")
    scheduler, device, ids = await _real(hass, env)
    await env.send(1)
    await env.settle()
    await env.send(2, temporary_seconds=60)
    await env.settle()
    assert env.queue.show_until() is not None
    assert await scheduler.change_now("r1") == _ok(device)
    await env.settle()
    assert env.queue.show_until() is None
    freezer.tick(timedelta(minutes=5))
    async_fire_time_changed(hass)
    await env.settle()
    assert [d for d in env.queue.history() if d.source == "restore"] == []
    assert env.frame_order()[-1].image_id in ids
    await scheduler.async_unload()


@pytest.mark.parametrize("why", ["outside its times and asleep", "condition"])
async def test_tick_after_tick_leaves_the_waiting_change_alone(
    hass: HomeAssistant,
    env: Env,
    freezer: FrozenDateTimeFactory,
    why: str,
) -> None:
    freezer.move_to("2026-12-14 12:00:00+00:00")
    fields: dict[str, Any] = (
        {"conditions": entity_condition("binary_sensor.off")}
        if why == "condition"
        else times(MORNING)
    )
    scheduler, device, ids = await _real(hass, env, **fields)
    if why != "condition":
        await scheduler.sleep.upsert_plan(_night("10:00", "14:00"))
    gate = asyncio.Event()
    upload = env.openapi.upload

    async def held(device_id: str, jpeg: bytes) -> None:
        await gate.wait()
        await upload(device_id, jpeg)

    env.openapi.upload = held  # type: ignore[method-assign]
    first = await env.send(1)
    await env.wait_phase(first, P.UPLOADING)
    assert await scheduler.change_now("r1") == _ok(device)
    change = env.queue.history()[-1]
    for _ in range(3):
        freezer.tick(timedelta(minutes=1))
        await scheduler.tick()
    assert env.phase(change) is P.QUEUED
    gate.set()
    await env.settle()
    assert env.phase(change) is P.SHOWN
    assert change.image_id in ids
    assert scheduler._pending == {}
    await scheduler.async_unload()


async def test_the_next_tick_of_another_slideshow_leaves_the_change_in_the_queue(
    hass: HomeAssistant, env: Env, freezer: FrozenDateTimeFactory
) -> None:
    freezer.move_to("2026-12-14 12:00:00+00:00")
    scheduler, device, ids = await _real(hass, env)
    gate = asyncio.Event()
    upload = env.openapi.upload

    async def held(device_id: str, jpeg: bytes) -> None:
        await gate.wait()
        await upload(device_id, jpeg)

    env.openapi.upload = held  # type: ignore[method-assign]
    first = await env.send(1)
    await env.wait_phase(first, P.UPLOADING)
    assert await scheduler.change_now("r1") == _ok(device)
    change = env.queue.history()[-1]
    other = await env.queue.submit(ids[0], priority=PRIORITY_SCHEDULE, source="schedule")
    assert env.phase(change) is P.QUEUED
    gate.set()
    await env.settle()
    assert env.phase(change) is P.SHOWN
    assert env.phase(other) is P.SHOWN
    await scheduler.async_unload()


async def test_an_older_queued_change_of_the_same_slideshow_is_no_longer_its_own(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer, queued=True)
    await scheduler.upsert(_rotation(**times(window(ALL_DAYS, "11:00", "12:05"))))
    await scheduler.tick()
    queue = queues["F1"]
    assert isinstance(queue, QueuedQueue)
    freezer.move_to("2026-12-14 12:30:00+00:00")
    await scheduler.change_now("r1")
    ran = dict(scheduler._last_run)
    assert scheduler._pending == {}
    await scheduler.tick()
    assert queue.cancelled == []
    assert scheduler._last_run == ran


async def test_switching_off_leaves_the_change_on_its_way(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer, queued=True)
    await scheduler.upsert(_rotation())
    await scheduler.change_now("r1")
    await scheduler.set_enabled("r1", False)
    await scheduler.delete("r1")
    assert isinstance(queues["F1"], QueuedQueue)
    assert queues["F1"].cancelled == []
