"""The house around the frames: names, rooms and floors read from Home Assistant's registries.

Everything is read in process (zero cloud requests). A frame's room is its device's area,
else the one area its entities agree on. The order of floors and areas is Home Assistant's
own and is never sorted here, the panel's ``data/house.ts`` orders what it shows.
"""

from __future__ import annotations

from collections.abc import Callable, Iterable
import logging
from typing import TYPE_CHECKING, Any, NamedTuple

from homeassistant.core import Event, HomeAssistant, callback
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import (
    area_registry as ar,
    device_registry as dr,
    entity_registry as er,
    floor_registry as fr,
    label_registry as lr,
)
from homeassistant.helpers.debounce import Debouncer

from .const import DOMAIN
from .runtime import async_notify_changed

if TYPE_CHECKING:
    from homeassistant.config_entries import ConfigEntry
    from homeassistant.util.event_type import EventType

    from .runtime import ArtFrameRuntime

_LOGGER = logging.getLogger(__name__)

PICTURE_PREFIX = "/api/image/serve/"
PICTURE_SIZE = "256x256"
DEBOUNCE_SECONDS = 0.25

EMPTY_HOME: dict[str, list[dict[str, Any]]] = {"floors": [], "areas": [], "labels": []}


class Resolved(NamedTuple):
    """What the panel shows for one frame: display name, where it came from, room, labels."""

    name: str
    name_source: str  # "ha" (name_by_user) | "panel" (legacy frame_settings) | "device"
    area_id: str | None
    label_ids: tuple[str, ...]


def _picture(picture: str | None) -> str | None:
    """Return the area picture as a 256 px image_upload URL, or None for anything else."""
    if not picture or not picture.startswith(PICTURE_PREFIX):
        return None
    parts = picture.split("?", 1)[0].split("/")
    # ["", "api", "image", "serve", image_id, filename]
    if len(parts) != 6 or not parts[4] or not parts[5]:
        return None
    return "/".join([*parts[:5], PICTURE_SIZE])


def _entity_area(hass: HomeAssistant, device_id: str) -> str | None:
    """Return the one area every entity with its own area agrees on, else None."""
    registry = er.async_get(hass)
    areas = {
        entry.area_id
        for entry in er.async_entries_for_device(registry, device_id)
        if entry.area_id is not None
    }
    return next(iter(areas)) if len(areas) == 1 else None


def resolve_frame(
    hass: HomeAssistant,
    entry_id: str,
    device_id: str,
    device_name: str,
    panel_name: str | None = None,
) -> Resolved:
    """Resolve the display name, area and labels of one frame."""
    device = dr.async_get(hass).async_get_device_by_identifier((DOMAIN, device_id), entry_id)
    user_name = (device.name_by_user or "").strip() if device else ""
    if user_name:
        name, source = user_name, "ha"
    elif panel_name and panel_name.strip():
        name, source = panel_name.strip(), "panel"
    else:
        name, source = (device_name or "").strip() or device_id, "device"
    area_id: str | None = None
    label_ids: tuple[str, ...] = ()
    if device is not None:
        areas = ar.async_get(hass)
        area_id = device.area_id if areas.async_get_area(device.area_id or "") else None
        if area_id is None:
            candidate = _entity_area(hass, device.id)
            area_id = candidate if candidate and areas.async_get_area(candidate) else None
        labels = lr.async_get(hass)
        label_ids = tuple(sorted(i for i in device.labels if labels.async_get_label(i)))
    return Resolved(name, source, area_id, label_ids)


def build_home(hass: HomeAssistant, resolved: Iterable[Resolved]) -> dict[str, Any]:
    """Return the ``home`` wire record: every floor and area in HA order, used labels only."""
    used = {label_id for item in resolved for label_id in item.label_ids}
    labels = lr.async_get(hass)
    label_records = []
    for label_id in sorted(used):
        label = labels.async_get_label(label_id)
        if label is not None:
            # The colour is not sent: the panel has one accent.
            label_records.append({"label_id": label_id, "name": label.name, "icon": label.icon})
    return {
        "floors": [
            {"floor_id": f.floor_id, "name": f.name, "icon": f.icon, "level": f.level}
            for f in fr.async_get(hass).async_list_floors()
        ],
        "areas": [
            {
                "area_id": a.id,
                "name": a.name,
                "icon": a.icon,
                "picture": _picture(a.picture),
                "floor_id": a.floor_id,
            }
            for a in ar.async_get(hass).async_list_areas()
        ],
        "labels": label_records,
    }


def async_write_device(
    hass: HomeAssistant,
    entry_id: str,
    device_id: str,
    *,
    name: str | None = None,
    area_id: str | None = None,
    set_name: bool = False,
    set_area: bool = False,
) -> None:
    """Write ``name_by_user`` and or ``area_id`` of the frame's device (admin commands only).

    An empty name clears ``name_by_user``. Everything is validated before the first write.
    """
    registry = dr.async_get(hass)
    device = registry.async_get_device_by_identifier((DOMAIN, device_id), entry_id)
    if device is None:
        raise ServiceValidationError(f"Frame {device_id} has no device in Home Assistant")
    changes: dict[str, Any] = {}
    if set_name:
        changes["name_by_user"] = (name or "").strip() or None
    if set_area:
        if area_id is not None and ar.async_get(hass).async_get_area(area_id) is None:
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="unknown_area")
        changes["area_id"] = area_id
    if changes:
        registry.async_update_device(device.id, **changes)


