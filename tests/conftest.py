"""Shared fixtures."""

from __future__ import annotations

from collections.abc import Generator, Iterator
import hashlib
import json
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock, patch

import pytest

from custom_components.artframe_studio import (
    delivery_arrival,
    delivery_confirm,
    frame_dedupe,
    frame_delete,
    imaging_compare,
)

FIXTURES = Path(__file__).parent / "fixtures"


def load_fixture(name: str) -> Any:
    """Load a JSON fixture captured from the real APIs (anonymized)."""
    return json.loads((FIXTURES / name).read_text())


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations: None) -> None:
    """Enable loading custom integrations in every test."""


@pytest.fixture(autouse=True, scope="session")
def no_name_service() -> Iterator[None]:
    """Answer the host name lookup of a refused request, which Home Assistant leaves to the machine.

    It is a blocking call: on a Mac with a slow name service it took 35 s for 127.0.0.1 and
    outlived the test, which then failed for the thread it left behind.
    """
    with patch(
        "homeassistant.components.http.ban.gethostbyaddr",
        lambda address: ("localhost", [], [address]),
    ):
        yield


@pytest.fixture(autouse=True)
def no_starter_pictures(request: pytest.FixtureRequest) -> Iterator[None]:
    """Set the integration up without the starter pictures, so each test's library is its own.

    tests/test_starter.py seeds on purpose and keeps the real seeding.
    """
    if request.module.__name__.endswith("test_starter"):
        yield
        return
    with patch("custom_components.artframe_studio.async_seed_starter", AsyncMock()):
        yield


_WAITS = {
    (module, name): getattr(module, name)
    for module, name in (
        (delivery_confirm, "_sleep"),
        (delivery_confirm, "_wait_refresh"),
        (delivery_arrival, "_pause"),
        (frame_delete, "_pause"),
    )
}


@pytest.hookimpl(wrapper=True)
def pytest_runtest_teardown() -> Generator[None]:
    """Fail the test that leaves a wait replaced: later tests would break in its place."""
    yield
    left = [k for k, real in _WAITS.items() if getattr(*k) is not real]
    for module, name in left:
        setattr(module, name, _WAITS[module, name])
    assert not left, f"still replaced after the test: {[name for _module, name in left]}"


@pytest.fixture(autouse=True)
def no_frame_waits() -> Iterator[None]:
    """Never wait in real time for a frame to let go of a picture."""
    with patch("custom_components.artframe_studio.frame_delete._pause", AsyncMock()):
        yield


_LOOKS: dict[bytes, imaging_compare.Look] = {}


@pytest.fixture
def memoised_cloud_hash() -> Iterator[None]:
    """Look at each distinct picture once: the delivery walks compare the same few pictures again.

    ``look`` is a pure function of the bytes, so the memo returns exactly what it computes.
    Resizing to 1200 x 1600 for every comparison was most of the time of the delivery products.
    """
    real = imaging_compare.look

    def memo(data: bytes) -> imaging_compare.Look:
        key = hashlib.sha256(data).digest()
        if key not in _LOOKS:
            _LOOKS[key] = real(data)
        return _LOOKS[key]

    with (
        patch.object(imaging_compare, "look", memo),
        patch.object(frame_dedupe, "look", memo),
    ):
        yield
