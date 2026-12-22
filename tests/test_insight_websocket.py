"""The websocket side of the fitting slideshow's facts."""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock

from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
import pytest

from custom_components.artframe_studio.diagnostics import async_get_config_entry_diagnostics
from custom_components.artframe_studio.insights_model import Reading
from tests.insight_support import ENTITY, add_ai_entity
from tests.panel_support import FakeRuntime, png, setup_panel

DAY = {"id": "d1", "name": " Anniversary ", "month": 6, "day": 14, "year": 2014}


@pytest.fixture
async def rt(hass: HomeAssistant, tmp_path: Path) -> FakeRuntime:
    return await setup_panel(hass, tmp_path)


async def call(client: Any, command: str, **fields: Any) -> dict[str, Any]:
    await client.send_json_auto_id({"type": f"artframe_studio/{command}", **fields})
    return await client.receive_json()  # type: ignore[no-any-return]


async def with_pictures(rt: FakeRuntime) -> None:
    """Give the scheduler one fitting slideshow with a read and an unread picture."""
    images = [
        await rt.library.add(png((shade, 0, 0)), title=None, source="upload") for shade in (1, 2)
    ]
    await rt.insights.add_reading(images[0].sha256, Reading(*(frozenset(),) * 3))
    rt.scheduler.fitting_images = AsyncMock(return_value=images)  # type: ignore[method-assign]


async def test_an_admin_chooses_the_entity(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    add_ai_entity(hass)
    await with_pictures(rt)
    client = await hass_ws_client(hass)
    before = (await call(client, "insights/get"))["result"]
    assert (before["entity_id"], before["state"], before["total"]) == (None, "off", 2)
    assert before["candidates"] == [{"entity_id": ENTITY, "name": "Example AI"}]

    after = (await call(client, "insights/configure", entity_id=ENTITY))["result"]

    assert after == {
        **before,
        "entity_id": ENTITY,
        "entity_name": "Example AI",
        "state": "reading",
        "read": 1,
    }
    off = (await call(client, "insights/configure", entity_id=None))["result"]
    assert off == before


@pytest.mark.parametrize("entity_id", ["ai_task.unknown", "ai_task.text_only", "light.hall"])
async def test_an_entity_that_takes_no_pictures_is_refused(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, entity_id: str
) -> None:
    add_ai_entity(hass, "ai_task.text_only", 1)
    add_ai_entity(hass, "light.hall", 3)
    client = await hass_ws_client(hass)
    reply = await call(client, "insights/configure", entity_id=entity_id)
    assert reply["error"]["translation_key"] == "ai_entity_unsupported"
    assert rt.insights.entity_id is None


async def test_a_user_reads_the_state_without_the_entity_choice(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client, hass_read_only_access_token: str
) -> None:
    add_ai_entity(hass)
    await rt.insights.configure(ENTITY)
    user = await hass_ws_client(hass, hass_read_only_access_token)
    result = (await call(user, "insights/get"))["result"]
    assert (result["entity_id"], result["candidates"]) == (None, [])
    assert result["entity_name"] == "Example AI"
    boot = (await call(user, "bootstrap"))["result"]
    assert boot["insights"] == result


async def test_own_days_are_saved_and_checked(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    album = await rt.library.create_album("Wedding")
    client = await hass_ws_client(hass)
    day = {**DAY, "album_id": album.id}

    reply = await call(client, "insights/set_days", days=[day, {**day, "id": "d2", "year": None}])

    assert [d["name"] for d in reply["result"]["days"]] == ["Anniversary", "Anniversary"]
    assert [d.year for d in rt.insights.days] == [2014, None]
    leap = {**day, "month": 2, "day": 29, "year": None}
    assert (await call(client, "insights/set_days", days=[leap]))["success"]

    refused = [
        ([{**day, "month": 2, "day": 30}], "own_day_invalid"),
        ([{**day, "name": "  "}], "own_day_invalid"),
        ([{**day, "name": "x" * 61}], "own_day_invalid"),
        ([day, day], "own_day_invalid"),
        ([{**day, "album_id": "gone"}], "unknown_album"),
        ([{**day, "id": f"d{n}"} for n in range(31)], "own_days_too_many"),
    ]
    for days, key in refused:
        reply = await call(client, "insights/set_days", days=days)
        assert reply["error"]["translation_key"] == key, days
    assert [d.day for d in rt.insights.days] == [29]


async def test_a_day_of_a_deleted_album_stays_saveable(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    album = await rt.library.create_album("Wedding")
    other = await rt.library.create_album("Trip")
    client = await hass_ws_client(hass)
    old = {**DAY, "album_id": album.id}
    await call(client, "insights/set_days", days=[old])
    await rt.library.delete_album(album.id, with_images=False)

    new = {**DAY, "id": "d2", "album_id": other.id}
    assert (await call(client, "insights/set_days", days=[old, new]))["success"]


async def test_a_change_is_pushed_to_subscribers(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    from custom_components.artframe_studio.runtime import async_notify_changed  # noqa: PLC0415

    add_ai_entity(hass)
    client = await hass_ws_client(hass)
    assert (await call(client, "subscribe"))["success"]
    await rt.insights.configure(ENTITY)
    async_notify_changed(hass, "insights")
    event = (await client.receive_json())["event"]
    assert event["type"] == "insights"
    assert (event["insights"]["entity_id"], event["insights"]["state"]) == (ENTITY, "done")


async def test_diagnostics_hold_counts_only(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    add_ai_entity(hass)
    album = await rt.library.create_album("Secret album")
    client = await hass_ws_client(hass)
    await call(client, "insights/set_days", days=[{**DAY, "album_id": album.id}])
    await rt.insights.configure(ENTITY)
    entry = hass.config_entries.async_loaded_entries("artframe_studio")[0]
    report = await async_get_config_entry_diagnostics(hass, entry)
    assert report["insights"] == {
        "configured": True,
        "readings": 0,
        "left_alone": 0,
        "own_days": 1,
        "sent_today": 0,
    }
    assert "Anniversary" not in str(report) and ENTITY not in str(report)


async def test_a_trashed_picture_is_not_part_of_the_slideshows(
    hass: HomeAssistant, rt: FakeRuntime, hass_ws_client
) -> None:
    await with_pictures(rt)
    images = await rt.scheduler.fitting_images()
    trashed = [images[0], replace(images[1], trashed_at=dt_util.utcnow())]
    rt.scheduler.fitting_images = AsyncMock(return_value=trashed)  # type: ignore[method-assign]
    client = await hass_ws_client(hass)
    assert (await call(client, "insights/get"))["result"]["total"] == 1
