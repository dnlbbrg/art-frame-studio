"""Fixtures shared by the delivery: frozen confirmation waits, library, limiter."""

from __future__ import annotations

from collections.abc import AsyncIterator, Iterator
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
import pytest

from custom_components.artframe_studio.api.limiter import RequestLimiter
from custom_components.artframe_studio.library import Library
from custom_components.artframe_studio.models import (
    LibraryImage,
)

from .delivery_combinations_support import MatrixFrame
from .fakes import pattern

PKG = "custom_components.artframe_studio"


@pytest.fixture(name="fast_sleep", autouse=True)
def matrix_fast_sleep(freezer: FrozenDateTimeFactory) -> Iterator[list[float]]:
    """Confirmation waits move the frozen clock instead of sleeping."""
    waits: list[float] = []

    async def sleep(seconds: float) -> None:
        waits.append(seconds)
        freezer.tick(timedelta(seconds=seconds))

    async def let_go(seconds: float) -> None:
        freezer.tick(timedelta(seconds=seconds))

    with (
        patch(f"{PKG}.delivery_confirm._sleep", sleep),
        patch(f"{PKG}.frame_delete._pause", let_go),
        patch(f"{PKG}.delivery_arrival._pause", let_go),
    ):
        yield waits


@pytest.fixture(name="library")
async def matrix_library(hass: HomeAssistant, tmp_path: Path) -> AsyncIterator[Library]:
    lib = Library(hass, tmp_path / "library")
    await lib.load()
    yield lib


@pytest.fixture(name="limiter")
def matrix_limiter(hass: HomeAssistant) -> RequestLimiter:
    return RequestLimiter(hass, daily_share=10**9)


async def settle(hass: HomeAssistant) -> None:
    await hass.async_block_till_done(wait_background_tasks=True)


async def add_images(library: Library, count: int, base: int) -> list[LibraryImage]:
    return [
        await library.add(pattern(base + i, (90, 120)), title=f"m{base + i}", source="test")
        for i in range(count)
    ]


def only_the_queue_counts(frame: MatrixFrame) -> None:
    """Keep room for every upload and sleep through, so the cloud selects each one.

    A Gen 1 frame that fetches an older picture around an upload keeps the new one from being
    selected; test_delivery_open_selection covers that.
    """
    frame.keep_room = True
    frame.deaf_wakes = 10**6
