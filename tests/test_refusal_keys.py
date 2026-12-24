"""A refusal over the websocket names its sentence, so the panel can say the cause."""

from __future__ import annotations

import errno
from pathlib import Path
from typing import Any

from aiohttp import FormData
from homeassistant.core import HomeAssistant
import pytest

from custom_components.artframe_studio import places_photos
from tests.panel_support import FakeRuntime, png, setup_panel
from tests.test_websocket import call


@pytest.fixture
async def rt(hass: HomeAssistant, tmp_path: Path) -> FakeRuntime:
    """Return the installed fake runtime with views registered."""
    return await setup_panel(hass, tmp_path)


async def _refused(client: Any, payload: dict[str, Any]) -> str | None:
    reply = await call(client, payload)
    assert not reply["success"]
    assert reply["error"].get("translation_domain") in (None, "artframe_studio")
    return reply["error"].get("translation_key")


async def test_saving_a_crop_on_a_full_disk_says_the_disk_is_full(
    hass: HomeAssistant,
    rt: FakeRuntime,
    hass_client,
    hass_ws_client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    body = FormData()
    body.add_field("name", "Flur")
    body.add_field("file", png(), filename="a.png", content_type="image/png")
    upload = await (await hass_client()).post("/api/artframe_studio/background", data=body)
    background_id = (await upload.json())["background"]["id"]

    def full(*_args: Any) -> None:
        raise OSError(errno.ENOSPC, "No space left on device")

    monkeypatch.setattr(places_photos, "write_atomic", full)
    crop = {"x": 0.1, "y": 0.1, "w": 0.6, "h": 0.6}
    key = await _refused(
        await hass_ws_client(hass),
        {"type": "artframe_studio/background/update", "background_id": background_id, "crop": crop},
    )
    assert key == "disk_full"


async def test_refusals_of_the_library_name_their_cause(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    create = {"type": "artframe_studio/album/create", "name": "Straße"}
    album_id = (await call(client, create))["result"]["id"]
    image_id = (await rt.library.add_upload(png(), title="a", source="upload")).image.id

    # the panel's own check compares lower case only, the backend folds "ß" to "ss"
    reply = await call(client, {**create, "name": "STRASSE"})
    assert reply["error"]["translation_key"] == "album_name_taken"
    assert reply["error"]["translation_placeholders"] == {"name": "STRASSE"}
    update = {"type": "artframe_studio/album/update", "album_id": album_id}
    assert await _refused(client, {**update, "cover_image_id": image_id}) == "image_not_in_album"
    assert await _refused(client, {**update, "album_id": "gone", "name": "x"}) == "unknown_album"
    get_edit = {"type": "artframe_studio/library/get_edit", "image_id": "gone"}
    assert await _refused(client, get_edit) == "image_not_found"
