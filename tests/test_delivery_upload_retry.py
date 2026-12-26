"""An upload the cloud reports as failed, or leaves open, is tried again after a pause."""

from __future__ import annotations

import asyncio
from contextlib import nullcontext
from datetime import timedelta
from typing import Any
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
import pytest

from custom_components.artframe_studio.api.errors import (
    ApiBudgetError,
    ApiCommandError,
    ApiUnclearError,
    ApiUploadFailedError,
    FrameFullError,
)
from custom_components.artframe_studio.const import PRIORITY_SCHEDULE
from custom_components.artframe_studio.models import DeliveryPhase

from .delivery_support import Env, delivery_env, delivery_fast_sleep  # noqa: F401
from .eviction_support import album_ids, eviction_env, lists_fail_once, send_one  # noqa: F401
from .fakes import pattern

UNCLEAR = ApiUnclearError(190, "internal server error")

S3_DOWN = ApiUploadFailedError(
    190, "code=7304 message=S3 upload failed: dithering: s3 status=503 body="
)


@pytest.fixture(name="generation", params=[1, 2])
def frame_generation(request: pytest.FixtureRequest) -> int:
    return int(request.param)


@pytest.fixture(name="pauses")
def recorded_pauses(freezer: FrozenDateTimeFactory):
    """Record the pauses between uploads and move the clock instead of waiting."""
    taken: list[float] = []

    async def sleep(seconds: float) -> None:
        taken.append(seconds)
        freezer.tick(timedelta(seconds=seconds))

    with patch("custom_components.artframe_studio.delivery_confirm._sleep", sleep):
        yield taken


async def test_a_failed_cloud_upload_is_tried_again_after_a_pause(
    env: Env, pauses: list[float]
) -> None:
    env.frame.upload_errors = [S3_DOWN]
    delivery = await env.send(1)
    await env.settle()
    assert env.phase(delivery) is DeliveryPhase.SHOWN
    assert env.frame.upload_calls == 2
    assert pauses[:1] == [15]


async def test_a_cloud_upload_that_keeps_failing_ends_the_delivery_after_three_tries(
    env: Env, pauses: list[float]
) -> None:
    env.frame.upload_errors = [S3_DOWN, S3_DOWN, S3_DOWN]
    delivery = await env.send(1)
    await env.settle()
    done = env.get(delivery)
    assert done.phase is DeliveryPhase.FAILED
    assert "7304" in (done.error or "")
    assert env.frame.upload_calls == 3
    assert pauses[:2] == [15, 45]


async def test_an_unclear_upload_that_landed_is_not_sent_again(make: Any, generation: int) -> None:
    """Seen on 2026-12-25: the picture was in the album although the cloud answered 190."""
    env = await make(generation, 3)
    env.frame.landed_errors = [UNCLEAR]
    done = await send_one(env)
    assert (done.phase, done.error) == (DeliveryPhase.SHOWN, None)
    assert (env.frame.upload_calls, len(env.frame.album)) == (1, 4)


async def test_an_unclear_upload_that_did_not_land_is_sent_again(
    make: Any, pauses: list[float], generation: int
) -> None:
    env = await make(generation, 3)
    env.frame.upload_errors = [UNCLEAR]
    done = await send_one(env)
    assert (done.phase, done.error) == (DeliveryPhase.SHOWN, None)
    assert (env.frame.upload_calls, len(env.frame.album)) == (2, 4)
    assert pauses[:1] == [15]


async def test_a_full_frame_gives_up_one_picture_for_an_unclear_upload(
    make: Any, generation: int
) -> None:
    env = await make(generation, 10)
    others = set(album_ids(env))
    env.frame.upload_errors = [UNCLEAR]
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert (len(others - set(album_ids(env))), len(env.frame.album)) == (1, 10)


async def test_an_upload_that_stays_unclear_fails_with_the_answer_of_the_cloud(
    make: Any, pauses: list[float], generation: int
) -> None:
    env = await make(generation, 3)
    env.frame.upload_errors = [UNCLEAR] * 3
    done = await send_one(env)
    assert (done.phase, done.error) == (DeliveryPhase.FAILED, str(UNCLEAR))
    assert (env.frame.upload_calls, len(env.frame.album)) == (3, 3)
    assert pauses == [15, 45, 45]


