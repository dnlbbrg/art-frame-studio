"""The repair that names a slideshow waiting for a condition entity Home Assistant does not have."""

from __future__ import annotations

from homeassistant.core import HomeAssistant, callback

from .offline_repairs import async_start_offline_repairs
from .repairs import async_clear_condition_missing, async_raise_condition_missing
from .runtime import ArtFrameConfigEntry, ArtFrameRuntime
from .sleep_repairs import _rotation_label, _start_sleep


async def async_start_repairs(
    hass: HomeAssistant, entry: ArtFrameConfigEntry, runtime: ArtFrameRuntime
) -> None:
    """Start every repair that follows a state: sleep, conditions and offline frames."""
    await _start_sleep(hass, entry, runtime)
    await _start_condition_repairs(hass, entry, runtime)
    async_start_offline_repairs(hass, entry, runtime)


async def _start_condition_repairs(
    hass: HomeAssistant, entry: ArtFrameConfigEntry, runtime: ArtFrameRuntime
) -> None:
    """Keep one repair per broken condition: raised when it turns broken, cleared when it heals.

    The repair also goes with the condition or the slideshow. A condition that is merely not
    holding is no fault, and Home Assistant starting is not a fault either: the engine reports
    broken only once Home Assistant has started.

    The album names are read each time, so a new, renamed or deleted album shows in the text.
    """
    scheduler = runtime.scheduler
    engine = scheduler.conditions
    if engine is None:
        return
    raised: set[tuple[str, int]] = set()

    @callback
    def sync() -> None:
        albums = runtime.library.album_names()
        broken: dict[tuple[str, int], tuple[str, str]] = {}
        for rotation in scheduler.rotations():
            for condition in engine.status(rotation).conditions:
                if condition.broken:
                    entity_id = rotation.conditions[condition.index].entity_id or ""
                    broken[rotation.id, condition.index] = (
                        _rotation_label(hass, albums, rotation),
                        entity_id,
                    )
        for rotation_id, index in raised - broken.keys():
            async_clear_condition_missing(hass, rotation_id, index)
        for (rotation_id, index), (label, entity_id) in broken.items():
            async_raise_condition_missing(hass, rotation_id, index, label, entity_id)
        raised.clear()
        raised.update(broken)

    entry.async_on_unload(scheduler.async_add_listener(sync))
    entry.async_on_unload(engine.async_add_listener(sync))
    sync()
