"""Bluetooth through Home Assistant: reach a frame, hear its battery, have it fetch a picture.

Imported only when Home Assistant's Bluetooth is set up (``sync_start``), so a house without it
never loads a Bluetooth library. It needs no other SwitchBot integration.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
import logging

from bleak_retry_connector import BleakClientWithServiceCache, establish_connection
from homeassistant.components import bluetooth
from homeassistant.core import HomeAssistant, callback

from .api.app import AppClient
from .api.bluetooth import (
    MANUFACTURER_ID,
    BluetoothAuthError,
    BluetoothError,
    FrameKey,
    FrameLink,
    FrameMemory,
    Outcome,
    PictureFetch,
    advertised_battery,
)
from .models import log_id

_LOGGER = logging.getLogger(__name__)

HANGUP_SECONDS = 5


def address_of(device_id: str) -> str:
    """Return the Bluetooth address of a frame: SwitchBot's device id without the colons."""
    return ":".join(device_id[i : i + 2] for i in range(0, 12, 2)).upper()


class FrameBluetooth:
    """One frame as Home Assistant's Bluetooth adapters and proxies reach it."""

    def __init__(self, hass: HomeAssistant, device_id: str, app: AppClient | None) -> None:
        """Keep the frame's address; its key is read from the app account when first needed."""
        self._hass = hass
        self._device_id = device_id
        self._address = address_of(device_id)
        self._app = app
        self._key: FrameKey | None = None
        # How the last fetch ended, for the diagnostics.
        self.last_outcome: str | None = None

    @property
    def reachable(self) -> bool:
        """Return True when an adapter or proxy that can connect hears the frame."""
        return bluetooth.async_address_present(self._hass, self._address, connectable=True)

    @callback
    def battery(self) -> int | None:
        """Return the level the frame sends out, None while nobody hears it. Costs it nothing."""
        info = bluetooth.async_last_service_info(self._hass, self._address, connectable=False)
        return advertised_battery(info.manufacturer_data.get(MANUFACTURER_ID)) if info else None

    async def fetch_and_show(
        self,
        index: int,
        *,
        known: bool,
        on_request: Callable[[int], Awaitable[None]],
        over: int | None = None,
        spare: Callable[[FrameMemory], Awaitable[int | None]] | None = None,
        on_memory: Callable[[FrameMemory], Awaitable[None]] | None = None,
    ) -> Outcome:
        """Have the frame fetch an album picture over its Wi-Fi and show it (``PictureFetch``)."""
        assert self._app is not None
        if self._key is None:
            self._key = await self._app.bluetooth_key(self._device_id)
        try:
            outcome = await PictureFetch(
                self._connect,
                index,
                known=known,
                on_request=on_request,
                over=over,
                spare=spare,
                on_memory=on_memory,
            ).run()
        except BluetoothAuthError as err:
            # A reset frame gets a new key: read it again next time.
            self._key = None
            _LOGGER.debug("Bluetooth of %s: %s", log_id(self._device_id), err)
            outcome = Outcome.UNREACHED
        self.last_outcome = outcome.value
        _LOGGER.debug("Fetch of %s over Bluetooth: %s", log_id(self._device_id), outcome)
        return outcome

    @asynccontextmanager
    async def _connect(self) -> AsyncIterator[FrameLink]:
        """Connect for a while. Every error in there becomes a ``BluetoothError``.

        The Bluetooth stack also lets errors through that are not its own, a BrokenPipeError or an
        AttributeError for example. Tried once per call: ``PictureFetch`` repeats within its time.
        """
        assert self._key is not None
        device = bluetooth.async_ble_device_from_address(
            self._hass, self._address, connectable=True
        )
        if device is None:
            raise BluetoothError("no adapter hears the frame")
        try:
            client = await establish_connection(
                BleakClientWithServiceCache, device, log_id(self._device_id), max_attempts=1
            )
            try:
                link = FrameLink(client, self._key)
                await link.open()
                yield link
            finally:
                await _disconnect(client)
        except BluetoothError:
            raise
        except Exception as err:
            raise BluetoothError(type(err).__name__) from err


async def _disconnect(client: BleakClientWithServiceCache) -> None:
    """Hang up; an error here must not hide how the conversation went."""
    try:
        async with asyncio.timeout(HANGUP_SECONDS):
            await client.disconnect()
    except Exception as err:
        _LOGGER.debug("Bluetooth not disconnected cleanly: %s", type(err).__name__)
