"""Fakes for the panel backend tests: the real runtime with a real library and fake workers."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import replace
from datetime import datetime, timedelta
import io
from pathlib import Path
from typing import Any

from aiohttp import FormData
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
from PIL import Image
import pytest
from pytest_homeassistant.common import MockConfigEntry

from custom_components.artframe_studio.const import DOMAIN
from custom_components.artframe_studio.insights import Insights
from custom_components.artframe_studio.library import Library
from custom_components.artframe_studio.models import (
    AlbumEntry,
    Capability,
    FrameInfo,
    FrameStatus,
    LibraryImage,
    Support,
)
from custom_components.artframe_studio.models_schedule import Rotation
from custom_components.artframe_studio.places import Places
from custom_components.artframe_studio.runtime import ArtFrameRuntime
from custom_components.artframe_studio.sleep import SleepManager

from .panel_queue import FakeQueue
from .sleep_support import make_sleep

type Listener = Callable[[], None]


def _listen[T](listeners: list[T], listener: T) -> Callable[[], None]:
    listeners.append(listener)
    return lambda: listeners.remove(listener)


def png(color: tuple[int, int, int] = (200, 30, 30), size: tuple[int, int] = (40, 30)) -> bytes:
    """Return a small PNG."""
    out = io.BytesIO()
    Image.new("RGB", size, color).save(out, "PNG")
    return out.getvalue()


def make_frame(
    device_id: str, *, upload: Support = Support.SUPPORTED, album: Support = Support.SUPPORTED
) -> FrameInfo:
    """Return a frame with the given upload and album support."""
    caps = {c: Support.SUPPORTED for c in Capability}
    caps[Capability.UPLOAD] = upload
    caps[Capability.ALBUM_LIST] = album
    return FrameInfo(
        device_id=device_id,
        name=f"Frame {device_id}",
        model="AI Art Frame 2",
        generation=2,
        firmware="1.0",
        capabilities=caps,
    )


class FakeCoordinator:
    """Holds a status and cached bytes, supports listeners."""

    def __init__(self, status: FrameStatus | None, cached: bytes | None = None) -> None:
        self.data = status
        self.cloud_online = self.data.online if self.data else None
        self.cached = cached
        self.cached_key: str | None = "k1" if cached else None
        self.update_interval = timedelta(minutes=15)
        self.album: list[AlbumEntry] | None = None
        self.polls: list[bool] = []
        self.listeners: list[Callable[[], None]] = []
        self.frame: FrameInfo | None = None

    def set_album(self, entries: list[AlbumEntry]) -> None:
        self.album = entries

    def wake_rhythm(self) -> tuple[datetime, int] | None:
        """No measured wake rhythm, as on a frame with too few battery changes."""
        return None

    async def poll(self, *, confirm: bool = False) -> FrameStatus | None:
        self.polls.append(confirm)
        return self.data

    async def async_shutdown(self) -> None:
        return None

    def async_add_listener(
        self, update_callback: Callable[[], None], context: Any = None
    ) -> Callable[[], None]:
        self.listeners.append(update_callback)
        return lambda: self.listeners.remove(update_callback)

    def push(self, status: FrameStatus) -> None:
        self.data = status
        for listener in list(self.listeners):
            listener()


class FakeScheduler:
    """In-memory rotations."""

    def __init__(self, sleep: SleepManager | None = None) -> None:
        self._rotations: dict[str, Rotation] = {}
        self.listeners: list[Listener] = []
        self.share = 5000
        self.paused: dict[str, datetime] = {}
        self.sleep = sleep  # type: ignore[assignment]
        self.conditions = None

    def changes_per_day(
        self, rotation: Rotation, device_id: str, interval_minutes: int | None = None
    ) -> float:
        return 1440 / (interval_minutes or rotation.interval_minutes)

    def _changed(self) -> None:
        for listener in list(self.listeners):
            listener()

    def rotations(self) -> list[Rotation]:
        return list(self._rotations.values())

    async def fitting_images(self) -> list[LibraryImage]:
        return []

    async def upsert(self, rotation: Rotation) -> Rotation:
        self._rotations[rotation.id] = rotation
        self._changed()
        return rotation

    async def delete(self, rotation_id: str) -> None:
        self._rotations.pop(rotation_id, None)
        self._changed()

    async def set_enabled(self, rotation_id: str, enabled: bool) -> None:
        self._rotations[rotation_id] = replace(self._rotations[rotation_id], enabled=enabled)
        self._changed()

    def async_add_listener(self, listener: Listener) -> Callable[[], None]:
        return _listen(self.listeners, listener)

    def rotation_for_frame(self, device_id: str) -> Rotation | None:
        return next((r for r in self._rotations.values() if r.target_id == device_id), None)

    def next_run_for_frame(self, device_id: str) -> tuple[datetime, Rotation] | None:
        return None

    def reason(self, device_id: str, image_id: str | None = None) -> dict[str, Any] | None:
        return None

    def paused_until(self, device_id: str) -> datetime | None:
        return self.paused.get(device_id)

    async def resume_frame(self, device_id: str) -> None:
        self.paused.pop(device_id, None)

    def next_runs(self) -> dict[str, datetime]:
        return {}

    def set_share(self, share: int) -> None:
        self.share = share

    def targets_of(self, rotation: Rotation) -> list[str]:
        return [rotation.target_id]

    async def preview(self, rotation: Rotation) -> dict[str, int]:
        """Fixed idle load of two frames plus 11 calls per step on the rotation's target."""
        steps = sum(
            1440 // r.interval_minutes * 11
            for r in {**self._rotations, rotation.id: rotation}.values()
            if r.enabled
        )
        return {"projected": 192 + steps, "base_load": 192, "limit": self.share - 500}

    def dwell_of(self, rotation: Rotation, device_id: str) -> timedelta:
        return max(timedelta(minutes=rotation.interval_minutes), timedelta(minutes=15))

    def planned_per_day(self, device_id: str) -> float:
        return sum(
            1440 / r.interval_minutes
            for r in self._rotations.values()
            if r.enabled and r.target_id == device_id
        )

    def planned_changes(
        self, device_id: str, start: datetime, days: int = 7, *, ignore_sleep: bool = False
    ) -> int:
        return round(self.planned_per_day(device_id) * days)

    def never_runs(self, rotation: Rotation, device_id: str) -> bool:
        return False

    def unload(self) -> None:
        return None

    async def async_unload(self) -> None:
        return None


