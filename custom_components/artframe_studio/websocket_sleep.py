"""Websocket commands for sleep plans and holds."""

from __future__ import annotations

from typing import Any
import uuid

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback, valid_entity_id
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util
import probatio

from . import wire
from .const import DOMAIN
from .models_schedule import SleepPlan
from .runtime import ArtFrameRuntime
from .sleep import HOME
from .websocket_common import Connection, _require_frame, _require_place, _rt

# ------------------------------------------------------------------ sleep


async def _validated_plan(rt: ArtFrameRuntime, data: dict[str, Any]) -> SleepPlan:
    data = {**data, "id": data.get("id") or uuid.uuid4().hex}
    try:
        plan = SleepPlan.from_dict(data)
    except (KeyError, TypeError, ValueError) as err:
        raise ServiceValidationError(
            translation_domain=DOMAIN, translation_key="invalid_sleep_plan"
        ) from err
    if plan.target_type == "frame":
        _require_frame(rt, plan.target_id or "")
    elif plan.target_type == "place":
        await _require_place(rt, plan.target_id or "")
    elif plan.target_type != "home":
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="unknown_target_type",
            translation_placeholders={"target_type": str(plan.target_type)},
        )
    rt.scheduler.sleep.validate_plan(plan)
    return plan


@websocket_api.websocket_command(
    {probatio.Required("type"): f"{DOMAIN}/sleep/plan_upsert", probatio.Required("plan"): dict}
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_sleep_plan_upsert(
    hass: HomeAssistant, connection: Connection, msg: dict[str, Any]
) -> None:
    """Create or replace a sleep plan and say which rotations it leaves no minute to run."""
    rt = _rt(hass)
    plan = await rt.scheduler.sleep.upsert_plan(await _validated_plan(rt, msg["plan"]))
    connection.send_result(msg["id"], {"plan": plan.to_dict(), "never_runs": wire.never_runs(rt)})


@websocket_api.websocket_command(
    {probatio.Required("type"): f"{DOMAIN}/sleep/plan_preview", probatio.Required("plan"): dict}
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_sleep_plan_preview(
    hass: HomeAssistant, connection: Connection, msg: dict[str, Any]
) -> None:
    """Return the sleep figures as if the plan were stored; nothing is stored."""
    rt = _rt(hass)
    plan = await _validated_plan(rt, msg["plan"])
    with rt.scheduler.sleep.trial(plan):
        result = {
            "frames": [wire.frame_sleep(rt, device_id) for device_id in rt.frames],
            "never_runs": wire.never_runs(rt),
        }
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {probatio.Required("type"): f"{DOMAIN}/sleep/plan_delete", probatio.Required("plan_id"): str}
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_sleep_plan_delete(
    hass: HomeAssistant, connection: Connection, msg: dict[str, Any]
) -> None:
    """Delete a sleep plan."""
    await _rt(hass).scheduler.sleep.delete_plan(msg["plan_id"])
    connection.send_result(msg["id"], {})


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{DOMAIN}/sleep/plan_enable",
        probatio.Required("plan_id"): str,
        probatio.Required("enabled"): bool,
    }
)
@websocket_api.async_response
async def ws_sleep_plan_enable(
    hass: HomeAssistant, connection: Connection, msg: dict[str, Any]
) -> None:
    """Switch a plan on or off. Open to every user: it can only start or end sleep."""
    await _rt(hass).scheduler.sleep.set_plan_enabled(msg["plan_id"], msg["enabled"])
    connection.send_result(msg["id"], {})


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{DOMAIN}/sleep/away",
        probatio.Required("until"): probatio.Any(str, None),
    }
)
@websocket_api.async_response
async def ws_sleep_away(hass: HomeAssistant, connection: Connection, msg: dict[str, Any]) -> None:
    """Put the whole home to sleep until a return time, or end that away hold."""
    sleep = _rt(hass).scheduler.sleep
    if msg["until"] is None:
        await sleep.remove_holds(HOME, "away")
        connection.send_result(msg["id"], {})
        return
    until = dt_util.parse_datetime(msg["until"])
    if until is None:
        raise ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key="invalid_time",
            translation_placeholders={"value": str(msg["until"])},
        )
    hold = await sleep.add_hold(HOME, until, "away")
    connection.send_result(msg["id"], {"hold": hold.to_dict()})


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{DOMAIN}/sleep/wake",
        probatio.Optional("device_id"): str,
        probatio.Optional("place_id"): str,
    }
)
@websocket_api.async_response
async def ws_sleep_wake(hass: HomeAssistant, connection: Connection, msg: dict[str, Any]) -> None:
    """End every hold that reaches a frame, a place or the whole home; plans stay."""
    rt = _rt(hass)
    if "device_id" in msg:
        _require_frame(rt, msg["device_id"])
        await rt.scheduler.sleep.wake(("frame", msg["device_id"]))
    elif "place_id" in msg:
        await _require_place(rt, msg["place_id"])
        await rt.scheduler.sleep.wake(("place", msg["place_id"]))
    else:
        await rt.scheduler.sleep.wake(HOME)
    connection.send_result(msg["id"], {})


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{DOMAIN}/sleep/nobody_home",
        probatio.Optional("device_ids"): [str],
        probatio.Optional("persons"): [str],
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_sleep_nobody_home(
    hass: HomeAssistant, connection: Connection, msg: dict[str, Any]
) -> None:
    """Set which frames pause while nobody is home and which persons count; each list replaces."""
    rt = _rt(hass)
    for device_id in msg.get("device_ids", []):
        _require_frame(rt, device_id)
    for person in msg.get("persons", []):
        if not valid_entity_id(person) or not person.startswith("person."):
            raise ServiceValidationError(
                translation_domain=DOMAIN,
                translation_key="invalid_person",
                translation_placeholders={"person": person},
            )
    await rt.scheduler.sleep.set_nobody_home(msg.get("device_ids"), msg.get("persons"))
    connection.send_result(msg["id"], wire.nobody_home_record(rt, admin=True))


@websocket_api.websocket_command({probatio.Required("type"): f"{DOMAIN}/sleep/entity_ids"})
@callback
def ws_sleep_entity_ids(hass: HomeAssistant, connection: Connection, msg: dict[str, Any]) -> None:
    """Return the registered ids of the sleep entities, named in the server's language."""
    rt = _rt(hass)
    entry_id = next(
        e.entry_id
        for e in hass.config_entries.async_loaded_entries(DOMAIN)
        if getattr(e, "runtime_data", None) is rt
    )
    registry = er.async_get(hass)

    def find(platform: str, unique_id: str) -> str | None:
        return registry.async_get_entity_id(platform, DOMAIN, unique_id)

    plans = {p.id: find("switch", f"{entry_id}_plan_{p.id}") for p in rt.scheduler.sleep.plans()}
    connection.send_result(
        msg["id"],
        {
            "home": find("switch", f"{entry_id}_sleep"),
            "plans": {plan_id: entity_id for plan_id, entity_id in plans.items() if entity_id},
            "frames": {
                device_id: {
                    "sleep": find("switch", f"{device_id}_sleep"),
                    "asleep": find("binary_sensor", f"{device_id}_asleep"),
                }
                for device_id in rt.frames
            },
        },
    )