class HouseWatcher:
    """Keeps ``home`` and the frames' resolved names, rooms and labels current."""

    def __init__(self, hass: HomeAssistant, entry_id: str, runtime: ArtFrameRuntime) -> None:
        self._hass = hass
        self._entry_id = entry_id
        self._runtime = runtime
        self._device_ids: set[str] = set()
        self._entity_ids: set[str] = set()
        self._unsubs: list[Callable[[], None]] = []
        self._debouncer = Debouncer(
            hass,
            _LOGGER,
            cooldown=DEBOUNCE_SECONDS,
            immediate=False,
            function=self._fire,
        )

    @property
    def entry_id(self) -> str:
        """Return the config entry the frames' devices belong to."""
        return self._entry_id

    @property
    def home(self) -> dict[str, Any]:
        """Return the current ``home`` record."""
        return self._runtime.home

    async def async_start(self) -> None:
        """Read the registries once and listen for changes."""
        for device_id, frame in self._runtime.frames.items():
            self._runtime.device_names.setdefault(device_id, frame.name)
        self.refresh()
        hass = self._hass
        # The explicit type: mypy cannot infer one event data type for five different registries.
        listeners: tuple[tuple[EventType[Any], Callable[[Any], bool] | None], ...] = (
            (ar.EVENT_AREA_REGISTRY_UPDATED, None),
            (fr.EVENT_FLOOR_REGISTRY_UPDATED, None),
            (lr.EVENT_LABEL_REGISTRY_UPDATED, None),
            (dr.EVENT_DEVICE_REGISTRY_UPDATED, self._device_filter),
            (er.EVENT_ENTITY_REGISTRY_UPDATED, self._entity_filter),
        )
        for event_type, event_filter in listeners:
            self._unsubs.append(
                hass.bus.async_listen(event_type, self._on_event, event_filter=event_filter)
            )

    async def async_stop(self) -> None:
        """Stop listening and drop a pending refresh."""
        for unsub in self._unsubs:
            unsub()
        self._unsubs.clear()
        self._debouncer.async_shutdown()

    # ------------------------------------------------------------------ events

    @callback
    def _device_filter(self, data: dict[str, Any]) -> bool:
        device_id = data.get("device_id")
        if device_id in self._device_ids:
            return True
        device = dr.async_get(self._hass).async_get(device_id) if device_id else None
        return device is not None and any(
            domain == DOMAIN and ident in self._runtime.frames
            for domain, ident in device.identifiers
        )

    @callback
    def _entity_filter(self, data: dict[str, Any]) -> bool:
        if (
            data.get("entity_id") in self._entity_ids
            or data.get("old_entity_id") in self._entity_ids
        ):
            return True
        entry = er.async_get(self._hass).async_get(data.get("entity_id", ""))
        return entry is not None and entry.device_id in self._device_ids

    @callback
    def _on_event(self, _event: Event[Any]) -> None:
        self._debouncer.async_schedule_call()

    async def _fire(self) -> None:
        changed = self.refresh()
        if changed is not None:
            async_notify_changed(self._hass, "home", {"changed": changed})

    # ------------------------------------------------------------------ reading

    def refresh(self) -> list[str] | None:
        """Re-read every list; return the frames that changed, or None when nothing did."""
        runtime = self._runtime
        devices = dr.async_get(self._hass)
        entities = er.async_get(self._hass)
        self._device_ids.clear()
        self._entity_ids.clear()
        resolved: dict[str, Resolved] = {}
        for device_id, frame in runtime.frames.items():
            resolved[device_id] = resolve_frame(
                self._hass,
                self._entry_id,
                device_id,
                runtime.device_names.get(device_id, frame.name),
                runtime.panel_names.get(device_id),
            )
            device = devices.async_get_device_by_identifier((DOMAIN, device_id), self._entry_id)
            if device is not None:
                self._device_ids.add(device.id)
                self._entity_ids.update(
                    e.entity_id for e in er.async_entries_for_device(entities, device.id)
                )
        home = build_home(self._hass, resolved.values())
        changed = runtime.apply_house(resolved)
        if home == runtime.home and not changed:
            return None
        runtime.home = home
        return changed


def area_name_of(hass: HomeAssistant, entry: ConfigEntry, device_id: str) -> str | None:
    """Return the name of the room a frame is in."""
    area_id = resolve_frame(hass, entry.entry_id, device_id, device_id).area_id
    area = ar.async_get(hass).async_get_area(area_id) if area_id else None
    return area.name if area else None


def name_fallbacks(
    devices: list[dict[str, Any]], settings: dict[str, dict[str, Any]]
) -> tuple[dict[str, str], dict[str, str]]:
    """Return the SwitchBot names and the legacy panel names by device id."""
    ids = {str(d["deviceId"]) for d in devices}
    device_names = {str(d["deviceId"]): str(d.get("deviceName") or d["deviceId"]) for d in devices}
    panel_names = {i: str(v["name"]) for i, v in settings.items() if i in ids and v.get("name")}
    return device_names, panel_names
