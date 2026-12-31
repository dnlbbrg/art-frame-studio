"""Change now for a slideshow that steps through the frame's own pictures (#18)."""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from contextlib import nullcontext
from datetime import timedelta
from typing import Any
from unittest.mock import AsyncMock

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.util import dt as dt_util
import pytest
from pytest_homeassistant.common import async_fire_time_changed

from custom_components.artframe_studio.api.errors import ApiNotSentError
from custom_components.artframe_studio.const import RESTORE_RECHECK_SECONDS, RESTORE_RETRY_SECONDS
from custom_components.artframe_studio.models import DeliveryPhase as P
from custom_components.artframe_studio.scheduler import RotationScheduler

from .delivery_support import Env, delivery_env, delivery_fast_sleep  # noqa: F401
from .rule_support import times
from .test_scheduler import (
    _make,
    _rotation,
    _unload_schedulers,  # noqa: F401
)
from .test_scheduler_change_now import MORNING, _no, _ok, _sent
from .test_scheduler_change_now_queue import _real

# ------------------------------------------------------------- rule 7: the frame's own pictures


async def _stepper(
    hass: HomeAssistant,
    freezer: FrozenDateTimeFactory,
    *,
    count: int | None = None,
    can: bool = True,
    error: bool = False,
    command: bool = True,
) -> tuple[RotationScheduler, list[str], dict[str, Any]]:
    steps: list[str] = []

    async def step(device_id: str) -> None:
        if error:
            raise HomeAssistantError("no")
        steps.append(device_id)

    scheduler, queues = await _make(
        hass,
        freezer,
        step=step if command else None,
        can_step=lambda _d: can,
        album_count=lambda _d: count,
    )
    # A step goes past the queue and only tells it about a temporary show.
    queues["F1"].holding_restore = nullcontext  # type: ignore[attr-defined]
    queues["F1"].end_show = AsyncMock()  # type: ignore[attr-defined]
    await scheduler.upsert(
        _rotation(source="frame", order="sequential", album_id="", **times(MORNING))
    )
    return scheduler, steps, queues


