"""Shared rig of the tests that send a picture to a full frame."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any
from unittest.mock import patch

from homeassistant.core import HomeAssistant
import pytest
from pytest_homeassistant.test_util.aiohttp import AiohttpClientMocker

from custom_components.artframe_studio.api.errors import ApiUnavailableError
from custom_components.artframe_studio.capabilities import capabilities_for
from custom_components.artframe_studio.coordinator import FrameCoordinator
from custom_components.artframe_studio.models import Delivery, DeliveryPhase

from .delivery_support import Env
from .fakes import FakeLimiter, frame_info, pattern

LOST = ApiUnavailableError("HTTP 502")


async def eviction_rig(
    hass: HomeAssistant, tmp_path: Path, mock: AiohttpClientMocker, generation: int, count: int = 10
) -> Env:
    env = Env(hass, tmp_path, mock)
    env.info = (
        frame_info(
            generation=1,
            model="AI Art Frame",
            capabilities=capabilities_for("AI Art Frame", "V0.7-1.4", set(), True),
        )
        if generation == 1
        else frame_info(generation=generation)
    )
    env.frame.generation = generation
    env.coordinator = FrameCoordinator(hass, None, env.info, env.openapi, FakeLimiter())  # type: ignore[arg-type]
    await env.library.load()
    for _ in range(count):
        env.frame.show(pattern(100 + env.frame.next_id, (90, 120)))
    await env.coordinator.async_refresh()
    env.build_queue(app=True)
    return env


@pytest.fixture(name="make")
def eviction_env(
    hass: HomeAssistant,
    tmp_path: Path,
    aioclient_mock: AiohttpClientMocker,
    monkeypatch: pytest.MonkeyPatch,
) -> Any:
    async def make(generation: int, count: int = 10) -> Env:
        return await eviction_rig(hass, tmp_path, aioclient_mock, generation, count)

    async def no_refresh(_refreshed: object, _seconds: float) -> bool:
        return False

    # Nobody polls while a delivery waits for a wake, so the wait passes at once. Through the same
    # monkeypatch as the tests that replace it again: undone apart, one would outlive its test.
    monkeypatch.setattr(
        "custom_components.artframe_studio.delivery_confirm._wait_refresh", no_refresh
    )
    return make


async def send_one(env: Env) -> Delivery:
    delivery = await env.send(1)
    await env.settle()
    return env.get(delivery)


def not_shown(done: Delivery, why: str | None) -> None:
    """The upload went out, but the frame was never seen to hold it, and the delivery says why."""
    assert (done.phase, done.error) == (DeliveryPhase.UNCONFIRMED, why)


def album_ids(env: Env) -> list[int]:
    return sorted(e["id"] for e in env.frame.album)


def index_of(env: Env, album_id: int) -> int:
    return next(e["index"] for e in env.frame.album if e["id"] == album_id)


def lists_fail_once(env: Env, when: Callable[[], bool], error: Exception = LOST) -> Any:
    """Fail every listing from the moment ``when`` holds."""
    real = env.queue._app.list_album

    async def answer(device_id: str) -> Any:
        if when():
            raise error
        return await real(device_id)

    return patch.object(env.queue._app, "list_album", answer)
