"""The ways around a targeted eviction: the public delete, and an upload that goes ahead anyway."""

from __future__ import annotations

from datetime import timedelta
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
import pytest

from custom_components.artframe_studio.api.errors import (
    ApiError,
    ApiUnavailableError,
    FrameFullError,
)
from custom_components.artframe_studio.frame_sync_copy import DiskFullSyncError, FrameSyncError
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
from .fakes import pattern

LOST = ApiUnavailableError("HTTP 502")


# ---------------------------------------------------- never the picture on display


async def test_with_few_calls_left_the_storage_still_says_what_is_shown(make) -> None:
    """The key a Gen 1 frame reports names another picture, so it protects nothing."""
    env = await make(1)
    env.queue._app.calls_to_spare = False
    env.frame.selected = index_of(env, 1)
    done = await send_one(env)
    not_shown(done, "waiting")
    assert (album_ids(env), env.frame.storage_calls) == ([1, *range(3, 12)], 1)
    assert env.frame.public_deletes == 0


@pytest.mark.parametrize("restart", [False, True])
async def test_an_unread_storage_falls_back_to_the_last_one_known(make, restart: bool) -> None:
    env = await make(1)
    sync = env.queue.sync
    env.frame.selected = index_of(env, 1)
    device_id = env.info.device_id
    sync.map.see_storage(await env.queue._app.frame_storage(device_id))
    await sync.map.save()
    if restart:
        await env.queue.async_unload()
        env.build_queue(app=True)
        await env.queue.sync.async_load()
    env.frame.storage_error = LOST
    done = await send_one(env)
    not_shown(done, "waiting")
    assert (album_ids(env), env.frame.public_deletes) == ([1, *range(3, 12)], 0)


async def test_a_gen1_frame_nobody_ever_read_loses_its_oldest(make) -> None:
    env = await make(1)
    env.frame.storage_error = LOST
    done = await send_one(env)
    not_shown(done, "waiting")
    assert album_ids(env) == list(range(2, 12))


# ------------------------------------------------- a failing listing after a failed try


async def test_the_covered_listing_serves_when_listing_again_fails(make) -> None:
    env = await make(2)
    env.frame.release_error = ApiError("190")
    with lists_fail_once(env, lambda: "release" in env.frame.calls and not env.frame.delete_calls):
        done = await send_one(env)
    assert done.phase is DeliveryPhase.SHOWN
    assert env.frame.public_deletes == 1


async def test_an_old_covered_listing_does_not_serve(make, freezer: FrozenDateTimeFactory) -> None:
    env = await make(2)

    async def slow() -> None:
        freezer.tick(timedelta(seconds=61))

    env.frame.before_delete = slow
    env.frame.release_error = ApiError("190")
    with lists_fail_once(env, lambda: "release" in env.frame.calls):
        done = await send_one(env)
    assert done.phase is DeliveryPhase.FAILED
    assert env.frame.delete_calls == 0


async def test_a_removal_of_unknown_outcome_is_not_followed_by_a_second_one(make) -> None:
    """The covered listing still names a picture that may be gone, so it picks nothing more."""
    env = await make(2)
    env.frame.lose_delete_reply = True
    with lists_fail_once(env, lambda: "forget" in env.frame.calls):
        done = await send_one(env)
    assert done.phase is DeliveryPhase.FAILED
    assert (env.frame.delete_calls, env.frame.public_deletes) == (1, 0)


@pytest.mark.parametrize("targeted", [True, False])
async def test_a_confirmed_delete_needs_no_listing_after_it(make, targeted: bool) -> None:
    env = await make(2)
    env.queue._app.calls_to_spare = targeted
    with lists_fail_once(env, lambda: env.frame.delete_calls > 0):
        done = await send_one(env)
    assert done.phase is DeliveryPhase.SHOWN
    assert env.frame.delete_calls == 1


async def test_a_public_delete_of_unknown_outcome_stops_the_upload(make) -> None:
    env = await make(2)
    env.queue._app.calls_to_spare = False
    env.frame.lose_delete_reply = True
    with lists_fail_once(env, lambda: env.frame.delete_calls > 0):
        done = await send_one(env)
    assert done.phase is DeliveryPhase.FAILED
    assert (env.frame.delete_calls, env.frame.upload_calls) == (1, 0)


# ---------------------------------------------- an album with room is never held up


@pytest.mark.parametrize(
    "error", [DiskFullSyncError("no room"), FrameSyncError("HTTP 404")], ids=["disk", "download"]
)
async def test_a_backup_that_fails_does_not_stop_an_upload_with_room(make, error) -> None:
    env = await make(1, 6)
    env.frame.stranded = {11, 12, 13, 14}
    with patch.object(env.queue.sync, "import_entries", side_effect=error):
        done = await send_one(env)
    not_shown(done, "memory_full")
    assert env.frame.delete_calls == 0


async def test_a_release_that_fails_does_not_stop_an_upload_with_room(make) -> None:
    env = await make(1, 6)
    env.frame.stranded = {11, 12, 13, 14}
    env.frame.release_error = ApiError("190")
    not_shown(await send_one(env), "memory_full")
    assert album_ids(env) == [1, 2, 3, 4, 5, 6, 7]


