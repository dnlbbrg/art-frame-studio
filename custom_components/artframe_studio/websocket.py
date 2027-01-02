"""Websocket API of the panel.

Commands and payloads follow ``frontend/src/api/contract.ts`` (``CommandMap``); the test
``test_contract`` checks that every command listed there has a handler here. The handlers live
in the ``websocket_*`` modules, one per area; this module lists them and registers them.
"""

from __future__ import annotations

from typing import Any

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.util.hass_dict import HassKey

from .const import DOMAIN
from .entry_state import async_is_starting
from .websocket_battery import ws_battery_runtime
from .websocket_bootstrap import ws_bootstrap
from .websocket_common import Connection, _Handler
from .websocket_conditions import ws_conditions_candidates
from .websocket_delivery import ws_delivery_cancel, ws_send
from .websocket_edit import ws_library_clear_edit, ws_library_get_edit, ws_library_save_edit
from .websocket_frames import (
    ws_frame_album,
    ws_frame_command,
    ws_frame_delete,
    ws_frame_sync_retry,
    ws_frame_update,
)
from .websocket_insights import ws_insights_configure, ws_insights_get, ws_insights_set_days
from .websocket_keep import ws_frame_keep
from .websocket_library import (
    ws_album_create,
    ws_album_delete,
    ws_album_update,
    ws_import_media,
    ws_library_get,
    ws_library_list,
    ws_library_purge,
    ws_library_restore,
    ws_library_trash,
    ws_library_update,
)
from .websocket_merge import ws_library_keep_apart, ws_library_merge
from .websocket_places import (
    ws_background_delete,
    ws_background_update,
    ws_place_create,
    ws_place_delete,
    ws_place_placements,
    ws_place_reorder,
    ws_place_update,
)
from .websocket_roles import ROLES
from .websocket_rotations import (
    ws_rotation_change_now,
    ws_rotation_delete,
    ws_rotation_enable,
    ws_rotation_preview_fitting,
    ws_rotation_preview_usage,
    ws_rotation_upsert,
)
from .websocket_rules import ws_rotation_preview_rules
from .websocket_settings import ws_usage_set_share
from .websocket_sleep import (
    ws_sleep_away,
    ws_sleep_entity_ids,
    ws_sleep_nobody_home,
    ws_sleep_plan_delete,
    ws_sleep_plan_enable,
    ws_sleep_plan_preview,
    ws_sleep_plan_upsert,
    ws_sleep_wake,
)
from .websocket_subscribe import ws_subscribe
from .websocket_tidy import ws_library_tidy

DATA_COMMANDS: HassKey[bool] = HassKey(f"{DOMAIN}_panel_commands")
# Answered while the config entry is still setting up. An error sent by the handler itself is not
# logged by Home Assistant, unlike a raised HomeAssistantError (logged at ERROR); the panel retries.
ERR_NOT_READY = "not_ready"

COMMANDS: tuple[_Handler, ...] = (
    ws_bootstrap,
    ws_subscribe,
    ws_library_get,
    ws_library_list,
    ws_library_update,
    ws_library_get_edit,
    ws_library_save_edit,
    ws_library_clear_edit,
    ws_library_trash,
    ws_library_restore,
    ws_library_purge,
    ws_library_merge,
    ws_library_keep_apart,
    ws_album_create,
    ws_album_update,
    ws_album_delete,
    ws_send,
    ws_delivery_cancel,
    ws_frame_command,
    ws_frame_update,
    ws_frame_album,
    ws_frame_delete,
    ws_frame_keep,
    ws_frame_sync_retry,
    ws_place_create,
    ws_place_update,
    ws_place_delete,
    ws_place_placements,
    ws_place_reorder,
    ws_background_update,
    ws_background_delete,
    ws_rotation_upsert,
    ws_rotation_delete,
    ws_rotation_enable,
    ws_rotation_change_now,
    ws_rotation_preview_usage,
    ws_rotation_preview_rules,
    ws_rotation_preview_fitting,
    ws_conditions_candidates,
    ws_usage_set_share,
    ws_battery_runtime,
    ws_sleep_plan_upsert,
    ws_sleep_plan_preview,
    ws_sleep_plan_delete,
    ws_sleep_plan_enable,
    ws_sleep_away,
    ws_sleep_wake,
    ws_sleep_nobody_home,
    ws_sleep_entity_ids,
    ws_import_media,
    ws_library_tidy,
    ws_insights_get,
    ws_insights_configure,
    ws_insights_set_days,
)


def command_names() -> list[str]:
    """Return the message types of all registered commands."""
    return [handler._ws_command for handler in COMMANDS]  # type: ignore[attr-defined]


def _when_ready(handler: _Handler) -> _Handler:
    """Answer ``not_ready`` instead of running ``handler`` while the entry is still starting."""

    @callback
    def guarded(hass: HomeAssistant, connection: Connection, msg: dict[str, Any]) -> None:
        if async_is_starting(hass):
            connection.send_error(msg["id"], ERR_NOT_READY, "Art Frame Studio is starting")
            return
        handler(hass, connection, msg)

    return guarded


def async_register_commands(hass: HomeAssistant) -> None:
    """Register all commands once per Home Assistant run."""
    if hass.data.get(DATA_COMMANDS):
        return
    hass.data[DATA_COMMANDS] = True
    for command in COMMANDS:
        websocket_api.async_register_command(
            hass,
            command._ws_command,  # type: ignore[attr-defined]
            _when_ready(command),
            command._ws_schema,  # type: ignore[attr-defined]
        )


__all__ = ["ROLES", "async_register_commands", "command_names"]
