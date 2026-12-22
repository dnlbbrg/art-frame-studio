"""A Gen 1 frame shows a picture only once it holds it: the cloud's word is no proof.

Measured on two frames on 2026-12-22 (issue #11): the cloud reported every upload within a minute,
about half of them never reached the frame, and a wake after the upload brought one in.
"""

from __future__ import annotations

import asyncio
from datetime import timedelta
import itertools
import time
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.util import dt as dt_util
import pytest

from custom_components.artframe_studio.api.errors import ApiUnavailableError
from custom_components.artframe_studio.const import EVENT_IMAGE_SHOWN
from custom_components.artframe_studio.delivery_arrival import FETCH_SECONDS, WAKE_AGAIN_AFTER
from custom_components.artframe_studio.models import DeliveryPhase

from .delivery_support import Env, delivery_fast_sleep  # noqa: F401
from .eviction_support import eviction_env, lists_fail_once, not_shown, send_one  # noqa: F401


def _held(env: Env) -> bool:
    """Return True when the frame holds the newest album picture."""
    return env.frame.album[0]["index"] in env.frame.stored()


async def test_the_frame_is_woken_after_the_upload_and_holds_the_picture(make: Any) -> None:
    env = await make(1, 3)
    done = await send_one(env)
    assert _held(env)
    assert done.phase is DeliveryPhase.SHOWN
    assert env.frame.wakes == 1


async def test_shown_is_never_claimed_while_the_picture_only_waits(make: Any) -> None:
    env = await make(1, 3)
    env.frame.deaf_wakes = 99
    shown: list[Any] = []
    env.hass.bus.async_listen(EVENT_IMAGE_SHOWN, shown.append)
    done = await send_one(env)
    assert not _held(env)
    assert (done.phase, done.error) == (DeliveryPhase.UNCONFIRMED, "waiting")
    assert shown == []


async def test_a_frame_that_missed_the_first_wake_is_woken_again(make: Any) -> None:
    env = await make(1, 3)
    env.frame.deaf_wakes = 1
    done = await send_one(env)
    assert _held(env)
    assert done.phase is DeliveryPhase.SHOWN
    assert env.frame.wakes == 2


async def test_a_frame_that_reports_what_it_shows_is_not_woken(make: Any) -> None:
    env = await make(2, 3)
    done = await send_one(env)
    assert done.phase is DeliveryPhase.SHOWN
    assert env.frame.wakes == 0


async def test_a_temporary_show_nobody_saw_is_restored_all_the_same(make: Any) -> None:
    """The cloud selected the picture, so the frame shows it after its next wake."""
    env = await make(1, 3)
    first = await send_one(env)
    env.frame.deaf_wakes = 99
    second = await env.send(2, temporary_seconds=600)
    await env.settle()
    not_shown(env.get(second), "waiting")
    restore = env.queue.temporary()
    assert restore is not None
    assert restore[1] == first.image_id
    env.queue._clear_restore()


async def test_an_offline_frame_costs_no_look_and_no_wake(make: Any) -> None:
    env = await make(1, 3)
    env.frame.online = False
    await env.coordinator.async_refresh()
    not_shown(await send_one(env), "waiting")
    # The one listing is the one before the upload.
    assert env.frame.calls == ["list"]


async def test_a_listing_that_fails_does_not_keep_the_frame_asleep(make: Any) -> None:
    env = await make(1, 3)
    with lists_fail_once(env, lambda: env.frame.upload_calls > 0):
        done = await send_one(env)
    assert _held(env)
    not_shown(done, "waiting")


async def test_with_few_calls_left_the_first_wake_still_goes_out(make: Any) -> None:
    env = await make(1, 3)
    env.queue._app.calls_to_spare = False
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert (env.frame.wakes, env.frame.storage_calls) == (1, 0)


async def test_with_few_calls_left_nobody_wakes_a_second_time(make: Any) -> None:
    env = await make(1, 3)
    env.frame.deaf_wakes = 1
    env.queue._app.calls_to_spare = False
    not_shown(await send_one(env), "waiting")
    assert env.frame.wakes == 1


async def test_the_wakes_get_rarer_and_end(make: Any, freezer: FrozenDateTimeFactory) -> None:
    env = await make(1, 3)
    env.frame.deaf_wakes = 99
    woken: list[Any] = []
    wake = env.queue._app.wake_frame

    async def noted(device_id: str) -> None:
        woken.append(dt_util.utcnow())
        await wake(device_id)

    env.queue._app.wake_frame = noted

    async def refresh(_refreshed: Any, seconds: float) -> bool:
        step = min(seconds, 300)
        freezer.tick(timedelta(seconds=step))
        await env.coordinator.async_refresh()
        return step == 300

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr("custom_components.artframe_studio.delivery_confirm._wait_refresh", refresh)
        not_shown(await send_one(env), "waiting")
    gaps = [(b - a).total_seconds() for a, b in itertools.pairwise(woken)]
    assert len(gaps) == len(WAKE_AGAIN_AFTER)
    assert all(gap >= least for gap, least in zip(gaps, WAKE_AGAIN_AFTER, strict=True))


