"""A full frame whose oldest picture may not go: another one leaves, and the delivery goes out."""

from __future__ import annotations

from datetime import timedelta
from typing import Any
from unittest.mock import AsyncMock, patch

from freezegun.api import FrozenDateTimeFactory
import pytest

from custom_components.artframe_studio.api.app_frame import FrameStorage
from custom_components.artframe_studio.api.errors import ApiUnavailableError
from custom_components.artframe_studio.frame_sweep import async_sweep
from custom_components.artframe_studio.models import DeliveryPhase

from .delivery_support import Env, delivery_fast_sleep  # noqa: F401
from .eviction_support import (
    album_ids,
    eviction_env,  # noqa: F401
    index_of,
    lists_fail_once,
    not_shown,
    send_one,
)

LOST = ApiUnavailableError("HTTP 502")


def entry(env: Env, album_id: int) -> dict[str, Any]:
    return next(e for e in env.frame.album if e["id"] == album_id)


def wait_in_cloud(env: Env, *numbers: int) -> None:
    for number in numbers:
        entry(env, number)["waiting"] = True


async def report(env: Env, album_id: int, *, online: bool = True) -> None:
    """Let the coordinator report this picture."""
    env.frame.displayed = entry(env, album_id)["key"]
    env.frame.online = online
    await env.coordinator.async_refresh()


# ---------------------------------------------- what the try already removed


async def test_a_picture_already_removed_is_not_followed_by_a_second_one(make) -> None:
    """The try took a waiting picture, then the frame stayed silent and listing failed."""
    env = await make(1)
    wait_in_cloud(env, 2, 3)
    env.frame.stranded = {11, 12}
    env.frame.asleep = True
    with lists_fail_once(env, lambda: "release" in env.frame.calls):
        done = await send_one(env)
    not_shown(done, "waiting")
    assert (env.frame.public_deletes, album_ids(env)) == (0, [1, *range(3, 12)])


async def test_a_silent_frame_loses_only_the_waiting_picture_this_upload_needs(make) -> None:
    env = await make(1)
    wait_in_cloud(env, 2, 3, 4)
    env.frame.stranded = {11, 12, 13}
    env.frame.asleep = True
    not_shown(await send_one(env), "waiting")
    assert album_ids(env) == [1, *range(3, 12)]


async def test_a_silent_frame_with_room_in_the_album_loses_nothing(make) -> None:
    env = await make(1, 8)
    wait_in_cloud(env, 2, 3)
    env.frame.stranded = {11, 12, 13, 14}
    env.frame.asleep = True
    not_shown(await send_one(env), "waiting")
    assert env.frame.delete_calls == 0


async def test_a_picture_selected_while_a_waiting_one_is_dropped_stays(make) -> None:
    env = await make(1)
    wait_in_cloud(env, 2)
    env.frame.stranded = {11}
    forget = env.queue._app.forget_image

    async def then_selected(device_id: str, index: int) -> None:
        await forget(device_id, index)
        if len(env.frame.forgotten) == 1:
            env.frame.selected = index_of(env, 1)

    expected = index_of(env, 3)
    with patch.object(env.queue._app, "forget_image", then_selected):
        assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert env.frame.released == [expected]
    assert 1 in album_ids(env)


async def test_a_failed_reading_after_a_drop_is_made_again_before_the_release(make) -> None:
    env = await make(1)
    wait_in_cloud(env, 2)
    env.frame.stranded = {11}
    app = env.queue._app
    forget, wake = app.forget_image, app.wake_frame

    async def then_selected(device_id: str, index: int) -> None:
        await forget(device_id, index)
        if len(env.frame.forgotten) == 1:
            env.frame.selected = index_of(env, 1)
            env.frame.storage_error = LOST

    async def readable_again(device_id: str) -> None:
        env.frame.storage_error = None
        await wake(device_id)

    with (
        patch.object(app, "forget_image", then_selected),
        patch.object(app, "wake_frame", readable_again),
    ):
        assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert 1 in album_ids(env)


async def test_after_an_unclear_answer_the_other_waiting_pictures_stay(make) -> None:
    env = await make(1, 8)
    wait_in_cloud(env, 2, 3, 4)
    env.frame.stranded = {11, 12, 13, 14, 15}
    app = env.queue._app
    forget = app.forget_image

    async def second_reply_lost(device_id: str, index: int) -> None:
        await forget(device_id, index)
        if len(env.frame.forgotten) == 2:
            raise LOST

    with (
        patch.object(app, "forget_image", second_reply_lost),
        lists_fail_once(env, lambda: len(env.frame.forgotten) == 2),
    ):
        done = await send_one(env)
    not_shown(done, "waiting")
    assert album_ids(env) == [3, 4, 5, 6, 7, 8, 9]


async def test_after_one_unclear_answer_no_second_picture_goes(make) -> None:
    env = await make(1)
    wait_in_cloud(env, 7, 8, 9, 10)
    env.frame.selected = index_of(env, 10)
    env.queue.sync.map.shown = index_of(env, 1)
    await report(env, 10, online=False)
    env.frame.lose_delete_reply = True
    with lists_fail_once(env, lambda: env.frame.delete_calls > 0):
        await send_one(env)
    assert env.frame.calls.count("forget") == 1
    assert env.frame.public_deletes == 0


# ------------------------------------------------- the oldest one is on display


@pytest.mark.parametrize("why", ["offline", "silent"])
async def test_gen2_keeps_the_shown_oldest_and_the_next_one_goes(make, why: str) -> None:
    env = await make(2)
    await report(env, 1, online=why != "offline")
    env.frame.lose_release_reply = why == "silent"
    second = index_of(env, 2)
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert album_ids(env) == [1, *range(3, 12)]
    assert (env.frame.public_deletes, env.frame.forgotten) == (0, [second])


