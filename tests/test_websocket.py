"""Tests for the panel websocket API."""

from __future__ import annotations

import asyncio
from dataclasses import replace
from datetime import timedelta
import json
import logging
from pathlib import Path
from typing import Any
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from homeassistant.components.media_source import PlayMedia
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import CoreState, HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.util import dt as dt_util
import jwt
import pytest

from custom_components.artframe_studio import wire
from custom_components.artframe_studio.const import (
    CONF_DAILY_SHARE,
    DOMAIN,
    FRAME_IMPORT_SOURCE,
    PRIORITY_MANUAL,
)
from custom_components.artframe_studio.models import (
    AlbumEntry,
    FrameOrigin,
    FrameSyncStatus,
    Support,
)
from custom_components.artframe_studio.models_places import Placement
from custom_components.artframe_studio.runtime import SIGNAL_CHANGED
from tests.panel_support import FakeApp, FakeRuntime, make_frame, png, setup_panel

BOOTSTRAP_KEYS = {
    "limits",
    "configured",
    "entry_id",
    "is_admin",
    "app_auth_failed",
    "app_connection",
    "frames",
    "places",
    "albums",
    "backgrounds",
    "rotations",
    "rotation_status",
    "time_zone",
    "deliveries",
    "usage",
    "frame_sync",
    "home",
    "sleep",
    "system",
} | {"insights"}
FRAME_ENTRY_KEYS = {
    "info",
    "status",
    "current_url",
    "avg_color",
    "current_title",
    "current_image_id",
    "confirm_stats",
    "next_change",
    "temporary",
    "schedule_paused",
    "poll_interval_s",
    "reported_may_lag",
} | {"kept"}


@pytest.fixture
async def rt(hass: HomeAssistant, tmp_path: Path) -> FakeRuntime:
    """Return the installed fake runtime."""
    return await setup_panel(hass, tmp_path)


async def call(client: Any, payload: dict[str, Any]) -> dict[str, Any]:
    """Send one command and return the reply."""
    await client.send_json_auto_id(payload)
    return await client.receive_json()  # type: ignore[no-any-return]


