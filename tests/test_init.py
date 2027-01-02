"""Tests for setup, unload, removal, backup and the repair issues."""

from __future__ import annotations

from dataclasses import replace
from email.utils import format_datetime
from typing import Any
from unittest.mock import AsyncMock, patch

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.helpers import issue_registry as ir
from homeassistant.util import dt as dt_util
import pytest
from pytest_homeassistant.test_util.aiohttp import AiohttpClientMocker

from custom_components.artframe_studio import backup
from custom_components.artframe_studio.api.errors import ApiAuthError
from custom_components.artframe_studio.const import (
    CONF_APP_EMAIL,
    CONF_APP_PASSWORD,
    CONF_DAILY_SHARE,
    DOMAIN,
)
from custom_components.artframe_studio.models import Capability, Support
from custom_components.artframe_studio.repairs import (
    async_raise_budget_exhausted,
    async_raise_clock_skew,
)
from custom_components.artframe_studio.websocket import async_register_commands
from tests.conftest import load_fixture
from tests.module_fakes import (
    DEVICES_URL,
    FakeScheduler,
    Spy,
    config_dir,
    devices_mock,
    make_entry,
    mock_deps,
    platforms,
    setup_integration,
    spy,
)
from tests.test_services_yaml import SCHEMAS

__all__ = ["config_dir", "devices_mock", "mock_deps", "platforms", "spy"]

SERVICES = set(SCHEMAS)


async def test_setup_builds_runtime(
    hass: HomeAssistant, spy: Spy, config_dir, devices_mock: AiohttpClientMocker
) -> None:
    entry = await setup_integration(hass)
    assert entry.state is ConfigEntryState.LOADED
    runtime = entry.runtime_data
    assert set(runtime.frames) == {"AA0000000001", "AA0000000002", "AA0000000003", "AA0000000004"}
    assert set(runtime.queues) == set(runtime.frames)
    assert all(queue.resumed for queue in runtime.queues.values())
    gen1, gen2 = runtime.frames["AA0000000001"], runtime.frames["AA0000000003"]
    assert (gen1.generation, gen2.generation) == (1, 2)
    assert gen1.capabilities[Capability.DISPLAY_MODE] is Support.UNSUPPORTED
    assert gen2.capabilities[Capability.DISPLAY_MODE] is Support.SUPPORTED
    assert gen1.capabilities[Capability.ALBUM_LIST] is Support.UNSUPPORTED
    assert runtime.app is None
    assert spy.scheduler is not None
    # The scheduler reads how a frame hangs now: a turn in the panel reaches the next pick.
    hangs = spy.scheduler.orientation
    assert hangs("AA0000000001") == "portrait"
    runtime.frames["AA0000000001"] = replace(runtime.frames["AA0000000001"], mounting=270)
    assert hangs("AA0000000001") == "landscape"
    assert hangs("gone") is None
    assert [(p.name, p.default_name) for p in await runtime.places.list()] == [("", True)]


async def test_the_overview_follows_the_frames_of_the_account(
    hass: HomeAssistant,
    spy: Spy,
    config_dir,
    devices_mock: AiohttpClientMocker,
    aioclient_mock: AiohttpClientMocker,
) -> None:
    """Every setup hangs a new frame on the overview and takes a gone one off, without calls."""
    entry = await setup_integration(hass)
    (overview,) = await entry.runtime_data.places.list()
    assert {p.device_id for p in overview.placements} == set(entry.runtime_data.frames)
    devices = load_fixture("openapi_devices.json")
    listed = devices["body"]["deviceList"]
    gone = listed.pop()["deviceId"]
    listed.append({**listed[0], "deviceId": "AA0000000009", "deviceName": "Gen 2 New"})
    aioclient_mock.clear_requests()
    aioclient_mock.get(DEVICES_URL, json=devices)
    await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    (overview,) = await entry.runtime_data.places.list()
    ids = [p.device_id for p in overview.placements]
    assert gone not in ids and ids[-1] == "AA0000000009"
    assert set(ids) == set(entry.runtime_data.frames)
    # the device list is the only SwitchBot call of a setup: joining makes none
    assert [str(url) for _method, url, *_ in aioclient_mock.mock_calls] == [DEVICES_URL]


