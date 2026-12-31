"""Start of the frame syncs: begin each one, then repair and merge the frame copies."""

from __future__ import annotations

import asyncio
from collections.abc import Callable, Coroutine
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.importlib import async_import_module

from .const import DOMAIN
from .runtime import ArtFrameConfigEntry, ArtFrameRuntime


async def _start_syncs(
    hass: HomeAssistant, entry: ArtFrameConfigEntry, runtime: ArtFrameRuntime
) -> None:
    """Start every frame sync, then repair and merge the frame copies of library pictures."""
    for sync in runtime.syncs.values():
        entry.async_on_unload(await sync.async_start())
    merge = (await async_import_module(hass, f"{__package__}.frame_dedupe")).merge_frame_copies
    entry.async_create_background_task(
        hass, _repair_then_merge(hass, runtime, merge), f"{DOMAIN} merge frame copies"
    )
    await (await async_import_module(hass, f"{__package__}.library_tidy")).async_start(
        hass, entry, runtime
    )


async def _resume_queues(hass: HomeAssistant, runtime: ArtFrameRuntime) -> None:
    """Load the deliveries. Bluetooth comes first: one that a restart cut off may need it."""
    await _start_bluetooth(hass, runtime)
    for queue in runtime.queues.values():
        await queue.resume_after_restart()


async def _start_bluetooth(hass: HomeAssistant, runtime: ArtFrameRuntime) -> None:
    """Give first generation frames their Bluetooth when Home Assistant has some.

    Only their commands and the layout of what they send out are known.
    """
    if "bluetooth" not in hass.config.components:
        return
    client = await async_import_module(hass, f"{__package__}.bluetooth_client")
    for device_id, queue in runtime.queues.items():
        if runtime.frames[device_id].fetches_on_wake:
            queue.bluetooth = client.FrameBluetooth(hass, device_id, runtime.app)
            runtime.coordinators[device_id].heard_battery = queue.bluetooth.battery


async def _repair_then_merge(
    hass: HomeAssistant, runtime: ArtFrameRuntime, merge: Callable[..., Coroutine[Any, Any, int]]
) -> None:
    """Turn the wrong frame copies first, then merge, so a wrong copy meets its right twin.

    The merge marker is only set when every frame's repair pass finished; a pass that turns
    copies later (a mounting change) and every backup of a full frame merge again through
    ``merge_copies``.
    """
    # One merge at a time: a turn pass or a backup can finish while the start merge still runs.
    gate = asyncio.Lock()

    async def merge_now() -> None:
        async with gate:
            await merge(hass, runtime, force=True)

    repaired = [await sync.follow_mounting() for sync in runtime.syncs.values()]
    if all(repaired):
        async with gate:
            await merge(hass, runtime)
    for sync in runtime.syncs.values():
        sync.merge_copies = merge_now
