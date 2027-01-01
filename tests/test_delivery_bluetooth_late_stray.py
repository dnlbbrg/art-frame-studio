"""Probe: one stray cloud report during a temporary show."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from freezegun.api import FrozenDateTimeFactory
import pytest
from pytest_homeassistant.common import async_fire_time_changed

from custom_components.artframe_studio.const import RESTORE_RECHECK_SECONDS
from custom_components.artframe_studio.models import Delivery, DeliveryPhase

from .delivery_bluetooth_support import Link, bluetooth_no_waits, offline  # noqa: F401
from .delivery_support import Env, delivery_fast_sleep  # noqa: F401
from .eviction_support import eviction_env  # noqa: F401


async def _shown(env: Env, link: Link, seed: int, **kwargs: Any) -> tuple[Delivery, dict[str, Any]]:
    link.frame.state, link.frame.script = 0, [1, 1, 2]
    sent = await env.send(seed, **kwargs)
    await env.settle()
    done, entry = env.get(sent), env.frame.album[0]
    assert done.phase is DeliveryPhase.SHOWN
    assert link.frame.shown == entry["index"]
    return done, entry


async def _names(env: Env, key: str) -> None:
    env.frame.displayed = key
    await env.coordinator.async_refresh()
    await env.settle()


async def _later(env: Env, freezer: FrozenDateTimeFactory, seconds: float) -> None:
    freezer.tick(timedelta(seconds=seconds))
    async_fire_time_changed(env.hass)
    await env.settle()


@pytest.mark.parametrize("stray", [False, True])
async def test_one_stray_report_does_not_keep_the_temporary_picture(
    make: Any, freezer: FrozenDateTimeFactory, stray: bool
) -> None:
    env, link = await offline(make)
    await env.queue.resume_after_restart()  # listens to the regular refreshes, as in a real start
    old = env.frame.displayed
    assert old is not None
    first, _ = await _shown(env, link, 1)
    _, temporary = await _shown(env, link, 2, temporary_seconds=3600)
    link.frame.state, link.frame.script = 0, [1, 1, 2]
    if stray:
        # One poll names another album picture, the next one the old picture again.
        await _names(env, env.frame.album[-1]["key"])
        await _names(env, old)

    await _later(env, freezer, 3601)
    for _ in range(3):
        await _later(env, freezer, RESTORE_RECHECK_SECONDS + 1)

    restored = [d.image_id for d in env.queue.history() if d.source == "restore"]
    on_display = "temporary" if link.frame.shown == temporary["index"] else "previous"
    assert (restored, on_display) == ([first.image_id], "previous")
    await env.queue.async_unload()
