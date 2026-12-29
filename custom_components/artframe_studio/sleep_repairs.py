"""Repairs about sleep: rotations that never run and quiet hours that widened."""

from __future__ import annotations

from homeassistant.core import HomeAssistant, callback

from .models_schedule import Rotation
from .repairs import (
    async_clear_never_runs,
    async_raise_never_runs,
    async_raise_quiet_hours_widened,
)
from .runtime import ArtFrameConfigEntry, ArtFrameRuntime
from .texts import server_text

# What the repair text says for a slideshow that has no name and no album to borrow one from:
# keys of texts.server_text, which answers in the language of the server.
SOURCE_LABELS = {"library": "repair_source_library", "frame": "repair_source_frame"}
NO_ALBUM = "repair_source_no_album"


def _rotation_label(hass: HomeAssistant, albums: dict[str, str], rotation: Rotation) -> str:
    """Name a rotation like the panel does: its own name, else its album, never its id."""
    return (
        rotation.name
        or albums.get(rotation.album_id)
        or server_text(hass, SOURCE_LABELS.get(rotation.source, NO_ALBUM))
    )


async def _start_sleep(
    hass: HomeAssistant, entry: ArtFrameConfigEntry, runtime: ArtFrameRuntime
) -> None:
    """Keep the repairs about sleep current and raise the one about migrated quiet hours.

    The album names are read each time the repairs are synced, so a new, renamed or deleted
    album shows in the text at the next change of a rotation or plan.
    """
    scheduler = runtime.scheduler
    raised: set[str] = set()

    @callback
    def sync_never_runs() -> None:
        albums = runtime.library.album_names()
        dead: dict[str, tuple[str, list[str]]] = {}
        for rotation in scheduler.rotations():
            if not rotation.runs:
                continue
            frames = [
                runtime.frames[d].name
                for d in scheduler.targets_of(rotation)
                if d in runtime.frames and scheduler.never_runs(rotation, d)
            ]
            if frames:
                dead[rotation.id] = (_rotation_label(hass, albums, rotation), frames)
        for rotation_id in raised - dead.keys():
            async_clear_never_runs(hass, rotation_id)
        for rotation_id, (label, frames) in dead.items():
            async_raise_never_runs(hass, rotation_id, label, ", ".join(frames))
        raised.clear()
        raised.update(dead)

    entry.async_on_unload(scheduler.async_add_listener(sync_never_runs))
    entry.async_on_unload(scheduler.sleep.async_add_listener(sync_never_runs))
    sync_never_runs()
    _raise_widened(hass, runtime, runtime.library.album_names())


def _raise_widened(hass: HomeAssistant, runtime: ArtFrameRuntime, albums: dict[str, str]) -> None:
    """Warn once when migrated quiet hours now also silence another rotation of the same frame."""
    scheduler = runtime.scheduler
    plans: list[str] = []
    others: list[str] = []
    for plan in scheduler.sleep.migrated:
        frames = scheduler.sleep.frames_of((plan.target_type, plan.target_id))
        hit = [
            r
            for r in scheduler.rotations()
            if r.runs and r.id != plan.origin_rotation_id and frames & set(scheduler.targets_of(r))
        ]
        if hit and plan.enabled:
            origin = next(
                (r for r in scheduler.rotations() if r.id == plan.origin_rotation_id), None
            )
            plans.append(_rotation_label(hass, albums, origin) if origin else plan.id)
            others.extend(_rotation_label(hass, albums, r) for r in hit)
    if plans:
        async_raise_quiet_hours_widened(
            hass, ", ".join(dict.fromkeys(plans)), ", ".join(dict.fromkeys(others))
        )
