"""Tests for the repair issues and the app login fix flow."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import timedelta
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, patch

from homeassistant.core import HomeAssistant
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.storage import Store
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
import pytest
from pytest_homeassistant.components.repairs import (
    process_repair_fix_flow,
    start_repair_fix_flow,
)
from pytest_homeassistant.test_util.aiohttp import AiohttpClientMocker

from custom_components.artframe_studio import repairs
from custom_components.artframe_studio.api.errors import ApiAuthError, ApiUnavailableError
from custom_components.artframe_studio.const import CONF_APP_EMAIL, CONF_APP_PASSWORD, DOMAIN
from custom_components.artframe_studio.scheduler import RotationScheduler
from custom_components.artframe_studio.texts import async_load_texts
from tests.module_fakes import Spy, config_dir, devices_mock, make_entry, mock_deps, spy

__all__ = ["config_dir", "devices_mock", "mock_deps", "spy"]

LOGIN = "custom_components.artframe_studio.api.app.AppClient.login"


@pytest.fixture(autouse=True)
def platforms() -> Iterator[None]:
    with (
        patch(
            "homeassistant.config_entries.ConfigEntries.async_forward_entry_setups",
            new=AsyncMock(),
        ),
        patch(
            "homeassistant.config_entries.ConfigEntries.async_unload_platforms",
            new=AsyncMock(return_value=True),
        ),
    ):
        yield


def test_issue_helpers_create_and_clear(hass: HomeAssistant) -> None:
    registry = ir.async_get(hass)
    repairs.async_raise_frame_full(hass, "AA01", "Hallway")
    issue = registry.async_get_issue(DOMAIN, "frame_full_AA01")
    assert issue is not None and {
        k: v for k, v in issue.translation_placeholders.items() if not k.startswith("help_")
    } == {"frame": "Hallway"}
    assert not issue.is_fixable
    repairs.async_clear_frame_full(hass, "AA01")
    assert registry.async_get_issue(DOMAIN, "frame_full_AA01") is None

    repairs.async_raise_budget_exhausted(hass, 4600, 5000)
    issue = registry.async_get_issue(DOMAIN, "budget_exhausted")
    assert issue is not None and {
        k: v for k, v in issue.translation_placeholders.items() if not k.startswith("help_")
    } == {"used": "4600", "share": "5000"}
    repairs.async_clear_budget_exhausted(hass)
    assert registry.async_get_issue(DOMAIN, "budget_exhausted") is None


def test_every_repair_links_its_manual_section(hass: HomeAssistant) -> None:
    """Each raised repair carries a learn-more link to MANUAL.md#repair-<translation key>."""
    entry = make_entry()
    repairs.async_raise_frame_full(hass, "dev1", "Frame")
    repairs.async_raise_never_runs(hass, "r1", "Rotation", "Frame")
    repairs.async_raise_quiet_hours_widened(hass, "p", "r")
    repairs.async_raise_deprecated_quiet_hours(hass)
    repairs.async_raise_app_auth_failed(hass, entry)
    repairs.async_raise_budget_exhausted(hass, 1, 2)
    repairs.async_raise_storage_low(hass)
    repairs.async_raise_library_large_for_backup(hass, 3)
    repairs.async_raise_clock_skew(hass, 4)
    repairs.async_raise_library_retained(hass, "/media", 5)
    repairs.async_raise_condition_missing(hass, "r1", 0, "Rotation", "input_boolean.guest")
    issues = [i for i in ir.async_get(hass).issues.values() if i.domain == DOMAIN]
    assert len(issues) == 11
    for issue in issues:
        assert issue.learn_more_url == (
            "https://github.com/dnlbbrg/art-frame-studio/blob/main/MANUAL.md"
            f"#repair-{issue.translation_key}"
        ), issue.issue_id


