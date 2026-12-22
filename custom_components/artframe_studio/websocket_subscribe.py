"""Websocket subscription that pushes live events to the panel."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.util import dt as dt_util
import probatio

from . import wire
from .const import DOMAIN
from .library_errors import LibraryError
from .local_zone import local_zone
from .models import Delivery
from .runtime import SIGNAL_CHANGED, SIGNAL_RUNTIME, ArtFrameRuntime
from .websocket_common import Connection, _is_admin, _rt, _sign
from .websocket_insights import async_insights_state
from .wire_rotation import rotation_status, rotation_wire


def _images(rt: ArtFrameRuntime, detail: dict[str, Any], sign: wire.Signer) -> list[dict[str, Any]]:
    ids: list[str] = detail["image_ids"]
    if detail["change"] == "deleted":
        # Gone for good: the panel only needs the ids to drop them.
        return [{"id": image_id} for image_id in ids]
    images = []
    for image_id in ids:
        try:
            images.append(wire.image_entry(rt.library.image(image_id), sign))
        except LibraryError:
            continue
    return images


# PLR0917: private helper of ws_subscribe; it gets the subscription's closures in one fixed order.
# PLR0912: one case per collection a change can name.
async def _push_collection(  # noqa: PLR0912, PLR0917
    hass: HomeAssistant,
    rt: ArtFrameRuntime,
    send: Callable[[dict[str, Any]], None],
    send_frame: Callable[[str], None],
    sign: wire.Signer,
    admin: bool,
    kind: str,
    detail: dict[str, Any] | None,
) -> None:
    """Send the LiveEvent for a SIGNAL_CHANGED; rotations come from the scheduler listener."""
    match kind:
        case "images" if detail:
            send(
                {"type": "library", "change": detail["change"], "images": _images(rt, detail, sign)}
            )
            if detail["change"] in ("trashed", "restored", "deleted"):
                # The per-frame counts of "Von Rahmen" only count pictures outside the trash.
                for device_id, sync in rt.syncs.items():
                    send(
                        {
                            "type": "frame_sync",
                            "device_id": device_id,
                            "status": wire.frame_sync_entry(sync),
                        }
                    )
        case "albums":
            live = [rt.library.live_album(a) for a in await rt.library.albums()]
            send({"type": "albums", "albums": [a.to_dict() for a in live]})
        case "places":
            send({"type": "places", "places": [p.to_dict() for p in await rt.places.list()]})
        case "backgrounds":
            send({"type": "backgrounds", "backgrounds": wire.background_entries(rt, sign)})
        case "frames":
            for device_id in [detail["device_id"]] if detail else list(rt.frames):
                send_frame(device_id)
        case "usage":
            send({"type": "usage", "usage": wire.usage(rt)})
        case "frame_sync" if detail and detail.get("device_id") in rt.syncs:
            device_id = detail["device_id"]
            status = wire.frame_sync_entry(rt.syncs[device_id])
            send({"type": "frame_sync", "device_id": device_id, "status": status})
            # The frame's current picture may now link to its library copy.
            send_frame(device_id)
        case "home":
            send({"type": "home", "home": rt.home})
            for device_id in (detail or {}).get("changed", []):
                send_frame(device_id)
        case "insights":
            send({"type": "insights", "insights": await async_insights_state(hass, rt, admin)})
        case "tidy" if admin and rt.tidy:
            send({"type": "tidy", "status": rt.tidy.status(sign)})
        case "app_auth" if admin:
            send({"type": "app_auth", "failed": rt.app_auth_failed})
            send({"type": "app_connection", "state": rt.app_connection})


@websocket_api.websocket_command({probatio.Required("type"): f"{DOMAIN}/subscribe"})
@callback
# PLR0915: one closure per live source and the move to a new runtime.
def ws_subscribe(  # noqa: PLR0915
    hass: HomeAssistant, connection: Connection, msg: dict[str, Any]
) -> None:
    """Push LiveEvents: frames, deliveries, library, albums, places, rotations, usage.

    The subscription belongs to the integration, not to one runtime: when the entry reloads it
    moves its listeners to the new runtime and sends "reloaded", so the panel loads again.
    """
    rt = _rt(hass)
    msg_id = msg["id"]
    sign = _sign(hass, connection)
    admin = _is_admin(connection)

    def send(event: dict[str, Any]) -> None:
        connection.send_message(websocket_api.event_message(msg_id, event))

    # Fingerprint of the last frame entry sent per frame on this connection: an entry that
    # differs only in its fresh URL signatures is not sent again.
    sent_frames: dict[str, str] = {}

    def send_frame(device_id: str) -> None:
        if device_id not in rt.frames:
            return
        entry = wire.frame_entry(rt, device_id, sign)
        fingerprint = wire.unsigned_fingerprint(entry)
        if sent_frames.get(device_id) == fingerprint:
            return
        sent_frames[device_id] = fingerprint
        send({"type": "frame", "entry": entry})

    @callback
    def delivery(item: Delivery) -> None:
        send({"type": "delivery", "delivery": wire.delivery_entry(rt, item, sign)})
        # Current image, temporary show and confirmation stats follow the delivery.
        send_frame(item.device_id)

    def status_listener(device_id: str) -> Callable[[], None]:
        @callback
        def listener() -> None:
            send_frame(device_id)

        return listener

    @callback
    def rotations_changed() -> None:
        now, zone = dt_util.now(), local_zone()
        wired = [rotation_wire(r, now, zone) for r in rt.scheduler.rotations()]
        send({"type": "rotations", "rotations": wired, "status": rotation_status(rt.scheduler)})
        for device_id in rt.frames:
            send_frame(device_id)
        # The sleep figures count planned changes and name schedules that never run,
        # so they follow the rotations.
        send({"type": "sleep", "sleep": wire.sleep_state(rt, admin=admin)})

    @callback
    def status_changed() -> None:
        send({"type": "rotation_status", "status": rotation_status(rt.scheduler)})

    @callback
    def sleep_changed() -> None:
        send({"type": "sleep", "sleep": wire.sleep_state(rt, admin=admin)})

    @callback
    def usage_changed(snapshot: dict[str, Any]) -> None:
        send({"type": "usage", "usage": wire.usage(rt, snapshot)})

    @callback
    def changed(kind: str, detail: dict[str, Any] | None = None) -> None:
        hass.async_create_task(
            _push_collection(hass, rt, send, send_frame, sign, admin, kind, detail),
            eager_start=True,
        )

    def listen(runtime: ArtFrameRuntime) -> list[Callable[[], None]]:
        engine = runtime.scheduler.conditions
        return [
            *([engine.async_add_listener(status_changed)] if engine is not None else []),
            runtime.scheduler.async_add_listener(rotations_changed),
            runtime.scheduler.sleep.async_add_listener(sleep_changed),
            runtime.limiter.async_add_listener(usage_changed),
            *(c.async_add_listener(status_listener(d)) for d, c in runtime.coordinators.items()),
            *(q.async_add_listener(delivery) for q in runtime.queues.values()),
        ]

    unsubs = listen(rt)

    def detach() -> None:
        while unsubs:
            unsubs.pop()()

    @callback
    def runtime_changed(runtime: ArtFrameRuntime | None) -> None:
        nonlocal rt
        detach()
        if runtime is None:
            return  # unloaded: the next runtime comes with its own signal
        rt = runtime
        sent_frames.clear()
        unsubs.extend(listen(runtime))
        send({"type": "reloaded"})

    unsub_changed = async_dispatcher_connect(hass, SIGNAL_CHANGED, changed)
    unsub_runtime = async_dispatcher_connect(hass, SIGNAL_RUNTIME, runtime_changed)

    @callback
    def unsubscribe() -> None:
        unsub_changed()
        unsub_runtime()
        detach()

    connection.subscriptions[msg_id] = unsubscribe
    connection.send_result(msg_id)