async def test_gen2_offline_drops_a_waiting_picture_first(make) -> None:
    env = await make(2)
    await report(env, 1, online=False)
    wait_in_cloud(env, 5, 6)
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert album_ids(env) == [1, 2, 3, 4, 6, 7, 8, 9, 10, 11]


async def test_gen1_offline_keeps_the_number_for_the_sweep(
    make, freezer: FrozenDateTimeFactory
) -> None:
    """The frame still holds the picture that left the album, so its number must not be lost."""
    env = await make(1)
    await report(env, 1, online=False)
    second = index_of(env, 2)
    not_shown(await send_one(env), "waiting")
    assert album_ids(env) == [1, *range(3, 12)]
    assert (env.frame.released, second in env.frame.stored()) == ([], True)
    assert env.queue.sync.map.holders(second) == [2]


async def test_a_damaged_copy_stays_and_another_picture_goes(make) -> None:
    env = await make(2)
    env.queue._app.calls_to_spare = False
    sync = env.queue.sync
    await sync.import_entries(await env.queue._app.list_album(env.info.device_id), strict=True)
    env.library._original_path(sync.map.protected_copy(1)).write_bytes(b"damaged")
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert (album_ids(env), env.frame.public_deletes) == ([1, *range(3, 12)], 0)


async def test_only_when_nothing_can_go_the_delivery_fails(make) -> None:
    env = await make(2)
    sync = env.queue.sync
    await sync.import_entries(await env.queue._app.list_album(env.info.device_id), strict=True)
    for number in range(1, 11):
        env.library._original_path(sync.map.protected_copy(number)).write_bytes(b"damaged")
    done = await send_one(env)
    assert (done.phase, env.frame.delete_calls) == (DeliveryPhase.FAILED, 0)


# ------------------------------------------------------- the storage cannot be read


async def test_a_gen1_frame_never_read_still_takes_pictures(make) -> None:
    """The reported picture and the newest one on the frame may both be on display."""
    env = await make(1)
    env.frame.storage_error = LOST
    await report(env, 1)
    wait_in_cloud(env, *range(4, 11))
    env.frame.album.remove(entry(env, 3))
    env.frame.add(b"", None)
    entry(env, 11)["waiting"] = True
    entry(env, 11)["key"] = entry(env, 10)["key"]
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert album_ids(env) == [1, 2, *range(5, 13)]
    assert env.frame.public_deletes == 0


async def test_an_old_reading_says_nothing_about_the_display(
    make, freezer: FrozenDateTimeFactory
) -> None:
    env = await make(1)
    stored = frozenset(env.frame.stored())
    env.queue.sync.map.see_storage(FrameStorage(index_of(env, 5), stored))
    freezer.tick(timedelta(hours=2, seconds=1))
    env.frame.storage_error = LOST
    env.frame.displayed = None
    await env.coordinator.async_refresh()
    wait_in_cloud(env, *range(2, 11))  # so 1 is the newest one on the frame
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert album_ids(env) == [1, *range(3, 12)]


async def test_a_recent_reading_protects_besides_the_reported_picture(make) -> None:
    env = await make(1)
    stored = frozenset(env.frame.stored())
    env.queue.sync.map.see_storage(FrameStorage(index_of(env, 2), stored))
    env.frame.storage_error = LOST
    await report(env, 1)
    not_shown(await send_one(env), "waiting")
    assert album_ids(env) == [1, 2, *range(4, 12)]


async def test_a_public_delete_that_left_every_picture_is_no_room(make) -> None:
    """The count in the reply only stands for a listing when it says one picture went."""
    env = await make(2)
    env.queue._app.calls_to_spare = False

    async def nothing_went(device_id: str, which: str) -> tuple[int, int]:
        return 0, 10

    with patch.object(env.openapi, "delete", nothing_went):
        done = await send_one(env)
    assert (done.phase, done.error) == (DeliveryPhase.FAILED, "the frame did not delete an image")
    assert env.frame.upload_calls == 0


async def test_a_dropped_number_never_stands_for_a_picture_nobody_saw(
    make, freezer: FrozenDateTimeFactory
) -> None:
    """Nobody could read the frame, which holds a foreign picture under the waiting one's number."""
    env = await make(1)
    wait_in_cloud(env, 2)
    number = index_of(env, 2)
    env.frame.stranded = {number}
    env.frame.storage_error = LOST
    await report(env, 1, online=False)
    not_shown(await send_one(env), "waiting")
    assert album_ids(env) == [1, *range(3, 12)]
    env.frame.storage_error = None
    env.frame.online = True
    await env.coordinator.async_refresh()
    for _ in range(12):
        freezer.tick(timedelta(minutes=15))
        album = await env.queue._app.list_album(env.info.device_id)
        with patch("custom_components.artframe_studio.frame_sync._pause", AsyncMock()):
            await env.queue.sync.album_pass(album)
        await async_sweep(env.queue._app, env.queue.sync, env.info, album)
    assert number not in env.frame.released
    assert env.queue.sync.map.unknown == {number}


async def test_gen2_keeps_the_reported_picture_when_the_app_selects_none(make) -> None:
    """The frame is asked itself, and its app reading names no picture: the report still counts."""
    env = await make(2)
    await report(env, 1)
    env.frame.selected = 0
    second = index_of(env, 2)
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert album_ids(env) == [1, *range(3, 12)]
    assert (env.frame.released, env.frame.public_deletes) == ([second], 0)
