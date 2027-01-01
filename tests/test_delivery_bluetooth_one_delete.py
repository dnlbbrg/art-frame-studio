from __future__ import annotations

from typing import Any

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
