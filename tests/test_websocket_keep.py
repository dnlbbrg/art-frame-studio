"""Keeping pictures over the websocket: the mark itself, and a picture kept as it is sent."""

from __future__ import annotations

from typing import Any
from unittest.mock import patch

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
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
    assert kept(rt) == {"image_ids": ["image2"], "coming": [], "taken": 1, "most": 7}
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
    # Saying no counts as well: it would end what an administrator chose for the same picture.
    await rt.syncs["F1"].map.want(image.id)
    for choice in (True, False):
        reply = await call(client, {**SEND, "image_ids": [image.id], "keep": choice})
        assert reply["error"]["code"] == "unauthorized"
    assert list(rt.syncs["F1"].map.wanted) == [image.id]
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


async def test_a_picture_that_cannot_be_queued_takes_no_place(
    hass, rt, app, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    first, second = [
        await rt.library.add(png((n, 0, 0)), title=str(n), source="test") for n in (1, 2)
    ]
    queue, sync_map = rt.queues["F1"], rt.syncs["F1"].map
    submit = queue.submit

    async def trashed_meanwhile(image_id: str, **options: Any) -> Any:
        if image_id == second.id:
            raise ServiceValidationError("in the trash")
        return await submit(image_id, **options)

    with patch.object(queue, "submit", trashed_meanwhile):
        reply = await call(client, {**SEND, "image_ids": [first.id, second.id], "keep": True})
    assert reply["success"] is False
    assert list(sync_map.wanted) == [first.id]
    assert second.id not in sync_map.sending


async def test_nothing_is_sent_when_no_more_can_be_kept(hass, rt, app, hass_ws_client) -> None:
    client = await hass_ws_client(hass)
    image = await rt.library.add(png(), title="a", source="test")
    sync_map = rt.syncs["F1"].map
    sync_map.kept = set(range(1, 8))
    reply = await call(client, {**SEND, "image_ids": [image.id], "keep": True})
    assert reply["error"]["translation_key"] == "keep_limit"
    assert (rt.queues["F1"].submitted, sync_map.wanted) == ([], {})


async def test_a_kept_picture_goes_only_when_the_command_says_so(
    hass, rt, app, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)

    async def fetch(_hass: HomeAssistant, url: str) -> bytes:
        return png((int(url[-1]) * 25, 10, 10))

    delete = {"type": "artframe_studio/frame/delete", "device_id": "F1", "album_id": 2}
    with patch.object(frame_sync, "fetch_bytes", fetch):
        await call(client, {**KEEP, "album_id": 2, "keep": True})
        reply = await call(client, delete)
        assert reply["error"]["translation_key"] == "picture_kept"
        assert app.forgotten == []
        reply = await call(client, {**delete, "kept_too": True})
    assert reply["result"]["state"] == "done"
    assert app.forgotten == [("F1", 42)]
    assert kept(rt)["image_ids"] == []
