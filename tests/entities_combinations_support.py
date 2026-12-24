"""Fakes and setup helpers for the entities combination matrix.

The runtime here is a thin stand-in: frames are read through the real FrameHandle, frame
settings change through the real ArtFrameRuntime.async_update_frame, and rotations live in
the real RotationScheduler. Only the cloud facing parts (status coordinator, delivery queue,
OpenAPI commands, library albums, request budget) are fakes.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
import logging
from typing import Any

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.storage import Store
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator
from homeassistant.setup import async_setup_component
from pytest_homeassistant.common import MockConfigEntry

from custom_components.artframe_studio.api.limiter import RequestLimiter
from custom_components.artframe_studio.const import DOMAIN
from custom_components.artframe_studio.entity import PLATFORMS
from custom_components.artframe_studio.models import (
    Album,
    AlbumEntry,
    Delivery,
    DeliveryPhase,
    FrameInfo,
    FrameStatus,
    ReportedImage,
)
from custom_components.artframe_studio.models_schedule import Rotation
from custom_components.artframe_studio.runtime import ArtFrameRuntime, FrameHandle
from custom_components.artframe_studio.scheduler import RotationScheduler
from tests.sleep_support import make_sleep

NOW = datetime(2026, 12, 10, 12, 0, tzinfo=UTC)
DEVICE_ID = "AA00000000M1"

# Platform of every entity key the integration can create (unique id suffix -> domain).
DOMAIN_OF = {
    "battery": "sensor",
    "battery_runtime": "sensor",
    "album_count": "sensor",
    "last_change": "sensor",
    "delivery_state": "sensor",
    "firmware": "sensor",
    "display_mode": "sensor",
    "data_age": "sensor",
    "online": "binary_sensor",
    "orientation": "select",
    "rotation_album": "select",
    "rotation_interval": "number",
    "rotation": "switch",
    "sleep": "switch",
    "asleep": "binary_sensor",
    "next": "button",
    "previous": "button",
    "flip": "button",
    "current": "image",
    "image": "event",
}


class MatrixCoordinator(DataUpdateCoordinator[FrameStatus]):
    """Status coordinator that never polls; tests set data and success by hand."""

    def __init__(self, hass: HomeAssistant, entry: MockConfigEntry, status: FrameStatus) -> None:
        super().__init__(hass, logging.getLogger(__name__), config_entry=entry, name="matrix")
        self.data = status
        self.cached: bytes | None = b"\xff\xd8jpeg"
        self.album: list[AlbumEntry] | None = []
        self.refreshes = 0
        self.frame: FrameInfo | None = None

    async def async_request_refresh(self) -> None:
        self.refreshes += 1


class MatrixQueue:
    """Delivery queue with settable current delivery and history."""

    def __init__(self) -> None:
        self.current_delivery: Delivery | None = None
        self.past: list[Delivery] = []
        self._listeners: list[Callable[[Delivery], None]] = []
        self.frame: FrameInfo | None = None

    def current(self) -> Delivery | None:
        return self.current_delivery

    def history(self) -> list[Delivery]:
        return self.past

    def show_until(self) -> None:
        return None

    def temporary(self) -> None:
        return None

    def note_turn(self, before: int) -> None:
        """A turn sends nothing here."""

    def async_add_listener(self, listener: Callable[[Delivery], None]) -> Callable[[], None]:
        self._listeners.append(listener)
        return lambda: self._listeners.remove(listener)

    def async_add_loaded_listener(self, listener: Callable[[], None]) -> Callable[[], None]:
        return lambda: None

    def emit(self, delivery: Delivery) -> None:
        for listener in list(self._listeners):
            listener(delivery)


class MatrixLibrary:
    """Library with a mutable album list."""

    def __init__(self) -> None:
        self.album_list: list[Album] = []

    def count(self) -> int:
        return 0

    async def albums(self) -> list[Album]:
        return list(self.album_list)

    def set_albums(self, *names_by_id: tuple[str, str]) -> None:
        self.album_list = [Album(i, n, None, [], NOW) for i, n in names_by_id]


class MatrixOpenApi:
    """Records next/previous commands; raises `error` when set."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, str]] = []
        self.error: Exception | None = None

    async def next(self, device_id: str) -> None:
        if self.error:
            raise self.error
        self.calls.append(("next", device_id))

    async def previous(self, device_id: str) -> None:
        if self.error:
            raise self.error
        self.calls.append(("previous", device_id))


class BudgetLimiter(RequestLimiter):
    """Every enabled rotation costs `cost` requests a day (the share is 1000)."""

    def __init__(self, hass: HomeAssistant) -> None:
        super().__init__(hass, 1000)
        self.cost = 0

    @staticmethod
    def base_load(frames: int) -> int:
        return 0

    def rotation_load(
        self, rotations: list[Rotation], frames: int, today: Any = None, zone: Any = None
    ) -> int:
        return sum(self.cost * frames for r in rotations if r.enabled)


