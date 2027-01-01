"""Websocket command frame/keep: keep a picture on a frame, or allow its deletion again."""

from __future__ import annotations

from typing import Any

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
import probatio

from .const import DOMAIN
from .frame_keep import async_set_kept
from .runtime import async_notify_changed
from .websocket_common import Connection, _require_frame, _rt


@websocket_api.websocket_command(
    probatio.All(
        probatio.Schema(
            {
                probatio.Required("type"): f"{DOMAIN}/frame/keep",
                probatio.Required("device_id"): str,
                probatio.Optional("album_id"): int,
                probatio.Optional("image_id"): str,
                probatio.Required("keep"): bool,
            }
        ),
        probatio.ExactlyOne("album_id", "image_id"),
    )
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_frame_keep(hass: HomeAssistant, connection: Connection, msg: dict[str, Any]) -> None:
    """Set or end the mark of one picture; the answer says how many are kept and can be."""
    rt = _rt(hass)
    device_id = msg["device_id"]
    _require_frame(rt, device_id)
    result = await async_set_kept(
        rt,
        device_id,
        album_id=msg.get("album_id"),
        image_id=msg.get("image_id"),
        keep=msg["keep"],
    )
    async_notify_changed(hass, "frames", {"device_id": device_id})
    connection.send_result(msg["id"], result)
