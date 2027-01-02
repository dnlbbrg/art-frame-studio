"""Making room on a full frame whose owner keeps some of its pictures."""

from __future__ import annotations

from typing import Any
from unittest.mock import AsyncMock, patch

import pytest

from custom_components.artframe_studio.const import PRIORITY_MANUAL
from custom_components.artframe_studio.delivery_evict import Eviction
from custom_components.artframe_studio.models import DeliveryPhase

from .delivery_bluetooth_support import bluetooth_no_waits  # noqa: F401
from .delivery_support import Env, delivery_fast_sleep  # noqa: F401
from .eviction_support import LOST, album_ids, eviction_env, index_of, send_one  # noqa: F401
from .fakes import pattern
from .test_delivery_bluetooth_full import full


@pytest.fixture(autouse=True)
def no_pause() -> Any:
    """The clock stands still, so a pause between two copies would never end."""
    with patch("custom_components.artframe_studio.frame_sync._pause", AsyncMock()):
        yield


async def know(env: Env, *kept: int, strict: bool = True) -> None:
    """Copy the album into the library, so the owner can keep pictures of it."""
    sync = env.queue.sync
    album = await env.queue._app.list_album(env.info.device_id)
    await sync.import_entries(album, strict=strict)
    sync.map.kept = set(kept) or sync.map.kept


@pytest.mark.parametrize("generation", [1, 2])
async def test_the_oldest_picture_nobody_keeps_goes(make: Any, generation: int) -> None:
    env = await make(generation)
    await know(env, 1, 2, 4)
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert album_ids(env) == [1, 2, *range(4, 12)]
    assert env.frame.public_deletes == 0
    assert env.queue.sync.map.kept == {1, 2, 4}


@pytest.mark.parametrize("generation", [1, 2])
async def test_nothing_is_sent_when_every_picture_is_kept(make: Any, generation: int) -> None:
    """Fewer places than before can leave a frame with more kept pictures than it allows now."""
    env = await make(generation)
    await know(env, *range(1, 11))
    done = await send_one(env)
    assert (done.phase, done.error) == (DeliveryPhase.FAILED, "only_kept")
    assert album_ids(env) == list(range(1, 11))
    assert env.frame.public_deletes == 0


@pytest.mark.parametrize("generation", [1, 2])
async def test_the_public_delete_is_never_asked_while_one_is_kept(
    make: Any, generation: int
) -> None:
    """It always takes the oldest picture, whoever keeps it."""
    env = await make(generation)
    await know(env, 1)
    for _ in range(3):
        await send_one(env)
    assert 1 in album_ids(env)
    assert env.frame.public_deletes == 0


async def test_over_bluetooth_a_kept_picture_keeps_its_place(make: Any) -> None:
    env, link, oldest = await full(make)
    await know(env, 1)
    done = await send_one(env)
    assert (done.phase, done.error) == (DeliveryPhase.SHOWN, None)
    assert oldest in link.frame.listed
    assert oldest == index_of(env, 1)
    assert len(link.frame.deletes) == 1


async def test_a_kept_picture_sent_again_stays_kept_as_its_newest_entry(make: Any) -> None:
    env = await make(1, 4)
    first = await send_one(env)
    await know(env, 5, strict=False)
    assert env.queue.sync.map.entries[5]["image_id"] == first.image_id
    again = await env.queue.submit(first.image_id, priority=PRIORITY_MANUAL, source="panel")
    await env.settle()
    assert env.get(again).phase is DeliveryPhase.SHOWN
    newest = max(album_ids(env))
    assert newest > 5
    await know(env, strict=False)
    assert env.queue.sync.map.kept == {newest}


async def test_a_picture_sent_to_be_kept_is_kept_when_it_arrives(make: Any) -> None:
    env = await make(1, 4)
    image = await env.library.add(pattern(7, (90, 120)), title="Hills", source="test")
    sync_map = env.queue.sync.map
    await know(env, strict=False)
    await sync_map.want(image.id)
    await env.queue.submit(image.id, priority=PRIORITY_MANUAL, source="panel")
    await env.settle()
    await know(env, strict=False)
    assert (sync_map.kept, sync_map.wanted) == ({max(album_ids(env))}, {})


async def test_a_damaged_backup_is_not_blamed_on_the_kept_pictures(make: Any) -> None:
    env = await make(2)
    await know(env, *range(1, 9))
    intact = env.queue.sync.copy_intact

    async def damaged(album_id: int) -> bool:
        return album_id != 9 and await intact(album_id)

    with patch.object(env.queue.sync, "copy_intact", damaged):
        done = await send_one(env)
    assert done.phase is DeliveryPhase.FAILED
    assert done.error != "only_kept"


