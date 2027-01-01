from __future__ import annotations

from typing import Any

import pytest

from custom_components.artframe_studio.api.bluetooth import BluetoothError
from custom_components.artframe_studio.models import DeliveryPhase

from .bluetooth_support import BluetoothFrame
from .delivery_bluetooth_support import Link, bluetooth_no_waits  # noqa: F401
from .delivery_support import Env, delivery_fast_sleep  # noqa: F401
from .eviction_support import eviction_env, send_one  # noqa: F401


async def full(make: Any) -> tuple[Env, Link]:
    env = await make(1, 10)
    env.frame.online = False
    env.frame.display_on_upload = False
    await env.coordinator.async_refresh()
    link = Link(env, BluetoothFrame(tuple(e["index"] for e in reversed(env.frame.album))))
    env.queue.bluetooth = link  # type: ignore[assignment]
    return env, link


async def test_one_delivery_removes_one_picture_at_most(make: Any) -> None:
    """The reply to the delete is lost and a picture that waited takes the slot."""
    env, link = await full(make)
    env.frame.asleep = True
    link.reachable = False
    assert (await send_one(env)).phase is DeliveryPhase.UNCONFIRMED  # A waits in the cloud
    waiting = env.frame.album[0]["index"]
    link.reachable = True
    frame = link.frame
    write = frame.write_gatt_char
    lost = 0

    async def drops(uuid: str, data: bytes, response: bool) -> None:
        nonlocal lost
        if 0 < lost < 3:  # busy with its Wi-Fi: no Bluetooth for a moment
            lost += 1
            raise BluetoothError("dropped")
        await write(uuid, data, response)
        if frame.commands and frame.commands[-1].startswith("0f7a0102") and not lost:
            lost = 1
            frame.listed.append(waiting)  # its Wi-Fi is on: it fetches what waited
            raise BluetoothError("dropped")

    frame.write_gatt_char = drops  # type: ignore[method-assign]
    await env.send(2)
    await env.settle()
    assert len(frame.deletes) == 1


@pytest.mark.parametrize("lost_for", [1, 3])
@pytest.mark.parametrize("room", [False, True])
async def test_a_delete_the_frame_never_heard_is_asked_again(
    make: Any, room: bool, lost_for: int
) -> None:
    """The connection is gone when the delete is sent, so the picture is still on the frame."""
    env, link = await full(make)
    frame = link.frame
    oldest = frame.listed[0]
    write, may_go = frame.write_gatt_char, env.queue._may_go
    lost, chosen = 0, False

    async def noted(memory: Any) -> int | None:
        nonlocal chosen
        found = await may_go(memory)
        chosen = chosen or found is not None
        return found

    async def drops(uuid: str, data: bytes, response: bool) -> None:
        nonlocal lost
        if chosen and lost < lost_for:
            lost += 1
            if lost == lost_for and room:
                frame.listed.pop(1)  # the cloud's own delete gets through meanwhile
            raise BluetoothError("dropped")
        await write(uuid, data, response)

    env.queue._may_go = noted  # type: ignore[method-assign]
    frame.write_gatt_char = drops  # type: ignore[method-assign]
    env.queue._may_resend = lambda *_: False  # type: ignore[method-assign]
    sent = await env.send(1)
    await env.settle()
    assert (env.get(sent).phase, lost) == (DeliveryPhase.SHOWN, lost_for)
    assert env.frame.upload_calls == 1
    assert frame.deletes == ([] if room else [oldest])
    # The number is given back only once the picture is gone.
    assert bool(env.queue.sync.map.holders(oldest)) is room


async def test_a_number_freed_after_the_first_request_is_given_back(make: Any) -> None:
    """Another picture takes the last free slot, so room is made only for the second request."""
    env, link = await full(make)
    frame = link.frame
    oldest, other = frame.listed[0], frame.listed.pop(1)
    write = frame.write_gatt_char

    async def taken(uuid: str, data: bytes, response: bool) -> None:
        await write(uuid, data, response)
        if len(frame.requests) == 1 and other not in frame.listed:
            frame.listed.append(other)
            frame.fetching = None

    frame.write_gatt_char = taken  # type: ignore[method-assign]
    sent = await env.send(1)
    await env.settle()
    assert env.get(sent).phase is DeliveryPhase.SHOWN
    assert (len(frame.requests), frame.deletes) == (2, [oldest])
    assert not env.queue.sync.map.holders(oldest)
