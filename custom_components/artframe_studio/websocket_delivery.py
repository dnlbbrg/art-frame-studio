"""Websocket commands for sending images to frames."""

from __future__ import annotations

import itertools
from typing import Any

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError, Unauthorized
import probatio

from . import wire
from .const import DOMAIN, FRAME_ALBUM_LIMIT, MAX_TEMPORARY_SECONDS, PRIORITY_MANUAL
from .frame_keep import async_keep_sent, async_not_sent
from .library_errors import LibraryError
from .models import Capability, Delivery
from .websocket_common import Connection, _require_frame, _rt, _sign


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{DOMAIN}/send",
        probatio.Required("image_ids"): probatio.All(
            [str], probatio.Length(min=1, max=FRAME_ALBUM_LIMIT)
        ),
        probatio.Required("targets"): probatio.All([str], probatio.Length(min=1)),
        probatio.Optional("fit", default="cover"): probatio.In(["cover", "contain"]),
        probatio.Optional("temporary_seconds"): probatio.Any(
            None, probatio.All(int, probatio.Range(min=10, max=MAX_TEMPORARY_SECONDS))
        ),
        # Left out by "Send again": what was chosen for the picture stays.
        probatio.Optional("keep"): bool,
    }
)
@websocket_api.async_response
async def ws_send(hass: HomeAssistant, connection: Connection, msg: dict[str, Any]) -> None:
    """Queue every image for every target frame, validating all of it first."""
    if "keep" in msg and not connection.user.is_admin:
        raise Unauthorized
    rt = _rt(hass)
    targets = list(dict.fromkeys(msg["targets"]))
    for device_id in targets:
        frame = _require_frame(rt, device_id)
        if device_id not in rt.queues or not frame.offers(Capability.UPLOAD):
            raise ServiceValidationError(
                translation_domain=DOMAIN,
                translation_key="cannot_receive",
                translation_placeholders={"frame": frame.name},
            )
    for image_id in msg["image_ids"]:
        try:
            image = await rt.library.get(image_id)
        except LibraryError as err:
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="image_not_found"
            ) from err
        if image.trashed_at is not None:
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="image_in_trash"
            )
    if "keep" in msg:
        await async_keep_sent(rt, targets, msg["image_ids"], keep=msg["keep"])
    deliveries: list[Delivery] = []
    waiting = list(itertools.product(msg["image_ids"], targets))
    try:
        while waiting:
            image_id, device_id = waiting[0]
            deliveries.append(
                await rt.queues[device_id].submit(
                    image_id,
                    fit=msg["fit"],
                    priority=PRIORITY_MANUAL,
                    source="panel",
                    temporary_seconds=msg.get("temporary_seconds"),
                )
            )
            waiting.pop(0)
    finally:
        if waiting and msg.get("keep"):
            await async_not_sent(rt, waiting)
    sign = _sign(hass, connection)
    connection.send_result(
        msg["id"], {"deliveries": [wire.delivery_entry(rt, d, sign) for d in deliveries]}
    )


@websocket_api.websocket_command(
    {probatio.Required("type"): f"{DOMAIN}/delivery/cancel", probatio.Required("delivery_id"): str}
)
@websocket_api.async_response
async def ws_delivery_cancel(
    hass: HomeAssistant, connection: Connection, msg: dict[str, Any]
) -> None:
    """Cancel a delivery that has not started uploading."""
    rt = _rt(hass)
    for queue in rt.queues.values():
        for delivery in queue.history():
            if delivery.id != msg["delivery_id"]:
                continue
            cancelled = await queue.cancel(delivery.id)
            connection.send_result(msg["id"], {"cancelled": cancelled})
            return
    connection.send_result(msg["id"], {"cancelled": False})
