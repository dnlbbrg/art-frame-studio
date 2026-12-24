"""Refusals a person can reach (a stale list, a raw websocket plan) name a translation key."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import device_registry as dr
import pytest
from pytest_homeassistant.common import MockConfigEntry

from custom_components.artframe_studio.const import DOMAIN
from custom_components.artframe_studio.house import async_write_device
from custom_components.artframe_studio.http_album import async_album_entries
from custom_components.artframe_studio.models_schedule import SleepPlan

from .test_scheduler import _make, _unload_schedulers  # noqa: F401

COMPONENT = Path(__file__).parents[1] / "custom_components" / "artframe_studio"
WINDOW = {"days": [0], "start": "22:00", "end": "06:00"}


def _plan(target_type: Any, target_id: str | None, window: dict[str, Any]) -> SleepPlan:
    return SleepPlan("p", None, None, target_type, target_id, [window])


@pytest.mark.parametrize(
    "plan",
    [
        _plan("home", "F1", WINDOW),
        _plan("frame", None, WINDOW),
        _plan("home", None, {"days": [0]}),
        _plan("home", None, {**WINDOW, "days": []}),
        _plan("home", None, {**WINDOW, "end": ""}),
        _plan("home", None, {**WINDOW, "start": "25:00"}),
    ],
)
async def test_a_refused_sleep_plan_has_a_key(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, plan: SleepPlan
) -> None:
    scheduler, _ = await _make(hass, freezer)
    with pytest.raises(ServiceValidationError) as err:
        await scheduler.sleep.upsert_plan(plan)
    assert err.value.translation_key == "invalid_sleep_plan"
    # The sentence a person reads takes no placeholder: the values are internal field names.
    for name in ("strings.json", "translations/en.json", "translations/de.json"):
        texts = json.loads((COMPONENT / name).read_text(encoding="utf-8"))["exceptions"]
        assert "{" not in texts["invalid_sleep_plan"]["message"]


async def test_a_deleted_plan_or_slideshow_has_a_key(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _ = await _make(hass, freezer)
    with pytest.raises(ServiceValidationError) as plan:
        await scheduler.sleep.set_plan_enabled("gone", True)
    with pytest.raises(ServiceValidationError) as rotation:
        await scheduler.set_enabled("gone", True)
    assert plan.value.translation_key == "sleep_plan_not_found"
    assert rotation.value.translation_key == "rotation_not_found"


async def test_a_deleted_room_has_a_key(hass: HomeAssistant) -> None:
    entry = MockConfigEntry(domain=DOMAIN)
    entry.add_to_hass(hass)
    dr.async_get(hass).async_get_or_create(
        config_entry_id=entry.entry_id, identifiers={(DOMAIN, "F1")}
    )
    with pytest.raises(ServiceValidationError) as err:
        async_write_device(hass, entry.entry_id, "F1", area_id="gone", set_area=True)
    assert err.value.translation_key == "unknown_area"


async def test_an_album_without_the_app_account_has_a_key(hass: HomeAssistant) -> None:
    runtime: Any = type("Runtime", (), {"app": None})()
    with pytest.raises(ServiceValidationError) as err:
        await async_album_entries(hass, runtime, "F1")
    assert err.value.translation_key == "album_needs_app"