async def test_the_last_unclear_try_is_looked_up_too(make: Any, generation: int) -> None:
    env = await make(generation, 3)
    env.frame.upload_errors = [UNCLEAR, UNCLEAR]
    env.frame.landed_errors = [UNCLEAR]
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert (env.frame.upload_calls, len(env.frame.album)) == (3, 4)


async def test_an_older_copy_in_the_album_does_not_pass_for_an_unclear_upload(
    make: Any, generation: int
) -> None:
    env = await make(generation, 3)
    older = await send_one(env)
    env.frame.show(pattern(300, (90, 120)))
    await env.coordinator.async_refresh()
    env.frame.upload_errors = [UNCLEAR]
    again = await env.queue.submit(older.image_id, priority=PRIORITY_SCHEDULE, source="schedule")
    await env.settle()
    assert env.phase(again) is DeliveryPhase.SHOWN
    assert env.frame.upload_calls == 3


@pytest.mark.parametrize("landed", [True, False])
@pytest.mark.parametrize("why", ["no app account", "album not readable"])
async def test_an_unclear_upload_nobody_can_look_up_is_never_doubled(
    make: Any, generation: int, why: str, landed: bool
) -> None:
    env = await make(generation, 3)
    unreadable: Any = nullcontext()
    if why == "no app account":
        env.build_queue(app=False)
    else:
        unreadable = lists_fail_once(env, lambda: env.frame.upload_calls > 0)
    if landed:
        env.frame.landed_errors = [UNCLEAR]
    else:
        env.frame.upload_errors = [UNCLEAR]
    with unreadable:
        done = await send_one(env)
    assert env.frame.upload_calls == 1
    if not landed:
        assert (done.phase, done.error) == (DeliveryPhase.FAILED, str(UNCLEAR))
    else:
        assert done.phase in (DeliveryPhase.SHOWN, DeliveryPhase.UNCONFIRMED)


@pytest.mark.parametrize("landed", [True, False])
async def test_a_restart_during_the_pause_only_looks_for_an_unclear_upload(
    make: Any, generation: int, landed: bool
) -> None:
    env = await make(generation, 3)
    if landed:
        env.frame.landed_errors = [UNCLEAR]
    else:
        env.frame.upload_errors = [UNCLEAR]
    paused = asyncio.Event()

    async def hang(seconds: float) -> None:
        paused.set()
        await asyncio.Event().wait()

    with patch("custom_components.artframe_studio.delivery_confirm._sleep", hang):
        delivery = await env.send(1)
        await paused.wait()
        await env.queue.async_unload()
    env.build_queue(app=True)
    await env.queue.resume_after_restart()
    await env.settle()
    assert env.frame.upload_calls == 1
    assert env.phase(delivery) is (DeliveryPhase.SHOWN if landed else DeliveryPhase.FAILED)


@pytest.mark.parametrize("when", ["before", "after"])
async def test_an_empty_album_answer_proves_nothing(make: Any, generation: int, when: str) -> None:
    env = await make(generation, 3)
    list_album = env.queue._app.list_album

    async def emptied(device_id: str) -> Any:
        empty = (env.frame.upload_calls == 0) == (when == "before")
        return [] if empty else await list_album(device_id)

    env.frame.landed_errors = [UNCLEAR]
    with patch.object(env.queue._app, "list_album", emptied):
        await send_one(env)
    assert (env.frame.upload_calls, len(env.frame.album)) == (1, 4)


@pytest.mark.parametrize("count", [3, 10])
async def test_an_unclear_upload_that_lands_late_and_fills_the_frame_is_found(
    make: Any, generation: int, count: int
) -> None:
    env = await make(generation, count)
    others = set(album_ids(env))
    real, tries = env.openapi.upload, 0

    async def late(device_id: str, jpeg: bytes) -> None:
        nonlocal tries
        tries += 1
        if tries == 1:
            raise UNCLEAR
        await real(device_id, jpeg)
        raise FrameFullError("album full")

    env.openapi.upload = late  # type: ignore[method-assign]
    done = await send_one(env)
    assert (done.phase, done.error, tries) == (DeliveryPhase.SHOWN, None, 2)
    left = set(album_ids(env))
    assert (len(others - left), len(left - others)) == (1 if count == 10 else 0, 1)