async def test_domain_wide_setup_runs_once(
    hass: HomeAssistant, spy: Spy, config_dir, devices_mock: AiohttpClientMocker
) -> None:
    entry = await setup_integration(hass)
    assert set(hass.services.async_services_for_domain(DOMAIN)) == SERVICES
    await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    # The panel module registers websocket commands, views and the panel in one call.
    assert spy.domain_setups == {"panel": 1}


async def test_setup_unload_reload_no_duplicate_workers(
    hass: HomeAssistant, spy: Spy, config_dir, devices_mock: AiohttpClientMocker
) -> None:
    entry = await setup_integration(hass)
    first = spy.active
    assert (first, spy.syncs_active) == (4 + 4 + 1, 4)  # coordinators, queues, scheduler; syncs
    for _ in range(2):
        await hass.config_entries.async_reload(entry.entry_id)
        await hass.async_block_till_done()
        assert entry.state is ConfigEntryState.LOADED
        assert (spy.active, spy.syncs_active) == (first, 4)
    assert await hass.config_entries.async_unload(entry.entry_id)
    assert entry.state is ConfigEntryState.NOT_LOADED
    assert (spy.active, spy.syncs_active) == (0, 0)
    # Services stay registered (domain wide) but refuse to run without a loaded entry.
    assert set(hass.services.async_services_for_domain(DOMAIN)) >= SERVICES


async def test_scheduler_gets_daily_share_and_budget_repair_clears(
    hass: HomeAssistant, spy: Spy, config_dir, devices_mock: AiohttpClientMocker
) -> None:
    async_raise_budget_exhausted(hass, 10, 10)
    entry = make_entry(**{CONF_DAILY_SHARE: 4300})
    entry.add_to_hass(hass)
    await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert spy.scheduler is not None
    assert spy.scheduler.daily_share == 4300
    assert callable(spy.scheduler.battery)
    assert ir.async_get(hass).async_get_issue(DOMAIN, "budget_exhausted") is None


