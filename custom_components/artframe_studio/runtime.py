"""Runtime of one loaded config entry, kept in ``entry.runtime_data``.

One dataclass carries everything a loaded entry owns: the API clients, the request
limiter, the library, places, the per-frame coordinators and delivery queues and the
rotation scheduler. Setup (``__init__``), the panel backend (websocket, http, media
source), entities, services and diagnostics all read this one shape.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from dataclasses import dataclass, field, replace
import inspect
import logging
from typing import TYPE_CHECKING, Any, Literal

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .api.app import AppClient
from .api.limiter import RequestLimiter
from .api.openapi import OpenApiClient
from .battery_model import Estimate, generation
from .battery_runtime import estimate
from .const import DEFAULT_DAILY_SHARE, DOMAIN
from .frame_specs import SIZE_CLASSES, colors_for, generation_of
from .models import MOUNTINGS, FrameInfo, Orientation, mounting_for
from .store_data import stored_dict

if TYPE_CHECKING:
    from .battery_store import BatteryReadings
    from .coordinator import FrameCoordinator
    from .delivery import DeliveryQueue
    from .frame_sync import FrameSync
    from .house import HouseWatcher, Resolved
    from .insight_reader import InsightReader
    from .insights import Insights
    from .library import Library
    from .library_tidy import LibraryTidy
    from .places import Places
    from .scheduler import RotationScheduler
    from .shown import ShownSinceStore

_LOGGER = logging.getLogger(__name__)

EDITABLE_FRAME_FIELDS = (
    "name",
    "mounting",
    "mat_percent",
    "contain_background",
    "size_class",
    "frame_color",
)

# Dispatcher signal: the panel backend and the services send SIGNAL_CHANGED(kind, detail)
# after a change of a collection, websocket subscribers push it to the panel. Detail for
# "images" is {"change": upsert|trashed|restored|deleted, "image_ids": [...]}, for
# "frames" optionally {"device_id": ...}; otherwise None.
SIGNAL_CHANGED = f"{DOMAIN}_changed"

# Dispatcher signal: SIGNAL_RUNTIME(runtime) when an entry finished its setup, SIGNAL_RUNTIME(None)
# when it unloaded. Panel subscriptions follow it, so a reload never leaves one on a dead runtime.
SIGNAL_RUNTIME = f"{DOMAIN}_runtime"

# "frame_sync" carries {"device_id": ...}: that frame's copying into the library changed.
# "home" carries {"changed": [device_id, ...]}: floors, areas or labels changed, and these frames'
# name, room or labels with them. "tidy": the library tidy changed its state or progress.
ChangeKind = Literal[
    "images",
    "albums",
    "places",
    "backgrounds",
    "frames",
    "rotations",
    "usage",
    "app_auth",
    "frame_sync",
    "home",
    "tidy",
    "insights",
]
LibraryChange = Literal["upsert", "trashed", "restored", "deleted"]


def battery_generation(frame: FrameInfo) -> str | None:
    """Return "gen1" or "gen2" for the vendor battery figure, None for an unknown model."""
    return generation(frame.model) or (f"gen{frame.generation}" if frame.generation else None)


@dataclass(frozen=True, slots=True)
class FrameHandle:
    """The parts of one frame, read live from the runtime (settings may change)."""

    runtime: ArtFrameRuntime
    device_id: str

    @property
    def frame(self) -> FrameInfo:
        """Return the frame's current facts and settings."""
        return self.runtime.frames[self.device_id]

    @property
    def coordinator(self) -> FrameCoordinator:
        """Return the frame's status coordinator."""
        return self.runtime.coordinators[self.device_id]

    @property
    def queue(self) -> DeliveryQueue:
        """Return the frame's delivery queue."""
        return self.runtime.queues[self.device_id]


