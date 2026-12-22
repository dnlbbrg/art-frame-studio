"""Websocket command for the panel's first screen."""

from __future__ import annotations

from typing import Any

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.loader import async_get_integration
from homeassistant.util import dt as dt_util
import probatio

from . import wire
from .const import DOMAIN, LIMITS
from .local_zone import local_zone
from .runtime import ArtFrameRuntime, async_find_runtime
from .websocket_common import Connection, _entry_of, _is_admin, _sign
from .websocket_insights import async_insights_state, empty_state
from .wire_rotation import rotation_status, rotation_wire


async def _system(
    hass: HomeAssistant, rt: ArtFrameRuntime, sign: wire.Signer, admin: bool
) -> dict[str, Any]:
    integration = await async_get_integration(hass, DOMAIN)
    usage, counts = await rt.library.usage_detail()
    system: dict[str, Any] = {
        "version": str(integration.version or ""),
        "docs_url": integration.documentation,
        "issues_url": integration.issue_tracker,
        "storage": {
            "total": sum(usage.values()),
            "originals": usage["original"],
            "variants": usage["variant"],
            "thumbs": usage["thumb"],
            "trash": usage["trash"],
            # Free disk space is not part of the library, so it stays out of the total.
            "free": await hass.async_add_executor_job(rt.library.free_bytes),
            "path": str(rt.library.root),
            "counts": {
                "originals": counts["original"],
                "variants": counts["variant"],
                "thumbs": counts["thumb"],
                "trash": counts["trash"],
            },
        },
    }
    if admin:
        albums = await rt.library.albums()
        system["zip_url"] = f"{wire.BASE}/album"
        system["zip_urls"] = {a.id: sign(f"{wire.BASE}/album/{a.id}.zip") for a in albums}
    return system


def _empty_usage() -> dict[str, Any]:
    return {"used_today": 0, "share": 0, "reserve": 0, "projected": None}


@websocket_api.websocket_command({probatio.Required("type"): f"{DOMAIN}/bootstrap"})
@websocket_api.async_response
async def ws_bootstrap(hass: HomeAssistant, connection: Connection, msg: dict[str, Any]) -> None:
    """Everything the panel needs to render its first screen."""
    admin = _is_admin(connection)
    rt = async_find_runtime(hass)
    if rt is None:
        entries = hass.config_entries.async_entries(DOMAIN)
        connection.send_result(
            msg["id"],
            {
                "configured": False,
                "entry_id": entries[0].entry_id if entries else None,
                "is_admin": admin,
                "app_auth_failed": False,
                "app_connection": "none",
                "frames": [],
                "places": [],
                "albums": [],
                "backgrounds": [],
                "time_zone": local_zone().key,
                "rotations": [],
                "rotation_status": {},
                "deliveries": [],
                "usage": _empty_usage(),
                "frame_sync": {},
                "home": {"floors": [], "areas": [], "labels": []},
                "sleep": {"plans": [], "holds": [], "frames": []},
                "limits": dict(LIMITS),
                "insights": empty_state(),
            },
        )
        return
    sign = _sign(hass, connection)
    # Everything that waits comes first: the snapshot below has no await, so no live event can
    # slip in between and the panel never gets a reply older than an event it already applied.
    places = await rt.places.list()
    albums = await rt.library.albums()
    system = await _system(hass, rt, sign, admin)
    insights = await async_insights_state(hass, rt, admin)
    now, zone = dt_util.now(), local_zone()
    connection.send_result(
        msg["id"],
        {
            "configured": True,
            "entry_id": _entry_of(hass, rt).entry_id,
            "is_admin": admin,
            "app_auth_failed": admin and rt.app_auth_failed,
            "app_connection": rt.app_connection if admin else "none",
            "frames": [wire.frame_entry(rt, d, sign) for d in rt.frames],
            "places": [p.to_dict() for p in places],
            "albums": [rt.library.live_album(a).to_dict() for a in albums],
            "backgrounds": wire.background_entries(rt, sign),
            "time_zone": zone.key,
            "rotations": [rotation_wire(r, now, zone) for r in rt.scheduler.rotations()],
            "rotation_status": rotation_status(rt.scheduler),
            "deliveries": wire.deliveries(rt, sign),
            "usage": wire.usage(rt),
            "frame_sync": wire.frame_syncs(rt),
            "home": rt.home,
            "sleep": wire.sleep_state(rt, admin=admin),
            "limits": dict(LIMITS),
            "system": system,
            "insights": insights,
        },
    )