async def test_rejected_token_starts_reauth(
    hass: HomeAssistant, spy: Spy, config_dir, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(DEVICES_URL, status=401)
    entry = await setup_integration(hass)
    assert entry.state is ConfigEntryState.SETUP_ERROR
    flows = hass.config_entries.flow.async_progress_by_handler(DOMAIN)
    assert [f["context"]["source"] for f in flows] == ["reauth"]


async def test_wrong_clock_retries_setup_with_repair_instead_of_reauth(
    hass: HomeAssistant, spy: Spy, config_dir, aioclient_mock: AiohttpClientMocker
) -> None:
    server_time = dt_util.utcnow() - dt_util.dt.timedelta(minutes=20)
    aioclient_mock.get(
        DEVICES_URL, status=401, headers={"Date": format_datetime(server_time, usegmt=True)}
    )
    entry = await setup_integration(hass)
    assert entry.state is ConfigEntryState.SETUP_RETRY
    assert hass.config_entries.flow.async_progress_by_handler(DOMAIN) == []
    issue = ir.async_get(hass).async_get_issue(DOMAIN, "clock_skew")
    assert issue is not None
    assert {
        k: v for k, v in issue.translation_placeholders.items() if not k.startswith("help_")
    } == {"skew_minutes": "20"}


async def test_successful_setup_clears_the_clock_repair(
    hass: HomeAssistant, spy: Spy, config_dir, devices_mock: AiohttpClientMocker
) -> None:
    async_raise_clock_skew(hass, 20)
    entry = await setup_integration(hass)
    assert entry.state is ConfigEntryState.LOADED
    assert ir.async_get(hass).async_get_issue(DOMAIN, "clock_skew") is None


async def test_unreachable_cloud_retries_setup(
    hass: HomeAssistant, spy: Spy, config_dir, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(DEVICES_URL, status=503)
    entry = await setup_integration(hass)
    assert entry.state is ConfigEntryState.SETUP_RETRY


async def test_app_login_failure_keeps_openapi_working(
    hass: HomeAssistant, spy: Spy, config_dir, devices_mock: AiohttpClientMocker
) -> None:
    with patch(
        "custom_components.artframe_studio.api.app.AppClient.login",
        new=AsyncMock(side_effect=ApiAuthError("bad")),
    ):
        entry = await setup_integration(hass, **{CONF_APP_EMAIL: "a@b.c", CONF_APP_PASSWORD: "pw"})
    assert entry.state is ConfigEntryState.LOADED
    assert entry.runtime_data.app is None
    assert len(entry.runtime_data.queues) == 4
    issue = ir.async_get(hass).async_get_issue(DOMAIN, f"app_auth_failed_{entry.entry_id}")
    assert issue is not None and issue.is_fixable


async def test_runtime_carries_the_configured_daily_share(
    hass: HomeAssistant, spy: Spy, config_dir, devices_mock: AiohttpClientMocker
) -> None:
    entry = await setup_integration(hass, **{CONF_DAILY_SHARE: 4300})
    assert entry.runtime_data.daily_share == 4300


async def test_app_login_success_enables_album_list(
    hass: HomeAssistant, spy: Spy, config_dir, devices_mock: AiohttpClientMocker
) -> None:
    with patch("custom_components.artframe_studio.api.app.AppClient.login", new=AsyncMock()):
        entry = await setup_integration(hass, **{CONF_APP_EMAIL: "a@b.c", CONF_APP_PASSWORD: "pw"})
    runtime = entry.runtime_data
    assert runtime.app is not None
    assert runtime.frames["AA0000000001"].capabilities[Capability.ALBUM_LIST] is Support.SUPPORTED
    assert ir.async_get(hass).async_get_issue(DOMAIN, f"app_auth_failed_{entry.entry_id}") is None


async def test_frame_settings_survive_reload(
    hass: HomeAssistant, spy: Spy, config_dir, devices_mock: AiohttpClientMocker
) -> None:
    entry = await setup_integration(hass)
    updated = await entry.runtime_data.async_update_frame("AA0000000003", mounting=90, name="Sofa")
    assert (updated.mounting, updated.name) == (90, "Sofa")
    await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    frame = entry.runtime_data.frames["AA0000000003"]
    assert (frame.mounting, frame.name) == (90, "Sofa")


async def test_setup_hands_the_shown_since_store_to_every_coordinator(
    hass: HomeAssistant,
    spy: Spy,
    config_dir,
    devices_mock: AiohttpClientMocker,
    hass_storage: dict[str, Any],
) -> None:
    since = "2026-12-01T10:00:00+00:00"
    hass_storage[f"{DOMAIN}.shown_since"] = {
        "version": 1,
        "key": f"{DOMAIN}.shown_since",
        "data": {
            "AA0000000003": {"object_key": "obj1.jpg", "shown_since": since},
            "REMOVED00001": {"object_key": "gone.jpg", "shown_since": since},
        },
    }
    entry = await setup_integration(hass)
    coordinators = entry.runtime_data.coordinators
    stores = {id(c.shown) for c in coordinators.values()}
    assert len(stores) == 1
    shown = coordinators["AA0000000003"].shown
    assert shown.shown_since("AA0000000003", "obj1.jpg") == dt_util.parse_datetime(since)
    assert shown.shown_since("REMOVED00001", "gone.jpg") is None


@pytest.mark.parametrize("device_id", ["AA0000000001", "AA0000000003"], ids=["gen1", "gen2"])
@pytest.mark.parametrize(
    ("mounting", "portrait", "landscape"),
    [(0, 0, 270), (90, 180, 90), (180, 180, 90), (270, 0, 270)],
)
async def test_orientation_keeps_an_upside_down_hang_and_persists(
    hass: HomeAssistant,
    spy: Spy,
    config_dir,
    devices_mock: AiohttpClientMocker,
    device_id: str,
    mounting: int,
    portrait: int,
    landscape: int,
) -> None:
    entry = await setup_integration(hass)
    runtime = entry.runtime_data
    await runtime.async_update_frame(device_id, mounting=mounting)
    assert (
        await runtime.async_update_frame(device_id, orientation="portrait")
    ).mounting == portrait
    await runtime.async_update_frame(device_id, mounting=mounting)
    updated = await runtime.async_update_frame(device_id, orientation="landscape")
    assert updated.mounting == landscape
    # The flip button stores mounting plus 180 through the same path.
    flipped = await runtime.async_update_frame(device_id, mounting=(landscape + 180) % 360)
    assert flipped.orientation == "landscape"
    await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.runtime_data.frames[device_id].mounting == (landscape + 180) % 360


async def test_removal_keeps_library_and_raises_repair(
    hass: HomeAssistant, spy: Spy, config_dir, devices_mock: AiohttpClientMocker
) -> None:
    entry = await setup_integration(hass)
    for image_id in ("abc123", "abd456"):
        sidecar = config_dir / "artframe_studio" / "library" / image_id[:2] / image_id / "meta.json"
        sidecar.parent.mkdir(parents=True)
        sidecar.write_text("{}", encoding="utf-8")
    await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    issue = ir.async_get(hass).async_get_issue(DOMAIN, "library_retained_after_removal")
    assert issue is not None
    assert issue.translation_placeholders["count"] == "2"
    assert str(config_dir / "artframe_studio") in issue.translation_placeholders["path"]


async def test_backup_hooks_flush_stores(
    hass: HomeAssistant, spy: Spy, config_dir, devices_mock: AiohttpClientMocker
) -> None:
    entry = await setup_integration(hass)
    runtime = entry.runtime_data
    with patch.object(runtime.limiter, "async_save", new=AsyncMock()) as save:
        await backup.async_pre_backup(hass)
        await backup.async_post_backup(hass)
    save.assert_awaited_once()


async def test_backup_writes_shown_since_without_waiting_for_the_save_delay(
    hass: HomeAssistant,
    spy: Spy,
    config_dir,
    devices_mock: AiohttpClientMocker,
    hass_storage: dict[str, Any],
) -> None:
    entry = await setup_integration(hass)
    runtime = entry.runtime_data
    key = f"{DOMAIN}.shown_since"
    since = dt_util.utcnow()
    runtime.shown.remember("AA0000000001", "img/new.jpg", since)
    stored = hass_storage.get(key, {}).get("data", {})
    assert stored.get("AA0000000001", {}).get("object_key") != "img/new.jpg"
    await backup.async_pre_backup(hass)
    assert hass_storage[key]["data"]["AA0000000001"] == {
        "object_key": "img/new.jpg",
        "shown_since": since.isoformat(),
    }


async def test_backup_without_entries_is_a_noop(hass: HomeAssistant) -> None:
    await backup.async_pre_backup(hass)
    await backup.async_post_backup(hass)


async def test_panel_share_applies_without_a_reload(
    hass: HomeAssistant,
    spy: Spy,
    config_dir,
    devices_mock: AiohttpClientMocker,
    hass_ws_client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The panel's share reaches the limiter and the scheduler of the running entry."""
    monkeypatch.setattr(
        FakeScheduler,
        "set_share",
        lambda self, share: setattr(self, "daily_share", share),
        raising=False,
    )
    entry = await setup_integration(hass)
    async_register_commands(hass)  # the panel is a fake here
    runtime = entry.runtime_data
    started = spy.started
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "artframe_studio/usage/set_share", "share": 2000})
    reply = await client.receive_json()
    await hass.async_block_till_done()
    assert reply["success"], reply
    assert reply["result"]["share"] == 2000
    assert entry.options[CONF_DAILY_SHARE] == 2000
    assert entry.state is ConfigEntryState.LOADED
    assert entry.runtime_data is runtime
    assert spy.started == started
    assert runtime.limiter.usage_snapshot()["share"] == 2000
    assert spy.scheduler is not None and spy.scheduler.daily_share == 2000


async def test_panel_share_off_the_hundreds_is_refused(
    hass: HomeAssistant,
    spy: Spy,
    config_dir,
    devices_mock: AiohttpClientMocker,
    hass_ws_client,
) -> None:
    """The panel takes whole hundreds only, as the options flow does; the rest changes nothing."""
    entry = await setup_integration(hass)
    async_register_commands(hass)
    before = entry.options.get(CONF_DAILY_SHARE)
    client = await hass_ws_client(hass)
    for share in (2050, 999, 9600):
        await client.send_json_auto_id({"type": "artframe_studio/usage/set_share", "share": share})
        reply = await client.receive_json()
        assert not reply["success"], reply
        assert reply["error"]["code"] == "invalid_format"
    assert entry.options.get(CONF_DAILY_SHARE) == before


@pytest.mark.parametrize("cause", ["budget", "network"])
async def test_start_without_cloud_uses_the_saved_frame_list(
    hass: HomeAssistant,
    hass_storage: dict[str, Any],
    spy: Spy,
    config_dir,
    aioclient_mock: AiohttpClientMocker,
    hass_ws_client,
    cause: str,
) -> None:
    devices = load_fixture("openapi_devices.json")["body"]["deviceList"]
    frames = [d for d in devices if "Art Frame" in d["deviceType"]]
    hass_storage[f"{DOMAIN}.frame_settings"] = {
        "version": 1,
        "key": f"{DOMAIN}.frame_settings",
        "data": {
            d["deviceId"]: {"cloud": {"name": d["deviceName"], "type": d["deviceType"]}}
            for d in frames
        },
    }
    if cause == "budget":
        # 4 500 of a 5 000 share used: status reads stop at share minus reserve.
        hass_storage[f"{DOMAIN}.limiter"] = {
            "version": 1,
            "key": f"{DOMAIN}.limiter",
            "data": {
                "day": dt_util.now().date().isoformat(),
                "used": 4500,
                "share": 5000,
                "by_kind": {"status": 4500, "command": 0, "confirm": 0},
            },
        }
    else:
        aioclient_mock.get(DEVICES_URL, exc=TimeoutError())
    entry = await setup_integration(hass, **{CONF_DAILY_SHARE: 5000})
    assert entry.state is ConfigEntryState.LOADED
    assert set(entry.runtime_data.frames) == {d["deviceId"] for d in frames}
    issue = ir.async_get(hass).async_get_issue(DOMAIN, "budget_exhausted")
    assert (issue is not None) is (cause == "budget")
    async_register_commands(hass)  # the panel is a fake here
    client = await hass_ws_client(hass)
    await client.send_json_auto_id({"type": "artframe_studio/library/list"})
    reply = await client.receive_json()
    assert reply["success"], reply
    await client.send_json_auto_id(
        {"type": "artframe_studio/battery_runtime", "device_id": frames[0]["deviceId"]}
    )
    reply = await client.receive_json()
    assert reply["success"], reply


async def test_frame_list_is_saved_after_a_good_start(
    hass: HomeAssistant,
    hass_storage: dict[str, Any],
    spy: Spy,
    config_dir,
    devices_mock: AiohttpClientMocker,
) -> None:
    entry = await setup_integration(hass)
    await hass.async_block_till_done()
    saved = hass_storage[f"{DOMAIN}.frame_settings"]["data"]
    assert set(saved) == set(entry.runtime_data.frames)
    assert all(set(item["cloud"]) == {"name", "type"} for item in saved.values())
