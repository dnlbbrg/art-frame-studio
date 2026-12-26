"""Websocket tests for rotation source, mode and cost."""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
import pytest

from custom_components.artframe_studio import wire
from custom_components.artframe_studio.models import Capability, Support
from custom_components.artframe_studio.models_schedule import Rotation
from tests.panel_support import FakeRuntime, setup_panel
from tests.rule_support import entity_condition, times
from tests.test_websocket import call


@pytest.fixture
async def rt(hass: HomeAssistant, tmp_path: Path) -> FakeRuntime:
    """Return the installed fake runtime."""
    return await setup_panel(hass, tmp_path)


# ----------------------------------------------------------- source, mode and cost

ROTATION = {
    "id": "r1",
    "target_type": "frame",
    "target_id": "F1",
    "album_id": "",
    "interval_minutes": 60,
    **times(),
    "order": "shuffle",
    "enabled": True,
}


async def _upsert(client: Any, **fields: Any) -> dict[str, Any]:
    return await call(
        client,
        {"type": "artframe_studio/rotation/upsert", "rotation": {**ROTATION, **fields}},
    )


async def test_upsert_legacy_payload_normalizes(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    album = await rt.library.create_album("A")
    client = await hass_ws_client(hass)
    reply = await _upsert(client, album_id=album.id)
    assert reply["success"]
    assert reply["result"]["album_ids"] == [album.id]
    assert (reply["result"]["source"], reply["result"]["mode"]) == ("albums", "rotate")
    assert reply["result"]["replaces_place"] is False
    # Several albums: the first one is mirrored into album_id, a repeat is dropped.
    other = await rt.library.create_album("B")
    reply = await _upsert(client, album_ids=[other.id, album.id, other.id])
    assert reply["result"]["album_ids"] == [other.id, album.id]
    assert reply["result"]["album_id"] == other.id


async def test_upsert_rejects_frame_source_on_a_wall(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    place = await rt.places.create("Wall", "wand-akustik")
    client = await hass_ws_client(hass)
    reply = await _upsert(
        client,
        target_type="place",
        target_id=place.id,
        source="frame",
        order="sequential",
    )
    assert not reply["success"]
    assert reply["error"]["translation_key"] == "frame_source_needs_frame"


async def test_upsert_rejects_frame_source_shuffled(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    shuffled = await _upsert(client, source="frame", order="shuffle")
    assert shuffled["error"]["translation_key"] == "frame_source_in_order"
    accepted = await _upsert(client, source="frame", order="sequential")
    assert accepted["success"]
    assert (accepted["result"]["album_id"], accepted["result"]["album_ids"]) == ("", [])


async def test_upsert_rejects_frame_source_without_next(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    frame = rt.frames["F1"]
    rt.frames["F1"] = replace(
        frame, capabilities={**frame.capabilities, Capability.NEXT_PREVIOUS: Support.UNVERIFIED}
    )
    client = await hass_ws_client(hass)
    reply = await _upsert(client, source="frame", order="sequential")
    assert reply["error"]["translation_key"] == "frame_source_unsupported"
    assert reply["error"]["translation_placeholders"] == {"frame": "Frame F1"}
    assert rt.scheduler.rotations() == []


async def test_upsert_albums_source_without_album(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    assert (await _upsert(client))["error"]["translation_key"] == "source_needs_album"
    assert (await _upsert(client, album_ids=[]))["error"]["translation_key"] == "source_needs_album"
    # The library as a source needs no album.
    assert (await _upsert(client, source="library"))["success"]


async def test_upsert_unknown_album_in_album_ids(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    album = await rt.library.create_album("A")
    client = await hass_ws_client(hass)
    reply = await _upsert(client, album_ids=[album.id, "ghost"])
    assert reply["error"]["translation_key"] == "unknown_album"
    assert rt.scheduler.rotations() == []


@pytest.mark.parametrize("enabled", [True, False])
async def test_restore_brings_a_slideshow_back_whose_only_album_is_gone(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, enabled: bool
) -> None:
    album = await rt.library.create_album("A")
    client = await hass_ws_client(hass)
    fields = {
        "name": "Evening",
        "interval_minutes": 180,
        "order": "sequential",
        "conditions": [c.to_dict() for c in entity_condition("input_boolean.guest")],
        "enabled": enabled,
    }
    stored = (await _upsert(client, album_ids=[album.id], **fields))["result"]
    await call(client, {"type": "artframe_studio/rotation/delete", "rotation_id": "r1"})
    await rt.library.delete_album(album.id)
    # A save from the editor stays refused, only the undo brings the slideshow back.
    assert (await _upsert(client, **stored))["error"]["translation_key"] == "unknown_album"
    reply = await call(
        client,
        {"type": "artframe_studio/rotation/upsert", "rotation": stored, "restore": True},
    )
    assert reply["success"]
    # Like a slideshow that was there while its album was deleted: it still names the album.
    assert reply["result"] == stored
    assert reply["result"]["album_ids"] == [album.id]
    assert (await _upsert(client, **stored))["error"]["translation_key"] == "unknown_album"


async def test_restore_brings_back_a_slideshow_that_never_had_an_album(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    # The entities of a frame create such a one, switched off.
    client = await hass_ws_client(hass)
    draft = {**ROTATION, "enabled": False}
    reply = await call(
        client, {"type": "artframe_studio/rotation/upsert", "rotation": draft, "restore": True}
    )
    assert reply["success"]
    assert (reply["result"]["album_ids"], reply["result"]["enabled"]) == ([], False)


@pytest.mark.parametrize("mode", ["rotate", "static"])
async def test_restore_clears_a_deleted_rule_album(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, mode: str
) -> None:
    album = await rt.library.create_album("A")
    client = await hass_ws_client(hass)
    rule = {"id": "r", "start_date": "2026-01-05", "weekdays": [0], "album_id": "ghost"}
    draft = {**ROTATION, "album_ids": [album.id], "mode": mode, "rules": [rule]}
    draft["outside"] = "source"
    reply = await call(
        client, {"type": "artframe_studio/rotation/upsert", "rotation": draft, "restore": True}
    )
    assert reply["success"]
    assert (reply["result"]["rules"][0]["album_id"], reply["result"]["outside"]) == ("", "hold")
    # The rule keeps an album that still exists.
    rule["album_id"] = album.id
    reply = await call(
        client, {"type": "artframe_studio/rotation/upsert", "rotation": draft, "restore": True}
    )
    assert reply["result"]["rules"][0]["album_id"] == album.id
    assert reply["result"]["outside"] == "source"


async def test_restore_still_refuses_what_is_no_album(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    draft = {**ROTATION, "album_ids": ["ghost"], "target_id": "nowhere"}
    reply = await call(
        client, {"type": "artframe_studio/rotation/upsert", "rotation": draft, "restore": True}
    )
    assert not reply["success"]
    assert rt.scheduler.rotations() == []


async def test_upsert_static_keeps_a_deleted_album(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    reply = await _upsert(client, mode="static", album_ids=["ghost"], replaces_place=True)
    assert reply["success"]
    assert reply["result"]["album_ids"] == ["ghost"]
    assert reply["result"]["replaces_place"] is True
    bad_mode = await _upsert(client, mode="dance", album_ids=["ghost"])
    assert not bad_mode["success"]
    bad_source = await _upsert(client, source="cloud")
    assert not bad_source["success"]


async def test_preview_per_interval_shape_and_fits(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    album = await rt.library.create_album("A")
    rt.scheduler.share = 1500
    client = await hass_ws_client(hass)
    draft = {**ROTATION, "album_id": album.id, "interval_minutes": 45}
    reply = await call(
        client, {"type": "artframe_studio/rotation/preview_usage", "rotation": draft}
    )
    rows = reply["result"]["per_interval"]
    # Every preset and the draft's own interval, slowest last.
    assert [r["minutes"] for r in rows] == [15, 30, 45, 60, 180, 360, 720, 1440]
    assert reply["result"]["calls_per_change"] == 11
    by_minutes = {r["minutes"]: r for r in rows}
    assert by_minutes[60]["requests_per_day"] == 24 * 11
    assert by_minutes[60]["changes_per_day"] == {"F1": 24.0}
    assert by_minutes[60]["dwell_minutes"] == {"F1": 60}
    assert by_minutes[15]["dwell_minutes"] == {"F1": 15}
    # The limit is 1000: 15 minutes (96 changes) is too much, an hour fits.
    assert by_minutes[15]["fits"] is False
    assert by_minutes[60]["fits"] is True
    assert by_minutes[60]["projected"] == 192 + 24 * 11


async def test_preview_static_has_no_cost(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    reply = await call(
        client,
        {
            "type": "artframe_studio/rotation/preview_usage",
            "rotation": {**ROTATION, "mode": "static", "album_ids": ["ghost"]},
        },
    )
    assert reply["success"]
    assert reply["result"]["per_interval"] == []
    assert reply["result"]["calls_per_change"] == 0


async def test_preview_frame_source_costs_two_calls_a_change(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    client = await hass_ws_client(hass)
    reply = await call(
        client,
        {
            "type": "artframe_studio/rotation/preview_usage",
            "rotation": {**ROTATION, "source": "frame", "order": "sequential"},
        },
    )
    assert reply["result"]["calls_per_change"] == 3
    row = next(r for r in reply["result"]["per_interval"] if r["minutes"] == 60)
    assert row["requests_per_day"] == 24 * 3


async def test_never_runs_ignores_static(hass: HomeAssistant, rt: FakeRuntime) -> None:
    rt.scheduler.never_runs = lambda rotation, device_id: True  # type: ignore[method-assign]
    static = Rotation(**{**ROTATION, "mode": "static", "album_id": "A"})  # type: ignore[arg-type]
    await rt.scheduler.upsert(static)
    assert wire.never_runs(rt) == []
    assert wire.frame_sleep(rt, "F1")["dead_rotation_ids"] == []
    await rt.scheduler.upsert(replace(static, mode="rotate"))
    assert wire.never_runs(rt) == [{"rotation_id": "r1", "device_ids": ["F1"]}]


async def test_rotation_upsert_and_preview(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, freezer: FrozenDateTimeFactory
) -> None:
    album = await rt.library.create_album("A")
    client = await hass_ws_client(hass)
    freezer.move_to("2026-12-14 12:00:00+00:00")
    rotation = {
        "id": "r1",
        "target_type": "frame",
        "target_id": "F1",
        "album_id": album.id,
        "interval_minutes": 60,
        **times(),
        "order": "shuffle",
        "enabled": True,
    }
    preview = await call(
        client, {"type": "artframe_studio/rotation/preview_usage", "rotation": rotation}
    )
    per_interval = preview["result"].pop("per_interval")
    assert preview["result"] == {
        "projected": 192 + 24 * 11,
        "base_load": 192,
        "limit": 4500,
        "share": 5000,
        "battery": {},
        "calls_per_change": 11,
        "upper_bound": False,
        "peak_day": "2026-12-14",
    }
    assert [row["minutes"] for row in per_interval] == [15, 30, 60, 180, 360, 720, 1440]
    saved = await call(client, {"type": "artframe_studio/rotation/upsert", "rotation": rotation})
    assert saved["success"]
    assert rt.scheduler.rotations()[0].interval_minutes == 60
    unknown = {**rotation, "target_id": "ghost"}
    assert not (
        await call(client, {"type": "artframe_studio/rotation/upsert", "rotation": unknown})
    )["success"]
    enabled = await call(
        client,
        {"type": "artframe_studio/rotation/enable", "rotation_id": "r1", "enabled": False},
    )
    assert enabled["result"]["enabled"] is False
    fresh = await call(
        client,
        {"type": "artframe_studio/rotation/upsert", "rotation": {**rotation, "id": None}},
    )
    assert fresh["result"]["id"] not in ("r1", None)
    assert not rt.scheduler.rotations()[0].enabled
    assert (await call(client, {"type": "artframe_studio/rotation/delete", "rotation_id": "r1"}))[
        "success"
    ]