async def test_with_few_calls_left_an_upload_with_room_reads_no_storage(make) -> None:
    env = await make(1, 6)
    env.frame.stranded = {11, 12, 13, 14}
    env.queue._app.calls_to_spare = False
    not_shown(await send_one(env), "waiting")
    assert env.frame.storage_calls == 0


async def test_a_freed_slot_is_no_eviction(make) -> None:
    """The album lost nothing, so a 402 of a stale listing may still evict once."""
    env = await make(1)
    sync = env.queue.sync
    album = await env.queue._app.list_album(env.info.device_id)
    sync.map.see_album(album)
    await sync.import_entries(album, strict=True)
    lost = env.frame.album.pop()["index"]
    env.frame.stranded = {lost}
    sync.map.entries[1]["missing"] = 2
    upload, refusals = env.openapi.upload, []

    async def full_first(device_id: str, jpeg: bytes) -> None:
        if not refusals:
            env.frame.add(pattern(900, (90, 120)))  # somebody else was faster
            refusals.append("402")
            raise FrameFullError("album full")
        await upload(device_id, jpeg)

    with patch.object(env.openapi, "upload", full_first):
        done = await send_one(env)
    assert done.phase is DeliveryPhase.SHOWN
    assert lost in env.frame.released
    assert len(env.frame.forgotten) == 1


# ------------------------------------------------------------------ an offline frame


@pytest.mark.parametrize("generation", [1, 2])
async def test_an_offline_frame_goes_the_public_way_at_once(make, generation: int) -> None:
    env = await make(generation)
    env.frame.online = False
    await env.coordinator.async_refresh()
    for entry in env.frame.album[:3]:
        entry["waiting"] = generation == 1
    done = await send_one(env)
    if generation == 1:
        not_shown(done, "waiting")
    else:
        assert done.phase is DeliveryPhase.SHOWN
    assert (env.frame.released, env.frame.forgotten) == ([], [])
    assert album_ids(env) == list(range(2, 12))
    # A first generation frame may only sleep: one more look, with the wake after the upload.
    assert env.frame.calls.count("list") == (2 if generation == 1 else 1)


async def test_offline_with_the_oldest_on_display_the_oldest_waiting_one_goes(make) -> None:
    """Otherwise a frame that stays offline takes no picture any more once the shown one is last."""
    env = await make(1)
    env.frame.online = False
    await env.coordinator.async_refresh()
    for entry in env.frame.album[:4]:  # 7 to 10
        entry["waiting"] = True
    env.frame.selected = index_of(env, 10)
    env.queue.sync.map.shown = index_of(env, 1)
    not_shown(await send_one(env), "waiting")
    assert album_ids(env) == [1, 2, 3, 4, 5, 6, 8, 9, 10, 11]
    assert (env.frame.released, env.frame.public_deletes, env.frame.wakes) == ([], 0, 1)


async def test_a_silent_frame_goes_the_public_way_for_a_while(make, freezer) -> None:
    env = await make(1)
    env.frame.asleep = True
    await send_one(env)
    assert len(env.frame.released) == 1
    env.frame.calls.clear()
    not_shown(await send_one(env), "waiting")
    assert "release" not in env.frame.calls
    freezer.tick(timedelta(hours=1))
    await send_one(env)
    assert "release" in env.frame.calls


async def test_a_release_the_frame_carries_out_late_ends_the_silence(make) -> None:
    """The frame let go after the last look: a later reading without the picture is its answer."""
    env = await make(1)
    env.frame.asleep = True
    await send_one(env)
    [index] = env.frame.released
    assert env.queue.sync.map.quiet
    env.frame.asleep = False
    env.frame.stranded.discard(index)
    if (entry := env.frame.entry(index)) is not None:
        entry["dropped"] = True
    sync = env.queue.sync
    sync.map.see_storage(await env.queue._app.frame_storage(env.info.device_id))
    assert not sync.map.quiet
    env.frame.calls.clear()
    await send_one(env)
    assert "release" in env.frame.calls


async def test_the_next_hourly_change_asks_a_silent_frame_again(make, freezer) -> None:
    """One silence must not cost the next change of an hourly slideshow its targeted way."""
    env = await make(1)
    env.frame.asleep = True
    await send_one(env)
    env.frame.calls.clear()
    freezer.tick(timedelta(minutes=59))
    await send_one(env)
    assert "release" in env.frame.calls


async def test_a_public_delete_that_reports_nothing_gone_is_not_counted(make) -> None:
    """The reply says the album kept its size and no listing tells more: nothing may be uploaded."""
    env = await make(1)
    env.queue._app.calls_to_spare = False
    openapi = env.queue._openapi

    async def keeps_all(device_id: str, which: str) -> tuple[int, int]:
        env.frame.public_deletes += 1
        return env.frame.album[-1]["id"], len(env.frame.album)

    uploads = env.frame.upload_calls
    with (
        patch.object(openapi, "delete", keeps_all),
        lists_fail_once(env, lambda: env.frame.public_deletes > 0),
    ):
        done = await send_one(env)
    assert env.frame.public_deletes == 1
    assert env.frame.upload_calls == uploads
    assert done.phase is not DeliveryPhase.SHOWN
