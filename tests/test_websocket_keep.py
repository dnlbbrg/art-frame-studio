"""Keeping pictures over the websocket: the mark itself, and a picture kept as it is sent."""

from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant
import pytest

from custom_components.artframe_studio import frame_sync, wire
from tests.album_app import AlbumApp, album_entry
from tests.panel_support import FakeRuntime, panel_rt, png

__all__ = ["panel_rt"]

KEEP = {"type": "artframe_studio/frame/keep", "device_id": "F1"}
SEND = {"type": "artframe_studio/send", "targets": ["F1"]}


async def call(client: Any, payload: dict[str, Any]) -> dict[str, Any]:
    """Send one command and return the reply."""
    await client.send_json_auto_id(payload)
    return await client.receive_json()  # type: ignore[no-any-return]


@pytest.fixture
async def app(hass: HomeAssistant, rt: FakeRuntime) -> AlbumApp:
    """Nine pictures on F1, all of them known."""
    coordinator: Any = rt.coordinators["F1"]
    coordinator.frame = rt.frames["F1"]
    sync = frame_sync.FrameSync(hass, coordinator, rt.library, None, frame_sync.SyncPacer(hass))
    rt.syncs["F1"] = sync
    rt.app = AlbumApp({"F1": [album_entry(n) for n in range(9, 0, -1)]}, selected=49)
    for n in range(1, 10):
        await sync.map.record(n, f"image{n}", f"key{n}", 40 + n)
    return rt.app


def kept(rt: FakeRuntime) -> dict[str, Any]:
    """Return what every page hears about the frame's kept pictures."""
    return wire.frame_entry(rt, "F1", lambda url: url)["kept"]  # type: ignore[arg-type,no-any-return]


async def test_keep_and_allow_again(hass, rt, app, hass_ws_client) -> None:
    client = await hass_ws_client(hass)
    reply = await call(client, {**KEEP, "album_id": 2, "keep": True})
    assert reply["result"] == {"kept": 1, "most_kept": 7}
    assert kept(rt) == {"image_ids": ["image2"], "taken": 1, "most": 7}
    reply = await call(client, {**KEEP, "image_id": "image2", "keep": False})
    assert reply["result"] == {"kept": 0, "most_kept": 7}


@pytest.mark.parametrize("pick", [{}, {"album_id": 1, "image_id": "image1"}])
async def test_exactly_one_picture_is_named(hass, rt, app, hass_ws_client, pick) -> None:
    client = await hass_ws_client(hass)
    assert (await call(client, {**KEEP, **pick, "keep": True}))["error"]["code"] == "invalid_format"


async def test_only_administrators_keep(
    hass, rt, app, hass_ws_client, hass_read_only_access_token
) -> None:
    client = await hass_ws_client(hass, hass_read_only_access_token)
    reply = await call(client, {**KEEP, "album_id": 1, "keep": True})
    assert reply["error"]["code"] == "unauthorized"
    image = await rt.library.add(png(), title="a", source="test")
    reply = await call(client, {**SEND, "image_ids": [image.id], "keep": True})
    assert reply["error"]["code"] == "unauthorized"
    assert rt.queues["F1"].submitted == []


async def test_without_the_app_account_nothing_is_offered(hass, rt, app) -> None:
    rt.app = None
    assert kept(rt) is None


async def test_a_picture_is_kept_as_it_is_sent(hass, rt, app, hass_ws_client) -> None:
    client = await hass_ws_client(hass)
    image = await rt.library.add(png(), title="a", source="test")
    sync_map = rt.syncs["F1"].map
    await call(client, {**SEND, "image_ids": [image.id], "keep": True})
    assert list(sync_map.wanted) == [image.id]
    # "Send again" names no choice: the first one stays. The send screen always names one.
    await call(client, {**SEND, "image_ids": [image.id]})
    assert list(sync_map.wanted) == [image.id]
    await call(client, {**SEND, "image_ids": [image.id], "keep": False})
    assert sync_map.wanted == {}
    assert len(rt.queues["F1"].submitted) == 3


async def test_nothing_is_sent_when_no_more_can_be_kept(hass, rt, app, hass_ws_client) -> None:
    client = await hass_ws_client(hass)
    image = await rt.library.add(png(), title="a", source="test")
    sync_map = rt.syncs["F1"].map
    sync_map.kept = set(range(1, 8))
    reply = await call(client, {**SEND, "image_ids": [image.id], "keep": True})
    assert reply["error"]["translation_key"] == "keep_limit"
    assert (rt.queues["F1"].submitted, sync_map.wanted) == ([], {})