async def test_a_look_does_not_restart_the_wait_the_panel_shows(make: Any) -> None:
    """The panel counts from ``updated_at``: only changes of the delivery may move it."""
    env = await make(1, 3)
    env.frame.deaf_wakes = 99
    seen: list[Any] = []
    env.queue.async_add_listener(
        lambda d: seen.append(d.updated_at) if d.phase is DeliveryPhase.CONFIRMING else None
    )
    await send_one(env)
    # Confirming began, the end of the wait was frozen, the timing was noted at the very end.
    assert len(seen) == 3


async def test_a_restart_goes_on_with_the_same_wakes(make: Any) -> None:
    env = await make(1, 3)
    env.frame.deaf_wakes = 99
    parked = asyncio.Event()

    async def until_the_restart(_refreshed: Any, _seconds: float) -> bool:
        parked.set()
        await asyncio.Event().wait()
        return False

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(
            "custom_components.artframe_studio.delivery_confirm._wait_refresh", until_the_restart
        )
        delivery = await env.send(1)
        for _ in range(500):
            if parked.is_set():
                break
            # The freezer stops the loop clock, so wait on real time in the executor.
            await env.hass.async_add_executor_job(time.sleep, 0.01)
        await env.queue.async_unload()
    before = env.frame.wakes
    assert before
    env.frame.deaf_wakes = 0
    env.build_queue(app=True)
    await env.queue.resume_after_restart()
    assert env.queue._ctx[delivery.id]["wakes"] == before
    env.frame.album[0]["waiting"] = False  # it woke by itself meanwhile
    env.coordinator.set_album(await env.queue._app.list_album(env.info.device_id))
    await env.settle()
    assert env.phase(delivery) is DeliveryPhase.SHOWN
    assert env.frame.upload_calls == 1
    assert env.frame.wakes == before
    await env.queue.async_unload()


async def test_a_frame_known_to_be_silent_is_woken_once_per_picture(make: Any) -> None:
    env = await make(1, 3)
    env.frame.deaf_wakes = 99
    env.queue.sync.map.quiet_until = dt_util.utcnow() + timedelta(hours=6)
    not_shown(await send_one(env), "waiting")
    assert env.frame.wakes == 1


async def test_the_diagnostics_say_what_the_frame_holds_and_how_often_it_was_woken(
    make: Any,
) -> None:
    env = await make(1, 3)
    env.frame.deaf_wakes = 99
    done = await send_one(env)
    (arrival,) = env.queue.arrivals()
    assert dt_util.parse_datetime(arrival.pop("woken_at"))
    # No object key and no URL: both carry the account and the serial.
    assert arrival == {
        "id": done.id,
        "selected": True,
        "wakes": env.frame.wakes,
        "unproven": "waiting",
    }
    memory = env.queue.sync.map.memory()
    assert memory["storage"]["selected"] == env.frame.album[0]["index"]
    assert memory["storage"]["selected"] not in memory["storage"]["stored"]
    assert memory["read_at"]


async def test_the_frame_gets_half_a_minute_to_fetch_before_the_one_look(make: Any) -> None:
    """Two real frames took 7 and 18 seconds; an earlier look misses the picture."""
    env = await make(1, 3)
    at: dict[str, Any] = {}
    app = env.queue._app
    wake, storage = app.wake_frame, app.frame_storage

    async def noted_wake(device_id: str) -> None:
        at["wake"] = dt_util.utcnow()
        await wake(device_id)

    async def noted_look(device_id: str) -> Any:
        if "wake" in at:
            at.setdefault("look", dt_util.utcnow())
        return await storage(device_id)

    app.wake_frame, app.frame_storage = noted_wake, noted_look
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert at["look"] - at["wake"] >= timedelta(seconds=FETCH_SECONDS)


async def test_a_wake_that_fails_still_leaves_a_reason(make: Any) -> None:
    """The cloud did report the picture, so the panel must not say that it has not."""
    env = await make(1, 3)

    async def refused(_device_id: str) -> None:
        raise ApiUnavailableError("HTTP 502")

    env.queue._app.wake_frame = refused
    not_shown(await send_one(env), "waiting")


async def test_a_picture_the_album_never_lists_does_not_eat_the_app_calls(
    make: Any, freezer: FrozenDateTimeFactory
) -> None:
    env = await make(1, 3)
    env.frame.deaf_wakes = 99
    real = env.queue._app.list_album
    upload_listings = 0

    async def without_the_new_one(device_id: str) -> Any:
        nonlocal upload_listings
        entries = await real(device_id)
        if not env.frame.upload_calls:
            return entries
        upload_listings += 1
        return [e for e in entries if e.image_index != env.frame.album[0]["index"]]

    env.queue._app.list_album = without_the_new_one

    async def refresh(_refreshed: Any, seconds: float) -> bool:
        step = min(seconds, 300)
        freezer.tick(timedelta(seconds=step))
        await env.coordinator.async_refresh()
        return step == 300

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr("custom_components.artframe_studio.delivery_confirm._wait_refresh", refresh)
        not_shown(await send_one(env), "waiting")
    # One before and one after each wake, however often the cloud reports the picture.
    assert 0 < upload_listings <= 2 * (len(WAKE_AGAIN_AFTER) + 1)