@dataclass
class ArtFrameRuntime:
    """Clients, stores and workers of a loaded entry."""

    limiter: RequestLimiter
    openapi: OpenApiClient
    app: AppClient | None
    library: Library
    places: Places
    frames: dict[str, FrameInfo]
    coordinators: dict[str, FrameCoordinator]
    queues: dict[str, DeliveryQueue]
    scheduler: RotationScheduler
    settings_store: Store[dict[str, dict[str, Any]]]
    app_store: Store[dict[str, Any]]
    # What fitting slideshows know, and the task that asks the AI about their pictures.
    insights: Insights
    reader: InsightReader | None = None
    app_tokens: dict[str, Any] = field(default_factory=dict)
    # Key of the app account in the token store (a hash of the email), "" without an account.
    app_key: str = ""
    daily_share: int = DEFAULT_DAILY_SHARE
    # The app login was rejected (repair issue app_auth_failed); albums stay off.
    app_auth_failed: bool = False
    # App email the client was built with (a change needs a reload).
    app_email: str | None = None
    # When each frame's reported image began; saved with a delay like the limiter.
    shown: ShownSinceStore | None = None
    # Battery levels and refresh counts per frame, the input of the runtime forecast.
    readings: BatteryReadings | None = None
    # Per frame: keeps protected library copies of the frame's pictures.
    syncs: dict[str, FrameSync] = field(default_factory=dict)
    # The SwitchBot name per frame and the legacy panel name (frame_settings), the fallbacks
    # of the display name that Home Assistant's name_by_user overrides.
    device_names: dict[str, str] = field(default_factory=dict)
    panel_names: dict[str, str] = field(default_factory=dict)
    # Floors, areas and used labels in HA order, kept current by the house watcher.
    home: dict[str, Any] = field(default_factory=lambda: {"floors": [], "areas": [], "labels": []})
    house: HouseWatcher | None = None
    # The one-time tidy of the library (library_tidy), None until the sync start created it.
    tidy: LibraryTidy | None = None
    # Serialises the load, change and save of settings_store: without it a second update that
    # loads while the first one writes saves the old file back and drops the first change.
    settings_lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    # ------------------------------------------------------------------ frames

    def handles(self) -> list[FrameHandle]:
        """Return a handle per frame."""
        return [FrameHandle(self, device_id) for device_id in self.frames]

    def check_frame_update(self, device_id: str, fields: dict[str, Any]) -> dict[str, Any]:
        """Validate a settings change without applying it; return the fields to write.

        ``orientation`` ("portrait" or "landscape") is accepted as a shorthand that
        turns the mounting by 90 degrees and keeps an upside-down hang.
        """
        frame = self.frames.get(device_id)
        if frame is None:
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="unknown_frame")
        fields = dict(fields)
        orientation: Orientation | None = fields.pop("orientation", None)
        if orientation is not None:
            if orientation not in ("portrait", "landscape"):
                raise ServiceValidationError(
                    translation_domain=DOMAIN, translation_key="invalid_mounting"
                )
            fields.setdefault("mounting", mounting_for(orientation, frame.mounting))
        unknown = set(fields) - set(EDITABLE_FRAME_FIELDS)
        if unknown:
            raise ValueError(f"Not editable: {sorted(unknown)}")
        if "mounting" in fields and fields["mounting"] not in MOUNTINGS:
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="invalid_mounting"
            )
        gen = generation_of(frame)
        model = frame.model or "this frame"
        if "size_class" in fields and fields["size_class"] not in SIZE_CLASSES[gen]:
            raise ServiceValidationError(
                f"size_class {fields['size_class']} does not exist for {model}"
            )
        if "frame_color" in fields and fields["frame_color"] not in colors_for(gen):
            raise ServiceValidationError(
                f"frame_color {fields['frame_color']} does not exist for {model}"
            )
        return fields

    async def async_update_frame(self, device_id: str, **fields: Any) -> FrameInfo:
        """Change a frame's user settings and persist them, all fields or none.

        Validation and the in-memory swap run without a suspension point, so no reader sees
        half of an update; the store write is serialised so concurrent updates never lose one.
        """
        fields = self.check_frame_update(device_id, fields)
        before = self.frames[device_id].mounting
        turned = "mounting" in fields and fields["mounting"] != before
        if "name" in fields:
            self.panel_names[device_id] = fields["name"]
        updated = replace(self.frames[device_id], **fields)
        self.frames[device_id] = updated
        # The workers keep their own reference; the next variant must use the new settings.
        for worker in (self.coordinators.get(device_id), self.queues.get(device_id)):
            if worker is not None:
                worker.frame = updated
        async with self.settings_lock:
            stored = await load_frame_settings(self.settings_store)
            stored[device_id] = {**stored.get(device_id, {}), **fields}
            await self.settings_store.async_save(stored)
        if turned and (sync := self.syncs.get(device_id)) is not None:
            sync.schedule_follow_mounting()
        if turned and (queue := self.queues.get(device_id)) is not None:
            queue.note_turn(before)
        return updated

    def apply_house(self, resolved: dict[str, Resolved]) -> list[str]:
        """Give the frames their resolved name, room and labels; return the ids that changed."""
        changed: list[str] = []
        for device_id, item in resolved.items():
            frame = self.frames.get(device_id)
            if frame is None:
                continue
            updated = replace(
                frame,
                name=item.name,
                name_source=item.name_source,
                area_id=item.area_id,
                label_ids=item.label_ids,
            )
            if updated == frame:
                continue
            changed.append(device_id)
            self.frames[device_id] = updated
            for worker in (self.coordinators.get(device_id), self.queues.get(device_id)):
                if worker is not None:
                    worker.frame = updated
        return changed

    async def async_drop_panel_name(self, device_id: str) -> None:
        """Forget the legacy panel name: the name now lives in Home Assistant."""
        self.panel_names.pop(device_id, None)
        async with self.settings_lock:
            stored = await load_frame_settings(self.settings_store)
            if "name" in stored.get(device_id, {}):
                stored[device_id] = {k: v for k, v in stored[device_id].items() if k != "name"}
                await self.settings_store.async_save(stored)

    # ----------------------------------------------------------------- battery

    def battery_estimate(self, device_id: str, *, planned: bool = True) -> Estimate | None:
        """Forecast how long a frame's battery lasts, None without stored readings.

        ``planned`` adds the refresh rate the scheduler runs; the scheduler itself asks
        without it, because it uses the answer to set that rate.
        """
        frame = self.frames.get(device_id)
        if self.readings is None or frame is None:
            return None
        samples = self.readings.readings(device_id)
        plan = self.scheduler.planned_per_day(device_id) if planned else 0.0
        # shortcut: refresh counts only exist since the store started, so recorder rows
        # (no `until`) switch the observed rate off, upgrade when the store holds 120 days.
        counted = all(s.until is not None for s in samples)
        return estimate(
            samples,
            dt_util.utcnow(),
            refreshes=self.readings.refreshes(device_id) if counted else None,
            planned_refreshes_per_day=plan or None,
            gen=battery_generation(frame),
            last_reading_at=self.readings.last_poll(device_id),
        )

    # ------------------------------------------------------------------ budget

    def set_share(self, share: int) -> None:
        """Apply a new daily request share (options flow) without a reload."""
        self.daily_share = share
        self.limiter.set_share(share)
        self.scheduler.set_share(share)

    @property
    def app_connection(self) -> Literal["none", "ok", "needs_login"]:
        """Panel view of the app account: none set, working, or waiting for a new login."""
        if not self.app_email:
            return "none"
        return "needs_login" if self.app_auth_failed else "ok"

    # ---------------------------------------------------------------- lifecycle

    async def async_flush(self) -> None:
        """Write everything that is saved with a delay (used before a backup and on unload)."""
        await self.limiter.async_save()
        if self.shown is not None:
            await self.shown.async_flush()
        if self.readings is not None:
            await self.readings.async_flush()
        if self.app_tokens and self.app_key:
            await self.app_store.async_save({self.app_key: self.app_tokens})
        # Counters saved with a delay: the sleep manager's skipped changes and the
        # frame-sync download tally (one pacer shared by every frame).
        flushes: list[Callable[[], Any]] = []
        sleep = getattr(self.scheduler, "sleep", None)
        if sleep is not None and hasattr(sleep, "async_flush"):
            flushes.append(sleep.async_flush)
        pacers = {id(p): p for s in self.syncs.values() if (p := getattr(s, "pacer", None))}
        flushes += [p.async_flush for p in pacers.values() if hasattr(p, "async_flush")]
        for flush in flushes:
            await flush()

    async def async_shutdown(self) -> None:
        """Stop every worker, scheduler first so nothing new is queued, then flush."""
        stops: list[tuple[Any, Callable[[], Any]]] = [(self.scheduler, self.scheduler.async_unload)]
        if self.reader is not None:
            stops.append((self.reader, self.reader.stop))
        stops += [(queue, queue.async_unload) for queue in self.queues.values()]
        # After the queues (a strict backup needs the sync), before the coordinators and the flush.
        stops += [(sync, sync.async_stop) for sync in self.syncs.values()]
        stops += [(c, c.async_shutdown) for c in self.coordinators.values()]
        for worker, stop in stops:
            try:
                result = stop()
                if inspect.isawaitable(result):
                    await result
            except Exception:
                # One stuck worker must not leave the others running after an unload.
                _LOGGER.exception("Stopping %s failed", type(worker).__name__)
        await self.async_flush()