async def _broken_app_entry(hass: HomeAssistant):
    entry = make_entry(**{CONF_APP_EMAIL: "me@example.com", CONF_APP_PASSWORD: "old"})
    entry.add_to_hass(hass)
    with patch(LOGIN, new=AsyncMock(side_effect=ApiAuthError("bad"))):
        await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def test_fix_flow_renews_app_login(
    hass: HomeAssistant, hass_client, spy: Spy, config_dir, devices_mock: AiohttpClientMocker
) -> None:
    entry = await _broken_app_entry(hass)
    assert await async_setup_component(hass, "repairs", {})
    client = await hass_client()
    issue_id = repairs.app_auth_issue_id(entry.entry_id)

    flow = await start_repair_fix_flow(client, DOMAIN, issue_id)
    assert flow["step_id"] == "login"
    # Only the password is missing: the form fills in the account's email.
    fields = {f["name"]: f for f in flow["data_schema"]}
    assert fields[CONF_APP_EMAIL]["description"] == {"suggested_value": "me@example.com"}
    # The browser hides what is typed only when the selector says so, as in the config flow.
    assert fields[CONF_APP_PASSWORD]["selector"]["text"]["type"] == "password"
    assert fields[CONF_APP_EMAIL]["selector"]["text"]["type"] == "email"
    with patch(LOGIN, new=AsyncMock(side_effect=ApiAuthError("still bad"))):
        flow = await process_repair_fix_flow(
            client, flow["flow_id"], {CONF_APP_EMAIL: "me@example.com", CONF_APP_PASSWORD: "x"}
        )
    assert flow["errors"] == {"base": "app_invalid_auth"}
    with patch(LOGIN, new=AsyncMock(side_effect=ApiUnavailableError("down"))):
        flow = await process_repair_fix_flow(
            client, flow["flow_id"], {CONF_APP_EMAIL: "me@example.com", CONF_APP_PASSWORD: "x"}
        )
    assert flow["errors"] == {"base": "app_cannot_connect"}
    assert CONF_APP_PASSWORD not in entry.options

    with patch(LOGIN, new=AsyncMock()):
        flow = await process_repair_fix_flow(
            client, flow["flow_id"], {CONF_APP_EMAIL: "me@example.com", CONF_APP_PASSWORD: "new"}
        )
        await hass.async_block_till_done()
    assert flow["type"] == "create_entry"
    assert CONF_APP_PASSWORD not in entry.options
    assert entry.options[CONF_APP_EMAIL] == "me@example.com"
    assert ir.async_get(hass).async_get_issue(DOMAIN, issue_id) is None


async def test_removal_takes_the_repairs_of_the_entry_with_it(
    hass: HomeAssistant, spy: Spy, config_dir, devices_mock: AiohttpClientMocker
) -> None:
    entry = await _broken_app_entry(hass)
    repairs.async_raise_budget_exhausted(hass, 1, 2)
    repairs.async_raise_frame_full(hass, "AA01", "Hallway")
    registry = ir.async_get(hass)
    assert registry.async_get_issue(DOMAIN, repairs.app_auth_issue_id(entry.entry_id))
    await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    # Only the note that the library stays outlives the entry.
    assert {i.issue_id for i in registry.issues.values() if i.domain == DOMAIN} == {
        "library_retained_after_removal"
    }


async def test_fix_flow_of_a_removed_entry_saves_no_tokens(
    hass: HomeAssistant,
    hass_client,
    hass_storage: dict[str, Any],
    spy: Spy,
    config_dir,
    devices_mock: AiohttpClientMocker,
) -> None:
    entry = await _broken_app_entry(hass)
    assert await async_setup_component(hass, "repairs", {})
    client = await hass_client()
    flow = await start_repair_fix_flow(client, DOMAIN, repairs.app_auth_issue_id(entry.entry_id))
    await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    with patch(LOGIN, new=AsyncMock()):
        flow = await process_repair_fix_flow(
            client, flow["flow_id"], {CONF_APP_EMAIL: "me@example.com", CONF_APP_PASSWORD: "new"}
        )
    assert (flow["type"], flow["reason"]) == ("abort", "entry_removed")
    assert f"{DOMAIN}.app_tokens" not in hass_storage


async def test_fix_flow_removed_during_the_login_saves_no_tokens(
    hass: HomeAssistant,
    hass_client,
    hass_storage: dict[str, Any],
    spy: Spy,
    config_dir,
    devices_mock: AiohttpClientMocker,
) -> None:
    entry = await _broken_app_entry(hass)
    assert await async_setup_component(hass, "repairs", {})
    client = await hass_client()
    flow = await start_repair_fix_flow(client, DOMAIN, repairs.app_auth_issue_id(entry.entry_id))

    async def login_while_removed(*_: Any) -> dict[str, Any]:
        await hass.config_entries.async_remove(entry.entry_id)
        return {"token": "t"}

    with patch(LOGIN, new=login_while_removed):
        flow = await process_repair_fix_flow(
            client, flow["flow_id"], {CONF_APP_EMAIL: "me@example.com", CONF_APP_PASSWORD: "new"}
        )
    assert (flow["type"], flow["reason"]) == ("abort", "entry_removed")
    assert f"{DOMAIN}.app_tokens" not in hass_storage


# ------------------------------------------------------------------------- never runs


def _runtime_for(rotations: list[Any], dead: set[str]) -> Any:
    listeners: list[Any] = []
    scheduler = SimpleNamespace(
        rotations=lambda: rotations,
        targets_of=lambda r: [r.target_id],
        never_runs=lambda r, d: r.id in dead,
        async_add_listener=lambda fn: listeners.append(fn) or (lambda: None),
        sleep=SimpleNamespace(
            async_add_listener=lambda fn: listeners.append(fn) or (lambda: None), migrated=[]
        ),
    )
    frames = {"F1": SimpleNamespace(name="Rahmen 1")}
    library = SimpleNamespace(album_names=lambda: {})
    return SimpleNamespace(scheduler=scheduler, frames=frames, library=library), listeners