async def test_an_unclear_answer_is_not_blamed_on_a_later_lost_reply(
    make: Any, generation: int
) -> None:
    env = await make(generation, 3)
    env.frame.display_on_upload = False
    env.frame.lose_upload_reply = True
    real, tries = env.openapi.upload, 0

    async def unclear_first(device_id: str, jpeg: bytes) -> None:
        nonlocal tries
        tries += 1
        if tries == 1:
            raise UNCLEAR
        await real(device_id, jpeg)

    env.openapi.upload = unclear_first  # type: ignore[method-assign]
    with lists_fail_once(env, lambda: env.frame.upload_calls > 0):
        done = await send_one(env)
    assert (done.phase, tries) == (DeliveryPhase.UNCONFIRMED, 2)


async def test_a_refusal_with_a_reason_is_not_tried_again(env: Env, pauses: list[float]) -> None:
    env.frame.upload_errors = [ApiCommandError(190, "device offline")]
    delivery = await env.send(1)
    await env.settle()
    assert env.phase(delivery) is DeliveryPhase.FAILED
    assert (env.frame.upload_calls, pauses) == (1, [])


async def test_a_reply_lost_on_a_retry_goes_to_confirming(env: Env, pauses: list[float]) -> None:
    env.frame.upload_errors = [S3_DOWN]
    env.frame.lose_upload_reply = True
    delivery = await env.send(1)
    await env.settle()
    assert env.phase(delivery) is DeliveryPhase.SHOWN
    assert env.frame.upload_calls == 2


async def test_a_full_frame_on_a_retry_is_handled_like_on_the_first_try(
    env: Env, pauses: list[float]
) -> None:
    env.frame.upload_errors = [S3_DOWN, FrameFullError("album full")]
    delivery = await env.send(1)
    await env.settle()
    done = env.get(delivery)
    assert (done.phase, done.error) == (DeliveryPhase.FAILED, "frame_full")
    assert env.frame.upload_calls == 2


async def test_a_refused_retry_ends_the_delivery_with_the_budget_error(
    env: Env, pauses: list[float]
) -> None:
    env.frame.upload_errors = [S3_DOWN, ApiBudgetError("daily share used up")]
    delivery = await env.send(1)
    await env.settle()
    done = env.get(delivery)
    assert done.phase is DeliveryPhase.FAILED
    assert "daily share used up" in (done.error or "")
    assert env.frame.upload_calls == 2


async def test_a_restart_during_the_pause_sends_the_upload_again(env: Env) -> None:
    """The cloud said nothing landed, so the resumed delivery must not wait for a picture."""
    env.frame.upload_errors = [S3_DOWN]
    paused = asyncio.Event()

    async def hang(seconds: float) -> None:
        paused.set()
        await asyncio.Event().wait()

    with patch("custom_components.artframe_studio.delivery_confirm._sleep", hang):
        delivery = await env.send(1)
        await paused.wait()
        await env.queue.async_unload()
    env.build_queue()
    await env.queue.resume_after_restart()
    await env.settle()
    assert env.phase(delivery) is DeliveryPhase.SHOWN
    assert env.frame.upload_calls == 2


async def test_a_restart_during_a_retry_never_sends_it_a_third_time(env: Env) -> None:
    """Once the retry is on its way the picture may land, so a resumed delivery only confirms."""
    env.frame.upload_errors = [S3_DOWN]
    original = env.openapi.upload
    calls: list[int] = []
    sending = asyncio.Event()

    async def upload(device_id: str, jpeg: bytes) -> None:
        calls.append(1)
        if len(calls) == 2:
            sending.set()
            await asyncio.Event().wait()
        await original(device_id, jpeg)

    env.openapi.upload = upload  # type: ignore[method-assign]
    delivery = await env.send(1)
    await sending.wait()
    await env.queue.async_unload()
    env.build_queue()
    await env.queue.resume_after_restart()
    await env.settle()
    assert len(calls) == 2
    assert env.phase(delivery) is not DeliveryPhase.FAILED
