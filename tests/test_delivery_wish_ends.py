"""The place of a picture sent to be kept is free again once the picture does not come."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from datetime import timedelta
from typing import Any
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
import pytest

from custom_components.artframe_studio.const import PRIORITY_MANUAL, PRIORITY_SCHEDULE
from custom_components.artframe_studio.delivery_restore import SOURCE_TURN
from custom_components.artframe_studio.library_errors import LibraryError
from custom_components.artframe_studio.models import Delivery, DeliveryPhase

from .delivery_support import (
    Env,
    delivery_env,  # noqa: F401
    delivery_fast_sleep,  # noqa: F401
)
from .test_delivery import _block_worker

P = DeliveryPhase


@pytest.fixture(name="busy")
async def busy_worker(env: Env) -> AsyncIterator[Any]:
    """Hold the worker in the upload of another picture, until the test is over."""
    gates: list[asyncio.Event] = []

    async def hold() -> None:
        gates.append((await _block_worker(env))[0])

    yield hold
    for gate in gates:
        gate.set()
    await env.settle()


async def scheduled(env: Env, seed: int, source: str = "schedule") -> Delivery:
    """Queue a change of a slideshow, which a newer send replaces."""
    return await env.send(seed, priority=PRIORITY_SCHEDULE, source=source)


@pytest.mark.parametrize("source", ["schedule", SOURCE_TURN])
async def test_a_replaced_delivery_ends_its_wish(env: Env, busy: Any, source: str) -> None:
    await busy()
    sync_map = env.queue.sync.map
    await sync_map.want((await env.image(2)).id)
    waiting = await scheduled(env, 2, source)
    assert list(sync_map.wanted) == [waiting.image_id]
    await env.send(3)
    assert (env.phase(waiting), sync_map.wanted) == (P.CANCELLED, {})


async def test_a_newer_send_of_the_same_picture_goes_on_with_the_wish(env: Env, busy: Any) -> None:
    await busy()
    sync_map = env.queue.sync.map
    await sync_map.want((await env.image(2)).id)
    waiting = await scheduled(env, 2)
    newer = await env.send(2)
    assert (env.phase(waiting), list(sync_map.wanted)) == (P.CANCELLED, [newer.image_id])
    assert await env.queue.cancel(newer.id)
    assert sync_map.wanted == {}


async def test_a_picture_later_in_the_same_send_keeps_its_wish(env: Env, busy: Any) -> None:
    """The first one replaces the slideshow's copy of the second, which is sent right after."""
    await busy()
    sync_map = env.queue.sync.map
    waiting = await scheduled(env, 2)
    other = await env.image(3)
    await sync_map.want(other.id)
    await sync_map.want(waiting.image_id)
    await env.send(3)
    assert env.phase(waiting) is P.CANCELLED
    await env.send(2)
    assert sorted(sync_map.wanted) == sorted([other.id, waiting.image_id])


async def test_the_wish_lasts_while_another_send_brings_the_picture(env: Env, busy: Any) -> None:
    await busy()
    sync_map = env.queue.sync.map
    await sync_map.want((await env.image(2)).id)
    first, second = await env.send(2), await env.send(2)
    assert await env.queue.cancel(first.id)
    assert list(sync_map.wanted) == [second.image_id]
    assert await env.queue.cancel(second.id)
    assert sync_map.wanted == {}


@pytest.mark.parametrize("before", [True, False])
async def test_a_picture_that_arrived_keeps_its_wish_until_the_next_listing(
    env: Env, busy: Any, freezer: FrozenDateTimeFactory, before: bool
) -> None:
    """Only one that arrived after the wish counts: an older one may be gone from the frame."""
    sync_map = env.queue.sync.map
    image = await env.image(2)
    if not before:
        await sync_map.want(image.id)
    await env.send(2)
    await env.settle()
    freezer.tick(timedelta(seconds=1))
    if before:
        await sync_map.want(image.id)
    await busy()
    again = await scheduled(env, 2, SOURCE_TURN)
    await env.send(3)
    assert env.phase(again) is P.CANCELLED
    assert list(sync_map.wanted) == ([] if before else [image.id])


@pytest.mark.parametrize("error", ["cancelled", "asleep"])
async def test_whoever_cancels_ends_the_wish(env: Env, busy: Any, error: str) -> None:
    await busy()
    sync_map = env.queue.sync.map
    await sync_map.want((await env.image(2)).id)
    waiting = await env.send(2)
    assert await env.queue.cancel(waiting.id, error=error)
    assert sync_map.wanted == {}