class FakeLimiter:
    """Fixed numbers."""

    def __init__(self) -> None:
        self.listeners: list[Callable[[dict[str, Any]], None]] = []
        self.share = 5000

    def used_today(self) -> int:
        return 120

    def usage_snapshot(self) -> dict[str, Any]:
        return {
            "used": 120,
            "share": self.share,
            "reserve": 500,
            "projected_until_midnight": 900,
            "by_kind": {"status": 100, "confirm": 15, "command": 5, "app": 3},
            "app_calls": 3,
            "hourly": [5] * 24,
            "by_device": {"F1": 80, "F2": 40},
            "history": [{"day": "2026-12-09", "used": 1400, "share": 5000}],
        }

    def async_add_listener(self, listener: Callable[[dict[str, Any]], None]) -> Callable[[], None]:
        return _listen(self.listeners, listener)

    def set_share(self, share: int) -> None:
        self.share = share

    async def async_save(self) -> None:
        return None

    def idle_interval(self) -> timedelta:
        return timedelta(minutes=15)


class FakeApp:
    """Returns a fixed album."""

    def __init__(self, entries: list[AlbumEntry]) -> None:
        self.entries = entries
        self.calls = 0

    async def list_album(self, device_id: str) -> list[AlbumEntry]:
        self.calls += 1
        return self.entries


class FakeOpenApi:
    """Records next and previous."""

    def __init__(self) -> None:
        self.commands: list[tuple[str, str]] = []

    async def next(self, device_id: str) -> None:
        self.commands.append(("next", device_id))

    async def previous(self, device_id: str) -> None:
        self.commands.append(("previous", device_id))


# The panel tests run the real ArtFrameRuntime with these workers plugged in.
type FakeRuntime = ArtFrameRuntime


async def install_runtime(hass: HomeAssistant, tmp_path: Path) -> FakeRuntime:
    """Create a loaded entry whose runtime_data is the real runtime with fake workers."""
    library = Library(hass, tmp_path / "library")
    await library.load()
    places = Places(hass, tmp_path / "places")
    await places.load()
    frames = {"F1": make_frame("F1"), "F2": make_frame("F2")}
    status = FrameStatus("F1", True, 80, None, "1.0", None, dt_util.utcnow())
    sleep = make_sleep(hass, Store(hass, 1, "artframe_studio.test_rotations"), places, frames.keys)
    await sleep.async_load()
    runtime = ArtFrameRuntime(
        limiter=FakeLimiter(),  # type: ignore[arg-type]
        openapi=FakeOpenApi(),  # type: ignore[arg-type]
        app=None,
        library=library,
        places=places,
        frames=frames,
        coordinators={d: FakeCoordinator(status) for d in frames},  # type: ignore[misc]
        queues={d: FakeQueue(d) for d in frames},  # type: ignore[misc]
        scheduler=FakeScheduler(sleep),  # type: ignore[arg-type]
        settings_store=Store(hass, 1, "artframe_studio.test_frame_settings"),
        app_store=Store(hass, 1, "artframe_studio.test_app_tokens"),
        insights=Insights(hass),
    )
    entry = MockConfigEntry(domain=DOMAIN, title="Art", data={})
    entry.add_to_hass(hass)
    entry.runtime_data = runtime
    entry.mock_state(hass, ConfigEntryState.LOADED)
    return runtime


async def setup_panel(hass: HomeAssistant, tmp_path: Path) -> FakeRuntime:
    """Set up http and websocket_api, register commands and views, install a runtime."""
    from homeassistant.setup import async_setup_component  # noqa: PLC0415

    from custom_components.artframe_studio.http import async_register_views  # noqa: PLC0415
    from custom_components.artframe_studio.websocket import (  # noqa: PLC0415
        async_register_commands,
    )

    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, "websocket_api", {})
    async_register_commands(hass)
    async_register_views(hass)
    return await install_runtime(hass, tmp_path)


@pytest.fixture(name="rt")
async def panel_rt(hass: HomeAssistant, tmp_path: Path) -> FakeRuntime:
    """Return the installed fake runtime with views registered."""
    return await setup_panel(hass, tmp_path)


def form(data: bytes, filename: str = "a.png", content_type: str = "image/png") -> FormData:
    body = FormData()
    body.add_field("file", data, filename=filename, content_type=content_type)
    return body
