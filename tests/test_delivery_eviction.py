"""Making room on a full frame with the targeted delete, and the way back to the public one."""

from __future__ import annotations

import asyncio
import time
from typing import Any
from unittest.mock import AsyncMock, patch

import pytest

from custom_components.artframe_studio.api.errors import ApiError, ApiUnavailableError
from custom_components.artframe_studio.frame_delete import FrameRemoval
from custom_components.artframe_studio.frame_delete_chosen import Pick, async_delete_chosen
from custom_components.artframe_studio.models import DeliveryPhase

from .delivery_support import delivery_fast_sleep  # noqa: F401
from .eviction_support import (
    album_ids,
    eviction_env,  # noqa: F401
    index_of,
    not_shown,
    send_one,
)
from .fakes import pattern


@pytest.mark.parametrize("generation", [1, 2])
async def test_the_oldest_picture_goes_the_targeted_way(make, generation: int) -> None:
    env = await make(generation)
    oldest = index_of(env, 1)
    done = await send_one(env)
    assert done.phase is DeliveryPhase.SHOWN
    assert album_ids(env) == list(range(2, 12))
    assert (env.frame.released, env.frame.forgotten) == ([oldest], [oldest])
    assert (env.frame.public_deletes, env.frame.stranded) == (0, set())


@pytest.mark.parametrize("generation", [1, 2])
async def test_the_picture_on_display_is_passed_over(make, generation: int) -> None:
    env = await make(generation)
    env.frame.displayed = env.frame.album[-1]["key"]
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert album_ids(env) == [1, *range(3, 12)]
    assert env.frame.public_deletes == 0


async def test_a_picture_with_a_damaged_copy_is_passed_over(make) -> None:
    env = await make(2)
    sync = env.queue.sync
    await sync.import_entries(await env.queue._app.list_album(env.info.device_id), strict=True)
    path = env.library._original_path(sync.map.protected_copy(1))
    path.write_bytes(b"damaged")
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert 1 in album_ids(env)
    assert 2 not in album_ids(env)


@pytest.mark.parametrize("known", [True, False])
async def test_while_the_selected_picture_waits_the_one_still_shown_is_passed_over(
    make, known: bool
) -> None:
    """Every other stored picture may go; the waiting one is the owner's newest choice."""
    env = await make(1)
    env.frame.displayed = None
    for entry in env.frame.album:
        entry["waiting"] = entry["id"] not in (1, 2)
    env.frame.selected = index_of(env, 10)
    shown = index_of(env, 1)
    if known:
        env.queue.sync.map.shown = shown
    env.frame.deaf_wakes = 2  # it answers the release but fetches nothing before the upload
    env.queue._fetch_open_selection = AsyncMock(return_value=False)  # type: ignore[method-assign]
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert env.frame.public_deletes == 0
    gone = {1, 2, 3} - set(album_ids(env))
    assert gone == ({2} if known else {1})


async def test_a_frame_that_does_not_let_go_falls_back_to_the_public_delete(make) -> None:
    env = await make(1)
    env.frame.asleep = True
    oldest = index_of(env, 1)
    not_shown(await send_one(env), "waiting")
    assert (env.frame.public_deletes, env.frame.forgotten) == (1, [])
    assert env.frame.stranded == {oldest}  # the sweep frees this slot later
    assert env.queue.sync.map.pending == set()


@pytest.mark.parametrize("error", [ApiError("190"), ApiUnavailableError("cap reached")])
async def test_an_app_that_refuses_falls_back_to_the_public_delete(make, error) -> None:
    env = await make(2)
    env.frame.release_error = error
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert (env.frame.public_deletes, env.frame.delete_calls) == (1, 1)


async def test_few_app_calls_left_go_to_listings_only(make) -> None:
    env = await make(2)
    env.queue._app.calls_to_spare = False
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert (env.frame.public_deletes, env.frame.storage_calls) == (1, 1)


@pytest.mark.parametrize("cause", ["release refused", "storage unread"])
async def test_the_public_delete_never_takes_the_picture_on_display(make, cause: str) -> None:
    env = await make(2)
    env.frame.displayed = env.frame.album[-1]["key"]
    await env.coordinator.async_refresh()
    error = ApiError("190")
    if cause == "release refused":
        env.frame.release_error = error
    else:
        env.frame.storage_error = error
    done = await send_one(env)
    assert done.phase is DeliveryPhase.SHOWN
    assert (album_ids(env), env.frame.public_deletes) == ([1, *range(3, 12)], 0)


async def test_the_public_delete_needs_every_copy_undamaged(make) -> None:
    env = await make(2)
    env.frame.release_error = ApiError("190")
    real = FrameRemoval.verify

    async def verify(self: FrameRemoval, album_id: int) -> None:
        if album_id == 4:
            env.library._original_path(self._map.protected_copy(4)).write_bytes(b"damaged")
        await real(self, album_id)

    with patch.object(FrameRemoval, "verify", verify):
        done = await send_one(env)
    assert done.phase is DeliveryPhase.SHOWN
    assert (album_ids(env), env.frame.public_deletes) == (list(range(2, 12)), 0)


