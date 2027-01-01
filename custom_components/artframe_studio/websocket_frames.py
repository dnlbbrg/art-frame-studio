"""Websocket commands for a frame: control, settings, own album, delete, sync."""

from __future__ import annotations

from typing import Any

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError, Unauthorized
import probatio

from . import house, wire
from .api.errors import ApiError
from .const import DOMAIN, FRAME_ALBUM_LIMIT
from .frame_delete_chosen import Pick, async_delete_chosen, async_read_storage
from .frame_specs import ALL_SIZE_CLASSES, FRAME_COLORS
from .http_album import async_album_entries
from .models import MOUNTINGS, AlbumEntry, Capability
from .runtime import async_notify_changed
from .websocket_common import Connection, _fields, _is_admin, _require_frame, _rt, _sign

COLOR = probatio.Match(r"^(blur|black|white|#[0-9a-fA-F]{6})\Z")
FRAME_COMMANDS = ("next", "previous", "restore", "resume_schedule", "recheck")


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{DOMAIN}/frame/command",
        probatio.Required("device_id"): str,
        probatio.Required("command"): probatio.In(FRAME_COMMANDS),
    }
)
@websocket_api.async_response
async def ws_frame_command(
    hass: HomeAssistant, connection: Connection, msg: dict[str, Any]
) -> None:
    """Next or previous image, restore a temporary show, end a schedule pause, or poll once."""
    rt = _rt(hass)
    device_id = msg["device_id"]
    frame = _require_frame(rt, device_id)
    command = msg["command"]
    try:
        if command in ("next", "previous"):
            if not frame.offers(Capability.NEXT_PREVIOUS):
                raise ServiceValidationError(
                    translation_domain=DOMAIN,
                    translation_key="cannot_change_itself",
                    translation_placeholders={"frame": frame.name},
                )
            await (rt.openapi.next if command == "next" else rt.openapi.previous)(device_id)
            await rt.coordinators[device_id].poll()
        elif command == "restore":
            await rt.queues[device_id].restore()
        elif command == "resume_schedule":
            if not _is_admin(connection):
                raise Unauthorized
            await rt.scheduler.resume_frame(device_id)
        else:
            await rt.coordinators[device_id].poll()
    except ApiError as err:
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="api_error",
            translation_placeholders={"error": str(err)},
        ) from err
    async_notify_changed(hass, "frames", {"device_id": device_id})
    connection.send_result(msg["id"], {})


# Frame settings that change the frame's outer size as it hangs on a wall.
_SHAPE_FIELDS = {"mounting", "orientation", "size_class", "frame_color"}


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{DOMAIN}/frame/update",
        probatio.Required("device_id"): str,
        probatio.Optional("name"): probatio.All(str, probatio.Length(max=64)),
        probatio.Optional("area_id"): probatio.Any(str, None),
        probatio.Optional("mounting"): probatio.In(MOUNTINGS),
        probatio.Optional("orientation"): probatio.In(["portrait", "landscape"]),
        probatio.Optional("mat_percent"): probatio.All(
            probatio.Coerce(float), probatio.Range(min=0, max=30)
        ),
        probatio.Optional("contain_background"): COLOR,
        probatio.Optional("size_class"): probatio.In(ALL_SIZE_CLASSES),
        probatio.Optional("frame_color"): probatio.In(FRAME_COLORS),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_frame_update(hass: HomeAssistant, connection: Connection, msg: dict[str, Any]) -> None:
    """Change name, room, mounting or orientation, mat, contain background, size or colour.

    The name and the room are Home Assistant's (``name_by_user`` and the device area); an empty
    name clears ``name_by_user``.
    """
    rt = _rt(hass)
    device_id = msg["device_id"]
    _require_frame(rt, device_id)
    fields = _fields(msg, "device_id")
    if not fields:
        raise ServiceValidationError(translation_domain=DOMAIN, translation_key="nothing_to_update")
    in_ha = {k: fields.pop(k) for k in ("name", "area_id") if k in fields}
    # All or nothing: every field is checked before the first write, and the writes below run
    # up to the first await without a suspension point, so no reader sees half an update.
    fields = rt.check_frame_update(device_id, fields)
    if in_ha:
        if rt.house is None:
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="not_loaded")
        house.async_write_device(
            hass,
            rt.house.entry_id,
            device_id,
            name=in_ha.get("name"),
            area_id=in_ha.get("area_id"),
            set_name="name" in in_ha,
            set_area="area_id" in in_ha,
        )
        if "name" in in_ha:
            rt.panel_names.pop(device_id, None)
        rt.house.refresh()
    if fields:
        await rt.async_update_frame(device_id, **fields)
    if "name" in in_ha:
        await rt.async_drop_panel_name(device_id)
    if fields.keys() & _SHAPE_FIELDS:
        # the frame keeps its centre on every wall at its new size and moves off a neighbour
        await rt.places.refit(rt.frames.values())
        async_notify_changed(hass, "places")
    async_notify_changed(hass, "frames", {"device_id": msg["device_id"]})
    queue = rt.queues.get(device_id)
    connection.send_result(
        msg["id"],
        {
            **wire.frame_entry(rt, device_id, _sign(hass, connection)),
            # The shape the shown picture is sent in again after the turn, None when none is queued.
            "turn_resend": queue.turn_resend() if queue is not None else None,
        },
    )


