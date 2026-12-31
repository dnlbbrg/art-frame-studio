"""The Bluetooth commands of a first generation frame: read its memory, fetch a picture, show it.

Bluetooth never carries a picture. It tells the frame to fetch one from its cloud album over its
own Wi-Fi, which is what Sync does in the SwitchBot app, so it also works while the cloud calls a
sleeping frame offline. This module knows neither Home Assistant nor a Bluetooth library: the
caller hands it a connected client.

Command bytes and status layout as documented by PySwitchbot and se0siris/ha-switchbot-art-frame
(both MIT); no code from them is included.
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass, field
from enum import StrEnum
import logging
import time
from typing import Any, Protocol

from cryptography.hazmat.primitives.ciphers import (
    AEADEncryptionContext,
    Cipher,
    algorithms,
    modes,
)

from .app_frame import STORAGE_SLOTS

_LOGGER = logging.getLogger(__name__)

NOTIFY_UUID = "cba20003-224d-11e6-9fb8-0002a5d5c51b"
WRITE_UUID = "cba20002-224d-11e6-9fb8-0002a5d5c51b"
MANUFACTURER_ID = 2409

REPLY_SECONDS = 15
# The whole fetch. One picture took 27 s on a 13.3 inch frame, with a lost connection in between.
FETCH_TIMEOUT = 180
POLL_SECONDS = 2
# After a lost connection: a frame can drop Bluetooth while it uses its Wi-Fi.
RECONNECT_SECONDS = 5
# A frame that cannot be reached this often before the first request is left to the cloud.
CONNECT_TRIES = 3
# How long the frame may say nothing about a download after the request for it.
START_SECONDS = 15
MOST_REQUESTS = 2

# Reply codes that mean done; 6 also says that the battery is low.
_ACCEPTED = frozenset({1, 6})
_OK = 1

_AUTH = bytes.fromhex("570000000f2103")
_MEMORY = bytes.fromhex("02")
_START_WIFI = bytes.fromhex("0f7a00")
_FETCH = bytes.fromhex("0f7a0101")
_SHOW = bytes.fromhex("0f7a02")
_PROGRESS = bytes.fromhex("0f7b00")

# Download states a frame reports: 0 idle, 1 downloading, 2 finished, 3 failed.
DOWNLOADING = 1
DOWNLOAD_FAILED = 3


async def _pause(seconds: float) -> None:
    """Wait for the frame (a module level hook so tests can skip it)."""
    await asyncio.sleep(seconds)


class BluetoothError(Exception):
    """The frame did not answer over Bluetooth, or refused."""


class BluetoothAuthError(BluetoothError):
    """The frame refused the key, for example after a reset."""


class Client(Protocol):
    """The part of a Bleak client that is used."""

    async def start_notify(self, uuid: str, callback: Callable[[Any, bytearray], None], /) -> None:
        """Hand every reply to ``callback``."""

    async def write_gatt_char(self, uuid: str, data: bytes, response: bool, /) -> None:
        """Send one command."""


@dataclass(frozen=True, slots=True)
class FrameKey:
    """The key SwitchBot gave a frame; never shown in a log line."""

    key_id: bytes = field(repr=False)
    key: bytes = field(repr=False)


@dataclass(frozen=True, slots=True)
class FrameMemory:
    """What the frame lists as stored, oldest first, and what it shows."""

    shown: int
    listed: tuple[int, ...]

    @property
    def stored(self) -> frozenset[int]:
        """Return the pictures it holds: some frames list a 0, or the newest one twice."""
        return frozenset(i for i in self.listed if i)

    @property
    def full(self) -> bool:
        """Return True when it takes no further picture; the frame counts what it lists."""
        return len(self.listed) >= STORAGE_SLOTS


def advertised_battery(data: bytes | None) -> int | None:
    """Return the battery level a frame sends out all the time, None when there is none."""
    if data is None or len(data) < 10:
        return None
    level = data[7] & 0x7F
    return level if level <= 100 else None


class FrameLink:
    """An encrypted conversation with one connected frame, one command at a time."""

    def __init__(self, client: Client, key: FrameKey) -> None:
        """Keep the connected client; ``open`` starts the conversation."""
        self._client = client
        self._key = key
        self._replies: asyncio.Queue[bytes] = asyncio.Queue()
        self._nonce = b""
        self._gcm = False

    async def open(self) -> None:
        """Ask the frame for the nonce the commands are encrypted with."""
        await self._client.start_notify(
            NOTIFY_UUID, lambda _sender, data: self._replies.put_nowait(bytes(data))
        )
        reply = await self._exchange(_AUTH + self._key.key_id)
        if len(reply) < 4 or reply[0] != _OK or reply[2] not in (0, 1):
            raise BluetoothAuthError("the frame refused the key")
        self._gcm = reply[2] == 1
        self._nonce = reply[4:-4] if self._gcm else reply[4:]
        if len(self._nonce) != (12 if self._gcm else 16):
            raise BluetoothAuthError("the frame sent an unknown nonce")

    async def _exchange(self, data: bytes) -> bytes:
        while not self._replies.empty():
            self._replies.get_nowait()  # a late reply to a command that was given up
        await self._client.write_gatt_char(WRITE_UUID, data, False)
        try:
            async with asyncio.timeout(REPLY_SECONDS):
                return await self._replies.get()
        except TimeoutError as err:
            raise BluetoothError("no reply") from err

    async def command(self, data: bytes) -> bytes:
        """Send one command; return the reply, its code first and the rest decrypted."""
        aes = algorithms.AES(self._key.key)
        encryptor = Cipher(
            aes, modes.GCM(self._nonce) if self._gcm else modes.CTR(self._nonce)
        ).encryptor()
        body = encryptor.update(data) + encryptor.finalize()
        # GCM replies carry a shortened tag no library checks, so it is not verified here either.
        head = (encryptor.tag if isinstance(encryptor, AEADEncryptionContext) else self._nonce)[:2]
        reply = await self._exchange(b"\x57" + self._key.key_id + head + body)
        if not reply or reply[0] not in _ACCEPTED:
            raise BluetoothError(f"refused with code {reply[0] if reply else None}")
        decryptor = Cipher(
            aes, modes.GCM(self._nonce, bytes(16)) if self._gcm else modes.CTR(self._nonce)
        ).decryptor()
        plain = reply[:1] + decryptor.update(reply[4:])
        if self._gcm:
            self._nonce = (int.from_bytes(self._nonce) + 1).to_bytes(12)
        return plain

    async def memory(self) -> FrameMemory:
        """Read what the frame holds and shows."""
        reply = await self.command(_MEMORY)
        count = reply[6] if len(reply) > 6 else STORAGE_SLOTS + 1
        if count > STORAGE_SLOTS or len(reply) < 7 + count:
            raise BluetoothError("unreadable list of pictures")
        return FrameMemory(reply[5], tuple(reply[7 : 7 + count]))

    async def request(self, index: int) -> None:
        """Start the frame's Wi-Fi and have it fetch one picture of its album."""
        await self.command(_START_WIFI)
        await self.command(_FETCH + bytes([index]))

    async def download_state(self) -> int:
        """Return the state of the frame's download."""
        reply = await self.command(_PROGRESS)
        if len(reply) < 4:
            raise BluetoothError("unreadable download state")
        return reply[3]

    async def show(self, index: int) -> None:
        """Put a stored picture on display."""
        await self.command(_SHOW + bytes([index]))


