"""Websocket commands for rotations and their usage preview."""

from __future__ import annotations

from dataclasses import replace
from typing import Any
import uuid

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.util import dt as dt_util
import probatio

from .api.limiter import RequestLimiter
from .api.limiter_budget import calls_per_change, peak_day
from .const import DOMAIN
from .local_zone import local_zone
from .models import Capability, FrameInfo
from .models_schedule import ORDERS, Rotation, normalized
from .runtime import ArtFrameRuntime
from .scheduler_conditions import without_deleted_rule_albums
from .scheduler_windows import validate
from .storage_rotations import incoming_rotation
from .websocket_battery import PRESET_INTERVALS, _battery_rows
from .websocket_common import Connection, _require_frame, _require_place, _rt
from .wire_rotation import rotation_wire


async def _validated_rotation(
    rt: ArtFrameRuntime, data: dict[str, Any], *, restore: bool = False
) -> Rotation:
    """Return the checked rotation; `restore` accepts deleted albums, as a stored one keeps them."""
    data = {**data, "id": data.get("id") or uuid.uuid4().hex}
    stored = next((r for r in rt.scheduler.rotations() if r.id == data["id"]), None)
    data = incoming_rotation(data, stored, dt_util.now().date())
    try:
        rotation = normalized(Rotation.from_dict(data))
    except (KeyError, TypeError, ValueError) as err:
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="invalid_rotation",
            translation_placeholders={"error": str(err)},
        ) from err
    if rotation.order not in ORDERS:
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="invalid_rotation_order",
            translation_placeholders={"order": str(rotation.order)},
        )
    if rotation.mode not in ("rotate", "static"):
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="invalid_rotation_mode",
            translation_placeholders={"mode": str(rotation.mode)},
        )
    if rotation.source not in ("albums", "library", "frame"):
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="invalid_rotation_source",
            translation_placeholders={"source": str(rotation.source)},
        )
    if rotation.target_type == "frame":
        frame = _require_frame(rt, rotation.target_id)
    elif rotation.target_type == "place":
        frame = None
        await _require_place(rt, rotation.target_id)
    else:
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="unknown_target_type",
            translation_placeholders={"target_type": str(rotation.target_type)},
        )
    _validate_frame_source(rotation, frame)
    if restore:
        return without_deleted_rule_albums(rotation, {a.id for a in await rt.library.albums()})
    await _validate_albums(rt, rotation)
    return rotation


def _validate_frame_source(rotation: Rotation, frame: FrameInfo | None) -> None:
    """Refuse the frame's own pictures as the source where the frame cannot step through them."""
    if rotation.source == "frame":
        if frame is None:
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="frame_source_needs_frame"
            )
        if not frame.supports(Capability.NEXT_PREVIOUS):
            raise ServiceValidationError(
                translation_domain=DOMAIN,
                translation_key="frame_source_unsupported",
                translation_placeholders={"frame": frame.name},
            )
        if rotation.order != "sequential":
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="frame_source_in_order"
            )


async def _validate_albums(rt: ArtFrameRuntime, rotation: Rotation) -> None:
    """Refuse a rotation without an album to draw from; a static one may keep a deleted album.

    A rule album must exist too: a deleted one would leave its time without a picture.
    """
    if rotation.mode == "static":
        return
    if rotation.source == "albums" and not rotation.album_ids:
        raise ServiceValidationError(
            translation_domain=DOMAIN, translation_key="source_needs_album"
        )
    wanted = [*rotation.album_ids, *(r.album_id for r in rotation.rules if r.album_id)]
    if wanted and not set(wanted) <= {a.id for a in await rt.library.albums()}:
        raise ServiceValidationError(translation_domain=DOMAIN, translation_key="unknown_album")


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{DOMAIN}/rotation/upsert",
        probatio.Required("rotation"): dict,
        # An undo puts a rotation back that was stored before; its albums may be deleted by now.
        probatio.Optional("restore", default=False): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_rotation_upsert(
    hass: HomeAssistant, connection: Connection, msg: dict[str, Any]
) -> None:
    """Create or replace a rotation; the scheduler rejects budget overruns."""
    rt = _rt(hass)
    rotation = await _validated_rotation(rt, msg["rotation"], restore=msg["restore"])
    # The one year limit of the rule dates needs today; loading stored rules never checks it.
    validate(rotation, dt_util.now().date())
    saved = await rt.scheduler.upsert(rotation)
    connection.send_result(msg["id"], rotation_wire(saved, dt_util.now(), local_zone()))


