"""An upload the cloud files in the album without selecting it is sent once more.

Measured on two Gen 1 frames, 2026-12-19 to 2026-12-23: the cloud passed over 29 of about 100
uploads and selected 25 of the 29 that followed one of those.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from dataclasses import replace
from datetime import timedelta
from pathlib import Path
import re
import time
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.util import dt as dt_util
import pytest

from custom_components.artframe_studio.api.errors import ApiError, ApiUnavailableError
from custom_components.artframe_studio.api.limiter_budget import CALLS_PER_ROTATION
from custom_components.artframe_studio.const import PRIORITY_SCHEDULE
from custom_components.artframe_studio.models import Delivery, DeliveryPhase

from .delivery_support import Env, delivery_fast_sleep  # noqa: F401
from .eviction_support import eviction_env, not_shown, send_one  # noqa: F401
from .fakes import pattern

GUIDE = Path(__file__).parent.parent / "docs/guide/slideshows.md"


def passes_over(env: Env, uploads: int, then: Callable[[], Any] | None = None) -> None:
    """Let the cloud select none of the first ``uploads``; ``then`` runs after the first."""
    upload = env.openapi.upload

    async def answer(device_id: str, jpeg: bytes) -> None:
        env.frame.display_on_upload = env.frame.upload_calls >= uploads
        await upload(device_id, jpeg)
        if then is not None and env.frame.upload_calls == 1:
            then()

    env.openapi.upload = answer  # type: ignore[method-assign]


@pytest.mark.parametrize("count", [3, 10])
async def test_a_passed_over_upload_is_sent_again_and_arrives(make: Any, count: int) -> None:
    env = await make(1, count)
    others = {e["id"] for e in env.frame.album}
    passes_over(env, 1)
    done = await send_one(env)
    assert done.phase is DeliveryPhase.SHOWN
    assert env.frame.upload_calls == 2
    assert env.frame.uploaded[0] == env.frame.uploaded[1]
    # Its own entry made room for it: a full album lost the one picture any upload costs.
    left = {e["id"] for e in env.frame.album}
    assert len(others - left) == (1 if count == 10 else 0)
    assert len(left - others) == 1
    assert env.queue.arrivals()[-1]["resent"] is True


async def test_it_is_sent_twice_at_most(make: Any) -> None:
    env = await make(1, 3)
    passes_over(env, 99)
    not_shown(await send_one(env), "landed")
    assert env.frame.upload_calls == 2
    assert len(env.frame.album) == 4


async def test_the_guide_names_what_a_change_passed_over_twice_costs(make: Any) -> None:
    env = await make(1, 3)
    passes_over(env, 99)
    before = env.frame.status_calls
    not_shown(await send_one(env), "landed")
    counted = env.frame.upload_calls + env.frame.status_calls - before
    named = re.search(r"that change costs up to about (\d+)", GUIDE.read_text("utf-8"))
    assert named is not None
    assert CALLS_PER_ROTATION < counted <= int(named.group(1))


async def test_a_selected_upload_is_not_sent_again(make: Any) -> None:
    env = await make(1, 3)
    env.frame.deaf_wakes = 99
    not_shown(await send_one(env), "waiting")
    assert env.frame.upload_calls == 1
    assert env.queue.arrivals()[-1]["resent"] is False


async def test_a_second_generation_frame_gets_one_upload(make: Any) -> None:
    env = await make(2, 3)
    passes_over(env, 99)
    sent = await send_one(env)
    assert env.frame.upload_calls == 1
    assert not env.queue._may_resend(sent, dt_util.utcnow())


async def test_the_second_upload_gets_a_whole_window(make: Any) -> None:
    env = await make(1, 3)
    passes_over(env, 99)
    sent = await send_one(env)
    started = dt_util.parse_datetime(env.queue._ctx[sent.id]["confirm_started"])
    assert started is not None
    assert started - sent.created_at > timedelta(seconds=150)
    # The panel counts from here when it says that a delivery takes too long.
    assert sent.work_started_at is not None
    assert sent.work_started_at - sent.created_at > timedelta(seconds=150)


async def test_the_frame_fetches_an_open_picture_before_the_second_upload(make: Any) -> None:
    """Fetched around the upload instead, it would make the cloud pass over that one too."""
    env = await make(1, 3)
    env.frame.deaf_wakes = 99
    not_shown(await send_one(env), "waiting")
    take_back = env.queue._take_back

    async def wakes_up(*found: Any) -> bool:
        env.frame.deaf_wakes = 0
        env.frame.display_on_upload = True
        return await take_back(*found)

    env.queue._take_back = wakes_up
    env.frame.display_on_upload = False
    done = await env.send(2)
    await env.settle()
    assert env.get(done).phase is DeliveryPhase.SHOWN
    assert env.frame.upload_calls == 3


@pytest.mark.parametrize(
    "why",
    [
        "no calls",
        "turned",
        "quiet",
        "other choice",
        "newer in album",
        "not listed",
        "on frame",
    ],
)
async def test_it_stays_with_one_upload(make: Any, why: str) -> None:
    env = await make(1, 3)

    def then() -> None:
        frame = env.frame
        if why == "no calls":
            env.queue._app.calls_to_spare = False
        elif why == "turned":
            env.queue._ctx[env.queue.current().id]["mounting"] = 90
        elif why == "quiet":
            env.queue.sync.map.quiet_until = dt_util.utcnow() + timedelta(hours=1)
        elif why == "other choice":
            frame.displayed = frame.album[2]["key"]
        elif why == "newer in album":
            frame.add(pattern(77))
        elif why == "on frame":
            # Fetched, but the cloud still reports the one before: it must not leave the frame.
            frame.album[0]["waiting"] = False
        else:
            frame.album.pop(0)

    passes_over(env, 99, then)
    await send_one(env)
    assert env.frame.upload_calls == 1
    assert (env.frame.forgotten, env.frame.released) == ([], [])


async def test_a_newer_picture_goes_first(make: Any) -> None:
    env = await make(1, 3)
    newer: list[Any] = []
    image = await env.image(2)

    async def queue_one() -> None:
        newer.append(
            await env.queue.submit(image.id, priority=PRIORITY_SCHEDULE, source="schedule")
        )

    passes_over(env, 1, lambda: env.hass.async_create_task(queue_one()))
    not_shown(await send_one(env), "landed")
    assert env.get(newer[0]).phase is DeliveryPhase.SHOWN
    assert env.frame.upload_calls == 2


async def test_a_refused_removal_leaves_the_first_upload_alone(make: Any) -> None:
    env = await make(1, 3)
    passes_over(env, 1)

    async def refuse(_device_id: str, _index: int) -> None:
        raise ApiError("refused")

    env.queue._app.forget_image = refuse
    not_shown(await send_one(env), "landed")
    assert env.frame.upload_calls == 1
    assert len(env.frame.album) == 4
    # Not left behind as a delete the sweep would finish later.
    assert env.queue.sync.map.pending == set()
    assert env.queue.arrivals()[-1]["resent"] is False


@pytest.mark.parametrize("gone", [True, False])
@pytest.mark.parametrize("listed", [True, False])
async def test_a_lost_reply_never_loses_the_picture(make: Any, gone: bool, listed: bool) -> None:
    env = await make(1, 3)
    passes_over(env, 1)
    app = env.queue._app
    forget, list_album = app.forget_image, app.list_album
    lost = False

    async def no_reply(device_id: str, index: int) -> None:
        nonlocal lost
        lost = True
        if gone:
            await forget(device_id, index)
        raise ApiUnavailableError("HTTP 502")

    async def fails_once(device_id: str) -> Any:
        nonlocal lost
        if lost and not listed:
            lost = False
            raise ApiUnavailableError("HTTP 502")
        return await list_album(device_id)

    app.forget_image, app.list_album = no_reply, fails_once
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert env.frame.upload_calls == 2
    assert len(env.frame.album) == (4 if gone else 5)
    assert env.queue.sync.map.pending == set()


async def test_a_full_album_after_a_lost_reply_keeps_the_first_upload(make: Any) -> None:
    env = await make(1, 10)
    passes_over(env, 1)

    async def no_reply(_device_id: str, _index: int) -> None:
        raise ApiUnavailableError("HTTP 502")

    resend = env.queue._resend

    async def and_resend(*args: Any) -> Any:
        env.queue._app.forget_image = no_reply
        return await resend(*args)

    env.queue._resend = and_resend
    not_shown(await send_one(env), "landed")
    assert len(env.frame.album) == 10


async def test_a_failed_last_poll_sends_nothing_again(make: Any) -> None:
    """A blocked account answers no poll, and would refuse the second upload as well."""
    env = await make(1, 3)

    def blocked() -> None:
        async def refuse(*_args: Any, **_kwargs: Any) -> Any:
            raise ApiUnavailableError("HTTP 429")

        env.openapi.status = refuse  # type: ignore[method-assign]

    passes_over(env, 1, blocked)
    not_shown(await send_one(env), "landed")
    assert (env.frame.upload_calls, env.frame.forgotten) == (1, [])


async def test_an_older_upload_that_looks_alike_is_not_taken(make: Any) -> None:
    """The first upload got lost on the way, so the newest entry is one from before it."""
    env = await make(1, 3)
    env.frame.deaf_wakes = 99
    older = await send_one(env)
    env.frame.deaf_wakes = 0
    lists = len(env.frame.album)

    async def lost(_device_id: str, _jpeg: bytes) -> None:
        env.frame.upload_calls += 1
        raise ApiUnavailableError("reply lost")

    env.openapi.upload = lost  # type: ignore[method-assign]
    env.frame.displayed = env.frame.album[1]["key"]
    await env.coordinator.async_refresh()
    await env.queue.submit(older.image_id, priority=PRIORITY_SCHEDULE, source="schedule")
    await env.settle()
    assert (env.frame.upload_calls, env.frame.forgotten) == (2, [])
    assert len(env.frame.album) == lists


@pytest.mark.parametrize("says", ["the album", "the memory"])
async def test_a_picture_the_frame_may_hold_stays(make: Any, says: str) -> None:
    """Album and memory do not change at the same moment, and numbers are given out again."""
    env = await make(1, 3)
    if says == "the memory":
        passes_over(env, 99, lambda: env.frame.stranded.add(env.frame.album[0]["index"]))
    else:
        passes_over(env, 99)
        list_album = env.queue._app.list_album

        async def all_held(device_id: str) -> Any:
            return [replace(e, on_frame=True) for e in await list_album(device_id)]

        env.queue._app.list_album = all_held
    not_shown(await send_one(env), "landed")
    assert (env.frame.upload_calls, env.frame.forgotten, env.frame.released) == (1, [], [])


async def test_links_signed_anew_in_every_listing_do_not_matter(make: Any) -> None:
    env = await make(1, 3)
    passes_over(env, 1)
    app = env.queue._app
    list_album, count = app.list_album, 0

    async def signed(device_id: str) -> Any:
        nonlocal count
        count += 1
        return [replace(e, title=f"signed {count}") for e in await list_album(device_id)]

    app.list_album = signed
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert env.frame.upload_calls == 2


async def test_an_old_delivery_is_not_sent_again_after_a_restart(
    make: Any, freezer: FrozenDateTimeFactory
) -> None:
    env = await make(1, 3)
    passes_over(env, 99)
    sent = await send_one(env)
    env.queue._ctx[sent.id].pop("resent")
    now = dt_util.utcnow()
    assert env.queue._may_resend(sent, now - timedelta(minutes=15))
    assert not env.queue._may_resend(sent, now - timedelta(minutes=15, seconds=1))
    # Selected once and replaced since: somebody chose the older picture again.
    env.queue._ctx[sent.id]["selected_key"] = "obj9.jpg"
    assert not env.queue._may_resend(sent, now)


async def _cut_off(env: Env, name: str) -> Delivery:
    """Unload the queue at the moment the second round calls ``name``."""
    real, reached = getattr(env.queue, name), asyncio.Event()

    async def stop(*args: Any) -> Any:
        if any(ctx.get("resent") for ctx in env.queue._ctx.values()):
            reached.set()
            await asyncio.Event().wait()
        return await real(*args)

    setattr(env.queue, name, stop)
    delivery = await env.send(1)
    for _ in range(1000):
        if reached.is_set():
            break
        # The freezer stops the loop clock, so wait on real time in the executor.
        await env.hass.async_add_executor_job(time.sleep, 0.01)
    assert reached.is_set()
    await env.queue.async_unload()
    env.build_queue(app=True)
    return delivery


@pytest.mark.parametrize("at", ["_take_back", "_upload"])
async def test_a_restart_on_the_way_sends_the_picture(make: Any, at: str) -> None:
    env = await make(1, 3)
    passes_over(env, 1)
    delivery = await _cut_off(env, at)
    await env.queue.resume_after_restart()
    await env.settle()
    assert env.get(delivery).phase is DeliveryPhase.SHOWN
    assert env.frame.upload_calls == 2


async def test_a_late_restart_on_the_way_lets_the_picture_expire(
    make: Any, freezer: FrozenDateTimeFactory
) -> None:
    env = await make(1, 3)
    passes_over(env, 1)
    delivery = await _cut_off(env, "_upload")
    freezer.tick(timedelta(hours=3))
    await env.queue.resume_after_restart()
    await env.settle()
    assert env.get(delivery).phase is DeliveryPhase.EXPIRED
    assert env.frame.upload_calls == 1


async def test_a_cancel_on_the_way_is_obeyed(make: Any) -> None:
    env = await make(1, 3)
    passes_over(env, 1)
    fetch, cancelled = env.queue._fetch_open_selection, []

    async def cancel_then(*args: Any) -> Any:
        current = env.queue.current()
        if env.queue._ctx[current.id].get("resent"):
            cancelled.append(await env.queue.cancel(current.id))
        return await fetch(*args)

    env.queue._fetch_open_selection = cancel_then
    assert (await send_one(env)).phase is DeliveryPhase.CANCELLED
    assert (cancelled, env.frame.upload_calls) == ([True], 1)
