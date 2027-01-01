"""A full frame in Bluetooth reach, and one that Bluetooth misses for a moment (issue #11)."""

from __future__ import annotations

from typing import Any
from unittest.mock import patch

import pytest

from custom_components.artframe_studio.api.bluetooth import BluetoothError
from custom_components.artframe_studio.models import DeliveryPhase

from .bluetooth_support import BluetoothFrame
from .delivery_bluetooth_support import Link, bluetooth_no_waits, offline  # noqa: F401
from .delivery_support import Env, delivery_fast_sleep  # noqa: F401
from .eviction_support import eviction_env, send_one  # noqa: F401


async def full(make: Any) -> tuple[Env, Link, int]:
    """Return a full frame the cloud calls offline, and the number of its oldest picture."""
    env = await make(1, 10)
    env.frame.online = False
    env.frame.display_on_upload = False
    # The cloud drops a picture from its album, but does not reach the frame.
    await env.coordinator.async_refresh()
    link = Link(env, BluetoothFrame(tuple(e["index"] for e in reversed(env.frame.album))))
    env.queue.bluetooth = link  # type: ignore[assignment]
    return env, link, link.frame.listed[0]


async def test_a_full_frame_lets_go_of_what_the_cloud_already_dropped(make: Any) -> None:
    """Seen on a real frame: the album had room again, the frame did not."""
    env, link, oldest = await full(make)
    album = {e["index"] for e in env.frame.album}
    done = await send_one(env)
    assert (done.phase, done.error) == (DeliveryPhase.SHOWN, None)
    assert link.frame.deletes == [oldest]
    assert album - {e["index"] for e in env.frame.album} == {oldest}
    assert len(link.frame.listed) == 10
    assert not env.queue.sync.map.holders(oldest)


@pytest.mark.parametrize("wakes_up", [False, True])
async def test_twelve_pictures_in_a_row_all_arrive(make: Any, wakes_up: bool) -> None:
    """The question of the review of #15, with a cloud that calls the frame online after a fetch.

    Seen on a real frame: online, it still did not carry out what the cloud asked of it.
    """
    env, link, _oldest = await full(make)
    env.frame.asleep = True
    for seed in range(1, 13):
        link.frame.script = [1, 1, 2]
        delivery = await env.send(seed)
        await env.settle()
        done = env.get(delivery)
        assert (done.phase, done.error) == (DeliveryPhase.SHOWN, None), seed
        assert link.frame.shown == env.frame.album[0]["index"]
        assert (len(env.frame.album), len(link.frame.listed)) == (10, 10)
        entry = env.frame.entry(link.frame.shown)
        assert entry is not None
        entry["waiting"] = False
        env.frame.displayed = entry["key"]
        env.frame.stranded = set(link.frame.listed) - {e["index"] for e in env.frame.album}
        env.frame.online = wakes_up
        await env.coordinator.async_refresh()
    assert len(link.frame.deletes) == len(set(link.frame.deletes)) == 12
    assert set(link.frame.listed) == {e["index"] for e in env.frame.album}


async def test_a_picture_that_never_arrived_does_not_block_the_next_ones(make: Any) -> None:
    """Seen on a real frame: the cloud made room by dropping the one that only waited."""
    env, link, _oldest = await full(make)
    env.frame.asleep = True
    link.reachable = False
    assert (await send_one(env)).phase is DeliveryPhase.UNCONFIRMED
    link.reachable = True
    for seed in (2, 3):
        link.frame.script = [1, 1, 2]
        delivery = await env.send(seed)
        await env.settle()
        assert (seed, env.get(delivery).phase) == (seed, DeliveryPhase.SHOWN)
        entry = env.frame.entry(link.frame.shown)
        assert entry is not None
        env.frame.displayed = entry["key"]
        for other in env.frame.album:
            other["waiting"] = other["index"] not in link.frame.listed
        env.frame.stranded = set(link.frame.listed) - {e["index"] for e in env.frame.album}
        env.frame.online = True
        await env.coordinator.async_refresh()


@pytest.mark.parametrize("how", ["silent", "hangs up"])
async def test_a_frame_missed_for_a_moment_is_tried_again_soon(make: Any, how: str) -> None:
    """Seen on a real frame: one missed connection cost three minutes of waiting for the cloud."""
    env, link = await offline(make)
    polls: list[int] = []
    confirm_poll = env.queue._confirm_poll

    async def poll(*args: Any) -> Any:
        polls.append(len(polls))
        if len(polls) == 2:  # in reach again between the first look and the first new try
            link.reachable = link.frame.present = True
        return await confirm_poll(*args)

    if how == "silent":
        link.reachable = False
    else:
        link.frame.present = False
    with patch.object(env.queue, "_confirm_poll", poll):
        done = await send_one(env)
    assert (done.phase, done.error) == (DeliveryPhase.SHOWN, None)
    assert (len(polls), env.frame.upload_calls, link.frame.connections) == (3, 1, 1)


async def test_a_frame_out_of_reach_for_good_costs_two_more_tries(make: Any) -> None:
    env, link = await offline(make)
    env.queue._may_resend = lambda *_: False  # type: ignore[method-assign]
    link.frame.present = False
    tries = 0
    fetch = link.fetch_and_show

    async def count(index: int, **kwargs: Any) -> Any:
        nonlocal tries
        tries += 1
        return await fetch(index, **kwargs)

    link.fetch_and_show = count  # type: ignore[method-assign]
    assert (await send_one(env)).phase is DeliveryPhase.UNCONFIRMED
    assert tries == 3


async def test_a_full_frame_is_not_tried_again_and_again(make: Any) -> None:
    env, link = await offline(make)
    env.queue._may_resend = lambda *_: False  # type: ignore[method-assign]
    link.frame.listed = [200 + i for i in range(10)]
    assert (await send_one(env)).phase is DeliveryPhase.UNCONFIRMED
    assert link.frame.connections == 1


async def test_a_picture_without_an_undamaged_copy_stays_on_the_frame(make: Any) -> None:
    env, link, _oldest = await full(make)
    may_go = env.queue._may_go

    async def damaged(memory: Any) -> int | None:
        with patch.object(env.queue.sync, "copy_intact", return_value=False):
            return await may_go(memory)

    with patch.object(env.queue, "_may_go", damaged):
        done = await send_one(env)
    assert done.phase is DeliveryPhase.UNCONFIRMED
    assert (link.frame.deletes, len(link.frame.listed)) == ([], 10)


async def test_a_number_freed_by_an_earlier_try_is_given_back(make: Any) -> None:
    """The connection is lost for good right after the delete, and the next try gets through."""
    env, link, oldest = await full(make)
    write = link.frame.write_gatt_char
    lost = 0

    async def drops(uuid: str, data: bytes, response: bool) -> None:
        nonlocal lost
        if 0 < lost < 3:
            lost += 1
            raise BluetoothError("dropped")
        await write(uuid, data, response)
        if link.frame.deletes and not lost:
            lost = 1
            raise BluetoothError("dropped")

    link.frame.write_gatt_char = drops  # type: ignore[method-assign]
    done = await send_one(env)
    assert (done.phase, link.frame.deletes, lost) == (DeliveryPhase.SHOWN, [oldest], 3)
    assert not env.queue.sync.map.holders(oldest)
