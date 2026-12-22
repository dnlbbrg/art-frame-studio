"""Copy every frame's pictures into the library as protected copies.

Two paths, both automatic, and neither changes anything on the frame:

1. The picture each frame reports right now. Its bytes are already in memory
   (``FrameCoordinator.cached``), so this costs no request and no download.
2. Every entry of the frame's own album, only with the app connection. The listing is the
   one the coordinator already makes; each new entry is downloaded once from its presigned
   ``main_url``, paced and capped per day.

Copying sends no frame command, upload or delete. After a new album listing the sweep
(``frame_sweep``) removes what should be off the frame already, with the app client only.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable, Coroutine
from dataclasses import replace
from datetime import datetime
import logging
from typing import TYPE_CHECKING, Any

from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers.event import async_call_later
from homeassistant.util import dt as dt_util

from .api.errors import ApiUnavailableError
from .api.openapi import object_key
from .const import (
    DOMAIN,
    FRAME_SYNC_PAUSE_SECONDS,
    FRAME_SYNC_RETRY_SECONDS,
)
from .coordinator import fetch_bytes
from .frame_sweep import async_sweep
from .frame_sync_copies import CopiesMixin
from .frame_sync_copy import DiskFullSyncError, FrameSyncError, land_picture
from .frame_sync_map import SyncMap
from .frame_sync_pacer import SyncPacer
from .frame_sync_status import StatusMixin
from .frame_sync_tasks import SyncTasks
from .imaging import InvalidImageError, upright
from .library_errors import DiskFullError, LibraryError
from .models import AlbumEntry, FrameOrigin, FrameSyncState, log_id
from .runtime import async_notify_changed, async_notify_library

if TYPE_CHECKING:
    from .coordinator import FrameCoordinator
    from .delivery import DeliveryQueue
    from .library import Library

_LOGGER = logging.getLogger(__name__)


async def _pause(seconds: float) -> None:
    """Wait between background downloads (a module level hook so tests can skip it)."""
    await asyncio.sleep(seconds)


class FrameSync(StatusMixin, CopiesMixin):
    """Keeps a protected library copy of every picture on one frame."""

    def __init__(
        self,
        hass: HomeAssistant,
        coordinator: FrameCoordinator,
        library: Library,
        app: Any | None,
        pacer: SyncPacer | None = None,
        *,
        signed_out: bool = False,
    ) -> None:
        """Create the sync; ``async_load`` reads the map, ``async_start`` begins work.

        ``app`` tells whether whole albums can be read at all. Copying never calls it, it
        reuses the listing the coordinator makes; only the sweep does.
        """
        self._hass = hass
        self._coordinator = coordinator
        self._library = library
        self._app = app
        self._signed_out = signed_out
        self._pacer = pacer or SyncPacer(hass)
        self._tasks = SyncTasks(hass)
        # The frame's delivery queue, set by the queue, to link our own deliveries.
        self.queue: DeliveryQueue | None = None
        self.device_id = coordinator.frame.device_id
        self._map = SyncMap(hass, library, self.device_id)
        self._loaded = False
        self._seen_current = False
        self._album_done = False
        self._failed = 0
        self._failed_at: datetime | None = None
        self._capped = False
        self._running = False
        self._done = 0
        self._total = 0
        self._pass_lock = asyncio.Lock()
        # Held while something is removed from the frame or sent to it, so the two never mix.
        self.frame_lock = asyncio.Lock()
        # One mounting pass at a time; the library lock keeps it apart from imports landing.
        self._follow_lock = asyncio.Lock()
        # Set once the start sequence finished: folds frame copies into the pictures they show.
        self.merge_copies: Callable[[], Coroutine[Any, Any, None]] | None = None
        self._seen_key: str | None = None
        self._seen_album: list[AlbumEntry] | None = None
        self._retry_unsub: CALLBACK_TYPE | None = None
        self._last_state: FrameSyncState | None = None
        self._last_progress = 0.0

    # ------------------------------------------------------------ persistence

    @property
    def pacer(self) -> SyncPacer:
        """The download pacer this frame shares with the others."""
        return self._pacer

    async def async_load(self) -> None:
        """Read the map once."""
        if self._loaded:
            return
        await self._pacer.async_load()
        await self._map.load()
        self._loaded = True

    async def adopt(self, imported: dict[str, str]) -> None:
        """Take over the album map the delivery queue kept before this sync existed."""
        await self._map.adopt(imported)

    # ---------------------------------------------------------------- start

    async def async_start(self) -> CALLBACK_TYPE:
        """Import what the frame shows now, then follow the coordinator. Returns the stop."""
        await self.async_load()
        self.schedule_follow_mounting()
        unsub = self._coordinator.async_add_listener(self._changed)
        self._changed()

        @callback
        def stop() -> None:
            unsub()
            if self._retry_unsub is not None:
                self._retry_unsub()
                self._retry_unsub = None

        return stop

    async def async_stop(self) -> None:
        """End the background work and the retry timer; safe to call again."""
        if self._retry_unsub is not None:
            self._retry_unsub()
            self._retry_unsub = None
        await self._tasks.stop()

    @callback
    def _changed(self) -> None:
        """Start the work a new reported picture or a new album listing calls for."""
        coordinator = self._coordinator
        if coordinator.data is not None and (
            coordinator.cached_key != self._seen_key or not self._seen_current
        ):
            self._seen_key = coordinator.cached_key
            self._tasks.spawn(
                self.import_current(), f"{DOMAIN} frame sync current {self.device_id}"
            )
        album = coordinator.album
        if album is not None and album is not self._seen_album:
            self._seen_album = album
            self._tasks.spawn(
                self._follow_album(album), f"{DOMAIN} frame sync album {self.device_id}"
            )
        self._notify()

    async def _follow_album(self, album: list[AlbumEntry]) -> None:
        """Keep copies of a new album listing, then finish what is left to remove."""
        await self.album_pass(album)
        if self._app is not None and (latest := self._coordinator.album or album):
            await async_sweep(self._app, self, self._coordinator.frame, latest)

    def schedule_follow_mounting(self) -> None:
        """Run ``follow_mounting`` in the background, so a slow or failing pass blocks nothing."""
        self._tasks.spawn(self.follow_mounting(), f"{DOMAIN} frame sync mounting {self.device_id}")

    async def follow_mounting(self) -> bool:
        """Turn this frame's untouched copies to the frame's mounting now. Never raises.

        Runs at start (a change made while Home Assistant was down), when the mounting changes
        and after an import landed under another mounting than the frame has now. Copies
        already upright for it are left alone, so calling it again does nothing. The first pass
        at a quarter turn mounting also records the mounting of copies kept before it was noted.
        A copy that turns into the bytes of another image moves into it. After a pass that
        turned copies ``merge_copies`` runs in the background (the merge of look-alike copies).
        Returns False when a pass failed.
        """
        async with self._follow_lock:
            while True:
                mounting = self._coordinator.frame.mounting
                folded: dict[str, str] = {}
                try:
                    changed: list[str] = []
                    if not self._map.mounting_repaired and mounting in (90, 270):
                        changed = await self._library.record_legacy_mountings(
                            self.device_id, mounting
                        )
                        self._map.mounting_repaired = True
                        await self._map.save()
                    turned = await self._library.turn_frame_copies(self.device_id, mounting, folded)
                    for old, kept in folded.items():
                        await self.repoint(old, kept)
                except Exception:
                    _LOGGER.exception("Could not follow the mounting of %s", log_id(self.device_id))
                    return False
                kept_ids = [i for i in turned if i not in folded]
                async_notify_library(self._hass, "upsert", [*changed, *kept_ids, *folded.values()])
                async_notify_library(self._hass, "trashed", list(folded))
                if folded:  # the kept picture took over the albums of the folded copy
                    async_notify_changed(self._hass, "albums")
                if turned:
                    self._merge_soon()
                if self._coordinator.frame.mounting == mounting:
                    return True

    def _merge_soon(self) -> None:
        if self.merge_copies is not None:
            self._tasks.spawn(self.merge_copies(), f"{DOMAIN} frame sync merge {self.device_id}")

    # ------------------------------------------------------------------ path 1

    async def import_current(self) -> None:
        """Keep a copy of the picture the frame reports, from the bytes already in memory."""
        coordinator = self._coordinator
        if coordinator.data is not None:
            self._seen_current = True
        cached, key = coordinator.cached, coordinator.cached_key
        if cached is None or key is None or self._map.exists(self._map.current.get(key)):
            self._notify()
            return
        origin = FrameOrigin(self.device_id, None, key, dt_util.utcnow())
        try:
            image_id = await self._store_picture(cached, None, origin, link=True)
        except (LibraryError, InvalidImageError, OSError) as err:
            _LOGGER.warning("Could not keep the picture of %s: %s", log_id(self.device_id), err)
            self._fail()
            return
        self._map.current[key] = image_id
        await self._map.save()
        async_notify_library(self._hass, "upsert", [image_id])
        self._notify()

    async def _store_picture(
        self,
        raw: bytes,
        title: str | None,
        origin: FrameOrigin,
        *,
        link: bool,
        strict: bool = False,
    ) -> str:
        """Turn the buffer upright and land it in the library (see ``land_picture``)."""
        mounting = self._coordinator.frame.mounting
        origin = replace(origin, mounting=mounting)
        stored = await self._hass.async_add_executor_job(upright, raw, mounting)
        try:
            return await self._tasks.write(
                land_picture(
                    self._hass,
                    self._library,
                    self.queue,
                    raw,
                    stored,
                    title=title,
                    origin=origin,
                    link=link,
                    strict=strict,
                ),
                f"{DOMAIN} frame sync store {self.device_id}",
            )
        finally:
            # The mounting may have changed while this copy was prepared: turn it like the rest.
            if self._coordinator.frame.mounting != mounting:
                self.schedule_follow_mounting()

    # ------------------------------------------------------------------ path 2

    async def album_pass(self, album: list[AlbumEntry], *, listed: bool = True) -> None:
        """Note what left a new listing (not a retry's cached one), then copy the new entries."""
        async with self._pass_lock:
            if listed:
                async_notify_library(self._hass, "upsert", await self._map.mark_missing(album))
            self._failed = 0
            try:
                await self.import_entries(album, strict=False)
            finally:
                self._album_done = True
                self._notify(force=True)

    async def import_entries(self, entries: list[AlbumEntry], *, strict: bool) -> None:
        """Copy every album entry that has no library copy yet.

        ``strict`` is the backup right before something is deleted: it raises
        FrameSyncError on the first failure, is never paced or capped and accepts only
        protected copies (a linked delivery gets its own copy then, which folds into the
        library picture right after: a backup is no second picture). Background
        passes (not strict) record failures, wait between downloads and stop at the cap.
        """
        todo = [e for e in entries if not self.has_entry(e.album_id, protected=strict)]
        if not strict:
            self._running, self._done, self._total = bool(todo), 0, len(todo)
            self._capped = False
            self._notify(force=True)
        try:
            for entry in todo:
                if not strict and self._pacer.exhausted():
                    self._capped = True
                    return
                try:
                    await self._import_entry(entry, strict=strict)
                except FrameSyncError:
                    if strict:
                        raise
                    self._fail()
                if not strict:
                    self._done += 1
                    self._notify()
            if not strict and not self._failed:
                self._map.synced_at = dt_util.utcnow()
                await self._map.save()
        finally:
            if strict and todo:
                self._merge_soon()
            if not strict:
                self._running = False
                self._notify(force=True)

    async def _import_entry(self, entry: AlbumEntry, *, strict: bool) -> None:
        key = object_key(entry.main_url)
        origin = FrameOrigin(self.device_id, entry.album_id, key, dt_util.utcnow())
        linked = self._map.current.get(key)
        if self._map.exists(linked, protected=strict):
            assert linked is not None
            # The entry shows the copy as it is stored, so it carries the mounting that copy has.
            kept = (
                o.mounting
                for o in self._library.image(linked).origins
                if o.device_id == self.device_id
            )
            origin = replace(origin, mounting=next((m for m in kept if m is not None), None))
            await self._library.add_origin(linked, origin)
            await self._record(entry, linked, key)
            return
        data = await self._download(entry, strict=strict)
        try:
            # Before a delete only a protected copy counts, so a delivery is not linked then.
            image_id = await self._store_picture(
                data, entry.title, origin, link=entry.created_by_api and not strict, strict=strict
            )
        except DiskFullError as err:
            raise DiskFullSyncError(f"no room for album image {entry.album_id}") from err
        except (LibraryError, InvalidImageError, OSError) as err:
            raise FrameSyncError(f"could not store album image {entry.album_id}") from err
        await self._record(entry, image_id, key)

    async def _download(self, entry: AlbumEntry, *, strict: bool) -> bytes:
        try:
            if strict:
                # The backup before an eviction must stay inside the album freshness window.
                self._pacer.count()
                return await fetch_bytes(self._hass, entry.main_url)
            async with self._pacer.lock:
                self._pacer.count()
                try:
                    return await fetch_bytes(self._hass, entry.main_url)
                finally:
                    await _pause(FRAME_SYNC_PAUSE_SECONDS)
        except ApiUnavailableError as err:
            raise FrameSyncError(f"could not download album image {entry.album_id}") from err

    async def _record(self, entry: AlbumEntry, image_id: str, key: str) -> None:
        await self._map.record(
            entry.album_id, image_id, key, entry.image_index, on_frame=entry.on_frame
        )
        async_notify_library(self._hass, "upsert", [image_id])

    # ------------------------------------------------------------------ failure

    def _fail(self) -> None:
        self._failed += 1
        self._failed_at = dt_util.utcnow()
        if self._retry_unsub is None and not self._tasks.stopped:
            self._retry_unsub = async_call_later(
                self._hass, FRAME_SYNC_RETRY_SECONDS, self._retry_due
            )
        self._notify(force=True)

    @callback
    def _retry_due(self, _now: datetime) -> None:
        self._retry_unsub = None
        self._tasks.spawn(self.retry(), f"{DOMAIN} frame sync retry {self.device_id}")

    async def retry(self) -> None:
        """Clear a failure (and a cap from an earlier day), then run a pass again."""
        if self._tasks.stopped:
            return
        if self._retry_unsub is not None:
            self._retry_unsub()
            self._retry_unsub = None
        self._failed = 0
        if self._capped and not self._pacer.exhausted():
            self._capped = False
        await self.import_current()
        if (album := self._coordinator.album) is not None:
            await self.album_pass(album, listed=False)
        self._notify(force=True)
