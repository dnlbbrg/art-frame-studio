"""A picture sent to be kept: what ties the wish to its album entry, and what ends the wish."""

from __future__ import annotations

from typing import Any
from unittest.mock import AsyncMock, patch

from freezegun.api import FrozenDateTimeFactory
import pytest

from custom_components.artframe_studio.api.errors import ApiNotSentError
from custom_components.artframe_studio.const import PRIORITY_MANUAL
from custom_components.artframe_studio.models import Delivery, DeliveryPhase

from .delivery_support import Env, delivery_fast_sleep  # noqa: F401
from .eviction_support import LOST, album_ids, eviction_env, send_one  # noqa: F401
from .test_delivery_kept import know, no_pause  # noqa: F401
from .test_delivery_resend import passes_over


async def send_kept(env: Env, seed: int = 1) -> Delivery:
    """Send a picture with "keep" chosen, as the panel does."""
    image = await env.image(seed)
    await env.queue.sync.map.want(image.id)
    delivery = await env.queue.submit(image.id, priority=PRIORITY_MANUAL, source="panel")
    await env.settle()
    return env.get(delivery)


@pytest.mark.parametrize("generation", [1, 2])
@pytest.mark.parametrize("alike", [False, True])
async def test_the_next_pictures_do_not_push_it_out_before_it_was_copied(
    make: Any, generation: int, alike: bool
) -> None:
    """Only the backup before a delete saw it, maybe as a picture of its own."""
    env = await make(generation)
    await know(env, 1)
    if alike:
        twin = await env.image(1)
        real = env.library.add(  # the same picture once more, stored apart
            await env.library.original_bytes(twin.id), title="twin", source="test"
        )
        await real
        patcher = patch(
            "custom_components.artframe_studio.frame_sync_copy.library_twin",
            AsyncMock(return_value=None),
        )
        patcher.start()
    try:
        done = await send_kept(env)
        assert done.phase is DeliveryPhase.SHOWN
        sent = max(album_ids(env))
        for seed in range(2, 14):
            await env.send(seed)
            await env.settle()
    finally:
        if alike:
            patcher.stop()
    assert {1, sent} <= set(album_ids(env))
    assert env.queue.sync.map.kept == {1, sent}
    assert env.queue.sync.map.wanted == {}


async def test_a_second_upload_takes_the_mark_over(make: Any) -> None:
    env = await make(1, 4)
    await know(env)
    passes_over(env, 1)
    done = await send_kept(env)
    assert (done.phase, env.frame.upload_calls) == (DeliveryPhase.SHOWN, 2)
    newest = max(album_ids(env))
    assert newest == 6  # the first upload, 5, left the album for it
    await know(env, strict=False)
    assert (env.queue.sync.map.kept, env.queue.sync.map.wanted) == ({newest}, {})


def taking_back(env: Env, why: str, then: Any = None) -> None:
    """Leave open whether the frame took the first upload before the cloud drops it."""
    app = env.queue._app
    forget, upload = app.forget_image, env.openapi.upload

    async def forgets(device_id: str, index: int) -> None:
        if why == "taken":
            env.frame.entry(index)["waiting"] = False
        await forget(device_id, index)
        env.frame.storage_error = LOST if why == "unread" else None
        if then is not None:
            then()

    async def uploads(device_id: str, jpeg: bytes) -> None:
        env.frame.storage_error = None
        await upload(device_id, jpeg)

    app.forget_image, env.openapi.upload = forgets, uploads


@pytest.mark.parametrize("why", ["unread", "taken"])
async def test_the_mark_moves_on_when_the_frame_may_hold_the_first_upload(
    make: Any, why: str
) -> None:
    env = await make(1, 4)
    await know(env)
    passes_over(env, 1)
    taking_back(env, why)
    done = await send_kept(env)
    assert (done.phase, env.frame.upload_calls) == (DeliveryPhase.SHOWN, 2)
    sync_map = env.queue.sync.map
    assert sync_map.pending == {5}  # the sweep frees the slot it may have taken
    await know(env, strict=False)
    assert (sync_map.kept, sync_map.wanted) == ({max(album_ids(env))}, {})


