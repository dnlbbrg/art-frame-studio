"""Websocket command send: all of it is validated before anything is queued."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from homeassistant.core import HomeAssistant
import pytest

from tests.panel_support import FakeRuntime, png, setup_panel


@pytest.fixture
async def rt(hass: HomeAssistant, tmp_path: Path) -> FakeRuntime:
    """Return the installed fake runtime."""
    return await setup_panel(hass, tmp_path)


async def call(client: Any, payload: dict[str, Any]) -> dict[str, Any]:
    """Send one command and return the reply."""
    await client.send_json_auto_id(payload)
    return await client.receive_json()  # type: ignore[no-any-return]


async def test_send_with_a_trashed_picture_queues_nothing(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    first = await rt.library.add(png(), title="a", source="test")
    gone = await rt.library.add(png((9, 9, 9)), title="b", source="test")
    await rt.library.trash(gone.id)
    client = await hass_ws_client(hass)

    reply = await call(
        client,
        {"type": "artframe_studio/send", "image_ids": [first.id, gone.id], "targets": ["F1"]},
    )

    assert reply["error"]["translation_key"] == "image_in_trash"
    assert rt.queues["F1"].submitted == []