type ArtFrameConfigEntry = ConfigEntry[ArtFrameRuntime]


def async_get_runtime(hass: HomeAssistant) -> ArtFrameRuntime:
    """Return the runtime of the loaded config entry.

    shortcut: uses the first loaded entry, one SwitchBot account per HA instance,
    upgrade when several accounts must share one panel.
    """
    for entry in hass.config_entries.async_loaded_entries(DOMAIN):
        runtime: ArtFrameRuntime | None = getattr(entry, "runtime_data", None)
        if runtime is not None:
            return runtime
    raise ServiceValidationError(translation_domain=DOMAIN, translation_key="not_loaded")


def async_find_runtime(hass: HomeAssistant) -> ArtFrameRuntime | None:
    """Return the runtime of the loaded entry, or None when nothing is set up."""
    try:
        return async_get_runtime(hass)
    except ServiceValidationError:
        return None


def async_notify_changed(
    hass: HomeAssistant, kind: ChangeKind, detail: dict[str, Any] | None = None
) -> None:
    """Tell panel subscribers (and entities) that a collection changed."""
    async_dispatcher_send(hass, SIGNAL_CHANGED, kind, detail)


def async_notify_runtime(hass: HomeAssistant, runtime: ArtFrameRuntime | None) -> None:
    """Tell panel subscribers that a runtime started, or (None) that the entry unloaded."""
    async_dispatcher_send(hass, SIGNAL_RUNTIME, runtime)


def async_notify_library(hass: HomeAssistant, change: LibraryChange, image_ids: list[str]) -> None:
    """Tell panel subscribers which library images changed and how."""
    if image_ids:
        async_notify_changed(hass, "images", {"change": change, "image_ids": list(image_ids)})


async def load_frame_settings(store: Store[dict[str, dict[str, Any]]]) -> dict[str, dict[str, Any]]:
    """Return the saved settings by device id; a frame entry that is not an object is dropped."""
    data = stored_dict(await store.async_load(), store.key)
    return {k: v for k, v in data.items() if isinstance(v, dict)}
