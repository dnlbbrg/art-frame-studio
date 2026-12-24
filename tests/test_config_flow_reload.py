"""Reauth and reconfigure reload a running entry once, without a complaint from Home Assistant."""

from __future__ import annotations

from typing import Any
from unittest.mock import AsyncMock, patch

from homeassistant.core import HomeAssistant
import pytest

from custom_components.artframe_studio.const import (
    CONF_APP_PASSWORD,
    CONF_SECRET,
    CONF_TOKEN,
)
from tests.module_fakes import SECRET, TOKEN

from .services_support import (
    config_dir,
    devices_mock,
    entry,
    mock_deps,
    platforms,
    spy,
)

__all__ = ["config_dir", "devices_mock", "entry", "mock_deps", "platforms", "spy"]

FLOW = "custom_components.artframe_studio.config_flow"
SAME = {CONF_TOKEN: TOKEN, CONF_SECRET: SECRET}
NEW = {CONF_TOKEN: TOKEN, CONF_SECRET: "new-secret"}


@pytest.mark.parametrize(
    ("source", "data"), [("reconfigure", NEW), ("reauth", SAME), ("reauth_app", None)]
)
async def test_saving_reloads_the_running_entry_without_a_report(
    hass: HomeAssistant, entry, source: str, data: dict[str, Any] | None
) -> None:
    before = entry.runtime_data
    with (
        patch("homeassistant.config_entries.report_usage") as report,
        patch(f"{FLOW}.async_app_login", new=AsyncMock(return_value={})),
        patch(f"{FLOW}.async_save_app_tokens", new=AsyncMock()),
    ):
        if source == "reconfigure":
            result = await entry.start_reconfigure_flow(hass)
        elif source == "reauth":
            result = await entry.start_reauth_flow(hass)
        else:
            result = await entry.start_reauth_flow(hass, data={"app_login": True})
            data = {CONF_APP_PASSWORD: "pw"}
        result = await hass.config_entries.flow.async_configure(result["flow_id"], data)
        while result["type"] == "progress":
            await hass.async_block_till_done()
            result = await hass.config_entries.flow.async_configure(result["flow_id"])
        await hass.async_block_till_done()
    assert result["type"] == "abort"
    assert result["reason"].endswith("_successful")
    assert not [c for c in report.call_args_list if "update listener" in c.args[0]]
    assert entry.runtime_data is not before
