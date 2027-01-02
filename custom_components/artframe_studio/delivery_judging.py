"""Judging what a frame reports: does a picture match the variant, and did it land in the album."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta
import logging
from typing import TYPE_CHECKING, Any

from homeassistant.util import dt as dt_util

from .api.errors import ApiError
from .capabilities import reported_may_lag
from .const import CONFIRM_POLL_TIMEOUT_SECONDS, CONFIRM_STEP_TIMEOUT_SECONDS, FRAME_ALBUM_LIMIT
from .coordinator import fetch_bytes
from .delivery_late import LateReportMixin
from .imaging import InvalidImageError
from .imaging_compare import matching_turn
from .library_errors import LibraryError
from .models import (
    AlbumEntry,
    Capability,
    Delivery,
    DeliveryPhase,
    FrameInfo,
    FrameStatus,
    log_id,
)

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from .api.app import AppClient
    from .coordinator import FrameCoordinator
    from .frame_sync import FrameSync
    from .library import Library

_LOGGER = logging.getLogger(__name__)

# One warning per frame about a mounting that differs from the app's, at most this often.
TURN_WARNING_INTERVAL = timedelta(hours=1)

# Finished deliveries whose bytes are in the frame's album (UNCONFIRMED and REPLACED only
# end after the upload was sent).
_UPLOADED_PHASES = frozenset(
    {
        DeliveryPhase.UPLOADING,
        DeliveryPhase.CONFIRMING,
        DeliveryPhase.SHOWN,
        DeliveryPhase.UNCONFIRMED,
        DeliveryPhase.REPLACED,
    }
)


class JudgeMixin(LateReportMixin):
    """Compares the picture a frame reports, or holds in its album, with a delivery's variant."""

    _hass: HomeAssistant
    _coordinator: FrameCoordinator
    _library: Library
    _app: AppClient | None
    _ctx: dict[str, dict[str, Any]]
    _turn_warned: datetime | None
    frame: FrameInfo
    sync: FrameSync

    if TYPE_CHECKING:

        def history(self) -> list[Delivery]:
            """Return the last deliveries, oldest first."""
            ...

        async def _list_album(self) -> list[AlbumEntry]: ...

        async def _set(self, delivery: Delivery, **changes: Any) -> Delivery: ...

        async def _finish(
            self, delivery: Delivery, phase: DeliveryPhase, error: str | None = None
        ) -> None: ...

    async def _same(self, variant: bytes, copy: bytes, base: int | None = None) -> bool:
        """Return True when a frame copy shows the variant, at the configured mounting or another.

        ``copy`` is a frame buffer turned upright for ``base`` (default: the configured
        mounting; 0 for a copy already turned). The configured turn is tried first. A match at
        another quarter turn counts as shown, but the app's mounting differs from the panel
        setting: that is logged (once an hour per frame) and never changed automatically.
        """
        configured = self.frame.mounting if base is None else base
        turn = await self._hass.async_add_executor_job(matching_turn, variant, copy, configured)
        if turn is None:
            return False
        if turn != configured % 360:
            self._warn_turn((self.frame.mounting + turn - configured) % 360)
        return True

    def _warn_turn(self, measured: int) -> None:
        now = dt_util.utcnow()
        if self._turn_warned is not None and now - self._turn_warned < TURN_WARNING_INTERVAL:
            return
        self._turn_warned = now
        _LOGGER.warning(
            "%s reports its picture turned by %s degrees but the mounting is set to %s: "
            "the delivery counts as shown, check the mounting in the frame settings",
            log_id(self.frame.device_id),
            measured,
            self.frame.mounting % 360,
        )

    async def _frame_shows(self, variant: bytes, delivery: Delivery) -> bool:
        """Return True when the picture the frame reports now is the variant.

        Only a report not older than the delivery counts (the same instant only happens under a
        frozen test clock), and never one of a frame
        whose report may lag (capabilities.reported_may_lag): those go through upload and
        confirm. The cloud stores an upload turned by the mounting, so the copy is compared
        upright (see ``_same``).
        """
        status = self._coordinator.data
        if (
            status is None
            or status.reported is None
            or status.observed_at < delivery.created_at
            or reported_may_lag(self.frame.generation, status.display_mode)
        ):
            return False
        try:
            raw = self._coordinator.cached
            return raw is not None and await self._same(variant, raw)
        except InvalidImageError:
            return False

    async def _finish_unsent(self, delivery: Delivery) -> None:
        """End a delivery whose picture the frame shows already."""
        await self.sync.map.already_there(delivery.image_id)
        delivery = await self._set(delivery, timings={**delivery.timings, "skipped": 1})
        await self._finish(delivery, DeliveryPhase.SHOWN)

    async def delivered_image_for(self, upright_copy: bytes) -> str | None:
        """Return the library image of a recent delivery that looks like a frame copy, if any.

        ``upright_copy`` is the frame's buffer turned upright for its mounting. Walks the
        newest deliveries whose upload reached the album (as many as an album holds) and
        compares their variant with it, the same comparison the skip check makes. UPLOADING
        and CONFIRMING count: a poll can see the picture before the reply to its upload, and a
        frame that fetches on wake confirms long after the cloud reports it. Its copy must not
        land as a new one. SHOWN, UNCONFIRMED and REPLACED all end after the upload was sent
        (a Gen 1 frame never reports what it shows, and a replaced picture stays in the
        album); FAILED, CANCELLED and EXPIRED never count.
        """
        uploaded = [d for d in reversed(self.history()) if d.phase in _UPLOADED_PHASES]
        for delivery in uploaded[:FRAME_ALBUM_LIMIT]:
            try:
                image = await self._library.get(delivery.image_id)
                _key, variant = await self._library.variant(image, self.frame, delivery.fit)
                if await self._same(variant, upright_copy, 0):
                    return image.id
            except LibraryError, InvalidImageError, OSError:
                continue
        return None

    async def claim_upload(self, upright_copy: bytes, album_id: int | None) -> None:
        """Tie the wish to keep a sent picture to the album entry it arrived as.

        The backup before a delete can be a picture of its own, and it stays one while another
        library picture looks alike. The wish would not find it then.
        """
        sync_map = self.sync.map
        if album_id is None or all(album_id <= w["after"] for w in sync_map.wanted.values()):
            return
        if (image_id := await self.delivered_image_for(upright_copy)) is not None:
            sync_map.claim(image_id, album_id)

    async def _confirm_poll(self, variant: bytes, baseline: str | None) -> bool | None:
        """Poll once for the variant.

        True when the frame shows it, False when other new content shows, None when there is
        nothing new or the poll failed or hung.
        """
        try:
            async with asyncio.timeout(CONFIRM_POLL_TIMEOUT_SECONDS):
                status = await self._coordinator.poll(confirm=True)
        except TimeoutError:
            _LOGGER.warning("A confirmation poll for %s timed out", log_id(self.frame.device_id))
            return None
        return await self._compare_reported(status, variant, baseline)

    async def _compare_reported(
        self, status: FrameStatus | None, variant: bytes, baseline: str | None
    ) -> bool | None:
        """Compare the reported picture of a fresh status with the variant (see _confirm_poll).

        A reported key equal to the baseline counts as nothing new. Gen 1 can keep reporting
        an old key after it showed the picture (capabilities.reported_may_lag); that is not a
        wrong outcome: the delivery then ends unconfirmed, with "landed" when the album holds
        the picture (_landed), and never as replaced, because no other content was seen.
        """
        if status is None or status.reported is None or status.reported.object_key == baseline:
            return None
        if self._known_key(status.reported.object_key):
            return None  # the cloud only now names what the frame got over Bluetooth before
        raw = self._coordinator.cached
        if raw is None:
            return None
        # A changed key alone proves nothing: on Gen 1 the key can briefly point at
        # another album picture. Keep looking until ours shows up.
        try:
            return await self._same(variant, raw)
        except InvalidImageError:
            return None

    async def _landed(self, variant: bytes) -> bool:
        """Return True when the newest picture the API put in the frame's album is ours."""
        if self._app is None or not self.frame.offers(Capability.ALBUM_LIST):
            return False
        try:
            async with asyncio.timeout(CONFIRM_STEP_TIMEOUT_SECONDS):
                entries = await self._list_album()
                self._coordinator.set_album(entries)  # it need not list the album again soon
                return await self._our_upload(entries, variant) is not None
        except ApiError, InvalidImageError, TimeoutError:
            return False

    async def _upload_landed(self, delivery: Delivery, variant: bytes) -> bool | None:
        """Return whether this delivery's upload is in the album, None when nothing can tell.

        Only entries newer than the album before the upload count: an older one can be the same
        picture from an earlier delivery. An empty listing may be a failed reply and says nothing,
        neither now nor before the upload.
        """
        before = self._ctx[delivery.id].get("newest_before")
        if self._app is None or not before or not self.frame.offers(Capability.ALBUM_LIST):
            return None
        try:
            async with asyncio.timeout(CONFIRM_STEP_TIMEOUT_SECONDS):
                entries = await self._list_album()
                for entry in entries:
                    if not entry.created_by_api or entry.album_id <= before:
                        continue
                    if await self._same(variant, await fetch_bytes(self._hass, entry.main_url)):
                        return True
        except ApiError, InvalidImageError, TimeoutError:
            return None
        return False if entries else None

    async def _our_upload(self, entries: list[AlbumEntry], variant: bytes) -> AlbumEntry | None:
        """Return the newest picture the API put in the album when it looks like the variant."""
        newest = next((e for e in entries if e.created_by_api), None)
        if newest is None:
            return None
        raw = await fetch_bytes(self._hass, newest.main_url)
        return newest if await self._same(variant, raw) else None