async def test_a_cancel_of_the_running_delivery_ends_the_wish_at_once(env: Env) -> None:
    sync_map = env.queue.sync.map
    image = await env.image(1)
    await sync_map.want(image.id)
    variant, left = env.library.variant, []

    async def then_cancel(*args: object) -> object:
        assert await env.queue.cancel(env.queue.current().id)
        left.append(dict(sync_map.wanted))
        return await variant(*args)

    env.library.variant = then_cancel  # type: ignore[method-assign, assignment]
    done = await env.queue.submit(image.id, priority=PRIORITY_MANUAL, source="panel")
    await env.settle()
    assert (env.phase(done), left) == (P.CANCELLED, [{}])


async def test_a_cancel_a_restart_cut_off_ends_the_wish(env: Env) -> None:
    image = await env.image(1)
    await env.queue.sync.map.want(image.id)
    with patch.object(env.queue, "_ensure_worker"):
        waiting = await env.send(1)
    env.queue._ctx[waiting.id]["cancel"] = "cancelled"
    await env.queue._save()
    await env.queue.async_unload()
    env.build_queue()
    await env.queue.resume_after_restart()
    assert env.phase(waiting) is P.CANCELLED
    assert env.queue.sync.map.wanted == {}


async def test_an_expired_delivery_keeps_its_wish_for_send_again(
    env: Env, busy: Any, freezer: FrozenDateTimeFactory
) -> None:
    await busy()
    sync_map = env.queue.sync.map
    await sync_map.want((await env.image(2)).id)
    waiting = await env.send(2)
    freezer.tick(timedelta(minutes=31))
    await env.send(3)
    assert env.phase(waiting) is P.EXPIRED
    assert list(sync_map.wanted) == [waiting.image_id]


async def not_arrived(env: Env, busy: Any, freezer: FrozenDateTimeFactory, phase: P) -> Delivery:
    """Send a picture to be kept that fails or expires, then keep the worker busy."""
    await env.queue.sync.map.want((await env.image(2)).id)
    if phase is P.FAILED:
        with patch.object(env.library, "variant", side_effect=LibraryError("broken")):
            sent = await env.send(2, source="panel")
            await env.settle()
        await busy()
    else:
        await busy()
        sent = await env.send(2, source="panel")
        freezer.tick(timedelta(minutes=31))
        await env.send(3)
    assert env.phase(sent) is phase
    return sent


@pytest.mark.parametrize("phase", [P.FAILED, P.EXPIRED])
@pytest.mark.parametrize(
    ("source", "error"),
    [
        ("schedule", "superseded"),
        (SOURCE_TURN, "superseded"),
        ("schedule", "asleep"),
        (SOURCE_TURN, "asleep"),
        ("service", "cancelled"),
    ],
)
async def test_a_cancelled_send_of_no_person_leaves_the_wish_for_send_again(
    env: Env, busy: Any, freezer: FrozenDateTimeFactory, phase: P, source: str, error: str
) -> None:
    sent = await not_arrived(env, busy, freezer, phase)
    change = await scheduled(env, 2, source)
    if error == "superseded":
        await env.send(4)
    else:
        assert await env.queue.cancel(change.id, error=error)
    assert (env.phase(change), env.get(change).error) == (P.CANCELLED, error)
    assert list(env.queue.sync.map.wanted) == [sent.image_id]


@pytest.mark.parametrize("phase", [P.FAILED, P.EXPIRED])
async def test_a_cancelled_send_again_ends_the_wish(
    env: Env, busy: Any, freezer: FrozenDateTimeFactory, phase: P
) -> None:
    await not_arrived(env, busy, freezer, phase)
    again = await env.send(2, source="panel")
    assert await env.queue.cancel(again.id)
    assert env.queue.sync.map.wanted == {}


async def test_a_delivery_that_failed_before_the_wish_does_not_hold_it(
    env: Env, busy: Any, freezer: FrozenDateTimeFactory
) -> None:
    sent = await not_arrived(env, busy, freezer, P.FAILED)
    sync_map = env.queue.sync.map
    await sync_map.unwant([sent.image_id])
    freezer.tick(timedelta(seconds=1))
    await sync_map.want(sent.image_id)
    change = await scheduled(env, 2)
    assert await env.queue.cancel(change.id)
    assert sync_map.wanted == {}
