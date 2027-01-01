"""Probe: the picture Bluetooth brought before is chosen again while the next one is on its way."""

from __future__ import annotations

from typing import Any
from unittest.mock import patch

import pytest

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


@pytest.mark.parametrize("back", [False, True])
@pytest.mark.parametrize("chosen", ["other", "first"])
async def test_a_picture_chosen_in_the_app_replaces_the_one_on_its_way(
    make: Any, chosen: str, back: bool
) -> None:
    env, link = await offline(make)
    await env.queue.resume_after_restart()
    _, first = await _shown(env, link, 1)
    await _names(env, first["key"])  # the cloud caught up
    between, other = env.frame.album[-1], env.frame.album[-2]
    link.frame.shown = between["index"]  # somebody picks an older picture in the app
    await _names(env, between["key"])

    choice = {"first": first, "other": other}[chosen]
    link.reachable = False  # Bluetooth misses the frame after the upload
    polls = 0
    confirm_poll = env.queue._confirm_poll

    async def poll(*args: Any) -> Any:
        nonlocal polls
        polls += 1
        if polls == 2:  # and now somebody picks this one in the app
            env.frame.displayed, link.frame.shown = choice["key"], choice["index"]
            link.reachable = back
        return await confirm_poll(*args)

    with patch.object(env.queue, "_confirm_poll", poll):
        sent = await env.send(2)
        await env.settle()
    assert (env.get(sent).phase, link.frame.shown) == (DeliveryPhase.REPLACED, choice["index"])
    await env.queue.async_unload()
