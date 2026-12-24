"""A first generation frame the cloud calls offline may only sleep (issue #11), so it is woken too.

These wakes are a mere try: they prove nothing about the frame's memory and cost it no later wake.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.util import dt as dt_util
import pytest

from custom_components.artframe_studio.api.app_frame import FrameStorage
from custom_components.artframe_studio.api.errors import ApiUnavailableError
from custom_components.artframe_studio.const import PRIORITY_SCHEDULE
from custom_components.artframe_studio.delivery_arrival import (
    OFFLINE_WAKE_AGAIN_AFTER,
    OFFLINE_WAKES,
)
from custom_components.artframe_studio.models import DeliveryPhase

from .delivery_support import Env, delivery_fast_sleep  # noqa: F401
from .eviction_support import eviction_env, not_shown, send_one  # noqa: F401
from .test_delivery_resend import passes_over


async def _offline(env: Env, *, hears: bool = False) -> None:
    env.frame.online, env.frame.hears_offline = False, hears
    await env.coordinator.async_refresh()


def _refreshing(env: Env, freezer: FrozenDateTimeFactory, then: Any = None) -> Any:
    """Let every wait of the parked delivery be a refresh five minutes later."""

    async def refresh(_refreshed: Any, seconds: float) -> bool:
        step = min(seconds, 300)
        freezer.tick(timedelta(seconds=step))
        if then is not None:
            then()
        await env.coordinator.async_refresh()
        return step == 300

    return refresh


async def test_a_frame_called_offline_that_only_sleeps_gets_its_picture(make: Any) -> None:
    env = await make(1, 3)
    await _offline(env, hears=True)
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert env.frame.album[0]["index"] in env.frame.stored()
    told = env.queue.arrivals()[-1]
    assert (told["wakes"], told["offline_wakes"]) == (0, 1)
    assert told["offline_woken_at"] is not None


async def test_an_offline_frame_is_woken_twice_at_most(
    make: Any, freezer: FrozenDateTimeFactory, monkeypatch: pytest.MonkeyPatch
) -> None:
    env = await make(1, 3)
    await _offline(env)
    woken: list[Any] = []
    wake = env.queue._app.wake_frame

    async def noted(device_id: str) -> None:
        woken.append(dt_util.utcnow())
        await wake(device_id)

    env.queue._app.wake_frame = noted
    monkeypatch.setattr(
        "custom_components.artframe_studio.delivery_confirm._wait_refresh",
        _refreshing(env, freezer),
    )
    not_shown(await send_one(env), "waiting")
    assert len(woken) == OFFLINE_WAKES
    assert woken[1] - woken[0] >= timedelta(seconds=OFFLINE_WAKE_AGAIN_AFTER)


async def test_a_frame_that_comes_back_is_woken_at_once(
    make: Any, freezer: FrozenDateTimeFactory, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The tries while it was offline do not count against it."""
    env = await make(1, 3)
    await _offline(env)

    def back() -> None:
        env.frame.online = True

    monkeypatch.setattr(
        "custom_components.artframe_studio.delivery_confirm._wait_refresh",
        _refreshing(env, freezer, back),
    )
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    told = env.queue.arrivals()[-1]
    assert (told["wakes"], told["offline_wakes"]) == (1, 1)


async def test_with_few_calls_left_an_offline_frame_is_not_woken(make: Any) -> None:
    env = await make(1, 3)
    await _offline(env, hears=True)
    env.queue._app.calls_to_spare = False
    not_shown(await send_one(env), "waiting")
    assert env.frame.wakes == 0


async def test_an_offline_frame_never_counts_as_full(make: Any) -> None:
    """Its storage is the last one the cloud knows: silence there says nothing about room."""
    env = await make(1, 10)
    await _offline(env)
    env.frame.stranded = set(range(200, 210))
    noted: list[Any] = []
    note = env.queue._note

    async def spy(delivery: Any, **ctx: Any) -> None:
        noted.append(ctx.get("unproven"))
        await note(delivery, **ctx)

    env.queue._note = spy
    done = await send_one(env)
    not_shown(done, "waiting")
    assert "memory_full" not in noted
    assert env.frame.storage_calls > 0
    assert env.queue._ctx[done.id].get("unmoved", 0) == 0
    assert env.queue.sync.map.slots is None


