"""Websocket, service and wire tests of the fitting slideshow."""

from __future__ import annotations

from pathlib import Path

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
import pytest

from custom_components.artframe_studio import wire
from custom_components.artframe_studio.service_schemas import START_ROTATION_SCHEMA
from tests.panel_support import FakeRuntime, png, setup_panel
from tests.test_scheduler import _make, _unload_schedulers  # noqa: F401
from tests.test_scheduler_fitting import PictureLibrary
from tests.test_websocket import call

from .test_websocket import FakeSync

PREVIEW = "artframe_studio/rotation/preview_fitting"
DRAFT = {
    "target_type": "frame",
    "target_id": "F1",
    "album_id": "A",
    "interval_minutes": 60,
    "order": "fitting",
    "enabled": True,
}


@pytest.fixture
async def rt(hass: HomeAssistant, tmp_path: Path, freezer: FrozenDateTimeFactory) -> FakeRuntime:
    """Return the fake runtime over a real scheduler."""
    runtime = await setup_panel(hass, tmp_path)
    album = await runtime.library.create_album("A")
    scheduler, _ = await _make(hass, freezer, library=PictureLibrary({album.id: ["a", "b"]}))
    runtime.scheduler = scheduler
    DRAFT["album_id"] = album.id
    return runtime


async def test_preview_fitting_answers_and_stores_nothing(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    reply = await call(client, {"type": PREVIEW, "rotation": DRAFT})
    result = reply["result"]
    assert (result["total"], result["fitting"], result["read"]) == (2, 2, 0)
    assert result["moment"]["time"] == "day"
    assert {p["image_id"] for p in result["picks"]} == {"a", "b"}
    assert rt.scheduler.rotations() == []
    later = await call(
        client,
        {"type": PREVIEW, "rotation": DRAFT, "device_id": "F1", "at": "2026-12-24T19:00:00"},
    )
    assert later["result"]["moment"]["time"] == "evening"
    assert later["result"]["moment"]["occasions"] == ["christmas"]


async def test_preview_fitting_refuses_bad_input(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    ghost = await call(client, {"type": PREVIEW, "rotation": DRAFT, "device_id": "ghost"})
    assert ghost["error"]["translation_key"] == "unknown_frame"
    when = await call(client, {"type": PREVIEW, "rotation": DRAFT, "at": "tomorrow"})
    assert when["error"]["code"] == "invalid_format"
    stepping = await call(client, {"type": PREVIEW, "rotation": {**DRAFT, "source": "frame"}})
    assert stepping["error"]["translation_key"].startswith("frame_source_")


async def test_fitting_is_stored_and_never_on_the_frames_own_pictures(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    upsert = "artframe_studio/rotation/upsert"
    reply = await call(client, {"type": upsert, "rotation": DRAFT})
    assert reply["result"]["order"] == "fitting"
    refused = await call(client, {"type": upsert, "rotation": {**DRAFT, "source": "frame"}})
    assert refused["error"]["translation_key"] == "frame_source_in_order"


async def test_frame_entry_tells_why_the_picture_is_there(
    hass: HomeAssistant, rt: FakeRuntime
) -> None:
    assert wire.frame_entry(rt, "F1", lambda path: path)["shown_reason"] is None
    why = {"image_id": "a", "reason": {"kind": "any", "value": "", "years": None}}
    rt.scheduler._reasons["F1"] = [why]
    assert wire.frame_entry(rt, "F1", lambda path: path)["shown_reason"] == why
    current = await rt.library.add(
        png((3, 3, 3)), title="Am See", source="frame_import", protected=True
    )
    rt.coordinators["F1"].cached_key = "k1"
    sync = FakeSync()
    sync.keys["k1"] = current.id
    rt.syncs = {"F1": sync}  # type: ignore[dict-item]
    on_frame = {**why, "image_id": current.id}
    rt.scheduler._reasons["F1"] = [{"image_id": "waiting", "reason": why["reason"]}, on_frame]
    assert wire.frame_entry(rt, "F1", lambda path: path)["shown_reason"] == on_frame


def test_start_rotation_takes_the_fitting_order() -> None:
    data = START_ROTATION_SCHEMA({"entity_id": "image.x", "album_id": "A", "order": "fitting"})
    assert data["order"] == "fitting"


async def test_next_change_names_its_slideshow_by_id(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    draft = {**DRAFT, "order": "shuffle", "name": "Natur"}
    saved = (await call(client, {"type": "artframe_studio/rotation/upsert", "rotation": draft}))[
        "result"
    ]
    planned = wire.frame_entry(rt, "F1", lambda path: path)["next_change"]
    assert (planned["title"], planned["rotation_id"]) == ("Natur", saved["id"])