async def test_the_frames_own_pictures_step_once(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, steps, queues = await _stepper(hass, freezer)
    assert await scheduler.change_now("r1") == _ok("F1")
    assert steps == ["F1"]
    assert _sent(queues["F1"]) == []
    assert scheduler._last_run["r1:F1"] == dt_util.utcnow()


@pytest.mark.parametrize(
    "options", [{"can": False}, {"command": False}, {"count": 1}], ids=["can", "command", "count"]
)
async def test_a_frame_that_cannot_step_says_so(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, options: dict[str, Any]
) -> None:
    scheduler, steps, _ = await _stepper(hass, freezer, **options)
    assert await scheduler.change_now("r1") == _no("cannot_step")
    assert steps == []


async def test_a_step_waits_for_no_delivery(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, steps, queues = await _stepper(hass, freezer)
    queues["F1"].current = lambda: queues["F1"]._delivery("x", 0, "schedule")  # type: ignore[method-assign]
    assert await scheduler.change_now("r1") == _no("busy")
    assert steps == []


async def test_a_failed_step_is_reported(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _, _ = await _stepper(hass, freezer, error=True)
    assert await scheduler.change_now("r1") == _no("failed")
    assert scheduler._last_run == {}


async def _real_stepper(
    hass: HomeAssistant, env: Env, step: Callable[[str], Awaitable[None]] | None = None
) -> tuple[RotationScheduler, str]:
    """Return a scheduler whose slideshow steps the frame of the real queue."""
    scheduler, device, _ = await _real(hass, env)

    async def nothing(_device_id: str) -> None:
        return None

    scheduler._step_frame, scheduler._can_step = step or nothing, lambda _d: True
    await scheduler.upsert(
        _rotation(target_id=device, source="frame", order="sequential", album_id="")
    )
    return scheduler, device


async def _later(hass: HomeAssistant, env: Env, freezer: FrozenDateTimeFactory, secs: int) -> None:
    freezer.tick(timedelta(seconds=secs))
    async_fire_time_changed(hass)
    await env.settle()


async def _show(env: Env) -> None:
    await env.send(1)
    await env.settle()
    await env.send(2, temporary_seconds=60)
    await env.settle()


def _restores(env: Env) -> list[P]:
    return [d.phase for d in env.queue.history() if d.source == "restore"]


async def test_a_step_ends_a_show_whose_restore_waits_for_another_try(
    hass: HomeAssistant, env: Env, freezer: FrozenDateTimeFactory
) -> None:
    freezer.move_to("2026-12-14 12:00:00+00:00")
    scheduler, device = await _real_stepper(hass, env)
    await _show(env)
    env.frame.upload_errors = [ApiNotSentError("offline")]
    await _later(hass, env, freezer, 61)
    assert _restores(env) == [P.FAILED]
    assert await scheduler.change_now("r1") == _ok(device)
    await _later(hass, env, freezer, RESTORE_RETRY_SECONDS + 1)
    assert _restores(env) == [P.FAILED]
    await scheduler.async_unload()


async def test_another_try_of_a_restore_waits_for_the_step(
    hass: HomeAssistant, env: Env, freezer: FrozenDateTimeFactory
) -> None:
    freezer.move_to("2026-12-14 12:00:00+00:00")

    async def slow(_device_id: str) -> None:
        await _later(hass, env, freezer, RESTORE_RETRY_SECONDS + 1)

    scheduler, device = await _real_stepper(hass, env, slow)
    await _show(env)
    env.frame.upload_errors = [ApiNotSentError("offline")]
    await _later(hass, env, freezer, 61)
    assert _restores(env) == [P.FAILED]
    assert await scheduler.change_now("r1") == _ok(device)
    await _later(hass, env, freezer, RESTORE_RETRY_SECONDS + 1)
    assert _restores(env) == [P.FAILED]
    await scheduler.async_unload()


@pytest.mark.parametrize("works", [True, False])
async def test_a_restore_that_comes_due_during_the_step_waits_for_it(
    hass: HomeAssistant, env: Env, freezer: FrozenDateTimeFactory, works: bool
) -> None:
    freezer.move_to("2026-12-14 12:00:00+00:00")

    async def slow(_device_id: str) -> None:
        await _later(hass, env, freezer, 61)
        if not works:
            raise HomeAssistantError("no")

    scheduler, device = await _real_stepper(hass, env, slow)
    await _show(env)
    assert await scheduler.change_now("r1") == (_ok(device) if works else _no("failed", device))
    assert _restores(env) == []
    # A step that failed changed nothing: the picture from before the show still comes back.
    await _later(hass, env, freezer, RESTORE_RECHECK_SECONDS + 1)
    assert _restores(env) == ([] if works else [P.SHOWN])
    await scheduler.async_unload()


async def test_a_step_cancels_a_restore_submitted_meanwhile(
    hass: HomeAssistant, env: Env, freezer: FrozenDateTimeFactory
) -> None:
    freezer.move_to("2026-12-14 12:00:00+00:00")
    gate = asyncio.Event()
    variant = env.library.variant

    async def held(*args: Any, **kwargs: Any) -> tuple[str, bytes]:
        await gate.wait()
        return await variant(*args, **kwargs)

    async def restoring(_device_id: str) -> None:
        env.library.variant = held  # type: ignore[method-assign]
        await env.queue.restore()

    scheduler, device = await _real_stepper(hass, env, restoring)
    await _show(env)
    assert await scheduler.change_now("r1") == _ok(device)
    gate.set()
    await env.settle()
    assert _restores(env) == [P.CANCELLED]
    await scheduler.async_unload()


async def test_a_restore_already_polling_the_frame_waits_for_the_step(
    hass: HomeAssistant, env: Env, freezer: FrozenDateTimeFactory
) -> None:
    freezer.move_to("2026-12-14 12:00:00+00:00")
    polling, polled = asyncio.Event(), asyncio.Event()

    async def stepping(_device_id: str) -> None:
        polled.set()
        await env.settle()  # the restore goes on while the step is still under way

    scheduler, device = await _real_stepper(hass, env, stepping)
    await _show(env)
    coordinator = env.queue._coordinator
    poll = coordinator.poll

    async def held() -> Any:
        polling.set()
        await polled.wait()
        return await poll()

    coordinator.poll = held  # type: ignore[method-assign]
    freezer.tick(timedelta(seconds=61))
    async_fire_time_changed(hass)
    await polling.wait()
    assert await scheduler.change_now("r1") == _ok(device)
    await env.settle()
    assert _restores(env) == []
    await scheduler.async_unload()


@pytest.mark.parametrize("what", ["deleted", "switched off"])
async def test_a_slideshow_gone_during_a_step_leaves_the_next_frame_alone(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, what: str
) -> None:
    steps: list[str] = []

    async def step(device_id: str) -> None:
        steps.append(device_id)
        if what == "deleted":
            await scheduler.delete("r1")
        else:
            await scheduler.set_enabled("r1", False)

    devices = ("F1", "F2")
    scheduler, queues = await _make(
        hass,
        freezer,
        devices=devices,
        places={"w": list(devices)},
        step=step,
        can_step=lambda _d: True,
    )
    for queue in queues.values():
        queue.holding_restore = nullcontext  # type: ignore[attr-defined]
        queue.end_show = AsyncMock()  # type: ignore[attr-defined]
    await scheduler.upsert(
        _rotation(
            source="frame", order="sequential", album_id="", target_type="place", target_id="w"
        )
    )
    assert await scheduler.change_now("r1") == [*_ok("F1"), *_no("failed", "F2")]
    assert steps == ["F1"]


async def test_the_show_a_step_ended_stays_ended_after_a_restart(
    hass: HomeAssistant, env: Env, freezer: FrozenDateTimeFactory
) -> None:
    freezer.move_to("2026-12-14 12:00:00+00:00")
    scheduler, device = await _real_stepper(hass, env)
    await _show(env)
    assert await scheduler.change_now("r1") == _ok(device)
    # No unload first: it would save once more and hide a missing save.
    old = env.queue
    env.build_queue()
    await env.queue.resume_after_restart()
    assert env.queue.show_until() is None
    await _later(hass, env, freezer, 61)
    assert _restores(env) == []
    await env.queue.async_unload()
    await old.async_unload()
    await scheduler.async_unload()


async def test_a_step_ends_a_temporary_show_for_good(
    hass: HomeAssistant,
    env: Env,
    freezer: FrozenDateTimeFactory,
) -> None:
    freezer.move_to("2026-12-14 12:00:00+00:00")
    scheduler, device, _ = await _real(hass, env)

    async def step(_device_id: str) -> None:
        return None

    scheduler._step_frame, scheduler._can_step = step, lambda _d: True
    await scheduler.upsert(
        _rotation(target_id=device, source="frame", order="sequential", album_id="")
    )
    await env.send(1)
    await env.settle()
    await env.send(2, temporary_seconds=60)
    await env.settle()
    assert await scheduler.change_now("r1") == _ok(device)
    assert env.queue.show_until() is None
    freezer.tick(timedelta(minutes=5))
    async_fire_time_changed(hass)
    await env.settle()
    assert [d for d in env.queue.history() if d.source == "restore"] == []
    await scheduler.async_unload()
