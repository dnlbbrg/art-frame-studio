"""Art Frame Studio: manage SwitchBot AI Art Frames from Home Assistant.

The workers (coordinator, delivery, scheduler) and the panel backend are imported
lazily inside the setup functions, off the event loop.
"""

from __future__ import annotations

import asyncio
from dataclasses import replace
import logging
from pathlib import Path
from types import ModuleType
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import (
    ConfigEntryAuthFailed,
    ConfigEntryError,
    UnsupportedStorageVersionError,
)
from homeassistant.helpers import (
    config_validation as cv,
    device_registry as dr,
)
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.importlib import async_import_module
from homeassistant.helpers.storage import Store
from homeassistant.helpers.typing import ConfigType

from .api.errors import (
    ApiAuthError,
    ApiClockSkewError,
    ApiError,
)
from .api.limiter import RequestLimiter
from .api.openapi import OpenApiClient
from .app_login import _load_app_tokens, _setup_app
from .app_tokens import app_token_store
from .battery_history import async_backfill
from .battery_model import Estimate
from .battery_store import BatteryReadings
from .capabilities import capabilities_for, generation_for, status_keys
from .condition_repairs import _start_condition_repairs
from .const import (
    CONF_APP_EMAIL,
    CONF_DAILY_SHARE,
    CONF_SECRET,
    CONF_TOKEN,
    DEFAULT_DAILY_SHARE,
    DOMAIN,
    NAME,
    STORAGE_DIR,
)
from .device_list import _list_devices, _remember_devices, cached_devices, clock_skew_not_ready
from .entity import PLATFORMS
from .frame_stepping import frame_stepper, known_album_count
from .house import HouseWatcher, area_name_of, name_fallbacks
from .housekeeping import (
    _budget_repair,
    _start_trash_purge,
    async_remove_config_entry_device,
)
from .insight_setup import async_load_insights, start_reader
from .library import Library
from .migrations import _migrate_panel_names, async_migrate_entry
from .models import Capability, FrameInfo, log_id
from .places import Places
from .repairs import (
    async_clear_library_retained,
    async_clear_store_too_new,
    async_raise_clock_skew,
    async_raise_library_retained,
    async_raise_store_too_new,
)
from .runtime import (
    EDITABLE_FRAME_FIELDS,
    ArtFrameConfigEntry,
    ArtFrameRuntime,
    async_notify_changed,
    async_notify_runtime,
    load_frame_settings,
)
from .services import async_setup_services
from .setup_conditions import make_sleep_and_conditions
from .shown import ShownSinceStore
from .sleep_repairs import _start_sleep
from .starter import async_seed_starter
from .storage import VersionedStore
from .store_removal import _async_remove_stores
from .sync_start import _start_syncs
from .texts import async_load_texts

_LOGGER = logging.getLogger(__name__)

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

__all__ = [
    "DOMAIN",
    "async_migrate_entry",
    "async_remove_config_entry_device",
    "async_remove_entry",
    "async_setup",
    "async_setup_entry",
    "async_unload_entry",
]


