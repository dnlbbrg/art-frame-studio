"""The websocket command of "Change now" (issue #18), through the real scheduler."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
import pytest

from custom_components.artframe_studio.websocket_roles import ROLES
from tests.panel_support import FakeRuntime, setup_panel
from tests.test_scheduler import (
    _make,
    _rotation,
    _unload_schedulers,  # noqa: F401
)
from tests.test_websocket import call

CHANGE = "artframe_studio/rotation/change_now"


@pytest.fixture
async def rt(hass: HomeAssistant, tmp_path: Path, freezer: FrozenDateTimeFactory) -> FakeRuntime:
    """Return the installed fake runtime with a real scheduler."""
    runtime = await setup_panel(hass, tmp_path)
    scheduler, queues = await _make(hass, freezer, started=False)
    runtime.scheduler = scheduler  # type: ignore[assignment]
    runtime.sent = queues["F1"].submitted  # type: ignore[attr-defined]
    return runtime


async def _change(client: Any, rotation_id: str = "r1") -> dict[str, Any]:
    return await call(client, {"type": CHANGE, "rotation_id": rotation_id})


async def test_it_answers_per_frame(hass: HomeAssistant, rt: FakeRuntime, hass_ws_client) -> None:
    await rt.scheduler.upsert(_rotation())
    reply = await _change(await hass_ws_client(hass))
    assert reply["success"]
    assert reply["result"] == {"frames": [{"device_id": "F1", "sent": True, "reason": None}]}
    assert len(rt.sent) == 1  # type: ignore[attr-defined]


@pytest.mark.parametrize(
    ("rotation_id", "key"), [("gone", "rotation_not_found"), ("r1", "slideshow_not_running")]
)
async def test_a_refusal_has_a_translation_key(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, rotation_id: str, key: str
) -> None:
    await rt.scheduler.upsert(_rotation(enabled=False))
    reply = await _change(await hass_ws_client(hass), rotation_id)
    assert not reply["success"]
    assert reply["error"]["translation_key"] == key


async def test_only_an_admin_may(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, hass_read_only_access_token: str
) -> None:
    assert ROLES[CHANGE] == "admin"
    await rt.scheduler.upsert(_rotation())
    reply = await _change(await hass_ws_client(hass, hass_read_only_access_token))
    assert reply["error"]["code"] == "unauthorized"
    assert rt.sent == []  # type: ignore[attr-defined]
