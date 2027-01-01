"""A frame that speaks the encrypted Bluetooth commands byte by byte."""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from typing import Any

from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

from custom_components.artframe_studio.api.bluetooth import BluetoothError, FrameKey, FrameLink

KEY = FrameKey(bytes([0x2A]), bytes(range(16)))


class BluetoothFrame:
    """Answers like a first generation frame and fetches a picture only when it is told to."""

    def __init__(self, stored: tuple[int, ...] = (92, 206), *, gcm: bool = False) -> None:
        self.listed = list(stored)
        self.shown = stored[-1] if stored else 0
        self.gcm = gcm
        self.nonce = bytes(range(12 if gcm else 16))
        self.script = [1, 1, 2]  # the download states after each request
        self.playing: list[int] = []
        self.state = 0
        self.fetching: int | None = None
        self.commands: list[str] = []
        self.connections = 0
        self.present = True
        self.drop_on: list[str] = []  # the connection breaks at these commands, once each
        self.heard = False  # only the reply is lost then, the command is carried out
        self.refuse_key = False
        self.on_wifi: Callable[[], None] = lambda: None
        self.on_stored: Callable[[int], None] = lambda _index: None
        self._notify: Callable[[Any, bytearray], None] = lambda _s, _d: None

    # the client
    async def start_notify(self, _uuid: str, callback: Any) -> None:
        self._notify = callback

    async def write_gatt_char(self, _uuid: str, data: bytes, _response: bool) -> None:
        if data.startswith(b"\x57\0\0\0"):
            code = 5 if self.refuse_key or data[-1:] != KEY.key_id else 1
            tail = bytes(4) if self.gcm else b""
            self._notify(None, bytearray([code, 0, int(self.gcm), 0]) + self.nonce + tail)
            return
        mode = modes.GCM(self.nonce) if self.gcm else modes.CTR(self.nonce)
        opened = Cipher(
            algorithms.AES(KEY.key),
            modes.GCM(self.nonce, bytes(16)) if self.gcm else mode,
        ).decryptor()
        command = opened.update(data[4:]).hex()
        self.commands.append(command)
        if command in self.drop_on:
            self.drop_on.remove(command)
            if self.heard:
                self._answer(command)
            raise BluetoothError("dropped")
        sealed = Cipher(algorithms.AES(KEY.key), mode).encryptor()
        body = sealed.update(self._answer(command))
        self._notify(None, bytearray(b"\x01\0\0\0") + body)
        if self.gcm:
            self.nonce = (int.from_bytes(self.nonce) + 1).to_bytes(12)

    def _answer(self, command: str) -> bytes:
        if command == "02":
            slots = self.listed + [0] * (10 - len(self.listed))
            return bytes([80, 15, 1, 0, self.shown, len(self.listed), *slots])
        if command == "0f7b00":
            if self.fetching is not None and self.playing:
                self.state = self.playing.pop(0)
                if self.state == 2:
                    self.listed.append(self.fetching)
                    self.on_stored(self.fetching)
                    self.fetching = None
            return bytes([0x35, 0x31, self.state, 1, *([0] * 10), 40])
        if command.startswith("0f7a0101"):
            if len(self.listed) >= 10:
                return b""  # a full frame has nowhere to put it
            self.fetching = int(command[8:], 16)
            self.playing = list(self.script)
        elif command.startswith("0f7a0102"):
            self.listed.remove(int(command[8:], 16))
        elif command == "0f7a00":
            self.on_wifi()
        elif command.startswith("0f7a02"):
            self.shown = int(command[6:], 16)
        return b""

    # the connection
    @asynccontextmanager
    async def connect(self) -> AsyncIterator[FrameLink]:
        if not self.present:
            raise BluetoothError("no adapter hears the frame")
        self.connections += 1
        link = FrameLink(self, KEY)
        await link.open()
        yield link

    @property
    def deletes(self) -> list[int]:
        return [int(c[8:], 16) for c in self.commands if c.startswith("0f7a0102")]

    @property
    def requests(self) -> list[str]:
        return [c for c in self.commands if c.startswith("0f7a0101")]