async def test_a_frame_that_takes_no_more_than_it_keeps_says_so(make: Any) -> None:
    """The album has room, but the picture would wait in the cloud for good."""
    env = await make(1, 7)
    await know(env, *range(1, 8))
    await env.queue.sync.map.note_full(await env.queue._app.frame_storage(env.info.device_id))
    done = await send_one(env)
    assert (done.phase, done.error) == (DeliveryPhase.FAILED, "only_kept")
    assert env.frame.upload_calls == 0


async def test_a_silent_frame_is_not_blamed_on_the_kept_pictures(make: Any) -> None:
    """The picture goes to the cloud and waits there, as it does when nothing is kept."""
    env = await make(1, 7)
    await know(env, 1)
    await env.queue.sync.map.note_full(await env.queue._app.frame_storage(env.info.device_id))
    with patch.object(Eviction, "_release_gen1", AsyncMock(return_value=False)):
        done = await send_one(env)
    assert done.error != "only_kept"
    assert env.frame.upload_calls == 1


async def test_kept_while_the_copies_are_checked_the_public_delete_is_not_asked(make: Any) -> None:
    env = await make(2)
    await know(env)
    sync_map = env.queue.sync.map
    all_intact = env.queue._all_intact

    async def then_kept(*args: Any) -> bool:
        intact = await all_intact(*args)
        await sync_map.keep(1)
        return intact

    with (
        patch.object(env.queue, "_targeted", return_value=False),
        patch.object(env.queue, "_all_intact", then_kept),
    ):
        assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert env.frame.public_deletes == 0
    assert (1 in album_ids(env), 2 in album_ids(env)) == (True, False)


async def test_what_the_public_delete_takes_cannot_be_kept_meanwhile(make: Any) -> None:
    env = await make(2)
    await know(env)
    sync_map = env.queue.sync.map
    delete, going = env.openapi.delete, []

    async def asked(device_id: str, which: str) -> Any:
        going.append(set(sync_map.going))
        return await delete(device_id, which)

    with (
        patch.object(env.queue, "_targeted", return_value=False),
        patch.object(env.openapi, "delete", asked),
    ):
        assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert (going, sync_map.going) == ([{1}], set())


@pytest.mark.parametrize("reply", ["counted", "two fewer", "two fewer, no listing", "lost"])
async def test_what_the_public_delete_took_cannot_be_kept_after_it(make: Any, reply: str) -> None:
    env = await make(2)
    await know(env)
    sync_map = env.queue.sync.map
    delete, list_album = env.openapi.delete, env.queue._app.list_album
    going: list[set[int]] = []

    async def asked(device_id: str, which: str) -> Any:
        env.frame.lose_delete_reply = reply == "lost"
        index, remaining = await delete(device_id, which)
        return index, remaining - ("two fewer" in reply)

    async def listed(device_id: str) -> Any:
        if env.frame.public_deletes and not env.frame.upload_calls:
            going.append(set(sync_map.going))
            if reply == "two fewer, no listing":
                raise LOST
        return await list_album(device_id)

    with (
        patch.object(env.queue, "_targeted", return_value=False),
        patch.object(env.openapi, "delete", asked),
        patch.object(env.queue._app, "list_album", listed),
    ):
        assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert 1 not in album_ids(env)
    assert sync_map.newest_entry(sync_map.entries[1]["image_id"]) is None
    assert sync_map.newest_entry(sync_map.entries[2]["image_id"]) == 2
    # Until the listing answers nobody can keep what may be gone.
    assert going == ([] if reply == "counted" else [{1}])
    assert sync_map.going == set()


@pytest.mark.parametrize("listing", ["all", "none"])
async def test_a_public_delete_nothing_proves_leaves_the_picture_to_be_kept(
    make: Any, listing: str
) -> None:
    env = await make(2)
    await know(env)
    sync_map, list_album = env.queue.sync.map, env.queue._app.list_album
    asked: list[str] = []

    async def no_reply(_device_id: str, which: str) -> Any:
        asked.append(which)
        raise LOST

    async def listed(device_id: str) -> Any:
        return [] if asked and listing == "none" else await list_album(device_id)

    with (
        patch.object(env.queue, "_targeted", return_value=False),
        patch.object(env.openapi, "delete", no_reply),
        patch.object(env.queue._app, "list_album", listed),
    ):
        await send_one(env)
    assert asked == ["oldest"]
    assert sync_map.newest_entry(sync_map.entries[1]["image_id"]) == 1


async def test_over_bluetooth_a_kept_picture_the_album_lost_stays(make: Any) -> None:
    env, link, oldest = await full(make)
    await know(env, 1)
    sync_map = env.queue.sync.map
    env.frame.album.pop()
    sync_map.entries[1].update(missing=2, on_frame=True, image_index=oldest)
    sync_map.kept = {1}
    done = await send_one(env)
    assert oldest in link.frame.listed, (done.phase, done.error)
    assert oldest not in link.frame.deletes
