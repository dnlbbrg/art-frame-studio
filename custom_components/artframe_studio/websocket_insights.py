"""Websocket commands and the wire state of the fitting slideshow's facts."""

from __future__ import annotations

from datetime import date
from typing import Any

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
import probatio

from .const import DOMAIN
from .insight_reader import async_wanted
from .insights import candidates
from .insights_model import OwnDay
from .runtime import ArtFrameRuntime
from .websocket_common import Connection, _is_admin, _rt

MAX_OWN_DAYS = 30
NAME_MAX = 60
# A leap year, so 29 February is a day.
_LEAP_YEAR = 2000


def empty_state() -> dict[str, Any]:
    """Return the state while nothing is set up."""
    return {
        "entity_id": None,
        "entity_name": None,
        "state": "off",
        "resumes_at": None,
        "total": 0,
        "read": 0,
        "failed": 0,
        "days": [],
        "candidates": [],
    }


async def async_insights_state(
    hass: HomeAssistant, rt: ArtFrameRuntime, admin: bool
) -> dict[str, Any]:
    """Return InsightsState; the entity id and the choice of entities are for admins."""
    insights = rt.insights
    status = insights.status(await async_wanted(rt.scheduler))
    entity = hass.states.get(insights.entity_id) if insights.entity_id else None
    return {
        **status,
        "entity_id": insights.entity_id if admin else None,
        "entity_name": entity.name if entity else None,
        "days": [d.to_dict() for d in insights.days],
        "candidates": candidates(hass) if admin else [],
    }


def _invalid(key: str) -> ServiceValidationError:
    return ServiceValidationError(translation_domain=DOMAIN, translation_key=key)


async def _own_days(rt: ArtFrameRuntime, items: list[dict[str, Any]]) -> list[OwnDay]:
    if len(items) > MAX_OWN_DAYS:
        raise _invalid("own_days_too_many")
    albums = {a.id for a in await rt.library.albums()}
    # A day whose album was deleted later stays saveable, or one such day would block the list.
    kept = {(d.id, d.album_id) for d in rt.insights.days}
    days: list[OwnDay] = []
    for item in items:
        day = OwnDay(**{"year": None, **item, "name": item["name"].strip()})
        try:
            date(_LEAP_YEAR, day.month, day.day)
            if day.year is not None:
                date(day.year, day.month, min(day.day, 28))
        except ValueError, OverflowError:
            raise _invalid("own_day_invalid") from None
        if not day.id or not 0 < len(day.name) <= NAME_MAX or any(d.id == day.id for d in days):
            raise _invalid("own_day_invalid")
        if day.album_id not in albums and (day.id, day.album_id) not in kept:
            raise _invalid("unknown_album")
        days.append(day)
    return days


@websocket_api.websocket_command({probatio.Required("type"): f"{DOMAIN}/insights/get"})
@websocket_api.async_response
async def ws_insights_get(hass: HomeAssistant, connection: Connection, msg: dict[str, Any]) -> None:
    """Return InsightsState."""
    state = await async_insights_state(hass, _rt(hass), _is_admin(connection))
    connection.send_result(msg["id"], state)


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{DOMAIN}/insights/configure",
        probatio.Required("entity_id"): probatio.Any(str, None),
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_insights_configure(
    hass: HomeAssistant, connection: Connection, msg: dict[str, Any]
) -> None:
    """Choose the AI Task entity that looks at the pictures, or none."""
    rt = _rt(hass)
    entity_id = msg["entity_id"]
    if entity_id is not None and all(c["entity_id"] != entity_id for c in candidates(hass)):
        raise _invalid("ai_entity_unsupported")
    await rt.insights.configure(entity_id)
    connection.send_result(msg["id"], await async_insights_state(hass, rt, admin=True))


@websocket_api.websocket_command(
    {
        probatio.Required("type"): f"{DOMAIN}/insights/set_days",
        probatio.Required("days"): [
            {
                probatio.Required("id"): str,
                probatio.Required("name"): str,
                probatio.Required("month"): int,
                probatio.Required("day"): int,
                probatio.Optional("year"): probatio.Any(
                    None, probatio.All(int, probatio.Range(min=1, max=9999))
                ),
                probatio.Required("album_id"): str,
            }
        ],
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_insights_set_days(
    hass: HomeAssistant, connection: Connection, msg: dict[str, Any]
) -> None:
    """Replace the household's own days."""
    rt = _rt(hass)
    await rt.insights.set_days(await _own_days(rt, msg["days"]))
    connection.send_result(msg["id"], await async_insights_state(hass, rt, admin=True))