async def _lane(hass: HomeAssistant, name: str) -> ModuleType:
    """Import a module of this package on first use, off the event loop."""
    return await async_import_module(hass, f"{__package__}.{name}")


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register everything that belongs to the integration as a whole, once."""
    async_setup_services(hass)
    # Websocket commands, HTTP views, static files and the sidebar panel.
    await (await _lane(hass, "panel")).async_setup(hass)
    return True


async def _build_frames(
    openapi: OpenApiClient,
    devices: list[dict[str, Any]],
    settings: dict[str, dict[str, Any]],
    app_connected: bool,
) -> dict[str, FrameInfo]:
    frames: dict[str, FrameInfo] = {}
    for device in devices:
        device_id = str(device["deviceId"])
        device_type = str(device.get("deviceType", ""))
        keys: set[str] = set()
        if generation_for(device_type) is None:
            # Only unknown models need a live status to learn what they report.
            try:
                keys = status_keys(await openapi.status(device_id))
            except ApiAuthError:
                raise
            except ApiError as err:
                _LOGGER.debug(
                    "No status for %s while building capabilities: %s", log_id(device_id), err
                )
        frame = FrameInfo(
            device_id=device_id,
            name=str(device.get("deviceName") or device_id),
            model=device_type,
            generation=generation_for(device_type),
            firmware=None,
            capabilities=capabilities_for(device_type, None, keys, app_connected),
        )
        saved = {k: v for k, v in settings.get(device_id, {}).items() if k in EDITABLE_FRAME_FIELDS}
        frames[device_id] = replace(frame, **saved)
    return frames


async def _load_frame_stores(
    hass: HomeAssistant, frames: dict[str, FrameInfo]
) -> tuple[ShownSinceStore, BatteryReadings]:
    shown = ShownSinceStore(hass)
    await shown.load(frames)
    readings = BatteryReadings(hass)
    await readings.load(frames)
    return shown, readings


async def _load_library_and_places(hass: HomeAssistant) -> tuple[Library, Places]:
    root = Path(hass.config.path(STORAGE_DIR))
    library = Library(hass, root / "library")
    places = Places(hass, root)
    await library.load()
    await async_seed_starter(hass, library)
    await places.load()
    return library, places


async def _start_house(
    hass: HomeAssistant, entry: ArtFrameConfigEntry, runtime: ArtFrameRuntime
) -> None:
    """Move legacy names into Home Assistant, then follow its areas, floors and labels."""
    await _migrate_panel_names(hass, entry, runtime)
    runtime.house = HouseWatcher(hass, entry.entry_id, runtime)
    await runtime.house.async_start()
    entry.async_on_unload(runtime.house.async_stop)


async def async_setup_entry(hass: HomeAssistant, entry: ArtFrameConfigEntry) -> bool:
    """Set up the entry; a store from a newer version stops it with a repair, never a crash."""
    # Back after the entry was disabled or removed: domain setup ran only once per run.
    await (await _lane(hass, "panel")).async_register_panel(hass)
    try:
        started = await _async_setup_entry(hass, entry)
    except UnsupportedStorageVersionError as err:
        store = err.storage_key.removeprefix(f"{DOMAIN}.")
        async_raise_store_too_new(hass, store)
        raise ConfigEntryError(
            translation_domain=DOMAIN,
            translation_key="store_too_new",
            translation_placeholders={"store": store},
        ) from err
    async_clear_store_too_new(hass)
    return started


async def _async_setup_entry(hass: HomeAssistant, entry: ArtFrameConfigEntry) -> bool:
    """Build clients, stores and workers; they all live in ``entry.runtime_data``."""
    # The logbook lines are built in a callback: their words must be cached by then.
    await async_load_texts(hass)
    coordinator_mod = await _lane(hass, "coordinator")
    scheduler_mod = await _lane(hass, "scheduler")

    share = int(entry.options.get(CONF_DAILY_SHARE, DEFAULT_DAILY_SHARE))
    limiter = RequestLimiter(hass, share)
    openapi = OpenApiClient(
        async_get_clientsession(hass), entry.data[CONF_TOKEN], entry.data[CONF_SECRET], limiter
    )
    settings_store: Store[dict[str, dict[str, Any]]] = VersionedStore(
        hass, "frame_settings", atomic_writes=True
    )
    devices, from_cache = await _list_devices(
        hass, openapi, limiter, share, cached_devices(await load_frame_settings(settings_store))
    )
    app_store = app_token_store(hass)
    app_key, tokens = await _load_app_tokens(app_store, entry.options.get(CONF_APP_EMAIL))
    app, app_auth_failed = await _setup_app(hass, entry, limiter, app_store, tokens)
    try:
        frames = await _build_frames(
            openapi, devices, await load_frame_settings(settings_store), app is not None
        )
    except ApiClockSkewError as err:
        async_raise_clock_skew(hass, err.skew_minutes)
        raise clock_skew_not_ready(err) from err
    except ApiAuthError as err:
        raise ConfigEntryAuthFailed("SwitchBot rejected the token or secret") from err

    library, places = await _load_library_and_places(hass)
    insights = await async_load_insights(hass)

    coordinators: dict[str, Any] = {}
    queues: dict[str, Any] = {}

    def battery(device_id: str) -> int | None:
        coordinator = coordinators.get(device_id)
        status = coordinator.data if coordinator is not None else None
        return status.battery if status is not None else None

    def runtime_estimate(device_id: str) -> Estimate | None:
        # Without the plan: the scheduler uses this to set the plan.
        return runtime.battery_estimate(device_id, planned=False)

    shown, readings = await _load_frame_stores(hass, frames)
    for device_id, frame in frames.items():
        coordinators[device_id] = coordinator_mod.FrameCoordinator(
            hass, entry, frame, openapi, limiter, app=app, shown=shown, readings=readings
        )
    rotations_store, sleep, conditions = await make_sleep_and_conditions(hass, places, frames)
    scheduler = scheduler_mod.RotationScheduler(
        hass,
        rotations_store,
        queues,
        library,
        limiter,
        places,
        sleep=sleep,
        conditions=conditions,
        insights=insights,
        daily_share=share,
        battery=battery,
        runtime=runtime_estimate,
        orientation=lambda device_id: (
            frames[device_id].orientation if device_id in frames else None
        ),
        step=frame_stepper(hass, openapi, coordinators),
        album_count=lambda device_id: known_album_count(coordinators, device_id),
        can_step=lambda device_id: (
            device_id in frames and frames[device_id].supports(Capability.NEXT_PREVIOUS)
        ),
    )
    device_names, panel_names = name_fallbacks(devices, await load_frame_settings(settings_store))
    runtime = ArtFrameRuntime(
        limiter=limiter,
        openapi=openapi,
        app=app,
        library=library,
        places=places,
        frames=frames,
        coordinators=coordinators,
        queues=queues,
        scheduler=scheduler,
        settings_store=settings_store,
        app_store=app_store,
        insights=insights,
        app_tokens=dict(tokens),
        app_key=app_key,
        daily_share=share,
        app_auth_failed=app_auth_failed,
        app_email=entry.options.get(CONF_APP_EMAIL),
        shown=shown,
        readings=readings,
        device_names=device_names,
        panel_names=panel_names,
    )
    entry.runtime_data = runtime
    await _start_workers(hass, entry, runtime, None if from_cache else devices)
    _finish_setup(hass, entry, runtime)
    return True


async def _start_workers(
    hass: HomeAssistant,
    entry: ArtFrameConfigEntry,
    runtime: ArtFrameRuntime,
    new_devices: list[dict[str, Any]] | None,
) -> None:
    """Refresh, load the stores of the workers and start them in the order they depend on.

    ``new_devices`` is the list to remember, None when it came from the saved copy.
    """
    forwarded = False
    try:
        if new_devices is not None:
            await _remember_devices(runtime, new_devices)
        await asyncio.gather(*(c.async_refresh() for c in runtime.coordinators.values()))
        await _build_queues(hass, entry, runtime)
        await _load_scheduler(hass, entry, runtime)
        await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
        forwarded = True
        await _start_house(hass, entry, runtime)
        assert runtime.readings is not None
        await async_backfill(hass, runtime.readings, list(runtime.frames))
        await runtime.places.ensure_defaults(
            list(runtime.frames.values()), lambda d: area_name_of(hass, entry, d)
        )
        for queue in runtime.queues.values():
            await queue.resume_after_restart()
        await _start_syncs(hass, entry, runtime)
        # Last: a tick before the queues loaded their deliveries could submit into the load.
        runtime.scheduler.start()
        start_reader(hass, entry, runtime)
    except BaseException:
        # A half started entry must leave neither platforms nor workers behind for the retry.
        if forwarded:
            await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
        await runtime.async_shutdown()
        raise


def _finish_setup(
    hass: HomeAssistant, entry: ArtFrameConfigEntry, runtime: ArtFrameRuntime
) -> None:
    """Listen for option changes and usage, clear the repairs a working start answers."""
    entry.async_on_unload(entry.add_update_listener(_async_options_updated))
    async_clear_library_retained(hass)
    budget_repair = _budget_repair(hass)
    budget_repair(runtime.limiter.usage_snapshot())
    entry.async_on_unload(runtime.limiter.async_add_listener(budget_repair))
    _start_trash_purge(hass, entry, runtime.library)
    # Panel subscriptions of an earlier run move to this runtime before the frames are pushed.
    async_notify_runtime(hass, runtime)
    async_notify_changed(hass, "frames")


async def _load_scheduler(
    hass: HomeAssistant, entry: ArtFrameConfigEntry, runtime: ArtFrameRuntime
) -> None:
    """Load sleep, then the rotations, and start the sleep repairs.

    The service device is created here, before the platforms load: every frame already names
    it as `via_device`, so frames now read "connected via Art Frame Studio" (release note).
    Sleep loads first because it migrates the old quiet hours out of the rotation store.
    """
    dr.async_get(hass).async_get_or_create(
        config_entry_id=entry.entry_id,
        identifiers={(DOMAIN, entry.entry_id)},
        name=NAME,
        entry_type=dr.DeviceEntryType.SERVICE,
    )
    await runtime.scheduler.sleep.async_load()
    await runtime.scheduler.load()
    await _start_sleep(hass, entry, runtime)
    await _start_condition_repairs(hass, entry, runtime)


async def _build_queues(
    hass: HomeAssistant, entry: ArtFrameConfigEntry, runtime: ArtFrameRuntime
) -> None:
    """Give every frame its library sync and its delivery queue (the queue backs up through it)."""
    delivery_mod = await _lane(hass, "delivery")
    sync_mod = await _lane(hass, "frame_sync")
    pacer = sync_mod.SyncPacer(hass)
    for device_id, frame in runtime.frames.items():
        coordinator = runtime.coordinators[device_id]
        sync = sync_mod.FrameSync(
            hass,
            coordinator,
            runtime.library,
            runtime.app,
            pacer,
            signed_out=runtime.app_auth_failed,
        )
        runtime.syncs[device_id] = sync
        runtime.queues[device_id] = delivery_mod.DeliveryQueue(
            hass, entry, frame, coordinator, runtime.openapi, runtime.app, runtime.library, sync
        )


async def _async_options_updated(hass: HomeAssistant, entry: ArtFrameConfigEntry) -> None:
    """Apply a new daily share in place; a changed app account needs a reload."""
    runtime = entry.runtime_data
    if entry.options.get(CONF_APP_EMAIL) != runtime.app_email:
        hass.config_entries.async_schedule_reload(entry.entry_id)
        return
    share = int(entry.options.get(CONF_DAILY_SHARE, DEFAULT_DAILY_SHARE))
    if share != runtime.daily_share:
        runtime.set_share(share)
        async_notify_changed(hass, "usage")


async def async_unload_entry(hass: HomeAssistant, entry: ArtFrameConfigEntry) -> bool:
    """Stop platforms first, then every worker, then flush the stores."""
    if not await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        return False
    await entry.runtime_data.async_shutdown()
    async_notify_runtime(hass, None)
    # A reload keeps the sidebar item, disabling the integration takes it away.
    if entry.disabled_by is not None:
        (await _lane(hass, "panel")).async_remove_panel(hass)
    return True


async def async_remove_entry(hass: HomeAssistant, entry: ArtFrameConfigEntry) -> None:
    """Tell the user where the kept library lives, so it can be saved or deleted."""
    # Home Assistant drops runtime_data on unload, which runs before removal, so count the
    # image sidecars on disk instead of asking the (gone) library.
    root = Path(hass.config.path(STORAGE_DIR)) / "library"
    count = await hass.async_add_executor_job(lambda: sum(1 for _ in root.glob("??/*/meta.json")))
    async_raise_library_retained(hass, hass.config.path(STORAGE_DIR), count)
    await app_token_store(hass).async_remove()
    await _async_remove_stores(hass, entry)
    (await _lane(hass, "panel")).async_remove_panel(hass)
