"""Shared rig of the delivery queue tests: a queue on a fake frame and a real library."""

from __future__ import annotations

from datetime import timedelta
from pathlib import Path
import time
from typing import Any
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
import pytest
from pytest_homeassistant.test_util.aiohttp import AiohttpClientMocker

from custom_components.artframe_studio.const import (
    PRIORITY_MANUAL,
)
from custom_components.artframe_studio.coordinator import FrameCoordinator
from custom_components.artframe_studio.delivery import DeliveryQueue
from custom_components.artframe_studio.library import Library
from custom_components.artframe_studio.models import (
    Delivery,
    DeliveryPhase,
    LibraryImage,
)

from .fakes import FakeApp, FakeFrame, FakeLimiter, FakeOpenApi, frame_info, pattern


class Env:
    """A queue wired to a fake frame, a real library and a real coordinator."""

    def __init__(self, hass: HomeAssistant, tmp_path: Path, mock: AiohttpClientMocker) -> None:
        self.hass = hass
        self.root = tmp_path
        self.frame = FakeFrame(mock)
        self.openapi = FakeOpenApi(self.frame)
        self.info = frame_info()
        self.library = Library(hass, tmp_path)
        self.coordinator = FrameCoordinator(hass, None, self.info, self.openapi, FakeLimiter())  # type: ignore[arg-type]
        self.queue: DeliveryQueue

    async def start(self, *, app: bool = False) -> None:
        await self.library.load()
        await self.coordinator.async_refresh()
        self.build_queue(app=app)

    def build_queue(self, *, app: bool = False) -> None:
        self.queue = DeliveryQueue(
            self.hass,
            None,
            self.info,
            self.coordinator,
            self.openapi,  # type: ignore[arg-type]
            FakeApp(self.frame) if app else None,  # type: ignore[arg-type]
            self.library,
        )

    async def image(self, seed: int) -> LibraryImage:
        return await self.library.add(pattern(seed), title=f"img{seed}", source="test")

    async def settle(self) -> None:
        await self.hass.async_block_till_done(wait_background_tasks=True)

    async def send(self, seed: int, **kwargs: Any) -> Delivery:
        image = await self.image(seed)
        kwargs.setdefault("priority", PRIORITY_MANUAL)
        kwargs.setdefault("source", "test")
        return await self.queue.submit(image.id, **kwargs)

    async def wait_phase(self, delivery: Delivery, phase: DeliveryPhase) -> None:
        for _ in range(500):
            if self.phase(delivery) is phase:
                return
            # The freezer stops the loop clock, so wait on real time in the executor.
            await self.hass.async_add_executor_job(time.sleep, 0.01)
        raise AssertionError(f"still {self.phase(delivery)}, wanted {phase}")

    def poll_during_prepare(self, freezer: FrozenDateTimeFactory) -> None:
        """Make the coordinator poll once while the variant is prepared (a fresh report)."""
        variant = self.library.variant

        async def prepared(*args: Any, **kwargs: Any) -> tuple[str, bytes]:
            freezer.tick(timedelta(seconds=1))
            await self.coordinator.async_refresh()
            return await variant(*args, **kwargs)

        self.library.variant = prepared  # type: ignore[method-assign]

    def frame_order(self) -> list[Delivery]:
        """Shown deliveries in the order the frame received them."""
        shown = [d for d in self.queue.history() if d.phase is DeliveryPhase.SHOWN]
        return sorted(shown, key=lambda d: d.updated_at)

    def phase(self, delivery: Delivery) -> DeliveryPhase:
        return next(d for d in self.queue.history() if d.id == delivery.id).phase

    def get(self, delivery: Delivery) -> Delivery:
        return next(d for d in self.queue.history() if d.id == delivery.id)


@pytest.fixture(name="fast_sleep", autouse=True)
def delivery_fast_sleep(freezer: FrozenDateTimeFactory):
    async def sleep(seconds: float) -> None:
        freezer.tick(timedelta(seconds=seconds))

    with (
        patch("custom_components.artframe_studio.delivery_confirm._sleep", sleep),
        patch("custom_components.artframe_studio.frame_delete._pause", sleep),
        patch("custom_components.artframe_studio.delivery_arrival._pause", sleep),
    ):
        yield


@pytest.fixture(name="env")
async def delivery_env(
    hass: HomeAssistant, tmp_path: Path, aioclient_mock: AiohttpClientMocker
) -> Env:
    env = Env(hass, tmp_path, aioclient_mock)
    await env.start()
    return env


async def _full_album(env: Env, *, displayed_oldest: bool = False) -> list[bytes]:
    """Fill the frame with 10 images, oldest last. Return their bytes."""
    datas = [pattern(100 + i, (1200, 1600)) for i in range(10)]
    for data in reversed(datas):  # add() inserts at the front: last added is newest
        if displayed_oldest and data is datas[-1]:
            env.frame.show(data)
        else:
            env.frame.add(data, title="old")
    await env.coordinator.async_refresh()
    return datas
