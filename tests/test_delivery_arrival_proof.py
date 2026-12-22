"""What proves that a Gen 1 frame holds a picture, and what does not (issue #11)."""

from __future__ import annotations

import asyncio
from typing import Any
from unittest.mock import AsyncMock, patch

import pytest

from custom_components.artframe_studio.api.errors import ApiUnavailableError
from custom_components.artframe_studio.const import CONFIRM_SCHEDULE, EVENT_IMAGE_SHOWN
from custom_components.artframe_studio.models import DeliveryPhase

from .delivery_support import Env, delivery_fast_sleep  # noqa: F401
from .eviction_support import eviction_env, lists_fail_once, not_shown, send_one  # noqa: F401
from .fakes import pattern


def _held(env: Env) -> bool:
    """Return True when the frame holds the newest album picture."""
    return env.frame.album[0]["index"] in env.frame.stored()


async def test_without_the_app_the_report_is_no_proof_and_nobody_waits(make: Any) -> None:
    env = await make(1, 3)
    env.build_queue(app=False)
    shown: list[Any] = []
    env.hass.bus.async_listen(EVENT_IMAGE_SHOWN, shown.append)
    done = await send_one(env)
    not_shown(done, "cloud_only")
    assert shown == []
    # It ends with the first report of the picture, not after hours.
    assert (done.updated_at - done.created_at).total_seconds() < 60


async def test_a_storage_nobody_can_read_leaves_the_proof_to_the_album(make: Any) -> None:
    env = await make(1, 3)
    env.frame.storage_error = ApiUnavailableError("HTTP 502")
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert _held(env)


async def test_a_number_an_older_picture_may_still_hold_proves_nothing(make: Any) -> None:
    """The cloud gave the upload a number under which the frame holds a picture nobody knows."""
    env = await make(1, 3)
    env.frame.deaf_wakes = 99
    upload = env.openapi.upload

    async def reused(device_id: str, jpeg: bytes) -> None:
        await upload(device_id, jpeg)
        index = env.frame.album[0]["index"]
        env.frame.stranded = {index}
        env.queue.sync.map.unknown = {index}

    env.openapi.upload = reused
    not_shown(await send_one(env), "waiting")


async def test_a_picture_fetched_after_the_delivery_gave_up_is_shown_late(make: Any) -> None:
    env = await make(1, 3)
    await env.queue.resume_after_restart()
    env.frame.deaf_wakes = 99
    done = await send_one(env)
    not_shown(done, "waiting")
    calls = len(env.frame.calls)
    await env.coordinator.async_refresh()
    await env.settle()
    assert env.phase(done) is DeliveryPhase.UNCONFIRMED
    assert len(env.frame.calls) == calls  # looking late costs nothing
    env.frame.album[0]["waiting"] = False
    env.coordinator.set_album(await env.queue._app.list_album(env.info.device_id))
    await env.settle()
    late = env.get(done)
    assert (late.phase, late.error, late.timings["late"]) == (DeliveryPhase.SHOWN, None, 1)
    await env.queue.async_unload()


async def test_the_album_proves_the_picture_also_when_the_frame_went_offline(make: Any) -> None:
    env = await make(1, 3)
    env.frame.deaf_wakes = 99

    async def fetched_then_gone(_refreshed: Any, _seconds: float) -> bool:
        if not env.frame.album[0].get("waiting"):
            return False
        env.frame.album[0]["waiting"] = False
        env.coordinator.set_album(await env.queue._app.list_album(env.info.device_id))
        env.frame.online = False
        await env.coordinator.async_refresh()
        return True

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(
            "custom_components.artframe_studio.delivery_confirm._wait_refresh", fetched_then_gone
        )
        assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert env.queue.arrivals()[0]["unproven"] is None


async def test_a_number_the_frame_held_before_the_wake_proves_nothing(make: Any) -> None:
    """Nobody noted the older picture as unknown yet, but the last reading already had it."""
    env = await make(1, 3)
    env.frame.deaf_wakes = 99
    upload = env.openapi.upload

    async def reused(device_id: str, jpeg: bytes) -> None:
        await upload(device_id, jpeg)
        env.frame.stranded = {env.frame.album[0]["index"]}
        env.queue.sync.map.see_storage(await env.queue._app.frame_storage(device_id))

    env.openapi.upload = reused
    not_shown(await send_one(env), "waiting")


async def test_seeing_the_picture_on_the_frame_is_no_second_listing(make: Any) -> None:
    """Two listings without a picture mean it is gone, so one listing must never count twice."""
    env = await make(1, 3)
    listings: list[Any] = []

    async def follow(album: Any) -> None:
        listings.append(album)

    env.queue.sync._follow_album = follow
    stop = await env.queue.sync.async_start()
    album = await env.queue._app.list_album(env.info.device_id)
    env.coordinator.set_album(album)
    await asyncio.sleep(0)
    assert len(listings) == 1
    env.coordinator.note_on_frame(album[0].album_id)
    await asyncio.sleep(0)
    assert len(listings) == 1
    assert env.coordinator.album[0].on_frame
    stop()


async def test_a_late_report_without_the_app_is_not_taken_for_a_replacement(make: Any) -> None:
    """Other content before the cloud selects the upload is no sign that somebody chose it."""
    env = await make(1, 3)
    env.build_queue(app=False)
    env.frame.upload_delay_polls = 99
    other = env.frame.add(pattern(998))
    env.frame.pending.append([len(CONFIRM_SCHEDULE) - 1, other])

    async def selected_now(_refreshed: Any, _seconds: float) -> bool:
        if env.frame.displayed == env.frame.album[0]["key"]:
            return False
        env.frame.pending.clear()
        env.frame.displayed = env.frame.album[0]["key"]
        await env.coordinator.async_refresh()
        return True

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(
            "custom_components.artframe_studio.delivery_confirm._wait_refresh", selected_now
        )
        not_shown(await send_one(env), "cloud_only")


async def test_the_album_view_knows_at_once_what_the_memory_proved(make: Any) -> None:
    """Without that the sweep takes the new picture for an unknown one and lists again."""
    env = await make(1, 3)
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert env.coordinator.album[0].on_frame


async def test_the_sweep_judges_by_the_newest_album(make: Any) -> None:
    env = await make(1, 3)
    judged: list[Any] = []

    async def sweep(_app: Any, _sync: Any, _frame: Any, album: Any) -> None:
        judged.append(album)

    old = await env.queue._app.list_album(env.info.device_id)
    env.coordinator.album = newest = list(old)
    env.queue.sync.album_pass = AsyncMock()
    with patch("custom_components.artframe_studio.frame_sync.async_sweep", sweep):
        await env.queue.sync._follow_album(old)
    assert judged[0] is newest
