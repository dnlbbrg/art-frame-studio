"""Per-frame status coordinator."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import replace
import logging
import time
from typing import TYPE_CHECKING, Literal

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed
from homeassistant.util import dt as dt_util

from .api.errors import (
    ApiAuthError,
    ApiClockSkewError,
    ApiError,
    ApiLimitError,
    ApiUnavailableError,
)
from .api.openapi import vendor_url
from .const import DOMAIN, MAX_UPLOAD_BYTES
from .imaging import InvalidImageError, cached_upright
from .imaging_compare import matching_turn, same_image
from .models import AlbumEntry, Capability, FrameInfo, FrameStatus, log_id
from .repairs import async_clear_clock_skew, async_raise_clock_skew

if TYPE_CHECKING:
    from datetime import datetime

    from homeassistant.config_entries import ConfigEntry

    from .api.app import AppClient
    from .api.limiter import RequestLimiter
    from .api.openapi import OpenApiClient
    from .battery_store import BatteryReadings
    from .shown import ShownSinceStore

_LOGGER = logging.getLogger(__name__)

DOWNLOAD_TIMEOUT = aiohttp.ClientTimeout(total=30)
# The frame's own album (app API, not counted against the budget) is re-read this often.
ALBUM_REFRESH_SECONDS = 15 * 60
# On a day with many pictures sent the app calls go to the deliveries first.
ALBUM_REFRESH_BUSY_SECONDS = 60 * 60


async def fetch_bytes(hass: HomeAssistant, url: str) -> bytes:
    """Download a presigned image URL (no auth headers), capped at the upload limit."""
    if not vendor_url(url):
        raise ApiUnavailableError("image link is not on a SwitchBot host")
    try:
        async with async_get_clientsession(hass).get(url, timeout=DOWNLOAD_TIMEOUT) as resp:
            if resp.status != 200:
                raise ApiUnavailableError(f"image download answered HTTP {resp.status}")
            buf = bytearray()
            async for chunk in resp.content.iter_chunked(65536):
                buf += chunk
                if len(buf) > MAX_UPLOAD_BYTES:
                    raise ApiUnavailableError("image download exceeds the size limit")
            header = resp.headers.get("Content-Length")
            expected = int(header) if header and header.isdigit() else None
    except (aiohttp.ClientError, TimeoutError) as err:
        raise ApiUnavailableError(f"image download failed: {type(err).__name__}") from err
    if expected is not None and len(buf) != expected:
        raise ApiUnavailableError("image download is incomplete")
    return bytes(buf)


class FrameCoordinator(DataUpdateCoordinator[FrameStatus]):
    """Polls one frame; keeps the bytes of the image the cloud reports (``cached``)."""

    def __init__(
        self,
        hass: HomeAssistant,
        entry: ConfigEntry | None,
        frame: FrameInfo,
        openapi: OpenApiClient,
        limiter: RequestLimiter,
        *,
        app: AppClient | None = None,
        shown: ShownSinceStore | None = None,
        readings: BatteryReadings | None = None,
    ) -> None:
        """Create the coordinator; the interval follows the limiter's idle interval.

        ``shown`` keeps the reported image and its start across restarts, ``readings`` the
        battery levels and image changes the runtime forecast is made from.
        """
        super().__init__(
            hass,
            _LOGGER,
            config_entry=entry,
            name=f"{DOMAIN} {log_id(frame.device_id)}",
            update_interval=limiter.idle_interval(),
        )
        self.frame = frame
        self._openapi = openapi
        self._limiter = limiter
        self._app = app
        self._shown = shown
        self._readings = readings
        self.cached: bytes | None = None
        self.cached_key: str | None = None
        # The cached picture turned upright: (source bytes, mounting, result).
        self.upright_cache: tuple[bytes, int, bytes] | None = None
        # The frame's own album from the app API, None when unknown or not connected.
        self.album: list[AlbumEntry] | None = None
        self._album_at = 0.0
        self._poll_kind: Literal["status", "confirm"] = "status"
        # The picture a delivery sent and waits for, None while nobody waits.
        self._expected: bytes | None = None
        # A changed key whose start waits for the same_image check, with its first poll.
        self._held: tuple[str, datetime] | None = None
        # What the cloud itself says: its calls need this, also while Bluetooth reaches the frame.
        self.cloud_online: bool | None = None
        # The level the frame sends out over Bluetooth and whether Bluetooth can bring it a picture.
        self.heard_battery: Callable[[], int | None] = lambda: None
        self._in_reach: Callable[[], bool] = lambda: False

    def use_bluetooth(
        self, battery: Callable[[], int | None], in_reach: Callable[[], bool]
    ) -> None:
        """Take the frame's Bluetooth into account from now on, also for the status at hand."""
        self.heard_battery, self._in_reach = battery, in_reach
        if self.data is not None:
            self.async_set_updated_data(self._with_offline_since(self._with_bluetooth(self.data)))

    def _with_bluetooth(self, status: FrameStatus) -> FrameStatus:
        """Correct what the cloud only learns at the frame's next wake, which can be hours away."""
        if (heard := self.heard_battery()) is not None:
            status = replace(status, battery=heard)
        if status.online is False and self._in_reach():
            status = replace(status, online=True)
        return status

    def wake_rhythm(self) -> tuple[datetime, int] | None:
        """Return the last wake and the seconds between wakes, None while no rhythm is backed."""
        if self._readings is None or self.heard_battery() is not None:
            # A level heard over Bluetooth changes any time, so its changes are no wakes.
            return None
        return self._readings.wake_rhythm(self.frame.device_id, dt_util.utcnow())

    def expect(self, picture: bytes | None) -> None:
        """Set the picture a delivery sent (None when it ended).

        While it is set, a changed key counts as a change only once the reported picture is
        the same picture: on Gen 1 the key can briefly point at another album picture.
        """
        self._expected = picture

    async def _async_update_data(self) -> FrameStatus:
        try:
            return await self._poll_status()
        finally:
            # Also after a failed poll: Home Assistant keeps the interval of the last poll and
            # adds no back-off, so an outage that began in the active tier would go on polling
            # every 5 minutes (each attempt counted) although the limiter now says calm.
            self.update_interval = self._limiter.idle_interval()

    async def _poll_status(self) -> FrameStatus:
        try:
            status = await self._openapi.status(self.frame.device_id, kind=self._poll_kind)
        except ApiClockSkewError as err:
            # The token is fine; a reauth would send the user to the SwitchBot app for nothing.
            async_raise_clock_skew(self.hass, err.skew_minutes)
            raise UpdateFailed(str(err)) from err
        except ApiAuthError as err:
            raise ConfigEntryAuthFailed(str(err)) from err
        except ApiLimitError as err:
            # SwitchBot blocked the account: wait it out, never ask for a new token.
            raise UpdateFailed(str(err), retry_after=err.retry_after) from err
        except ApiError as err:
            # Budget, network or a vendor error code: one line when the state changes, no traceback.
            raise UpdateFailed(str(err)) from err
        async_clear_clock_skew(self.hass)
        self.cloud_online = status.online
        status = self._with_bluetooth(status)
        if self._readings is not None and status.battery is not None:
            self._readings.record_poll(self.frame.device_id, status.battery, status.observed_at)
        await self._refresh_cache(status)
        status = await self._with_shown_since(status)
        status = self._with_offline_since(status)
        await self._refresh_album()
        return status

    def _with_offline_since(self, status: FrameStatus) -> FrameStatus:
        """Stamp the poll that first saw the frame offline; kept while it stays offline."""
        if status.online is not False:
            since = None
        elif self.data is not None:
            since = self.data.offline_since or status.observed_at
        else:
            stored = self._shown.offline_since(self.frame.device_id) if self._shown else None
            since = stored or status.observed_at
        if self._shown is not None:
            self._shown.remember_offline(self.frame.device_id, since)
        return replace(status, offline_since=since)

    async def _with_shown_since(self, status: FrameStatus) -> FrameStatus:
        """Stamp when the reported image changed.

        The image found at the first poll keeps the start stored before a restart when it
        is the same image, otherwise its start is unknown until a change is seen. While a
        delivery waits, a changed key stays unknown until the frame shows the picture we
        sent; once nobody waits any more, the key keeps the poll that first reported it.
        """
        reported = status.reported
        if reported is None:
            self._held = None
            return status
        key = reported.object_key
        before = self.data.reported if self.data is not None else None
        changed = False
        if self.data is None:
            since = (
                self._shown.shown_since(self.frame.device_id, key)
                if self._shown is not None
                else None
            )
        elif before is not None and before.object_key == key and self._held is None:
            since = before.shown_since
        else:
            first = (
                self._held[1]
                if self._held is not None and self._held[0] == key
                else reported.observed_at
            )
            if self._expected is not None and not await self._shows_expected(key):
                self._held, since = (key, first), None
            else:
                self._held, since, changed = None, first, True
        if self._shown is not None:
            self._shown.remember(self.frame.device_id, key, since)
        if self._readings is not None and changed and since is not None:
            # shortcut: an image sent and replaced between two polls counts once,
            # upgrade if the scheduler sends faster than the poll interval.
            self._readings.record_refresh(self.frame.device_id, since)
        return replace(status, reported=replace(reported, shown_since=since))

    async def async_upright(self, mounting: int) -> bytes | None:
        """Return the cached picture turned for ``mounting``; turned once per picture."""
        return await cached_upright(self.hass, self, mounting)

    async def _shows_expected(self, key: str) -> bool:
        """Return True when the cached picture of this key is the picture a delivery sent."""
        expected = self._expected
        if expected is None or self.cached is None or self.cached_key != key:
            return False
        try:
            # The cloud stores the picture turned by the mounting: compare it upright.
            turned = await self.async_upright(self.frame.mounting)
            if turned is None:
                return False
            if await self.hass.async_add_executor_job(same_image, turned, expected):
                return True
            # The frame's app mounting may differ from the panel setting: the delivery then
            # counts the picture as shown (delivery._same), so the shown time must agree.
            cached = self.cached
            return (
                await self.hass.async_add_executor_job(
                    matching_turn, expected, cached, self.frame.mounting
                )
                is not None
            )
        except InvalidImageError:
            return False

    def set_album(self, entries: list[AlbumEntry]) -> None:
        """Keep an album listing, so the album sensor and the frame sync follow it."""
        self.album = entries
        self._album_at = time.monotonic()
        self.async_update_listeners()

    def note_on_frame(self, album_id: int) -> None:
        """Mark an entry the frame was just seen to hold, so nobody has to list the album again.

        In place: the frame sync takes a new list for a new listing and counts what it lacks.
        """
        if self.album is not None:
            self.album[:] = [
                replace(e, on_frame=True) if e.album_id == album_id else e for e in self.album
            ]
            self.async_update_listeners()

    async def _refresh_album(self) -> None:
        """Read the frame's own album now and then; a failure keeps the last value."""
        if self._app is None or not self.frame.offers(Capability.ALBUM_LIST):
            return
        busy = self._limiter.app_calls_ahead()
        every = ALBUM_REFRESH_BUSY_SECONDS if busy else ALBUM_REFRESH_SECONDS
        if self.album is not None and time.monotonic() - self._album_at < every:
            return
        try:
            self.set_album(await self._app.list_album(self.frame.device_id))
        except ApiError as err:
            _LOGGER.debug("Could not read the album of %s: %s", log_id(self.frame.device_id), err)

    async def _refresh_cache(self, status: FrameStatus) -> None:
        """Download the reported image once per object key."""
        reported = status.reported
        if reported is None:
            self.cached, self.cached_key = None, None
            return
        if reported.object_key == self.cached_key and self.cached is not None:
            return
        try:
            self.cached = await fetch_bytes(self.hass, reported.url)
            self.cached_key = reported.object_key
        except ApiUnavailableError as err:
            # Retried on the next poll; never fail the status update for it.
            _LOGGER.debug("Could not cache the image of %s: %s", log_id(self.frame.device_id), err)
            self.cached, self.cached_key = None, None

    async def poll(self, *, confirm: bool = False) -> FrameStatus | None:
        """Refresh now and return the status, or None when the poll failed.

        ``confirm`` marks a poll made while confirming a delivery, so the limiter books
        it as a confirmation (its own column in the budget instrument).
        """
        self._poll_kind = "confirm" if confirm else "status"
        try:
            await self.async_refresh()
        finally:
            self._poll_kind = "status"
        return self.data if self.last_update_success else None