async def test_a_picture_that_arrives_during_a_failed_try_is_backed_up_first(make) -> None:
    env = await make(1)
    env.frame.asleep = True
    late = pattern(900, (90, 120))

    async def arrives() -> None:
        if not env.frame.released and len(env.frame.album) == 10:
            env.frame.add(late)

    env.frame.before_delete = arrives
    await send_one(env)
    assert env.queue.sync.has_entry(11, protected=True)


# ------------------------------------------------------- Gen 1: a slot of the frame itself


async def test_a_full_memory_behind_a_short_album_frees_one_slot(make) -> None:
    env = await make(1, 6)
    env.frame.stranded = {11, 12, 13, 14}  # nobody knows these
    oldest = index_of(env, 1)
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert env.frame.released == [oldest]
    assert env.frame.stranded == {11, 12, 13, 14}
    assert album_ids(env) == [2, 3, 4, 5, 6, 7]


async def test_a_known_picture_left_behind_goes_before_an_album_picture(make) -> None:
    env = await make(1, 10)
    sync = env.queue.sync
    album = await env.queue._app.list_album(env.info.device_id)
    sync.map.see_album(album)
    await sync.import_entries(album, strict=True)
    lost = env.frame.album.pop()["index"]
    env.frame.stranded = {lost}
    sync.map.entries[1]["missing"] = 2
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert (env.frame.released, env.frame.forgotten) == ([lost], [])


async def test_waiting_pictures_are_dropped_once_the_frame_let_go(make) -> None:
    env = await make(1, 8)
    waiting = [e for e in env.frame.album if e["id"] in (2, 3)]
    for entry in waiting:
        entry["waiting"] = True
    env.frame.stranded = {11, 12, 13, 14}
    oldest = index_of(env, 1)
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert env.frame.forgotten == [oldest, *(e["index"] for e in reversed(waiting))]
    assert env.frame.released == [oldest]
    images, _ = await env.library.list(None, 1000, view="imports")
    assert len([i for i in images if i.protected]) == 8


async def test_a_second_slot_is_freed_when_the_selected_picture_takes_the_first(make) -> None:
    env = await make(1, 8)
    env.frame.displayed = None
    selected = env.frame.album[0]
    selected["waiting"] = True
    env.frame.selected = selected["index"]
    env.frame.stranded = {11, 12, 13}

    async def lands() -> None:
        selected["waiting"] = False

    env.frame.before_delete = lands
    expected = [index_of(env, 1), index_of(env, 2)]
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert env.frame.released == expected
    assert 8 in album_ids(env)


async def test_a_memory_full_of_unknown_pictures_does_not_stop_the_upload(make) -> None:
    env = await make(1, 0)
    env.frame.stranded = set(range(11, 21))
    not_shown(await send_one(env), "memory_full")
    assert (env.frame.released, env.frame.delete_calls) == ([], 0)


async def test_an_unread_memory_does_not_stop_an_upload_with_room(make) -> None:
    env = await make(1, 3)
    env.frame.storage_error = ApiUnavailableError("HTTP 502")
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert env.frame.delete_calls == 0


async def test_a_restart_after_the_eviction_evicts_nothing_more(make) -> None:
    env = await make(1)
    gate = asyncio.Event()

    async def hang(*_: Any) -> None:
        await gate.wait()

    with patch.object(env.openapi, "upload", hang):
        delivery = await env.send(1)
        await env.wait_phase(delivery, DeliveryPhase.UPLOADING)
        env.queue._ctx[delivery.id]["upload_sent"] = False
        await env.queue._save()
        await env.queue.async_unload()
    env.frame.stranded = {241}
    env.build_queue(app=True)
    await env.queue.resume_after_restart()
    await env.settle()
    assert env.frame.delete_calls == 1


async def test_a_chosen_delete_waits_for_the_running_upload(make) -> None:
    env = await make(2, 4)
    gate = asyncio.Event()
    upload = env.openapi.upload

    async def slow(device_id: str, jpeg: bytes) -> None:
        await gate.wait()
        await upload(device_id, jpeg)

    runtime: Any = AsyncMock()
    device_id = env.info.device_id
    runtime.app, runtime.frames = env.queue._app, {device_id: env.info}
    runtime.syncs = {device_id: env.queue.sync}
    await env.queue.sync.import_entries(await runtime.app.list_album(device_id), strict=True)
    with patch.object(env.openapi, "upload", slow):
        delivery = await env.send(1)
        await env.wait_phase(delivery, DeliveryPhase.UPLOADING)
        delete = asyncio.ensure_future(async_delete_chosen(runtime, device_id, Pick(album_id=1)))
        for _ in range(30):  # reading and hashing the copy runs in the executor
            await env.hass.async_add_executor_job(time.sleep, 0.01)
        assert (env.frame.released, delete.done()) == ([], False)
        gate.set()
        assert (await delete).state == "done"
    await env.settle()
    assert env.phase(delivery) is DeliveryPhase.SHOWN
