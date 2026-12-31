"""Issue #11: a frame the cloud calls offline gets its picture over Bluetooth all the same."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import timedelta
from typing import Any
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
import pytest

from custom_components.artframe_studio.api.bluetooth import PictureFetch
from custom_components.artframe_studio.api.errors import ApiUnavailableError
from custom_components.artframe_studio.models import DeliveryPhase

from .bluetooth_support import BluetoothFrame
from .delivery_support import Env, delivery_fast_sleep  # noqa: F401
from .eviction_support import eviction_env, send_one  # noqa: F401


class Link:
    """FrameBluetooth without Home Assistant's Bluetooth: the fetch itself is the real one."""

    def __init__(self, env: Env, frame: BluetoothFrame) -> None:
        self.frame = frame
        self.reachable = True
        self.last_outcome: str | None = None
        self.error: Exception | None = None

        def stored(index: int) -> None:
            entry = env.frame.entry(index)
            assert entry is not None, "the frame can only fetch what its album holds"

        frame.on_stored = stored

    async def fetch_and_show(self, index: int, *, known: bool, on_request: Any) -> Any:
        if self.error is not None:
            raise self.error
        return await PictureFetch(
            self.frame.connect, index, known=known, on_request=on_request
        ).run()


@pytest.fixture(autouse=True)
def no_waits(freezer: FrozenDateTimeFactory) -> Iterator[None]:
    async def pause(seconds: float) -> None:
        freezer.tick(timedelta(seconds=seconds))

    with (
        patch("custom_components.artframe_studio.api.bluetooth._pause", pause),
        patch("custom_components.artframe_studio.delivery_bluetooth._pause", pause),
    ):
        yield


async def offline(make: Any, generation: int = 1) -> tuple[Env, Link]:
    """Return a frame in Bluetooth reach that the cloud calls offline and never selects for."""
    env = await make(generation, 3)
    env.frame.online = False
    env.frame.display_on_upload = False
    await env.coordinator.async_refresh()
    link = Link(env, BluetoothFrame(tuple(e["index"] for e in env.frame.album)))
    env.queue.bluetooth = link  # type: ignore[assignment]
    return env, link


async def test_without_bluetooth_the_picture_stays_in_the_album(make: Any) -> None:
    """The control: what an owner of such a frame saw before."""
    env, _link = await offline(make)
    env.queue.bluetooth = None
    done = await send_one(env)
    assert (done.phase, done.error) == (DeliveryPhase.UNCONFIRMED, "landed")


async def test_the_frame_fetches_and_shows_the_upload(make: Any) -> None:
    env, link = await offline(make)
    done = await send_one(env)
    assert (done.phase, done.error) == (DeliveryPhase.SHOWN, None)
    assert link.frame.shown == env.frame.album[0]["index"]
    assert (env.frame.upload_calls, env.frame.wakes) == (1, 0)
    album = env.coordinator.album
    assert album is not None
    assert album[0].on_frame


async def test_a_frame_out_of_reach_goes_the_cloud_way(make: Any) -> None:
    env = await make(1, 3)
    link = Link(env, BluetoothFrame())
    link.reachable = False
    env.queue.bluetooth = link
    done = await send_one(env)
    assert done.phase is DeliveryPhase.SHOWN
    assert (env.frame.wakes, link.frame.commands) == (1, [])


@pytest.mark.parametrize("trouble", ["lost", "failed", "taken", "api"])
async def test_trouble_with_bluetooth_leaves_the_cloud_way_open(make: Any, trouble: str) -> None:
    env = await make(1, 3)
    link = Link(env, BluetoothFrame())
    env.queue.bluetooth = link
    if trouble == "lost":
        link.frame.present = False
    elif trouble == "failed":
        link.frame.script = [1, 3]
    elif trouble == "taken":
        link.frame.listed = list(range(1, 9))
        env.frame._index = lambda: 5
    else:
        link.error = ApiUnavailableError("HTTP 502")
    done = await send_one(env)
    assert done.phase is DeliveryPhase.SHOWN
    assert env.frame.wakes == 1
    assert env.frame.upload_calls == 1


async def test_a_full_frame_the_cloud_cannot_reach_says_so(make: Any) -> None:
    env, link = await offline(make)
    link.frame.listed = [200 + i for i in range(10)]
    done = await send_one(env)
    assert (done.phase, done.error) == (DeliveryPhase.UNCONFIRMED, "memory_full")
    assert link.frame.requests == []


async def test_a_second_generation_frame_is_never_asked(make: Any) -> None:
    env = await make(2, 3)
    link = Link(env, BluetoothFrame())
    env.queue.bluetooth = link
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert link.frame.commands == []


async def test_a_restart_after_the_request_knows_the_picture(make: Any) -> None:
    env, link = await offline(make)
    link.frame.script = [1, 3]
    env.frame.online = True  # so that the cloud way parks and the note stays readable
    await env.coordinator.async_refresh()
    done = await send_one(env)
    index = env.frame.album[0]["index"]
    assert env.queue._ctx[done.id]["bluetooth_index"] == index
    link.frame.listed.append(index)
    variant = await env.queue._sent_bytes(done)
    assert await env.queue._shown_over_bluetooth(done, variant)
    assert env.get(done).phase is DeliveryPhase.SHOWN


async def test_the_level_heard_over_bluetooth_replaces_the_one_of_the_cloud(make: Any) -> None:
    env = await make(1, 3)
    assert env.coordinator.data.battery == 80
    env.coordinator.heard_battery = lambda: 42
    await env.coordinator.async_refresh()
    assert env.coordinator.data.battery == 42
    env.coordinator.heard_battery = lambda: None
    await env.coordinator.async_refresh()
    assert env.coordinator.data.battery == 80