@websocket_api.websocket_command(
    {probatio.Required("type"): f"{DOMAIN}/rotation/delete", probatio.Required("rotation_id"): str}
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_rotation_delete(
    hass: HomeAssistant, connection: Connection, msg: dict[str, Any]
) -> None:
    """Delete a rotation."""
    await _rt(hass).scheduler.delete(msg["rotation_id"])
    connection.send_result(msg["id"], {})


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{DOMAIN}/rotation/enable",
        probatio.Required("rotation_id"): str,
        probatio.Required("enabled"): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_rotation_enable(
    hass: HomeAssistant, connection: Connection, msg: dict[str, Any]
) -> None:
    """Switch a rotation on or off and return it."""
    scheduler = _rt(hass).scheduler
    await scheduler.set_enabled(msg["rotation_id"], msg["enabled"])
    saved = next(r for r in scheduler.rotations() if r.id == msg["rotation_id"])
    connection.send_result(msg["id"], rotation_wire(saved, dt_util.now(), local_zone()))


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{DOMAIN}/rotation/change_now",
        probatio.Required("rotation_id"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_rotation_change_now(
    hass: HomeAssistant, connection: Connection, msg: dict[str, Any]
) -> None:
    """Change the picture of a slideshow once, at once; answer per frame."""
    frames = await _rt(hass).scheduler.change_now(msg["rotation_id"])
    connection.send_result(msg["id"], {"frames": frames})


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{DOMAIN}/rotation/preview_fitting",
        probatio.Required("rotation"): dict,
        probatio.Optional("device_id"): str,
        # A local time without a zone is taken in Home Assistant's zone.
        probatio.Optional("at"): cv.datetime,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_rotation_preview_fitting(
    hass: HomeAssistant, connection: Connection, msg: dict[str, Any]
) -> None:
    """Return what a fitting slideshow would show now or at a later time; stores nothing."""
    rt = _rt(hass)
    rotation = await _validated_rotation(rt, msg["rotation"])
    validate(rotation, dt_util.now().date())
    if (device_id := msg.get("device_id")) is not None:
        _require_frame(rt, device_id)
    else:
        # The frame the draft would drive first gives the orientation to prefer.
        await rt.scheduler.preview(rotation)
        device_id = next(iter(rt.scheduler.targets_of(rotation)), None)
    connection.send_result(
        msg["id"], await rt.scheduler.preview_fitting(rotation, device_id, msg.get("at"))
    )


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{DOMAIN}/rotation/preview_usage",
        probatio.Required("rotation"): dict,
    }
)
@websocket_api.async_response
async def ws_rotation_preview_usage(
    hass: HomeAssistant, connection: Connection, msg: dict[str, Any]
) -> None:
    """Projected daily API calls with this rotation added or replaced."""
    rt = _rt(hass)
    rotation = await _validated_rotation(rt, msg["rotation"])
    # Any user may ask: bound the draft (rule count, one year limit) before the load is computed.
    validate(rotation, dt_util.now().date())
    load = await rt.scheduler.preview(rotation)
    targets = [d for d in rt.scheduler.targets_of(rotation) if d in rt.frames]
    battery = {
        device_id: rows
        for device_id in rt.scheduler.targets_of(rotation)
        if device_id in rt.frames and (rows := _battery_rows(rt, rotation, device_id))
    }
    connection.send_result(
        msg["id"],
        {
            "projected": load["projected"],
            "base_load": load["base_load"],
            "limit": load["limit"],
            "share": rt.daily_share,
            "battery": battery,
            "calls_per_change": 0 if rotation.mode == "static" else calls_per_change(rotation),
            "upper_bound": bool(rotation.conditions),
            "peak_day": peak_day(rotation, dt_util.now().date(), local_zone()).isoformat(),
            "per_interval": await _per_interval(rt, rotation, targets),
        },
    )


async def _per_interval(
    rt: ArtFrameRuntime, rotation: Rotation, targets: list[str]
) -> list[dict[str, Any]]:
    """Return what every preset interval (and the draft's own) would mean for this rotation.

    Requests are the upper bound of the limiter, the changes a day count rules, sleep plans
    and the battery dwell. A static draft has no cost to compare.
    """
    if rotation.mode == "static":
        return []
    scheduler = rt.scheduler
    today, zone = dt_util.now().date(), local_zone()
    rows = []
    for minutes in sorted({*PRESET_INTERVALS, rotation.interval_minutes}):
        # A draft that is switched off still shows what it would cost once on.
        at = replace(rotation, interval_minutes=minutes, enabled=True)
        load = await scheduler.preview(at)
        rows.append(
            {
                "minutes": minutes,
                "changes_per_day": {d: scheduler.changes_per_day(at, d) for d in targets},
                "requests_per_day": RequestLimiter.rotation_load([at], len(targets), today, zone),
                "projected": load["projected"],
                "fits": load["projected"] <= load["limit"],
                "dwell_minutes": {
                    d: int(scheduler.dwell_of(at, d).total_seconds() // 60) for d in targets
                },
            }
        )
    return rows