ALBUM_WIRE_FIELDS = (
    "album_id",
    "image_index",
    "angle",
    "on_frame",
    "title",
    "description",
    "created_by_api",
)


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{DOMAIN}/frame/album",
        probatio.Required("device_id"): str,
        probatio.Optional("fresh", default=True): bool,
    }
)
@websocket_api.async_response
async def ws_frame_album(hass: HomeAssistant, connection: Connection, msg: dict[str, Any]) -> None:
    """Return the frame's own album with thumbnails proxied through Home Assistant.

    With fresh=False (the panel signing its links anew) the album the coordinator already
    holds is signed again, so no app request goes out.
    """
    rt = _rt(hass)
    device_id = msg["device_id"]
    _require_frame(rt, device_id)
    coordinator = rt.coordinators[device_id]
    if not msg["fresh"] and coordinator.album is not None:
        entries = coordinator.album
    else:
        try:
            entries = await async_album_entries(hass, rt, device_id, fresh=msg["fresh"])
        except ApiError as err:
            raise ServiceValidationError(
                translation_domain=DOMAIN,
                translation_key="api_error",
                translation_placeholders={"error": str(err)},
            ) from err
        coordinator.set_album(entries)
        await async_read_storage(rt, device_id)
    sign = _sign(hass, connection)
    sync = rt.syncs.get(device_id)
    marks = (
        sync.map.marks(entries)
        if sync is not None
        else [{"pending": False, "kept": False, "deletable": "yes"}] * len(entries)
    )

    def copy_of(entry: AlbumEntry) -> dict[str, Any]:
        copy = sync.library_copy(entry.album_id) if sync is not None else None
        return {"image_id": copy[0] if copy else None, "in_trash": bool(copy and copy[1])}

    # An explicit list: the vendor's presigned links (thumb_url, main_url) carry the account
    # id and a signature and never leave Home Assistant; the thumbnail goes through the proxy.
    result = [
        {
            **{field: getattr(entry, field) for field in ALBUM_WIRE_FIELDS},
            **copy_of(entry),
            **mark,
            "proxied_thumb_url": sign(
                f"{wire.BASE}/frame/{device_id}/album/{entry.image_index}/thumb"
            ),
        }
        for entry, mark in zip(entries, marks, strict=True)
    ]
    connection.send_result(
        msg["id"],
        {
            "entries": result,
            "capacity": FRAME_ALBUM_LIMIT,
            "most_kept": sync.map.most_kept if sync is not None else 0,
            "unknown_stored": len(sync.map.unknown) if sync is not None else 0,
        },
    )


@websocket_api.websocket_command(
    probatio.All(
        probatio.Schema(
            {
                probatio.Required("type"): f"{DOMAIN}/frame/delete",
                probatio.Required("device_id"): str,
                probatio.Optional("album_id"): int,
                probatio.Optional("image_id"): str,
                probatio.Optional("which"): probatio.In(["oldest", "newest", "random"]),
                probatio.Optional("kept_too", default=False): bool,
            }
        ),
        probatio.ExactlyOne("album_id", "image_id", "which"),
    )
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_frame_delete(hass: HomeAssistant, connection: Connection, msg: dict[str, Any]) -> None:
    """Delete one chosen picture on the frame once its library copy is verified."""
    rt = _rt(hass)
    device_id = msg["device_id"]
    _require_frame(rt, device_id)
    pick = Pick(msg.get("album_id"), msg.get("image_id"), msg.get("which"), msg["kept_too"])
    try:
        removed = await async_delete_chosen(rt, device_id, pick)
    except ApiError as err:
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="api_error",
            translation_placeholders={"error": str(err)},
        ) from err
    async_notify_changed(hass, "frames", {"device_id": device_id})
    connection.send_result(msg["id"], removed.wire())


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{DOMAIN}/frame_sync/retry",
        probatio.Optional("device_id"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_frame_sync_retry(
    hass: HomeAssistant, connection: Connection, msg: dict[str, Any]
) -> None:
    """Copy the frames' pictures again now, after a failure or a reached cap."""
    rt = _rt(hass)
    device_id = msg.get("device_id")
    if device_id is not None:
        _require_frame(rt, device_id)
    for key, sync in rt.syncs.items():
        if device_id is None or key == device_id:
            await sync.retry()
    connection.send_result(msg["id"], {"frame_sync": wire.frame_syncs(rt)})
