"""Signed client for the SwitchBot OpenAPI v1.1 (art frame subset)."""

from __future__ import annotations

import base64
from datetime import datetime
from email.utils import parsedate_to_datetime
import hashlib
import hmac
import re
import time
from typing import TYPE_CHECKING, Any, Literal
from urllib.parse import urlsplit
import uuid

import aiohttp
from homeassistant.util import dt as dt_util

from ..models import FrameStatus, ReportedImage
from .errors import (
    ApiClockSkewError,
    ApiCommandError,
    ApiError,
    ApiLimitError,
    ApiNotSentError,
    ApiPayloadTooLargeError,
    ApiUnavailableError,
    ApiUnclearError,
    ApiUploadFailedError,
    FrameFullError,
)

if TYPE_CHECKING:
    from .limiter import RequestLimiter

BASE_URL = "https://api.switch-bot.com/v1.1"
REQUEST_TIMEOUT = aiohttp.ClientTimeout(total=60)
STATUS_OK = 100
STATUS_FRAME_FULL = 402
STATUS_UPSTREAM_ERROR = 190
IMAGE_COUNT_LIMIT_CODE = "7301"
# 190 with this code: the cloud's own storage refused the upload ("S3 upload failed").
UPLOAD_FAILED_PATTERN = re.compile(r"\bcode=7304\b")
# 190 with this text names no reason, so the command may have been carried out all the same.
UNCLEAR_MESSAGE = "internal server error"
# A rejected signature with a clock this far off is reported as clock skew, not bad credentials.
MAX_CLOCK_SKEW_SECONDS = 300


def clock_skew(date_header: str | None, now: float) -> float | None:
    """Return how many seconds ``now`` is ahead of the server's Date header, if it is far off.

    shortcut: SwitchBot does not document how old a signature timestamp may be, 5 minutes is
    assumed; lower it if a real rejection with a smaller skew turns up.
    """
    if not date_header:
        return None
    try:
        server = parsedate_to_datetime(date_header)
    except TypeError, ValueError:
        return None
    if not isinstance(server, datetime) or server.tzinfo is None:
        return None
    skew = now - server.timestamp()
    return skew if abs(skew) > MAX_CLOCK_SKEW_SECONDS else None


def retry_after_seconds(header: str | None) -> float | None:
    """Return the wait of a Retry-After header (seconds or an HTTP date), None without one."""
    if not header:
        return None
    if header.strip().isdigit():
        return float(header.strip())
    try:
        when = parsedate_to_datetime(header)
    except TypeError, ValueError:
        return None
    if when.tzinfo is None:
        return None
    return max(0.0, when.timestamp() - time.time())


def token_fingerprint(token: str) -> str:
    """Return a short, non-reversible id of a token, as the limiter remembers it."""
    return hashlib.sha256(token.encode()).hexdigest()[:16]


def is_frame(device: dict[str, Any]) -> bool:
    """Return True for an art frame entry of the device list."""
    return "Art Frame" in str(device.get("deviceType", ""))


def sign(token: str, secret: str, t: str, nonce: str) -> str:
    """Return base64 HMAC-SHA256 of token + t + nonce, keyed with the secret."""
    digest = hmac.new(secret.encode(), f"{token}{t}{nonce}".encode(), hashlib.sha256).digest()
    return base64.b64encode(digest).decode()


def object_key(url: str) -> str:
    """Return the storage object key of a presigned URL (path without query)."""
    return urlsplit(url).path.lstrip("/")


# Hosts the SwitchBot cloud hands out image links on (its S3 buckets and its own domains).
VENDOR_HOST_SUFFIXES = ("amazonaws.com", "switchbot.net", "switch-bot.com")


def vendor_url(url: str) -> bool:
    """Return True for an https link on a SwitchBot or S3 host; anything else is never fetched."""
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    return parts.scheme == "https" and any(
        host == suffix or host.endswith(f".{suffix}") for suffix in VENDOR_HOST_SUFFIXES
    )


def _refusal(code: Any, message: str) -> ApiError:
    """Return the error for a reply whose statusCode is not OK."""
    if code == STATUS_FRAME_FULL:
        return FrameFullError(message or "frame full")
    if code == STATUS_UPSTREAM_ERROR:
        if IMAGE_COUNT_LIMIT_CODE in message:
            # Gen 1 reports a full album as 190 "image count limit reached" (code 7301).
            return FrameFullError(message)
        if UPLOAD_FAILED_PATTERN.search(message):
            return ApiUploadFailedError(code, message)
        if message.strip().lower() == UNCLEAR_MESSAGE:
            return ApiUnclearError(code, message)
    return ApiCommandError(code if isinstance(code, int) else -1, message)