class Outcome(StrEnum):
    """How a fetch over Bluetooth ended."""

    SHOWN = "shown"
    UNREACHED = "unreached"  # nothing was asked of the frame
    TAKEN = "taken"  # the frame holds another picture under this number
    FULL = "full"
    FAILED = "failed"  # asked, but the picture was not seen on display


class PictureFetch:
    """One picture's way from the album into the frame and onto its display."""

    def __init__(
        self,
        connect: Callable[[], AbstractAsyncContextManager[FrameLink]],
        index: int,
        *,
        known: bool,
        on_request: Callable[[], Awaitable[None]],
    ) -> None:
        """Prepare the fetch of album picture ``index``.

        ``known`` says that the frame holds this very picture when it lists the number. Without
        it, a number it already lists is an older picture's. ``on_request`` runs before the first
        request, so a restart knows that the number is this picture's from then on.
        """
        self._connect = connect
        self._index = index
        self._known = known
        self._on_request = on_request
        self._requests = 0
        self._started = False
        self._shows = 0
        self._quiet_since = 0.0

    async def run(self) -> Outcome:
        """Fetch and show the picture; lost connections are waited out until the time is up."""
        end = time.monotonic() + FETCH_TIMEOUT
        lost = 0
        while True:
            try:
                async with self._connect() as link:
                    while time.monotonic() < end:
                        if (outcome := await self._step(link)) is not None:
                            return outcome
                        await _pause(POLL_SECONDS)
                    return Outcome.FAILED
            except BluetoothAuthError:
                raise
            except BluetoothError as err:
                _LOGGER.debug("Bluetooth connection lost: %s", err)
            lost += 1
            self._quiet_since = time.monotonic()
            if not self._requests and lost >= CONNECT_TRIES:
                return Outcome.UNREACHED
            if time.monotonic() >= end:
                return Outcome.FAILED
            await _pause(RECONNECT_SECONDS)

    async def _step(self, link: FrameLink) -> Outcome | None:
        """Look once and do what is due; None while there is something to wait for.

        Only the frame's own list proves that a picture arrived, never the download state.
        """
        memory = await link.memory()
        if self._index in memory.stored:
            if not self._known and not self._requests:
                return Outcome.TAKEN
            return await self._show(link, memory)
        state = await link.download_state()
        now = time.monotonic()
        if state == DOWNLOADING:
            self._started = self._started or self._requests > 0
            self._quiet_since = now
            return None
        failed = self._started and state == DOWNLOAD_FAILED
        if self._requests and not failed and now - self._quiet_since <= START_SECONDS:
            # A failed state before the start can be left over from an earlier download.
            return None
        if self._started or self._requests >= MOST_REQUESTS:
            return Outcome.FAILED
        if memory.full:
            return Outcome.FULL
        if not self._requests:
            await self._on_request()
        # Counted first: a request whose reply is lost may have been heard.
        self._requests += 1
        self._quiet_since = time.monotonic()
        await link.request(self._index)
        return None

    async def _show(self, link: FrameLink, memory: FrameMemory) -> Outcome | None:
        if memory.shown == self._index:
            return Outcome.SHOWN
        if not self._shows or time.monotonic() - self._quiet_since > START_SECONDS:
            if self._shows >= MOST_REQUESTS:
                return Outcome.FAILED
            self._shows += 1
            self._quiet_since = time.monotonic()
            await link.show(self._index)
        return None
