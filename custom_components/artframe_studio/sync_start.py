"""Start of the frame syncs: begin each one, then repair and merge the frame copies."""

from __future__ import annotations

import asyncio
from collections.abc import Callable, Coroutine
from functools import partial
from typing import TYPE_CHECKING, Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.importlib import async_import_module

from .const import DOMAIN
from .runtime import ArtFrameConfigEntry, ArtFrameRuntime

if TYPE_CHECKING:
    from .bluetooth_client import FrameBluetooth


async def _start_syncs(
    hass: HomeAssistant, entry: ArtFrameConfigEntry, runtime: ArtFrameRuntime
) -> None:
    """Start every frame sync, then repair and merge the frame copies of library pictures."""
    await _start_bluetooth(hass, runtime)
    for sync in runtime.syncs.values():
        entry.async_on_unload(await sync.async_start())
    merge = (await async_import_module(hass, f"{__package__}.frame_dedupe")).merge_frame_copies
    entry.async_create_background_task(
        hass, _repair_then_merge(hass, runtime, merge), f"{DOMAIN} merge frame copies"
    )
    await (await async_import_module(hass, f"{__package__}.library_tidy")).async_start(
        hass, entry, runtime
    )


async def _start_bluetooth(hass: HomeAssistant, runtime: ArtFrameRuntime) -> None:
    """Give every frame its Bluetooth when Home Assistant has some; optional like the app login."""
    if "bluetooth" not in hass.config.components:
        return
    client = await async_import_module(hass, f"{__package__}.bluetooth_client")
    for device_id, queue in runtime.queues.items():
        queue.bluetooth = link = client.FrameBluetooth(hass, device_id, runtime.app)
        fetches = runtime.app is not None and runtime.frames[device_id].fetches_on_wake
        runtime.coordinators[device_id].use_bluetooth(
            link.battery, partial(_reaches, link) if fetches else bool
        )


def _reaches(link: FrameBluetooth) -> bool:
    return link.reachable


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
