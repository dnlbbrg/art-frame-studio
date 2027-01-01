"""Diagnostics with every secret removed."""

from __future__ import annotations

import re
from typing import Any

from homeassistant.components.diagnostics import async_redact_data
from homeassistant.core import HomeAssistant

from .const import (
    CONF_APP_EMAIL,
    CONF_APP_PASSWORD,
    CONF_DAILY_SHARE,
    CONF_SECRET,
    CONF_TOKEN,
    DEFAULT_DAILY_SHARE,
)
from .runtime import ArtFrameConfigEntry
from .system_health import async_versions

REDACTED = "**REDACTED**"
TO_REDACT = {
    CONF_TOKEN,
    CONF_SECRET,
    CONF_APP_EMAIL,
    CONF_APP_PASSWORD,
    "access_token",
    "refresh_token",
    "unique_id",
    # Presigned image URLs and their object keys carry the account id and a signature.
    "url",
    "thumb_url",
    "main_url",
    "object_key",
    # Frame names, rooms and labels say who lives where; the alias keeps frames apart.
    "name",
    "area_id",
    "label_ids",
}
# A presigned URL inside free text such as an error message: its path holds the account id and
# its query holds the signature, so the whole URL goes.
_SIGNED_URL = re.compile(r"https?://[^\s\"']*[?&]X-Amz-[^\s\"']*", re.IGNORECASE)


def _scrub(value: Any, aliases: dict[str, str]) -> Any:
    """Remove presigned URLs and put each frame's alias in place of its serial, everywhere."""
    if isinstance(value, str):
        value = _SIGNED_URL.sub(REDACTED, value)
        for serial, alias in aliases.items():
            value = value.replace(serial, alias)
        return value
    if isinstance(value, dict):
        return {_scrub(key, aliases): _scrub(item, aliases) for key, item in value.items()}
    if isinstance(value, list | tuple):
        return [_scrub(item, aliases) for item in value]
    return value


async def async_get_config_entry_diagnostics(
    hass: HomeAssistant, entry: ArtFrameConfigEntry
) -> dict[str, Any]:
    """Return the entry, budget, frames, deliveries and library usage.

    An entry that is not loaded (a retry, a setup error) has no runtime: the report then holds
    the entry, its state and the reason, which is what a bug report needs.
    """
    runtime = getattr(entry, "runtime_data", None)
    if runtime is None:
        down = {
            "versions": await async_versions(hass),
            "entry": {"data": dict(entry.data), "options": dict(entry.options)},
            "state": entry.state.value,
            "reason": entry.reason,
        }
        unloaded: dict[str, Any] = _scrub(async_redact_data(down, TO_REDACT), {})
        return unloaded
    frames = []
    for device_id, frame in runtime.frames.items():
        coordinator = runtime.coordinators.get(device_id)
        queue = runtime.queues.get(device_id)
        status = getattr(coordinator, "data", None)
        current = queue.current() if queue else None
        sync = runtime.syncs.get(device_id)
        link = getattr(queue, "bluetooth", None)
        frames.append(
            {
                **frame.to_dict(),
                "status": status.to_dict() if status is not None else None,
                "current_delivery": current.to_dict() if current is not None else None,
                "history": [d.to_dict() for d in queue.history()] if queue else [],
                "frame_sync": sync.status().to_dict() if sync else None,
                "memory": sync.map.memory() if sync else None,
                "arrivals": queue.arrivals() if queue else [],
                "bluetooth": {"reachable": link.reachable, "last_outcome": link.last_outcome}
                if link
                else None,
            }
        )
    data = {
        "versions": await async_versions(hass),
        "entry": {"data": dict(entry.data), "options": dict(entry.options)},
        "budget": {
            "share": entry.options.get(CONF_DAILY_SHARE, DEFAULT_DAILY_SHARE),
            "used_today": runtime.limiter.used_today(),
            "idle_interval_seconds": runtime.limiter.idle_interval().total_seconds(),
        },
        "app": {
            "configured": bool(entry.options.get(CONF_APP_EMAIL)),
            "connected": runtime.app is not None,
            "connection": runtime.app_connection,
            "tokens": dict(runtime.app_tokens),
        },
        "frames": frames,
        "library": await runtime.library.usage(),
        "places": len(await runtime.places.list()),
        "insights": runtime.insights.counts(),
    }
    # The SwitchBot device id is the frame's serial (its MAC address): each frame gets a stable
    # alias instead, so the deliveries and statuses of one frame still read as one frame.
    aliases = {device_id: f"frame_{n}" for n, device_id in enumerate(runtime.frames, start=1)}
    # A frame's name can turn up in free text (an error message); it goes the same way.
    names = {
        frame.name: aliases[device_id]
        for device_id, frame in runtime.frames.items()
        if len(frame.name) >= 3 and frame.name != device_id
    }
    aliases = {**names, **aliases}
    scrubbed: dict[str, Any] = _scrub(async_redact_data(data, TO_REDACT), aliases)
    return scrubbed