@pytest.mark.parametrize("readable", [True, False])
async def test_an_old_picture_under_the_same_number_proves_nothing(
    make: Any, readable: bool
) -> None:
    """No recent reading: the frame holds a picture its album lost, and the number comes again."""
    env = await make(1, 3)
    await _offline(env)
    # Read long ago, before that picture got there, or never.
    env.queue.sync.map.storage = FrameStorage(0, frozenset()) if readable else None
    upload, read = env.openapi.upload, env.queue._app.frame_storage

    async def same_number(device_id: str, jpeg: bytes) -> None:
        await upload(device_id, jpeg)
        env.frame.stranded.add(env.frame.album[0]["index"])

    async def fails_until_woken(device_id: str) -> Any:
        if not readable and not env.frame.wakes:
            raise ApiUnavailableError("HTTP 502")
        return await read(device_id)

    env.openapi.upload = same_number  # type: ignore[method-assign]
    env.queue._app.frame_storage = fails_until_woken
    not_shown(await send_one(env), "waiting")
    assert env.frame.wakes > 0


async def test_a_wake_while_offline_counts_for_nothing_when_the_frame_returns(make: Any) -> None:
    """The cloud reports the frame online again between the wake and the look at its memory."""
    env = await make(1, 10)
    await _offline(env)
    env.frame.stranded = set(range(200, 210))
    fetched, seen = env.queue._fetched, []

    async def returns(delivery: Any, *args: Any, **kwargs: Any) -> bool:
        if not seen:
            env.frame.online, env.frame.deaf_wakes = True, 99
            await env.coordinator.async_refresh()
        arrived = await fetched(delivery, *args, **kwargs)
        if not seen:
            ctx = env.queue._ctx[delivery.id]
            seen.append((ctx.get("unmoved", 0), ctx["unproven"]))
        return arrived

    env.queue._fetched = returns
    await send_one(env)
    assert seen == [(0, "waiting")]


async def test_a_restart_keeps_the_tries_of_an_offline_frame(make: Any) -> None:
    env = await make(1, 3)
    await _offline(env)
    done = await send_one(env)
    tries = env.queue._ctx[done.id]["offline_wakes"]
    await env.queue.async_unload()
    env.build_queue(app=True)
    await env.queue.resume_after_restart()
    assert tries > 0
    assert env.queue._ctx[done.id]["offline_wakes"] == tries


async def test_a_full_frame_that_drops_out_only_waits(make: Any) -> None:
    env = await make(1, 3)
    env.frame.deaf_wakes = 99
    done = await send_one(env)
    env.queue._ctx[done.id]["unproven"] = "memory_full"
    env.queue._ctx[done.id]["offline_wakes"] = OFFLINE_WAKES
    await _offline(env)
    assert not await env.queue._arrived(done)
    assert env.queue._why_unproven(done) == "waiting"


@pytest.mark.parametrize("asleep", [True, False])
async def test_an_offline_frame_gets_a_second_upload_and_its_wakes(make: Any, asleep: bool) -> None:
    """Issue #11: without a selection it was never woken, and never sent the picture again."""
    env = await make(1, 3)
    env.frame.online = False
    env.frame.hears_offline = asleep
    others = {e["id"] for e in env.frame.album}
    passes_over(env, 1)
    done = await send_one(env)
    assert env.frame.upload_calls == 2
    assert env.queue.arrivals()[-1]["resent"] is True
    assert env.queue.arrivals()[-1]["offline_wakes"] == 1
    if asleep:
        assert done.phase is DeliveryPhase.SHOWN
    else:
        not_shown(done, "waiting")
    # Only its own entry left the album, and the frame was not asked to let go of any picture.
    assert others <= {e["id"] for e in env.frame.album}
    assert env.frame.released == []


async def test_a_slideshow_sends_once_to_an_offline_frame(make: Any) -> None:
    """The next picture follows anyway, and a frame that is gone would double every upload."""
    env = await make(1, 3)
    env.frame.online = False
    passes_over(env, 99)
    sent = await env.send(1, priority=PRIORITY_SCHEDULE)
    await env.settle()
    not_shown(env.get(sent), "landed")
    assert env.frame.upload_calls == 1