class OpenApiClient:
    """Talks to the SwitchBot OpenAPI; every request is counted by the limiter."""

    def __init__(
        self,
        session: aiohttp.ClientSession,
        token: str,
        secret: str,
        limiter: RequestLimiter,
    ) -> None:
        """Store the session, credentials and shared request limiter."""
        self._session = session
        self._token = token
        self._secret = secret
        self._limiter = limiter
        self._account = token_fingerprint(token)

    def _headers(self) -> dict[str, str]:
        t = str(int(time.time() * 1000))
        nonce = str(uuid.uuid4())
        return {
            "Authorization": self._token,
            "sign": sign(self._token, self._secret, t, nonce),
            "t": t,
            "nonce": nonce,
            "Content-Type": "application/json; charset=utf8",
        }

    async def _request(
        self,
        method: str,
        path: str,
        kind: Literal["status", "command", "confirm"],
        payload: dict[str, Any] | None = None,
        device_id: str | None = None,
    ) -> dict[str, Any]:
        """Send one signed request and return the reply body."""
        await self._limiter.acquire(kind, device_id=device_id)
        sent_at = dt_util.utcnow()
        try:
            async with self._session.request(
                method,
                f"{BASE_URL}{path}",
                headers=self._headers(),
                json=payload,
                timeout=REQUEST_TIMEOUT,
            ) as resp:
                if resp.status == 401:
                    if (skew := clock_skew(resp.headers.get("Date"), time.time())) is not None:
                        raise ApiClockSkewError(skew)
                    # SwitchBot answers 401 at the account limit too; the limiter decides.
                    raise await self._limiter.async_record_401(self._account)
                if resp.status == 429:
                    wait = self._limiter.note_upstream_refusal(
                        "429", retry_after_seconds(resp.headers.get("Retry-After"))
                    )
                    raise ApiLimitError(wait, "SwitchBot request limit reached", "429")
                if resp.status >= 500:
                    raise ApiUnavailableError(f"SwitchBot answered HTTP {resp.status}")
                if resp.status == 413:
                    raise ApiPayloadTooLargeError("SwitchBot refused the request body as too large")
                if resp.status >= 400:
                    raise ApiCommandError(resp.status, "HTTP error")
                data = await resp.json(content_type=None)
        except (aiohttp.ClientConnectorError, aiohttp.ConnectionTimeoutError) as err:
            # Raised while connecting, before any byte was sent.
            raise ApiNotSentError(f"SwitchBot unreachable: {err}") from err
        except (aiohttp.ClientError, TimeoutError, ValueError) as err:
            raise ApiUnavailableError(f"SwitchBot unreachable: {err}") from err
        if not isinstance(data, dict):
            raise ApiUnavailableError("SwitchBot sent an unexpected reply")
        # Any parsed reply, also a refused command, proves the token works.
        self._limiter.record_success(self._account, sent_at)
        code = data.get("statusCode")
        message = str(data.get("message", ""))
        if code != STATUS_OK:
            raise _refusal(code, message)
        body = data.get("body")
        return body if isinstance(body, dict) else {}

    async def _command(
        self, device_id: str, command: str, parameter: Any = "default"
    ) -> dict[str, Any]:
        return await self._request(
            "POST",
            f"/devices/{device_id}/commands",
            "command",
            {"command": command, "parameter": parameter, "commandType": "command"},
            device_id,
        )

    async def list_devices(self) -> list[dict[str, Any]]:
        """Return every physical device of the account (infrared remotes excluded)."""
        body = await self._request("GET", "/devices", "status")
        devices = body.get("deviceList")
        if not isinstance(devices, list):
            # An answer without a list is not "no frames": the caller keeps what it has saved.
            raise ApiUnavailableError("SwitchBot sent no device list")
        return [d for d in devices if isinstance(d, dict)]

    async def list_frames(self) -> list[dict[str, Any]]:
        """Return the devices whose type contains "Art Frame"."""
        return [d for d in await self.list_devices() if is_frame(d)]

    async def status(
        self, device_id: str, kind: Literal["status", "confirm"] = "status"
    ) -> FrameStatus:
        """Read the status of one frame. Keys a model lacks become None.

        Pass kind="confirm" for polls made while confirming a delivery.
        """
        body = await self._request("GET", f"/devices/{device_id}/status", kind, device_id=device_id)
        now = dt_util.utcnow()
        online = body.get("onlineStatus")
        url = body.get("imageUrl")
        return FrameStatus(
            device_id=device_id,
            online=None if online is None else online == "online",
            battery=body.get("battery"),
            display_mode=body.get("displayMode"),
            firmware=body.get("version"),
            reported=ReportedImage(object_key(url), url, now) if url else None,
            observed_at=now,
        )

    async def upload(self, device_id: str, jpeg: bytes) -> None:
        """Upload a JPEG as a base64 data URI."""
        data_uri = "data:image/jpeg;base64," + base64.b64encode(jpeg).decode()
        await self._command(device_id, "uploadImage", {"imageBase64": data_uri})

    async def next(self, device_id: str) -> None:
        """Show the next image."""
        await self._command(device_id, "next")

    async def previous(self, device_id: str) -> None:
        """Show the previous image."""
        await self._command(device_id, "previous")

    async def delete(
        self, device_id: str, which: Literal["oldest", "newest", "random"]
    ) -> tuple[int, int]:
        """Delete one image; return (deletedImageIndex, remainingCount)."""
        body = await self._command(device_id, "deleteImage", which)
        try:
            return int(body["deletedImageIndex"]), int(body["remainingCount"])
        except (KeyError, TypeError, ValueError) as err:
            raise ApiCommandError(-1, "deleteImage reply lacks index or count") from err
