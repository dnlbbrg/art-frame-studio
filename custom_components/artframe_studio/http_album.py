"""The frame's own album listing, cached and shared between the requests that ask for it."""

from __future__ import annotations

import asyncio
import time

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.util.hass_dict import HassKey

from .const import ALBUM_FRESHNESS_SECONDS, DOMAIN
from .models import AlbumEntry
from .runtime import ArtFrameRuntime

DATA_ALBUM_CACHE: HassKey[dict[str, tuple[float, list[AlbumEntry]]]] = HassKey(
    f"{DOMAIN}_panel_album_cache"
)
# One listing in flight per frame: the thumbnails of an album load together, and each one
# that finds the cache expired would otherwise start its own app request.
DATA_ALBUM_READS: HassKey[dict[str, asyncio.Task[list[AlbumEntry]]]] = HassKey(
    f"{DOMAIN}_panel_album_reads"
)


async def async_album_entries(
    hass: HomeAssistant, rt: ArtFrameRuntime, device_id: str, *, fresh: bool = False
) -> list[AlbumEntry]:
    """Return the frame's album, cached for the freshness window.

    Callers that miss the cache share one listing and its error (ApiError); ``fresh`` skips
    the cache and always starts a listing of its own.
    """
    app = rt.app
    if app is None:
        raise ServiceValidationError(translation_domain=DOMAIN, translation_key="album_needs_app")
    cache = hass.data.setdefault(DATA_ALBUM_CACHE, {})
    hit = cache.get(device_id)
    if not fresh and hit and time.monotonic() - hit[0] < ALBUM_FRESHNESS_SECONDS:
        return hit[1]
    reads = hass.data.setdefault(DATA_ALBUM_READS, {})
    task = None if fresh else reads.get(device_id)
    if task is None:

        async def read() -> list[AlbumEntry]:
            entries = await app.list_album(device_id)
            cache[device_id] = (time.monotonic(), entries)
            return entries

        task = hass.async_create_background_task(read(), f"{DOMAIN} album {device_id}")

        def done(finished: asyncio.Task[list[AlbumEntry]]) -> None:
            if reads.get(device_id) is finished:
                del reads[device_id]
            if not finished.cancelled():
                finished.exception()  # marks a failure nobody is waiting for as seen

        # An eager task may be finished already: nothing to share, the await below returns it.
        if not task.done():
            reads[device_id] = task
            task.add_done_callback(done)
    # shield: one request that goes away must not cancel the listing the others wait for.
    return await asyncio.shield(task)
