"""An upload to a Gen 1 frame that has not fetched the picture selected before it.

Measured on two frames on 2026-12-22 (issue #11): when the frame fetches the older picture around
the upload, the cloud files the upload in the album and never selects it, so nothing woke the frame
for it. The same upload was selected within a minute once the frame held the older picture.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from homeassistant.util import dt as dt_util

from custom_components.artframe_studio.api.errors import ApiUnavailableError
from custom_components.artframe_studio.models import DeliveryPhase

from .delivery_support import Env, delivery_fast_sleep  # noqa: F401
from .eviction_support import eviction_env, not_shown, send_one  # noqa: F401
from .fakes import pattern


async def _stop(*_args: Any, **_kwargs: Any) -> Any:
    raise ApiUnavailableError("stop here")


async def _left_open(env: Env) -> int:
    """Leave the frame with a selected picture it did not fetch and return its index."""
    env.frame.deaf_wakes = 99
    not_shown(await send_one(env), "waiting")
    env.frame.deaf_wakes = 0
    env.frame.wakes = 0
    env.frame.calls.clear()
    index = env.frame.selected_index()
    assert index not in env.frame.stored()
    return index


async def test_the_frame_fetches_the_open_picture_before_the_next_upload(make: Any) -> None:
    env = await make(1, 3)
    older = await _left_open(env)
    done = await env.send(2)
    await env.settle()
    assert env.get(done).phase is DeliveryPhase.SHOWN
    assert older in env.frame.stored()
    assert env.frame.selected_index() in env.frame.stored()
    # One wake for the older picture, one for the new one.
    assert env.frame.wakes == 2


async def test_a_frame_without_an_open_picture_is_not_woken_before_the_upload(make: Any) -> None:
    env = await make(1, 3)
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    env.frame.wakes = 0
    done = await env.send(2)
    await env.settle()
    assert env.get(done).phase is DeliveryPhase.SHOWN
    assert env.frame.wakes == 1


async def test_a_frame_that_sleeps_through_the_wake_gets_the_upload_anyway(make: Any) -> None:
    env = await make(1, 3)
    await _left_open(env)
    env.frame.deaf_wakes = 99
    uploads = env.frame.upload_calls
    done = await env.send(2)
    await env.settle()
    not_shown(env.get(done), "waiting")
    assert env.frame.upload_calls == uploads + 1


async def test_a_failing_look_does_not_stop_the_upload(make: Any) -> None:
    env = await make(1, 3)
    await _left_open(env)
    env.frame.storage_error = ApiUnavailableError("down")
    uploads = env.frame.upload_calls
    await env.send(2)
    await env.settle()
    assert env.frame.upload_calls == uploads + 1
    assert env.frame.wakes == 0


async def test_with_few_calls_left_nobody_looks_for_an_open_picture(make: Any) -> None:
    env = await make(1, 3)
    await _left_open(env)
    env.queue._app.calls_to_spare = False
    await env.send(2)
    await env.settle()
    assert "storage" not in env.frame.calls
    assert env.frame.wakes == 0


async def test_a_full_frame_is_left_to_the_eviction(make: Any) -> None:
    """With no free slot a wake cannot bring the open picture in."""
    env = await make(1, 3)
    await _left_open(env)
    unused = [n for n in range(1, 255) if env.frame.entry(n) is None]
    env.frame.stranded.update(unused[: 10 - len(env.frame.stored())])
    assert len(env.frame.stored()) == 10
    env.queue._make_room_if_full = _stop  # type: ignore[method-assign]
    await env.send(2)
    await env.settle()
    assert env.frame.calls == ["storage"]


async def test_a_second_generation_frame_is_not_asked(make: Any) -> None:
    env = await make(2, 3)
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    done = await env.send(2)
    await env.settle()
    assert env.get(done).phase is DeliveryPhase.SHOWN
    assert env.frame.wakes == 0


async def test_a_silent_frame_is_left_alone(make: Any) -> None:
    env = await make(1, 3)
    await _left_open(env)
    env.queue.sync.map.quiet_until = dt_util.utcnow() + timedelta(hours=1)
    uploads = env.frame.upload_calls
    await env.send(2)
    await env.settle()
    assert env.frame.upload_calls == uploads + 1
    assert (env.frame.wakes, "storage" in env.frame.calls) == (0, False)


async def test_a_lost_look_does_not_cut_the_wait_short(make: Any) -> None:
    """The woken frame may still be fetching, so the upload waits for the next look."""
    env = await make(1, 3)
    await _left_open(env)
    app = env.queue._app
    read, reads = app.frame_storage, 0

    async def lose_the_second(device_id: str) -> Any:
        nonlocal reads
        reads += 1
        storage = await read(device_id)
        if reads == 2:
            raise ApiUnavailableError("down")
        return storage

    app.frame_storage = lose_the_second
    upload = env.openapi.upload
    before_upload: list[str] = []

    async def note(*args: Any) -> None:
        before_upload.extend(env.frame.calls)
        await upload(*args)

    env.openapi.upload = note
    done = await env.send(2)
    await env.settle()
    assert before_upload[:4] == ["storage", "wake", "storage", "storage"]
    assert env.get(done).phase is DeliveryPhase.SHOWN


async def test_a_picture_chosen_elsewhere_is_fetched_first(make: Any) -> None:
    """The SwitchBot app or a button of the frame selects without a delivery of ours."""
    env = await make(1, 3)
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    reading = env.queue.sync.map.storage
    env.frame.show(pattern(77))
    env.frame.album[0]["waiting"] = True
    chosen = env.frame.selected_index()
    await env.coordinator.async_refresh()
    env.queue.sync.map.storage = reading  # nobody has read the frame since
    done = await env.send(2)
    await env.settle()
    assert chosen in env.frame.stored()
    assert env.get(done).phase is DeliveryPhase.SHOWN


async def test_a_full_frame_makes_room_for_the_open_picture_and_the_new_one(make: Any) -> None:
    """The open picture takes the first slot that gets free, so the new one needs a second."""
    env = await make(1, 8)
    older = await _left_open(env)
    unused = [n for n in range(1, 255) if env.frame.entry(n) is None]
    env.frame.stranded.update(unused[:2])
    assert len(env.frame.stored()) == 10
    done = await env.send(2)
    await env.settle()
    assert env.get(done).phase is DeliveryPhase.SHOWN
    assert {older, env.frame.selected_index()} <= env.frame.stored()
    assert len(env.frame.released) == 2
    assert env.frame.public_deletes == 0
