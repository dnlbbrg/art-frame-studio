"""A frame in Bluetooth reach for the delivery tests, without Home Assistant's Bluetooth."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import timedelta
from typing import Any
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
import pytest

from custom_components.artframe_studio.api.bluetooth import PictureFetch

from .bluetooth_support import BluetoothFrame
from .delivery_support import Env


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

    async def fetch_and_show(
        self,
        index: int,
        *,
        known: bool,
        on_request: Any,
        over: int | None = None,
        spare: Any = None,
        on_memory: Any = None,
    ) -> Any:
        if self.error is not None:
            raise self.error
        return await PictureFetch(
            self.frame.connect,
            index,
            known=known,
            on_request=on_request,
            over=over,
            spare=spare,
            on_memory=on_memory,
        ).run()


@pytest.fixture(name="no_waits", autouse=True)
def bluetooth_no_waits(freezer: FrozenDateTimeFactory) -> Iterator[None]:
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
