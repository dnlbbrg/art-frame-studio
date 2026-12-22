"""Two Gen 1 frames as they were found: memory full of pictures, some of them in no album."""

from __future__ import annotations

from datetime import timedelta
from typing import Any
from unittest.mock import AsyncMock, patch

from freezegun.api import FrozenDateTimeFactory
import pytest

from custom_components.artframe_studio.frame_sweep import async_sweep
from custom_components.artframe_studio.models import DeliveryPhase

from .delivery_support import Env, delivery_fast_sleep  # noqa: F401
from .eviction_support import album_ids, eviction_env  # noqa: F401
from .fakes import pattern

# Album entries as (album_id, index, status), newest first.
STORED_A = [34, 55, 163, 194, 141, 21, 7, 249, 211, 235]
ALBUM_A = [
    (172546, 60, 0),
    (172295, 166, 0),
    (172236, 235, 1),
    (172113, 221, 0),
    (172058, 7, 1),
    (171976, 21, 1),
    (171897, 211, 1),
    (171844, 69, 0),
    (171789, 55, 1),
    (171757, 163, 1),
]
UNKNOWN_A = {34, 194, 141, 249}
STORED_B = [169, 200, 85, 171, 243, 156, 0, 144, 216, 194]
ALBUM_B = [
    (172612, 226, 0),
    (172549, 169, 1),
    (172297, 56, 0),
    (172237, 194, 1),
    (172115, 144, 1),
    (172062, 200, 1),
    (171898, 156, 1),
    (171845, 243, 1),
    (171790, 171, 1),
    (171758, 85, 1),
]
UNKNOWN_B = {216}


@pytest.fixture(autouse=True)
def no_pause_between_downloads() -> Any:
    with patch("custom_components.artframe_studio.frame_sync._pause", AsyncMock()):
        yield


async def _found(make: Any, album: Any, stored: list[int], selected: int, *, online: bool) -> Env:
    """Build the frame: every picture exactly where it was seen."""
    env: Env = await make(1, 0)
    for album_id, index, status in reversed(album):
        env.frame.next_id = album_id
        env.frame.add(pattern(album_id, (90, 120)))
        env.frame.album[0].update(index=index, waiting=not status)
    env.frame.next_id = 180000
    env.frame.stranded = set(stored) - {0} - {i for _, i, status in album if status}
    env.frame.selected = selected
    env.frame.online = online
    await env.coordinator.async_refresh()
    assert env.frame.stored() == set(stored) - {0}
    return env


async def _upload(env: Env, seed: int) -> int:
    """Send one picture, let it be the selected one and return its number."""
    delivery = await env.send(seed)
    await env.settle()
    done = env.get(delivery).phase
    assert done is (DeliveryPhase.SHOWN if env.frame.online else DeliveryPhase.UNCONFIRMED)
    index: int = env.frame.album[0]["index"]
    env.frame.selected = index
    return index


async def _hour(env: Env, freezer: FrozenDateTimeFactory) -> None:
    """An hour of listings with the sweep after them."""
    for _ in range(4):
        freezer.tick(timedelta(minutes=15))
        album = await env.queue._app.list_album(env.info.device_id)
        await env.queue.sync.album_pass(album)
        await async_sweep(env.queue._app, env.queue.sync, env.info, album)


async def test_frame_a_online(make, freezer: FrozenDateTimeFactory) -> None:
    """One waiting picture, a held one, then the other waiting ones; never an unknown one."""
    env = await _found(make, ALBUM_A, STORED_A, 235, online=True)
    first = await _upload(env, 1)
    assert env.frame.forgotten == [69, 163, 221, 166, 60]
    assert env.frame.released == [163]
    assert album_ids(env) == [171789, 171897, 171976, 172058, 172236, 180000]
    assert env.frame.stored() == {34, 55, 194, 141, 21, 7, 249, 211, 235, first}
    await _hour(env, freezer)
    assert env.queue.sync.map.unknown == UNKNOWN_A
    assert env.frame.released == [163]
    second = await _upload(env, 2)
    assert env.frame.released == [163, 55]
    assert album_ids(env) == [171897, 171976, 172058, 172236, 180000, 180001]
    assert env.frame.stored() == {34, 194, 141, 21, 7, 249, 211, 235, first, second}
    assert env.frame.public_deletes == 0
    images, _ = await env.library.list(None, 1000, view="imports")
    assert len([i for i in images if i.protected]) >= 10


async def test_frame_a_offline(make, freezer: FrozenDateTimeFactory) -> None:
    """Each upload takes the oldest album entry the public way; no waiting picture goes early."""
    env = await _found(make, ALBUM_A, STORED_A, 235, online=False)
    await _upload(env, 1)
    assert album_ids(env)[0] == 171789
    assert len(env.frame.album) == 10
    assert env.frame.stored() == set(STORED_A)
    env.frame.selected = 235
    await _hour(env, freezer)
    await _upload(env, 2)
    assert album_ids(env) == [
        *(171844, 171897, 171976, 172058, 172113, 172236, 172295, 172546, 180000, 180001),
    ]
    assert env.frame.stored() == set(STORED_A)
    assert (env.frame.released, env.frame.forgotten, env.frame.public_deletes) == ([], [], 2)


async def test_frame_b_online(make, freezer: FrozenDateTimeFactory) -> None:
    """The wake of the eviction brings the selected picture in, so the memory is full too."""
    env = await _found(make, ALBUM_B, STORED_B, 226, online=True)
    first = await _upload(env, 1)
    # 56 only waited; 85 is the oldest one the frame holds.
    assert (env.frame.released, env.frame.forgotten) == ([85], [56, 85])
    assert album_ids(env)[0] == 171790
    assert len(env.frame.album) == 9
    assert env.frame.stored() == {169, 200, 171, 243, 156, 144, 216, 194, 226, first}
    await _hour(env, freezer)
    assert env.queue.sync.map.unknown == UNKNOWN_B
    second = await _upload(env, 2)
    assert (env.frame.released, env.frame.forgotten) == ([85, 171], [56, 85, 171])
    assert env.frame.stored() == {169, 200, 243, 156, 144, 216, 194, 226, first, second}
    assert {172612, 172549} <= set(album_ids(env))
    assert env.frame.public_deletes == 0


async def test_frame_b_offline(make, freezer: FrozenDateTimeFactory) -> None:
    env = await _found(make, ALBUM_B, STORED_B, 226, online=False)
    await _upload(env, 1)
    env.frame.selected = 226
    await _hour(env, freezer)
    await _upload(env, 2)
    assert album_ids(env) == [
        *(171845, 171898, 172062, 172115, 172237, 172297, 172549, 172612, 180000, 180001),
    ]
    assert env.frame.stored() == set(STORED_B) - {0}
    assert (env.frame.released, env.frame.forgotten, env.frame.public_deletes) == ([], [], 2)


@pytest.mark.parametrize("state", ["a", "b"])
async def test_back_online_the_sweep_frees_what_the_public_delete_left(
    make, freezer: FrozenDateTimeFactory, state: str
) -> None:
    found = (ALBUM_A, STORED_A, 235) if state == "a" else (ALBUM_B, STORED_B, 226)
    env = await _found(make, *found, online=False)
    await _upload(env, 1)
    env.frame.selected = found[2]
    await _hour(env, freezer)
    assert env.frame.released == []
    env.frame.online = True
    await env.coordinator.async_refresh()
    await _hour(env, freezer)
    assert env.frame.released == ([163] if state == "a" else [85])
