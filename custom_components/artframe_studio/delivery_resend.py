"""Sending an upload once more when the cloud filed it in the album without selecting it.

Measured on two Gen 1 frames, 2026-12-19 to 2026-12-23: the cloud passed over 29 of about 100
uploads and selected 25 of the 29 uploads that followed one of those. A selection came within two
minutes or never, and without one no wake helps: a frame fetches the selected picture and no other.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta
import logging
from typing import TYPE_CHECKING, Any

from homeassistant.util import dt as dt_util

from .api.errors import ApiError, FrameFullError
from .const import CONFIRM_STEP_TIMEOUT_SECONDS, PRIORITY_MANUAL
from .delivery_late import LateReportMixin
from .frame_delete import FrameRemoval, RemovalError
from .frame_sync_copy import FrameSyncError
from .imaging import InvalidImageError
from .models import AlbumEntry, Delivery, DeliveryPhase, FrameInfo, log_id

if TYPE_CHECKING:
    from .api.app import AppClient
    from .api.app_frame import FrameStorage
    from .coordinator import FrameCoordinator
    from .frame_sync import FrameSync

_LOGGER = logging.getLogger(__name__)

# A delivery that took longer than this to get here was cut off by a restart: its picture is old.
RESEND_WITHIN = timedelta(minutes=15)

type _Found = tuple[FrameRemoval, AlbumEntry, list[AlbumEntry], FrameStorage]


class ResendMixin(LateReportMixin):
    """Takes an upload the cloud passed over out of the album and sends it a second time."""

    _app: AppClient | None
    _coordinator: FrameCoordinator
    _deliveries: dict[str, Delivery]
    _ctx: dict[str, dict[str, Any]]
    sync: FrameSync
    frame: FrameInfo

    if TYPE_CHECKING:

        async def _set(self, delivery: Delivery, **changes: Any) -> Delivery: ...

        def _checkpoint(self, delivery: Delivery) -> None: ...

        async def _list_album(self) -> list[AlbumEntry]: ...

        async def _our_upload(
            self, entries: list[AlbumEntry], variant: bytes
        ) -> AlbumEntry | None: ...

        async def _fetch_open_selection(self) -> bool: ...

        async def _upload(self, delivery: Delivery, variant: bytes) -> Delivery: ...

        def _cloud_selected(self, delivery: Delivery) -> bool: ...

    def _may_resend(self, delivery: Delivery, started_at: datetime) -> bool:
        """Return True when a second upload may help and nothing newer is wanted."""
        ctx = self._ctx[delivery.id]
        return (
            self.frame.fetches_on_wake
            and self._app is not None
            and self._app.calls_to_spare
            # An offline frame gets its wakes only for a selected picture (issue #11), but one that
            # is gone must not use up the calls of the others: only for a picture a person sent.
            and (self.sync.online or delivery.priority >= PRIORITY_MANUAL)
            and not self.sync.map.quiet
            and not ctx.get("resent")
            # Asked for over Bluetooth, the frame may hold the first upload by now.
            and ctx.get("bluetooth_index") is None
            and not self._cloud_selected(delivery)
            and self._nothing_selected_since(ctx.get("baseline_key"))
            # A frame turned meanwhile gets its picture again in the new shape anyway.
            and ctx.get("mounting") == self.frame.mounting
            and dt_util.utcnow() - started_at <= RESEND_WITHIN
            and not any(d.phase is DeliveryPhase.QUEUED for d in self._deliveries.values())
        )

    def _nothing_selected_since(self, baseline: str | None) -> bool:
        """Return True when the last poll was answered and names the picture from before the upload.

        A failed poll says nothing about the selection, and an account that is blocked or out of
        requests could not send the second upload. Another picture is somebody else's choice.
        """
        status = self._coordinator.data
        if not self._coordinator.last_update_success or status is None:
            return False
        key = status.reported.object_key if status.reported else None
        return key == baseline or self._known_key(key)

    async def _resend(
        self, delivery: Delivery, variant: bytes, started_at: datetime
    ) -> Delivery | None:
        """Send the picture a second time; None when the first upload still counts.

        Only the entry this delivery made leaves the album, so no other picture gives way.
        """
        if not self._may_resend(delivery, started_at):
            return None
        async with self.sync.frame_lock:
            found = await self._waiting_upload(delivery, variant)
            if found is None or not self._may_resend(delivery, started_at):
                return None
            # Saved before anything is removed: from here on a restart starts the delivery over
            # (or lets it expire), and it never gets a third upload.
            delivery = await self._set(
                delivery,
                phase=DeliveryPhase.EVICTING,
                work_started_at=dt_util.utcnow(),
                timings={k: v for k, v in delivery.timings.items() if k != "upload"},
                ctx={
                    "resent": True,
                    "upload_sent": False,
                    "confirming": False,
                    "confirm_started": None,
                },
            )
            if await self._take_back(*found):
                # Read after it: somebody may have chosen to keep it until the last moment.
                if found[1].album_id in self.sync.map.kept:
                    await self.sync.map.taken_back(found[1].album_id, delivery.image_id)
                await self._fetch_open_selection()
                if self._ctx[delivery.id].get("cancel") == "cancelled":
                    # A person stopped it, so nothing is on its way to be kept.
                    await self.sync.map.unwant([delivery.image_id])
                self._checkpoint(delivery)
                try:
                    return await self._upload(delivery, variant)
                except FrameFullError:
                    # The album is still full, so the first upload never left it.
                    _LOGGER.debug("No room for a second upload on %s", log_id(delivery.device_id))
            await self._set(
                delivery,
                phase=DeliveryPhase.CONFIRMING,
                ctx={
                    "resent": False,
                    "upload_sent": True,
                    "confirming": True,
                    "confirm_started": started_at.isoformat(),
                },
            )
            return None

    async def _waiting_upload(self, delivery: Delivery, variant: bytes) -> _Found | None:
        """Return this delivery's own album entry when it only waits there, with a safe copy."""
        assert self._app is not None
        before = self._ctx[delivery.id].get("newest_before")
        if before is None:
            return None  # nothing tells an older upload of the same picture from this one
        removal = FrameRemoval(self._app, self.sync, self.frame)
        try:
            async with asyncio.timeout(CONFIRM_STEP_TIMEOUT_SECONDS):
                entry = await self._our_upload(await self._list_album(), variant)
                if entry is None or entry.on_frame or entry.album_id <= before:
                    return None
                await self.sync.import_entries([entry], strict=True)
                # The copy may have taken a while: only what is true now counts.
                album = await self._list_album()
                storage = await removal.storage()
        except (ApiError, FrameSyncError, InvalidImageError, TimeoutError) as err:
            _LOGGER.debug("Upload on %s not looked up: %s", log_id(self.frame.device_id), err)
            return None
        # By its id: the links in a listing are signed anew each time.
        current = next((e for e in album if e.album_id == entry.album_id), None)
        # The frame may hold an older picture under the same number: that one must stay.
        if current is None or current.image_index in (storage.stored or ()):
            return None
        return removal, current, album, storage

    async def _take_back(
        self,
        removal: FrameRemoval,
        entry: AlbumEntry,
        album: list[AlbumEntry],
        storage: FrameStorage,
    ) -> bool:
        """Remove the entry from the album. False only when it certainly stays.

        When the reply is lost the entry may be gone, so the picture is sent again: at worst the
        album holds it twice. Not noted as pending, or the sweep would remove one that stayed.
        """
        # Its own upload, and the next one is the same picture: a mark to keep it moves there.
        removal.kept_too = True
        try:
            async with asyncio.timeout(CONFIRM_STEP_TIMEOUT_SECONDS):
                await removal.take(entry, album, storage, evicting=True)
        except (ApiError, RemovalError) as err:
            _LOGGER.debug("Upload on %s not taken back: %s", log_id(self.frame.device_id), err)
            return False
        except TimeoutError:
            _LOGGER.debug("Taking back an upload on %s took too long", log_id(self.frame.device_id))
        return True