async def test_bootstrap_has_everything(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    reply = await call(client, {"type": "artframe_studio/bootstrap"})
    assert reply["success"]
    result = reply["result"]
    assert set(result) == BOOTSTRAP_KEYS
    assert result["configured"] is True
    assert result["is_admin"] is True
    assert [f["info"]["device_id"] for f in result["frames"]] == ["F1", "F2"]
    frame = result["frames"][0]
    assert set(frame) == FRAME_ENTRY_KEYS | {"shown_reason"}
    assert frame["status"]["battery"] == 80
    assert frame["info"]["capabilities"]["upload"] == "supported"
    assert frame["info"]["orientation"] == "portrait"
    assert frame["poll_interval_s"] == 900
    # A Gen 2 frame without its own slideshow reports what it shows.
    assert frame["reported_may_lag"] is False
    assert len(result["backgrounds"]) == 4
    assert "authSig=" in result["backgrounds"][0]["url"]
    # The limiter's snapshot is mapped onto the contract's Usage keys; no app, no app calls.
    assert result["usage"] == {
        "used_today": 120,
        "share": 5000,
        "reserve": 500,
        "projected": 900,
        "by_kind": {"status": 100, "confirm": 15, "command": 5},
        "hourly": [5] * 24,
        "by_device": {"F1": 80, "F2": 40},
        "history": [{"day": "2026-12-09", "used": 1400, "share": 5000}],
    }
    assert result["system"]["storage"]["path"].endswith("library")
    assert result["deliveries"] == []


async def test_bootstrap_app_connection_states(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)

    async def state() -> str:
        reply = await call(client, {"type": "artframe_studio/bootstrap"})
        return str(reply["result"]["app_connection"])

    assert await state() == "none"
    rt.app_email = "me@example.com"
    assert await state() == "ok"
    rt.app_auth_failed = True
    assert await state() == "needs_login"


async def test_non_admin_sees_no_app_connection(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, hass_read_only_access_token: str
) -> None:
    from custom_components.artframe_studio.runtime import async_notify_changed  # noqa: PLC0415

    rt.app_email = "me@example.com"
    rt.app_auth_failed = True
    client = await hass_ws_client(hass, hass_read_only_access_token)
    reply = await call(client, {"type": "artframe_studio/bootstrap"})
    assert reply["result"]["app_connection"] == "none"
    assert reply["result"]["app_auth_failed"] is False

    await client.send_json_auto_id({"type": "artframe_studio/subscribe"})
    assert (await client.receive_json())["success"]
    async_notify_changed(hass, "app_auth")
    async_notify_changed(hass, "usage")
    pushed = await client.receive_json()
    assert pushed["event"]["type"] == "usage"  # nothing about the app account came first


async def test_bootstrap_without_entry_says_not_configured(
    hass: HomeAssistant, hass_ws_client
) -> None:
    from homeassistant.setup import async_setup_component  # noqa: PLC0415

    from custom_components.artframe_studio.websocket import async_register_commands  # noqa: PLC0415

    await async_setup_component(hass, "websocket_api", {})
    async_register_commands(hass)
    client = await hass_ws_client(hass)
    reply = await call(client, {"type": "artframe_studio/bootstrap"})
    assert reply["success"]
    assert reply["result"]["configured"] is False
    assert set(reply["result"]) == BOOTSTRAP_KEYS - {"system"}
    assert reply["result"]["app_connection"] == "none"
    assert reply["result"]["home"] == {"floors": [], "areas": [], "labels": []}


async def test_non_admin_cannot_trash_or_edit_places(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, hass_read_only_access_token: str
) -> None:
    image = await rt.library.add(png(), title="a", source="test")
    place = await rt.places.create("Wall", "wand-akustik")
    client = await hass_ws_client(hass, hass_read_only_access_token)
    for payload in (
        {"type": "artframe_studio/library/trash", "image_ids": [image.id]},
        {"type": "artframe_studio/library/restore", "image_ids": [image.id]},
        {"type": "artframe_studio/library/purge", "image_ids": "all"},
        {"type": "artframe_studio/album/create", "name": "x"},
        {"type": "artframe_studio/place/create", "name": "n", "background_id": "wand-regal"},
        {"type": "artframe_studio/place/update", "place_id": place.id, "name": "n"},
        {"type": "artframe_studio/place/delete", "place_id": place.id},
        {"type": "artframe_studio/place/placements", "place_id": place.id, "placements": []},
        {"type": "artframe_studio/background/update", "background_id": "x", "name": "n"},
        {"type": "artframe_studio/background/delete", "background_id": "x"},
        {"type": "artframe_studio/frame/update", "device_id": "F1", "name": "n"},
        {"type": "artframe_studio/frame/delete", "device_id": "F1", "album_id": 1},
        {"type": "artframe_studio/rotation/enable", "rotation_id": "r", "enabled": True},
    ):
        reply = await call(client, payload)
        assert not reply["success"], payload
        assert reply["error"]["code"] == "unauthorized"
    assert [p.name for p in await rt.places.list()] == ["Wall"]
    assert (await rt.library.get(image.id)).trashed_at is None
    # Protected flag is admin only, other metadata is open to everyone.
    reply = await call(
        client, {"type": "artframe_studio/library/update", "image_id": image.id, "protected": True}
    )
    assert reply["error"]["code"] == "unauthorized"
    reply = await call(
        client, {"type": "artframe_studio/library/update", "image_id": image.id, "title": "new"}
    )
    assert reply["result"]["title"] == "new"
    # Reading and sending are open.
    assert (await call(client, {"type": "artframe_studio/bootstrap"}))["success"]


async def test_admin_trash_reports_protected(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    free = await rt.library.add(png((1, 2, 3)), title="a", source="test")
    kept = await rt.library.add(png((9, 9, 9)), title="b", source="test", protected=True)
    client = await hass_ws_client(hass)
    reply = await call(
        client, {"type": "artframe_studio/library/trash", "image_ids": [free.id, kept.id]}
    )
    assert reply["result"] == {"trashed": [free.id]}
    trash = await call(client, {"type": "artframe_studio/library/list", "view": "trash"})
    assert [i["id"] for i in trash["result"]["images"]] == [free.id]
    assert trash["result"]["total"] == 1
    reply = await call(client, {"type": "artframe_studio/library/restore", "image_ids": [free.id]})
    assert reply["result"] == {"restored": [free.id]}
    await call(client, {"type": "artframe_studio/library/trash", "image_ids": [free.id]})
    reply = await call(client, {"type": "artframe_studio/library/purge", "image_ids": "all"})
    assert reply["result"] == {"purged": 1}
    images, _ = await rt.library.list(None)
    assert [i.id for i in images] == [kept.id]


async def test_trash_takes_a_protected_frame_copy_and_emptying_keeps_it(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    copy = await rt.library.add(
        png((4, 5, 6)), title="c", source=FRAME_IMPORT_SOURCE, protected=True
    )
    client = await hass_ws_client(hass)
    reply = await call(client, {"type": "artframe_studio/library/trash", "image_ids": [copy.id]})
    assert reply["result"] == {"trashed": [copy.id]}
    reply = await call(client, {"type": "artframe_studio/library/purge", "image_ids": "all"})
    assert reply["result"] == {"purged": 0}
    reply = await call(client, {"type": "artframe_studio/library/purge", "image_ids": [copy.id]})
    assert reply["result"] == {"purged": 1}


async def test_send_validates_targets(hass: HomeAssistant, rt: FakeRuntime, hass_ws_client) -> None:
    image = await rt.library.add(png(), title="a", source="test")
    rt.frames["F2"] = make_frame("F2", upload=Support.UNSUPPORTED)
    client = await hass_ws_client(hass)

    async def send(**kw: Any) -> dict[str, Any]:
        payload = {"type": "artframe_studio/send", "image_ids": [image.id], "targets": ["F1"], **kw}
        return await call(client, payload)

    assert not (await send(targets=["nope"]))["success"]
    assert not (await send(targets=["F1", "F2"]))["success"]
    assert not (await send(image_ids=["missing"]))["success"]
    assert not (await send(targets=[]))["success"]
    assert not (await send(temporary_seconds=1))["success"]
    assert not (await send(fit="stretch"))["success"]
    assert all(not q.submitted for q in rt.queues.values())

    reply = await send(fit="contain", temporary_seconds=600)
    assert reply["success"]
    delivery = reply["result"]["deliveries"][0]
    assert delivery["device_id"] == "F1"
    assert delivery["image_title"] == "a"
    assert delivery["image_thumb_url"].startswith(f"/api/artframe_studio/image/{image.id}/thumb?")
    assert delivery["image_avg_color"].startswith("#")
    cancel = await call(
        client, {"type": "artframe_studio/delivery/cancel", "delivery_id": delivery["id"]}
    )
    assert cancel["result"] == {"cancelled": True}
    assert rt.queues["F1"].cancelled == [delivery["id"]]
    assert rt.queues["F1"].submitted == [
        {
            "image_id": image.id,
            "fit": "contain",
            "priority": PRIORITY_MANUAL,
            "source": "panel",
            "temporary_seconds": 600,
        }
    ]


async def test_library_list_paginates_and_albums(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    for n in range(3):
        await rt.library.add(png((n, n, n)), title=f"i{n}", source="test")
    client = await hass_ws_client(hass)
    first = (await call(client, {"type": "artframe_studio/library/list", "limit": 2}))["result"]
    assert len(first["images"]) == 2
    assert first["total"] == 3
    entry = first["images"][0]
    assert entry["thumb_url"].startswith(f"/api/artframe_studio/image/{entry['id']}/thumb?authSig=")
    assert entry["image_url"].startswith(f"/api/artframe_studio/image/{entry['id']}/display?")
    assert entry["avg_color"].startswith("#")
    assert entry["edge_light"] is False
    # Links live one hour; the panel signs them again after half of that.
    claims = jwt.decode(
        parse_qs(urlsplit(entry["thumb_url"]).query)["authSig"][0],
        options={"verify_signature": False},
    )
    assert claims["exp"] - claims["iat"] == 3600
    second = (
        await call(
            client,
            {"type": "artframe_studio/library/list", "limit": 2, "cursor": first["next_cursor"]},
        )
    )["result"]
    assert len(second["images"]) == 1
    assert second["next_cursor"] is None
    album = (await call(client, {"type": "artframe_studio/album/create", "name": "Best"}))["result"]
    reply = await call(
        client,
        {
            "type": "artframe_studio/album/update",
            "album_id": album["id"],
            "image_ids": [first["images"][0]["id"]],
        },
    )
    assert reply["result"]["image_ids"] == [first["images"][0]["id"]]
    only = (await call(client, {"type": "artframe_studio/library/list", "album": album["id"]}))[
        "result"
    ]
    assert len(only["images"]) == 1
    cover = await call(
        client,
        {
            "type": "artframe_studio/album/update",
            "album_id": album["id"],
            "cover_image_id": first["images"][0]["id"],
        },
    )
    assert cover["result"]["cover_image_id"] == first["images"][0]["id"]
    seeded = await call(
        client,
        {"type": "artframe_studio/album/create", "name": "Two", "image_ids": [entry["id"]]},
    )
    assert seeded["result"]["image_ids"] == [entry["id"]]
    await call(client, {"type": "artframe_studio/library/trash", "image_ids": [entry["id"]]})
    trashed_two = await call(
        client,
        {"type": "artframe_studio/album/update", "album_id": seeded["result"]["id"], "name": "Z"},
    )
    assert trashed_two["result"]["image_ids"] == []
    assert next(
        a for a in await rt.library.albums() if a.id == seeded["result"]["id"]
    ).image_ids == [entry["id"]]
    await call(client, {"type": "artframe_studio/library/restore", "image_ids": [entry["id"]]})
    gone = await call(
        client,
        {"type": "artframe_studio/album/delete", "album_id": album["id"], "with_images": True},
    )
    assert gone["success"]
    # The image is still in album "Two", so it stays; nothing else was in the album.
    assert (await rt.library.get(entry["id"])).trashed_at is None


async def test_frame_update_validates(hass: HomeAssistant, rt: FakeRuntime, hass_ws_client) -> None:
    client = await hass_ws_client(hass)
    bad = await call(
        client, {"type": "artframe_studio/frame/update", "device_id": "F1", "mounting": 45}
    )
    assert not bad["success"]
    bad = await call(
        client, {"type": "artframe_studio/frame/update", "device_id": "X", "name": "n"}
    )
    assert not bad["success"]
    ok = await call(
        client,
        {
            "type": "artframe_studio/frame/update",
            "device_id": "F1",
            "mounting": 90,
            "contain_background": "#aabbcc",
        },
    )
    assert ok["result"]["info"]["mounting"] == 90
    assert ok["result"]["info"]["orientation"] == "landscape"
    assert rt.frames["F1"].contain_background == "#aabbcc"
    # Orientation keeps the upside-down hang: 90 (landscape, flipped) becomes 180.
    turned = await call(
        client,
        {"type": "artframe_studio/frame/update", "device_id": "F1", "orientation": "portrait"},
    )
    assert turned["result"]["info"]["mounting"] == 180


async def test_frame_update_accepts_size_class_and_frame_color(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    # never set: the wire resolves the factory state and says it is not set
    boot = await call(client, {"type": "artframe_studio/bootstrap"})
    info = next(f["info"] for f in boot["result"]["frames"] if f["info"]["device_id"] == "F1")
    assert (info["size_class"], info["size_class_set"]) == ("13.3", False)
    assert (info["frame_color"], info["frame_color_set"]) == ("walnut", False)
    ok = await call(
        client,
        {
            "type": "artframe_studio/frame/update",
            "device_id": "F1",
            "size_class": "31.5",
            "frame_color": "other",
        },
    )
    assert ok["success"], ok
    assert ok["result"]["info"]["size_class"] == "31.5"
    assert ok["result"]["info"]["size_class_set"] is True
    assert ok["result"]["info"]["frame_color"] == "other"
    assert rt.frames["F1"].size_class == "31.5"
    stored = await rt.settings_store.async_load()
    assert stored is not None
    assert stored["F1"]["frame_color"] == "other"


async def test_frame_update_rejects_sizes_and_colours_the_frame_cannot_have(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    # F1 is an AI Art Frame 2: 7.3 in and black exist only for Gen 1
    for field, value in (("size_class", "7.3"), ("frame_color", "black")):
        bad = await call(
            client, {"type": "artframe_studio/frame/update", "device_id": "F1", field: value}
        )
        assert not bad["success"], field
        assert value in bad["error"]["message"]
    unknown = await call(
        client,
        {"type": "artframe_studio/frame/update", "device_id": "F1", "frame_color": "teak"},
    )
    assert not unknown["success"]
    assert rt.frames["F1"].size_class is None
    assert rt.frames["F1"].frame_color is None


async def test_frame_update_of_size_stays_admin_only(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, hass_read_only_access_token: str
) -> None:
    client = await hass_ws_client(hass, hass_read_only_access_token)
    reply = await call(
        client, {"type": "artframe_studio/frame/update", "device_id": "F1", "size_class": "7.1"}
    )
    assert reply["error"]["code"] == "unauthorized"
    assert rt.frames["F1"].size_class is None


async def test_place_placements_store_the_wall_width(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    place = await rt.places.create("Wall", "wand-akustik")
    placement = {"device_id": "F1", "x": 0.2, "y": 0.2, "width": 0.1}
    reply = await call(
        client,
        {
            "type": "artframe_studio/place/placements",
            "place_id": place.id,
            "placements": [placement],
            "wall_width_mm": 3350,
        },
    )
    assert reply["result"]["wall_width_mm"] == 3350
    assert reply["result"]["wall_width_set"] is True


async def test_frame_resize_refits_its_walls(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    """A frame set to 31.5 in keeps its centre at its new size and moves off its neighbour."""
    client = await hass_ws_client(hass)
    place = await rt.places.create("Wall", "wand-sideboard")
    left = Placement(device_id="F1", x=0.3, y=0.3, width=0.0651)
    right = Placement(device_id="F2", x=0.42, y=0.3, width=0.0651)
    await rt.places.set_placements(place.id, [left, right])
    reply = await call(
        client, {"type": "artframe_studio/frame/update", "device_id": "F1", "size_class": "31.5"}
    )
    assert reply["success"]
    (after,) = await rt.places.list()
    moved, kept = after.placements
    assert kept == right
    assert moved.width == pytest.approx(456 / 4100, abs=1e-4)
    assert moved.x + moved.width <= right.x or moved.y >= 0.3 + 0.0651 * 1.5 * 335 / 267


async def test_frame_commands(hass: HomeAssistant, rt: FakeRuntime, hass_ws_client) -> None:
    client = await hass_ws_client(hass)
    for command in ("next", "previous", "restore", "recheck"):
        reply = await call(
            client,
            {"type": "artframe_studio/frame/command", "device_id": "F1", "command": command},
        )
        assert reply["success"], command
    assert rt.openapi.commands == [("next", "F1"), ("previous", "F1")]  # type: ignore[attr-defined]
    assert rt.queues["F1"].restored == 1  # type: ignore[attr-defined]
    assert rt.coordinators["F1"].polls == [False, False, False]  # type: ignore[attr-defined]
    bad = await call(
        client, {"type": "artframe_studio/frame/command", "device_id": "F1", "command": "dance"}
    )
    assert not bad["success"]


async def test_resume_schedule_ends_a_pause_for_admins_only(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, hass_read_only_access_token: str
) -> None:
    until = dt_util.utcnow() + timedelta(hours=1)
    rt.scheduler.paused["F1"] = until  # type: ignore[attr-defined]
    command = {
        "type": "artframe_studio/frame/command",
        "device_id": "F1",
        "command": "resume_schedule",
    }
    reader = await hass_ws_client(hass, hass_read_only_access_token)
    assert not (await call(reader, command))["success"]
    client = await hass_ws_client(hass)
    shown = await call(client, {"type": "artframe_studio/bootstrap"})
    frame = next(f for f in shown["result"]["frames"] if f["info"]["device_id"] == "F1")
    assert frame["schedule_paused"] == {"until": until.isoformat()}
    assert (await call(client, command))["success"]
    assert rt.scheduler.paused == {}  # type: ignore[attr-defined]


async def test_place_placements_reject_unknown_frame(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    place = (
        await call(
            client,
            {"type": "artframe_studio/place/create", "name": "W", "background_id": "wand-akustik"},
        )
    )["result"]
    placement = {"device_id": "F1", "x": 0.2, "y": 0.2, "width": 0.1}
    ok = await call(
        client,
        {
            "type": "artframe_studio/place/placements",
            "place_id": place["id"],
            "placements": [placement],
        },
    )
    assert ok["result"]["placements"][0]["rotation"] == 0
    bad = await call(
        client,
        {
            "type": "artframe_studio/place/placements",
            "place_id": place["id"],
            "placements": [{**placement, "device_id": "ghost"}],
        },
    )
    assert not bad["success"]


async def test_the_overview_keeps_every_frame_its_name_and_its_place(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    """The Übersicht shows every frame, is never renamed and never deleted."""
    await rt.places.ensure_defaults(list(rt.frames.values()), lambda _d: None)
    (overview,) = await rt.places.list()
    client = await hass_ws_client(hass)
    every = [pl.to_dict() for pl in overview.placements]
    for payload in (
        {"type": "artframe_studio/place/placements", "placements": every[:1]},
        {"type": "artframe_studio/place/update", "name": "Wohnzimmer"},
        {"type": "artframe_studio/place/delete"},
    ):
        reply = await call(client, {**payload, "place_id": overview.id})
        assert not reply["success"], payload
        assert "overview" in reply["error"]["message"], payload
    assert await rt.places.list() == [overview]
    moved = [{**every[0], "x": 0.3}, *every[1:]]
    reply = await call(
        client,
        {"type": "artframe_studio/place/placements", "place_id": overview.id, "placements": moved},
    )
    assert reply["success"]
    assert reply["result"]["placements"][0]["x"] == 0.3


async def test_set_share_stores_and_applies_it(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    reply = await call(client, {"type": "artframe_studio/usage/set_share", "share": 2000})
    assert reply["success"], reply
    assert reply["result"]["share"] == 2000
    (entry,) = hass.config_entries.async_entries(DOMAIN)
    assert entry.options[CONF_DAILY_SHARE] == 2000
    assert rt.daily_share == 2000
    assert rt.limiter.usage_snapshot()["share"] == 2000
    assert rt.scheduler.share == 2000


@pytest.mark.parametrize("share", [999, 9501, "2000", 2000.5, 2050])
async def test_set_share_refuses_values_the_options_flow_refuses(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, share: Any
) -> None:
    client = await hass_ws_client(hass)
    reply = await call(client, {"type": "artframe_studio/usage/set_share", "share": share})
    assert reply["error"]["code"] == "invalid_format"
    (entry,) = hass.config_entries.async_entries(DOMAIN)
    assert CONF_DAILY_SHARE not in entry.options
    assert rt.limiter.usage_snapshot()["share"] == 5000


async def test_set_share_is_admin_only(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, hass_read_only_access_token: str
) -> None:
    client = await hass_ws_client(hass, hass_read_only_access_token)
    reply = await call(client, {"type": "artframe_studio/usage/set_share", "share": 2000})
    assert reply["error"]["code"] == "unauthorized"
    (entry,) = hass.config_entries.async_entries(DOMAIN)
    assert CONF_DAILY_SHARE not in entry.options
    assert rt.limiter.usage_snapshot()["share"] == 5000


async def test_frame_album_signs_thumbs(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    reply = await call(client, {"type": "artframe_studio/frame/album", "device_id": "F1"})
    assert not reply["success"]  # no app connection
    rt.app = FakeApp(
        [AlbumEntry(1, 7, 0, True, "https://s3/thumb?X-Amz=1", "https://s3/main", "T", None, True)]
    )
    reply = await call(client, {"type": "artframe_studio/frame/album", "device_id": "F1"})
    assert reply["result"]["capacity"] == 10
    entry = reply["result"]["entries"][0]
    assert entry["proxied_thumb_url"].startswith(
        "/api/artframe_studio/frame/F1/album/7/thumb?authSig="
    )
    assert rt.coordinators["F1"].album is not None
    # no frame sync here: no library copy to link
    assert entry["image_id"] is None
    assert entry["in_trash"] is False


async def test_frame_album_resign_reuses_the_held_album(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    app = FakeApp(
        [AlbumEntry(1, 7, 0, True, "https://s3/thumb?X-Amz=1", "https://s3/main", "T", None, True)]
    )
    rt.app = app
    client = await hass_ws_client(hass)
    msg = {"type": "artframe_studio/frame/album", "device_id": "F1", "fresh": False}
    # Nothing held yet: read it once.
    assert (await call(client, msg))["success"]
    assert app.calls == 1
    again = await call(client, msg)
    assert app.calls == 1
    assert again["result"]["entries"][0]["proxied_thumb_url"].startswith(
        "/api/artframe_studio/frame/F1/album/7/thumb?authSig="
    )


async def test_frame_event_only_when_the_entry_changed(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    """A frame entry that differs only in its fresh URL signatures is not sent again."""
    rt.coordinators["F1"].cached = png()
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "artframe_studio/subscribe"})
    assert (await client.receive_json())["success"]
    status = rt.coordinators["F1"].data
    assert status is not None
    for _ in range(3):
        rt.coordinators["F1"].push(status)  # type: ignore[attr-defined]
    first = await client.receive_json()
    assert first["event"]["type"] == "frame"
    assert "authSig=" in (first["event"]["entry"]["current_url"] or "authSig=")
    # The next event on the wire is the usage marker, not a repeated frame.
    rt.limiter.listeners[0](rt.limiter.usage_snapshot())  # type: ignore[attr-defined]
    marker = await client.receive_json()
    assert marker["event"]["type"] == "usage"
    rt.coordinators["F1"].push(replace(status, battery=(status.battery or 50) - 1))  # type: ignore[attr-defined]
    changed = await client.receive_json()
    assert changed["event"]["type"] == "frame"


def test_unsigned_fingerprint_ignores_only_the_signature() -> None:
    entry = {"current_url": "/api/x?v=k1-0&authSig=aaa", "battery": 50}
    same = {"current_url": "/api/x?v=k1-0&authSig=bbb", "battery": 50}
    other = {"current_url": "/api/x?v=k2-0&authSig=aaa", "battery": 50}
    assert wire.unsigned_fingerprint(entry) == wire.unsigned_fingerprint(same)
    assert wire.unsigned_fingerprint(entry) != wire.unsigned_fingerprint(other)


async def test_subscribe_pushes_updates(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "artframe_studio/subscribe"})
    assert (await client.receive_json())["success"]
    image = await rt.library.add(png(), title="a", source="test")
    await client.send_json_auto_id(
        {"type": "artframe_studio/library/update", "image_id": image.id, "title": "b"}
    )
    events = [await client.receive_json(), await client.receive_json()]
    pushed = [e["event"] for e in events if e["type"] == "event"]
    assert pushed[0]["type"] == "library"
    assert pushed[0]["change"] == "upsert"
    assert pushed[0]["images"][0]["title"] == "b"

    delivery = await rt.queues["F1"].submit(image.id, priority=0, source="t")
    rt.queues["F1"].push(delivery)  # type: ignore[attr-defined]
    msg = await client.receive_json()
    assert msg["event"]["type"] == "delivery"
    assert msg["event"]["delivery"]["id"] == delivery.id
    assert msg["event"]["delivery"]["image_title"] == "b"
    msg = await client.receive_json()
    assert msg["event"]["type"] == "frame"

    status = rt.coordinators["F1"].data
    assert status is not None
    # The same status again changes nothing in the entry: no event (F4).
    rt.coordinators["F1"].push(status)  # type: ignore[attr-defined]
    rt.coordinators["F1"].push(replace(status, battery=(status.battery or 50) - 1))  # type: ignore[attr-defined]
    msg = await client.receive_json()
    assert msg["event"]["type"] == "frame"
    assert msg["event"]["entry"]["info"]["device_id"] == "F1"

    rt.limiter.listeners[0](rt.limiter.usage_snapshot())  # type: ignore[attr-defined]
    msg = await client.receive_json()
    assert msg["event"]["type"] == "usage"
    assert msg["event"]["usage"]["used_today"] == 120


async def test_import_media_rejects_non_image(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    with patch(
        "custom_components.artframe_studio.importing.media_source.async_resolve_media",
        return_value=PlayMedia("/song.mp3", "audio/mpeg"),
    ):
        reply = await call(
            client,
            {"type": "artframe_studio/import_media", "media_content_id": "media-source://x/y"},
        )
    assert not reply["success"]
    assert reply["error"]["translation_key"] == "not_an_image"
    images, _ = await rt.library.list(None)
    assert images == []


async def test_import_media_admin_only(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, hass_read_only_access_token: str
) -> None:
    user = await hass_ws_client(hass, hass_read_only_access_token)
    with patch(
        "custom_components.artframe_studio.importing.media_source.async_resolve_media",
        return_value=PlayMedia("/a.png", "image/png"),
    ) as resolve:
        reply = await call(
            user,
            {"type": "artframe_studio/import_media", "media_content_id": "media-source://x/y"},
        )
    assert reply["error"]["code"] == "unauthorized"
    resolve.assert_not_called()
    images, _ = await rt.library.list(None)
    assert images == []


async def test_import_media_from_url_and_garbage(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, aioclient_mock
) -> None:
    client = await hass_ws_client(hass)
    aioclient_mock.get("http://cam.local/a.png", content=png())
    aioclient_mock.get("http://cam.local/bad.png", content=b"not an image")
    for name, ok in (("a", True), ("bad", False)):
        with patch(
            "custom_components.artframe_studio.importing.media_source.async_resolve_media",
            return_value=PlayMedia(f"http://cam.local/{name}.png", "image/png"),
        ):
            reply = await call(
                client,
                {"type": "artframe_studio/import_media", "media_content_id": "media-source://x/y"},
            )
        assert reply["success"] is ok
    images, _ = await rt.library.list(None)
    assert len(images) == 1
    assert images[0].source == "media_source"


async def test_import_media_into_album_pushes_the_album(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, aioclient_mock
) -> None:
    album = await rt.library.create_album("Trip")
    changes: list[tuple[object, ...]] = []
    async_dispatcher_connect(hass, SIGNAL_CHANGED, callback(lambda *change: changes.append(change)))
    aioclient_mock.get("http://cam.local/a.png", content=png())
    client = await hass_ws_client(hass)
    with patch(
        "custom_components.artframe_studio.importing.media_source.async_resolve_media",
        return_value=PlayMedia("http://cam.local/a.png", "image/png"),
    ):
        reply = await call(
            client,
            {
                "type": "artframe_studio/import_media",
                "media_content_id": "media-source://x/y",
                "album_id": album.id,
            },
        )
    assert reply["success"]
    assert (await rt.library.albums())[0].image_ids == [reply["result"]["id"]]
    assert ("albums", None) in changes


async def test_commands_fail_without_loaded_entry(
    hass: HomeAssistant, tmp_path: Path, hass_ws_client
) -> None:
    from homeassistant.setup import async_setup_component  # noqa: PLC0415

    from custom_components.artframe_studio.websocket import async_register_commands  # noqa: PLC0415

    await async_setup_component(hass, "websocket_api", {})
    async_register_commands(hass)
    client = await hass_ws_client(hass)
    reply = await call(client, {"type": "artframe_studio/library/list"})
    assert not reply["success"]
    assert reply["error"]["translation_key"] == "not_loaded"


@pytest.mark.parametrize(
    "state",
    [
        ConfigEntryState.NOT_LOADED,
        ConfigEntryState.SETUP_IN_PROGRESS,
        ConfigEntryState.SETUP_RETRY,
    ],
)
async def test_commands_answer_not_ready_while_the_entry_starts(
    hass: HomeAssistant,
    rt: FakeRuntime,
    hass_ws_client,
    caplog: pytest.LogCaptureFixture,
    state: ConfigEntryState,
) -> None:
    entry = hass.config_entries.async_entries("artframe_studio")[0]
    entry.mock_state(hass, state)  # type: ignore[attr-defined]
    hass.set_state(CoreState.not_running)
    client = await hass_ws_client(hass)
    for command in ("bootstrap", "library/list", "subscribe"):
        reply = await call(client, {"type": f"artframe_studio/{command}"})
        assert not reply["success"]
        assert reply["error"]["code"] == "not_ready"
    # a starting entry is routine on every restart: nothing reaches the error log
    assert not [r for r in caplog.records if r.levelno >= logging.WARNING]

    entry.mock_state(hass, ConfigEntryState.LOADED)  # type: ignore[attr-defined]
    hass.set_state(CoreState.running)
    reply = await call(client, {"type": "artframe_studio/bootstrap"})
    assert reply["success"]
    assert reply["result"]["configured"] is True
    assert {f["info"]["device_id"] for f in reply["result"]["frames"]} == {"F1", "F2"}


async def test_a_failed_or_disabled_entry_is_not_starting(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    from homeassistant.config_entries import ConfigEntryDisabler  # noqa: PLC0415
    from pytest_homeassistant.common import MockConfigEntry  # noqa: PLC0415

    entry = hass.config_entries.async_entries("artframe_studio")[0]
    client = await hass_ws_client(hass)
    entry.mock_state(hass, ConfigEntryState.SETUP_ERROR)  # type: ignore[attr-defined]
    reply = await call(client, {"type": "artframe_studio/bootstrap"})
    assert reply["success"]
    assert reply["result"]["configured"] is False
    reply = await call(client, {"type": "artframe_studio/library/list"})
    assert reply["error"]["translation_key"] == "not_loaded"

    # once Home Assistant runs, a NOT_LOADED entry stays so (a dependency failed)
    entry.mock_state(hass, ConfigEntryState.NOT_LOADED)  # type: ignore[attr-defined]
    reply = await call(client, {"type": "artframe_studio/bootstrap"})
    assert reply["result"]["configured"] is False

    # a disabled entry stays NOT_LOADED for good, even while Home Assistant starts
    hass.set_state(CoreState.not_running)
    entry.mock_state(hass, ConfigEntryState.SETUP_ERROR)  # type: ignore[attr-defined]
    MockConfigEntry(domain="artframe_studio", disabled_by=ConfigEntryDisabler.USER).add_to_hass(
        hass
    )
    reply = await call(client, {"type": "artframe_studio/bootstrap"})
    assert reply["result"]["configured"] is False


def _recipe(**over: Any) -> dict[str, Any]:
    tone: dict[str, Any] = dict.fromkeys(
        ("exposure", "contrast", "highlights", "shadows", "saturation", "warmth", "sharpness"), 0
    )
    return {
        "v": 2,
        "geometry": {
            "rot90": 0,
            "flip_h": False,
            "flip_v": False,
            "straighten": -2.4,
            "perspective": {"v": 0, "h": 0},
        },
        "tone": tone | {"helper": None},
        "focal_o": [0.5, 0.4],
        "crops": {
            "3:4": {"cx": 0.5, "cy": 0.4, "size": 0.6, "ar": "frame", "made_for": "portrait"}
        },
        "finish": {"fit": "cover", "mat": None},
    } | over


async def test_edit_round_trip_and_conflict(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, hass_admin_user
) -> None:
    """get_edit, save_edit with rev, edit_conflict, invalid recipes and clear_edit."""
    image = await rt.library.add(png((1, 2, 3)), title="a", source="test")
    client = await hass_ws_client(hass)
    reply = await call(client, {"type": "artframe_studio/library/get_edit", "image_id": image.id})
    assert reply["result"] == {"recipe": None, "rev": 0, "updated_by_name": None}
    save = {"type": "artframe_studio/library/save_edit", "image_id": image.id, "base_rev": 0}
    reply = await call(client, save | {"recipe": _recipe()})
    assert reply["result"]["rev"] == 1
    assert reply["result"]["recipe"]["geometry"]["straighten"] == -2.4
    reply = await call(client, save | {"recipe": _recipe()})
    assert reply["error"]["code"] == "edit_conflict"
    bad = _recipe(
        crops={"1:1": {"cx": 0.5, "cy": 0.5, "size": 0.5, "ar": "frame", "made_for": "portrait"}}
    )
    assert not (await call(client, save | {"base_rev": 1, "recipe": bad}))["success"]
    assert not (await call(client, save | {"base_rev": 1, "recipe": _recipe(extra=1)}))["success"]
    reply = await call(client, {"type": "artframe_studio/library/get_edit", "image_id": image.id})
    assert reply["result"]["rev"] == 1
    # a conflict can name who saved: the connection's user is stored with the recipe
    assert reply["result"]["recipe"]["updated_by"] == hass_admin_user.id
    assert reply["result"]["updated_by_name"] == hass_admin_user.name
    # Einpassen with its background and a free crop aspect validate; unknown shapes do not
    contain = _recipe(
        crops={
            "3:4": {
                "cx": 0.5,
                "cy": 0.5,
                "size": 0.9,
                "ar": "free",
                "ratio": 1.5,
                "made_for": "portrait",
            }
        },
        finish={"fit": "contain", "background": "red", "mat": None},
    )
    reply = await call(client, save | {"base_rev": 1, "recipe": contain})
    assert reply["result"]["recipe"]["finish"]["background"] == "red"
    wrong = contain | {"finish": {"fit": "contain", "background": "pink", "mat": None}}
    assert not (await call(client, save | {"base_rev": 2, "recipe": wrong}))["success"]
    # the wire image entry never carries the recipe
    page = await call(client, {"type": "artframe_studio/library/list"})
    assert "edit" not in page["result"]["images"][0]
    reply = await call(client, {"type": "artframe_studio/library/clear_edit", "image_id": image.id})
    assert reply["result"] == {"recipe": None, "rev": 0, "updated_by_name": None}


class FakeSync:
    """Just the read side of a FrameSync."""

    def __init__(self, state: str = "done") -> None:
        self.state = state
        self.retries = 0
        self.keys: dict[str, str] = {}

    def status(self) -> FrameSyncStatus:
        return FrameSyncStatus(self.state, 0, 0, 1, 0, 0, None, None)  # type: ignore[arg-type]

    async def retry(self) -> None:
        self.retries += 1

    def image_for_key(self, key: str | None) -> str | None:
        return self.keys.get(key or "")


def _origin(device_id: str) -> FrameOrigin:
    from homeassistant.util import dt as dt_util  # noqa: PLC0415

    return FrameOrigin(device_id, None, f"key-{device_id}", dt_util.utcnow())


async def test_library_list_frame_scope(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    await rt.library.add(png((1, 2, 3)), title="mine", source="upload")
    one = await rt.library.add(
        png((4, 5, 6)), title=None, source="frame_import", protected=True, origin=_origin("F1")
    )
    await rt.library.add(
        png((7, 8, 9)), title=None, source="frame_import", protected=True, origin=_origin("F2")
    )
    client = await hass_ws_client(hass)
    reply = await call(
        client, {"type": "artframe_studio/library/list", "view": "imports", "frame": "F1"}
    )
    assert reply["success"]
    assert [i["id"] for i in reply["result"]["images"]] == [one.id]
    assert reply["result"]["total"] == 1
    assert reply["result"]["images"][0]["origins"][0]["device_id"] == "F1"


async def test_library_list_frame_needs_imports_view(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    reply = await call(client, {"type": "artframe_studio/library/list", "frame": "F1"})
    assert not reply["success"]
    assert reply["error"]["code"] == "invalid_format"


async def test_bootstrap_carries_frame_sync(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    rt.syncs = {"F1": FakeSync("syncing"), "F2": FakeSync()}  # type: ignore[dict-item]
    client = await hass_ws_client(hass)
    reply = await call(client, {"type": "artframe_studio/bootstrap"})
    sync = reply["result"]["frame_sync"]
    assert sync["F1"]["state"] == "syncing"
    assert set(sync["F2"]) == {
        "state",
        "done",
        "total",
        "imported",
        "removed",
        "failed",
        "synced_at",
        "retry_at",
    }


async def test_frame_sync_retry_admin_only(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, hass_read_only_access_token: str
) -> None:
    syncs = {"F1": FakeSync("failed"), "F2": FakeSync("failed")}
    rt.syncs = syncs  # type: ignore[assignment]
    user = await hass_ws_client(hass, hass_read_only_access_token)
    reply = await call(user, {"type": "artframe_studio/frame_sync/retry"})
    assert reply["error"]["code"] == "unauthorized"
    assert syncs["F1"].retries == 0
    admin = await hass_ws_client(hass)
    reply = await call(admin, {"type": "artframe_studio/frame_sync/retry", "device_id": "F2"})
    assert reply["success"]
    assert (syncs["F1"].retries, syncs["F2"].retries) == (0, 1)
    assert set(reply["result"]["frame_sync"]) == {"F1", "F2"}


async def test_subscribe_pushes_frame_sync(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    from custom_components.artframe_studio.runtime import async_notify_changed  # noqa: PLC0415

    rt.syncs = {"F1": FakeSync("syncing")}  # type: ignore[dict-item]
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "artframe_studio/subscribe"})
    assert (await client.receive_json())["success"]
    async_notify_changed(hass, "frame_sync", {"device_id": "F1"})
    event = (await client.receive_json())["event"]
    assert event == {
        "type": "frame_sync",
        "device_id": "F1",
        "status": FakeSync("syncing").status().to_dict(),
    }
    follow = (await client.receive_json())["event"]
    assert (follow["type"], follow["entry"]["info"]["device_id"]) == ("frame", "F1")


async def test_subscribe_pushes_frame_sync_after_a_trash(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    from custom_components.artframe_studio.runtime import async_notify_library  # noqa: PLC0415

    image = await rt.library.add(png((4, 4, 4)), title="Am See", source="upload")
    rt.syncs = {"F1": FakeSync("done")}  # type: ignore[dict-item]
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "artframe_studio/subscribe"})
    assert (await client.receive_json())["success"]
    async_notify_library(hass, "trashed", [image.id])
    async with asyncio.timeout(5):  # a missing push fails fast instead of hanging the suite
        types = [(await client.receive_json())["event"]["type"] for _ in range(2)]
    assert types == ["library", "frame_sync"]


async def test_frame_entry_current_image_id(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    copy = await rt.library.add(
        png((3, 3, 3)), title="Am See", source="frame_import", protected=True
    )
    coordinator = rt.coordinators["F1"]
    coordinator.cached = png((3, 3, 3))
    coordinator.cached_key = "k1"
    sync = FakeSync()
    sync.keys["k1"] = copy.id
    rt.syncs = {"F1": sync}  # type: ignore[dict-item]
    client = await hass_ws_client(hass)
    reply = await call(client, {"type": "artframe_studio/bootstrap"})
    frames = {f["info"]["device_id"]: f for f in reply["result"]["frames"]}
    assert frames["F1"]["current_image_id"] == copy.id
    assert frames["F1"]["current_title"] == "Am See"
    assert frames["F2"]["current_image_id"] is None


async def test_own_background_update_and_delete(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    """Rename, measure and delete an own photo; its place falls back to the default wall."""
    client = await hass_ws_client(hass)
    background_id = await rt.places.add_background(png(size=(300, 200)), "Flur")
    place = await rt.places.create("Flur", background_id)
    reply = await call(
        client,
        {
            "type": "artframe_studio/background/update",
            "background_id": background_id,
            "name": "Diele",
            "measure": {"x1": 0, "y1": 0.5, "x2": 1, "y2": 0.5, "mm": 3600},
            "free_area": {"x": 0.1, "y": 0.1, "w": 0.8, "h": 0.6},
        },
    )
    assert reply["success"], reply
    entry = reply["result"]["background"]
    assert (entry["name"]["de"], entry["width_mm"]) == ("Diele", 3600)
    assert "authSig=" in entry["url"]
    assert "authSig=" in entry["original_url"]
    (after,) = await rt.places.list()
    assert after.wall_width_mm == 3600

    bad = await call(
        client,
        {"type": "artframe_studio/background/update", "background_id": "wand-regal", "name": "x"},
    )
    assert not bad["success"]
    short = await call(
        client,
        {
            "type": "artframe_studio/background/update",
            "background_id": background_id,
            "measure": {"x1": 0.5, "y1": 0.5, "x2": 0.5, "y2": 0.5, "mm": 100},
        },
    )
    assert not short["success"]

    reply = await call(
        client, {"type": "artframe_studio/background/delete", "background_id": background_id}
    )
    assert reply["success"], reply
    assert reply["result"]["moved"] == [place.id]
    assert [p["background_id"] for p in reply["result"]["places"]] == ["wand-sideboard"]
    assert all(b["shipped"] for b in rt.places.backgrounds())


# A value for each kind of field, tried in this order until the command's schema accepts it.
_SAMPLE_VALUES: tuple[Any, ...] = (
    *("missing-id", ["missing-id"], True, 1000, 0.5, {}, []),
    *("all", "frame", "2026-12"),
)


def _sample_message(handler: Any) -> dict[str, Any]:
    """Build a message the command's schema accepts, with ids that exist nowhere."""
    import voluptuous as vol_mod  # noqa: PLC0415

    schema = handler._ws_schema
    message: dict[str, Any] = {"id": 1, "type": handler._ws_command}
    fields = schema
    if hasattr(schema, "validators"):  # "exactly one of" commands: any one of them will do
        fields, message["album_id"] = schema.validators[0], 1000
    for key, validator in fields.schema.items():
        if not isinstance(key, vol_mod.Required) or str(key) in ("type", "id"):
            continue
        for value in _SAMPLE_VALUES:
            try:
                vol_mod.Schema(validator)(value)
            except vol_mod.Invalid:
                continue
            message[str(key)] = value
            break
        else:
            raise AssertionError(f"no sample value fits {handler._ws_command} {key}")
    schema(message)
    del message["id"]
    return message


def test_every_command_has_a_role() -> None:
    from custom_components.artframe_studio.websocket import ROLES, command_names  # noqa: PLC0415

    unclassified = set(command_names()) - set(ROLES)
    assert not unclassified, f"commands without a role in websocket.ROLES: {unclassified}"
    assert set(ROLES) <= set(command_names()), "ROLES lists a command that does not exist"
    assert set(ROLES.values()) <= {"admin", "user"}


async def test_every_admin_command_refuses_a_non_admin_first(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, hass_read_only_access_token: str
) -> None:
    from custom_components.artframe_studio.websocket import COMMANDS, ROLES  # noqa: PLC0415

    user = await hass_ws_client(hass, hass_read_only_access_token)
    admin = [h for h in COMMANDS if ROLES[h._ws_command] == "admin"]
    assert len(admin) > 20
    for handler in admin:
        reply = await call(user, _sample_message(handler))
        assert reply["success"] is False, handler._ws_command
        # Unauthorized before any lookup: a not_found would tell a guest which ids exist.
        assert reply["error"]["code"] == "unauthorized", handler._ws_command


_OVERSIZE: list[tuple[str, dict[str, Any]]] = [
    ("library/update", {"image_id": "x", "title": "t" * 121}),
    ("library/update", {"image_id": "x", "description": "d" * 2001}),
    ("library/update", {"image_id": "x", "tags": ["g" * 41]}),
    ("library/update", {"image_id": "x", "tags": [f"t{i}" for i in range(51)]}),
    ("library/update", {"image_id": "x", "albums": [f"a{i}" for i in range(101)]}),
    ("library/update", {"image_id": "x", "adjustments": {"gamma": 1.2}}),
    ("library/list", {"query": "q" * 201}),
    ("album/create", {"name": "a" * 61}),
    ("album/update", {"album_id": "x", "name": "a" * 61}),
    ("place/create", {"name": "p" * 61, "background_id": "x"}),
    ("place/update", {"place_id": "x", "name": "p" * 61}),
    ("background/update", {"background_id": "x", "name": "b" * 81}),
]


@pytest.mark.parametrize(
    ("command", "fields"), _OVERSIZE, ids=[f"{c}-{i}" for i, (c, _f) in enumerate(_OVERSIZE)]
)
async def test_oversize_input_is_refused(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, command: str, fields: dict[str, Any]
) -> None:
    client = await hass_ws_client(hass)
    reply = await call(client, {"type": f"artframe_studio/{command}", **fields})
    assert reply["success"] is False
    assert reply["error"]["code"] == "invalid_format"


async def test_text_at_the_limit_is_kept_whole(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    from custom_components.artframe_studio.const import LIMITS  # noqa: PLC0415

    client = await hass_ws_client(hass)
    image = await rt.library.add(png(), title=None, source="upload")
    title, description = "t" * LIMITS["title"], "d" * LIMITS["description"]
    tags = ["g" * LIMITS["tag"]] * 2
    reply = await call(
        client,
        {
            "type": "artframe_studio/library/update",
            "image_id": image.id,
            "title": title,
            "description": description,
            "tags": tags,
        },
    )
    assert reply["success"], reply
    stored = await rt.library.get(image.id)
    assert (stored.title, stored.description) == (title, description)
    boot = await call(client, {"type": "artframe_studio/bootstrap"})
    assert boot["result"]["limits"] == LIMITS


async def test_no_presigned_vendor_link_goes_over_the_wire(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    signed = "https://bucket.s3.amazonaws.com/acct/F1/{0}.jpg?X-Amz-Signature=secret-{0}"
    rt.app = FakeApp(
        [AlbumEntry(1, 7, 0, True, signed.format("t"), signed.format("m"), "T", None, True)]
    )
    client = await hass_ws_client(hass)
    replies = [
        await call(client, {"type": "artframe_studio/frame/album", "device_id": "F1"}),
        await call(client, {"type": "artframe_studio/bootstrap"}),
    ]
    assert all(r["success"] for r in replies), replies
    text = json.dumps(replies)
    assert "X-Amz-" not in text
    assert "secret-" not in text
    entry = replies[0]["result"]["entries"][0]
    assert "thumb_url" not in entry
    assert "main_url" not in entry