class NoPlaces:
    async def list(self) -> list[Any]:
        return []


@dataclass
class MatrixRuntime:
    """Attributes the entities and ArtFrameRuntime.async_update_frame read."""

    frames: dict[str, FrameInfo]
    coordinators: dict[str, MatrixCoordinator]
    queues: dict[str, MatrixQueue]
    scheduler: RotationScheduler
    settings_store: Store[dict[str, dict[str, Any]]]
    library: MatrixLibrary
    limiter: BudgetLimiter
    openapi: MatrixOpenApi = field(default_factory=MatrixOpenApi)
    readings: None = None
    app: None = None
    app_connection: str = "none"
    settings_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    syncs: dict[str, Any] = field(default_factory=dict)

    # The real setter: validation, mounting_for and worker updates are under test too.
    check_frame_update = ArtFrameRuntime.check_frame_update
    async_update_frame = ArtFrameRuntime.async_update_frame
    battery_estimate = ArtFrameRuntime.battery_estimate

    def handles(self) -> list[FrameHandle]:
        return [FrameHandle(self, device_id) for device_id in self.frames]  # type: ignore[arg-type]

    async def async_shutdown(self) -> None:
        """The fakes own no workers."""


def status(
    device_id: str = DEVICE_ID,
    *,
    online: bool | None = True,
    battery: int | None = 77,
    display_mode: int | None = 1,
    firmware: str | None = "1.2.3",
    object_key: str | None = "img/a.jpg",
    observed_at: datetime = NOW,
) -> FrameStatus:
    reported = (
        ReportedImage(object_key, f"https://x/{object_key}?sig=1", observed_at, shown_since=NOW)
        if object_key
        else None
    )
    return FrameStatus(
        device_id=device_id,
        online=online,
        battery=battery,
        display_mode=display_mode,
        firmware=firmware,
        reported=reported,
        observed_at=observed_at,
    )


async def setup(
    hass: HomeAssistant, frame: FrameInfo, frame_status: FrameStatus
) -> tuple[MockConfigEntry, MatrixRuntime]:
    """Load every platform for one frame the way the real entry setup forwards them."""
    # The manifest dependencies are not under test and the frontend package is not installed.
    hass.config.components.update({"frontend", "panel_custom", "media_source", "websocket_api"})
    assert await async_setup_component(hass, "http", {})
    entry = MockConfigEntry(domain=DOMAIN, data={}, entry_id="hub")
    entry.add_to_hass(hass)
    dr.async_get(hass).async_get_or_create(
        config_entry_id=entry.entry_id, identifiers={(DOMAIN, entry.entry_id)}, name="Hub"
    )
    library = MatrixLibrary()
    limiter = BudgetLimiter(hass)
    queues: dict[str, MatrixQueue] = {frame.device_id: MatrixQueue()}
    rotations_store = Store(hass, 1, "artframe_studio.matrix_rotations")
    scheduler = RotationScheduler(
        hass,
        rotations_store,
        queues,  # type: ignore[arg-type]
        library,  # type: ignore[arg-type]
        limiter,
        NoPlaces(),  # type: ignore[arg-type]
        sleep=make_sleep(hass, rotations_store, NoPlaces(), queues),
        daily_share=1000,
    )
    runtime = MatrixRuntime(
        frames={frame.device_id: frame},
        coordinators={frame.device_id: MatrixCoordinator(hass, entry, frame_status)},
        queues=queues,
        scheduler=scheduler,
        settings_store=Store(hass, 1, "artframe_studio.matrix_settings"),
        library=library,
        limiter=limiter,
    )
    hass.config.components.add(DOMAIN)
    entry.mock_state(hass, ConfigEntryState.LOADED)
    entry.runtime_data = runtime
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    await hass.async_block_till_done()
    return entry, runtime


def registry_by_key(hass: HomeAssistant, device_id: str) -> dict[str, er.RegistryEntry]:
    """Return the frame's registry entries keyed by unique id suffix."""
    prefix = f"{device_id}_"
    return {
        e.unique_id.removeprefix(prefix): e
        for e in er.async_get(hass).entities.values()
        if e.unique_id.startswith(prefix)
    }


def delivery(
    phase: DeliveryPhase,
    n: int,
    *,
    error: str | None = None,
    updated_at: datetime = NOW,
) -> Delivery:
    return Delivery(
        id=f"d{n}",
        device_id=DEVICE_ID,
        image_id=f"img{n}",
        variant_key="k",
        priority=10,
        phase=phase,
        created_at=NOW,
        updated_at=updated_at,
        source="manual" if n % 2 else "rotation",
        error=error,
    )