async def test_rotation_never_runs_issue_raised_and_cleared(hass: HomeAssistant) -> None:
    from custom_components.artframe_studio.models_schedule import Rotation  # noqa: PLC0415
    from custom_components.artframe_studio.sleep_repairs import _start_sleep  # noqa: PLC0415

    rotation = Rotation("r1", "frame", "F1", "A", 60, "shuffle", True)
    dead: set[str] = {"r1"}
    runtime, listeners = _runtime_for([rotation], dead)
    entry = SimpleNamespace(async_on_unload=lambda unsub: None)
    await _start_sleep(hass, entry, runtime)  # type: ignore[arg-type]
    registry = ir.async_get(hass)
    assert registry.async_get_issue(DOMAIN, repairs.never_runs_issue_id("r1")) is not None
    dead.clear()
    for listener in listeners:
        listener()
    assert registry.async_get_issue(DOMAIN, repairs.never_runs_issue_id("r1")) is None


@pytest.mark.parametrize(
    ("language", "library", "frame", "no_album"),
    [
        ("de", "Ganze Bibliothek", "Bilder auf dem Rahmen", "Kein Album"),
        ("en", "Whole library", "Pictures on the frame", "No album"),
        ("fr", "Whole library", "Pictures on the frame", "No album"),
    ],
)
async def test_never_runs_text_follows_the_album_names_and_never_shows_an_id(
    hass: HomeAssistant, language: str, library: str, frame: str, no_album: str
) -> None:
    """The title names an album made after the start, follows a rename and never prints an id.

    Seen failing: with the names read once at start the title shows the slideshow id for the
    new album, keeps the old name after the rename, and shows the id for a library source.
    """
    from custom_components.artframe_studio.models_schedule import Rotation  # noqa: PLC0415
    from custom_components.artframe_studio.sleep_repairs import _start_sleep  # noqa: PLC0415

    by_album = Rotation("r1", "frame", "F1", "new", 60, "shuffle", True)
    by_library = Rotation("r2", "frame", "F1", "", 60, "shuffle", True, source="library")
    by_gone_album = Rotation("r3", "frame", "F1", "gone", 60, "shuffle", True)
    by_frame = Rotation("r4", "frame", "F1", "", 60, "in_order", True, source="frame")
    rotations = [by_album, by_library, by_gone_album, by_frame]
    hass.config.language = language
    await async_load_texts(hass)
    runtime, listeners = _runtime_for(rotations, {"r1", "r2", "r3", "r4"})
    names: dict[str, str] = {}
    runtime.library.album_names = lambda: dict(names)
    await _start_sleep(hass, SimpleNamespace(async_on_unload=lambda unsub: None), runtime)  # type: ignore[arg-type]
    registry = ir.async_get(hass)

    def title(rotation_id: str) -> str:
        issue = registry.async_get_issue(DOMAIN, repairs.never_runs_issue_id(rotation_id))
        assert issue is not None
        return (issue.translation_placeholders or {})["rotation"]

    assert [title(r.id) for r in rotations] == [no_album, library, no_album, frame]
    names.update(new="Kim")
    for listener in listeners:
        listener()
    assert title("r1") == "Kim"
    names["new"] = "Kim und Max"
    for listener in listeners:
        listener()
    assert title("r1") == "Kim und Max"


async def test_away_hold_does_not_raise_never_runs(hass: HomeAssistant) -> None:
    from custom_components.artframe_studio.models_schedule import Rotation  # noqa: PLC0415
    from tests.sleep_support import make_sleep  # noqa: PLC0415
    from tests.test_scheduler import FakePlaces  # noqa: PLC0415

    store = Store(hass, 1, "artframe_studio.repairs_never_runs")
    sleep = make_sleep(hass, store, FakePlaces(), ("F1",))
    scheduler = RotationScheduler(
        hass,
        store,
        {"F1": SimpleNamespace(history=list, current=lambda: None)},  # type: ignore[dict-item]
        SimpleNamespace(),  # type: ignore[arg-type]
        SimpleNamespace(),
        FakePlaces(),  # type: ignore[arg-type]
        sleep=sleep,
    )
    rotation = Rotation("r1", "frame", "F1", "A", 60, "shuffle", True)
    scheduler._rotations = {"r1": rotation}
    await sleep.add_hold(("home", None), dt_util.utcnow() + timedelta(days=5), "away")
    assert sleep.asleep("F1", dt_util.now())
    # An away hold ends, so it never makes a rotation "never run".
    assert not scheduler.never_runs(rotation, "F1")