@pytest.mark.parametrize("why", ["read", "unread", "taken"])
async def test_a_mark_a_person_ends_during_the_second_upload_stays_ended(
    make: Any, why: str
) -> None:
    env = await make(1, 4)
    await know(env)
    passes_over(env, 1)
    sync_map, ended = env.queue.sync.map, []

    def allow_deletion() -> None:
        ended.append(set(sync_map.kept))
        sync_map.kept.clear()

    taking_back(env, why, allow_deletion)
    done = await send_kept(env)
    assert (done.phase, env.frame.upload_calls) == (DeliveryPhase.SHOWN, 2)
    await know(env, strict=False)
    assert (ended, sync_map.kept, sync_map.wanted) == ([{5}], set(), {})


@pytest.mark.parametrize("older", [True, False])
async def test_when_the_second_upload_fails_the_choice_is_not_lost(make: Any, older: bool) -> None:
    env = await make(1, 4)
    sync_map = env.queue.sync.map
    if older:
        await send_one(env)
        await know(env, 5, strict=False)
        assert sync_map.kept == {5}
    else:
        await know(env)

    def no_more() -> None:
        env.frame.upload_error = ApiNotSentError("offline")

    env.frame.upload_calls = 0
    passes_over(env, 1, no_more)
    before = len(env.frame.album)
    done = await (send_one(env) if older else send_kept(env))
    assert done.phase is DeliveryPhase.FAILED
    assert len(env.frame.album) == before
    if older:
        assert (sync_map.kept, sync_map.wanted) == ({5}, {})
    else:
        assert (sync_map.kept, list(sync_map.wanted)) == (set(), [done.image_id])
    # "Send again" names no choice, and the picture is kept when it arrives.
    env.frame.upload_error = None
    env.frame.display_on_upload = True
    env.openapi.__dict__.pop("upload")
    await env.queue.submit(done.image_id, priority=PRIORITY_MANUAL, source="panel")
    await env.settle()
    await know(env, strict=False)
    assert (sync_map.kept, sync_map.wanted) == ({max(album_ids(env))}, {})


async def test_cancelled_between_the_two_uploads_nothing_waits_to_be_kept(make: Any) -> None:
    env = await make(1, 4)
    await know(env)
    passes_over(env, 1)
    sync_map = env.queue.sync.map
    taken_back = sync_map.taken_back

    async def then_cancel(album_id: int, image_id: str) -> None:
        (running,) = (d for d in env.queue.history() if d.image_id == image_id)
        assert await env.queue.cancel(running.id)
        await taken_back(album_id, image_id)

    with patch.object(sync_map, "taken_back", then_cancel):
        done = await send_kept(env)
    assert (done.phase, env.frame.upload_calls) == (DeliveryPhase.CANCELLED, 1)
    assert (sync_map.kept, sync_map.wanted) == (set(), {})


async def test_a_picture_the_frame_shows_already_is_kept_at_once(
    make: Any, freezer: FrozenDateTimeFactory
) -> None:
    env = await make(2, 3)
    first = await send_one(env)
    await know(env, strict=False)
    env.poll_during_prepare(freezer)
    sync_map = env.queue.sync.map
    await sync_map.want(first.image_id)
    again = await env.queue.submit(first.image_id, priority=PRIORITY_MANUAL, source="panel")
    await env.settle()
    assert env.get(again).timings.get("skipped") == 1
    assert (sync_map.kept, sync_map.wanted) == ({4}, {})


async def test_a_picture_someone_replaced_on_display_is_still_kept(make: Any) -> None:
    """It is in the album all the same, where only the next listing finds it."""
    env = await make(2, 3)
    await know(env)
    sync_map = env.queue.sync.map
    upload = env.openapi.upload

    async def then_another(device_id: str, jpeg: bytes) -> None:
        await upload(device_id, jpeg)
        env.frame.pending.clear()
        env.frame.displayed = env.frame.album[-1]["key"]

    with patch.object(env.openapi, "upload", then_another):
        done = await send_kept(env)
    assert done.phase is DeliveryPhase.REPLACED
    await sync_map.want((await env.image(2)).id)
    assert done.image_id in sync_map.wanted
    await know(env, strict=False)
    assert sync_map.kept == {4}
