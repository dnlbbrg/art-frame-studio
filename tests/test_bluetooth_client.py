"""The way through Home Assistant's Bluetooth: reach, battery, connection errors and the key."""

from __future__ import annotations

from collections.abc import Iterator
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, patch

from bleak.exc import BleakError
from homeassistant.core import HomeAssistant
import pytest

from custom_components.artframe_studio.api.bluetooth import MANUFACTURER_ID, Outcome
from custom_components.artframe_studio.bluetooth_client import FrameBluetooth, address_of
from custom_components.artframe_studio.sync_start import _resume_queues

from .bluetooth_support import KEY, BluetoothFrame

MODULE = "custom_components.artframe_studio.bluetooth_client"


class Client(BluetoothFrame):
    """The simulated frame as a Bleak client."""

    disconnects = 0
    write_error: Exception | None = None
    hangup_error: Exception | None = None

    async def write_gatt_char(self, uuid: str, data: bytes, response: bool) -> None:
        if self.write_error is not None:
            raise self.write_error
        await super().write_gatt_char(uuid, data, response)

    async def disconnect(self) -> None:
        self.disconnects += 1
        if self.hangup_error is not None:
            raise self.hangup_error


@pytest.fixture
def client() -> Client:
    return Client()


@pytest.fixture
def ha(client: Client) -> Iterator[Any]:
    """Home Assistant's Bluetooth with the frame in reach."""
    info = SimpleNamespace(manufacturer_data={MANUFACTURER_ID: bytes([0] * 7 + [84, 75, 0])})
    fake = SimpleNamespace(
        async_address_present=lambda _hass, _address, connectable: True,
        async_last_service_info=lambda _hass, _address, connectable: info,
        async_ble_device_from_address=lambda _hass, _address, connectable: object(),
    )
    with (
        patch(f"{MODULE}.bluetooth", fake),
        patch(f"{MODULE}.establish_connection", AsyncMock(return_value=client)),
        patch("custom_components.artframe_studio.api.bluetooth._pause", AsyncMock()),
    ):
        yield fake


def frame_link(hass: HomeAssistant) -> tuple[FrameBluetooth, AsyncMock]:
    key = AsyncMock(return_value=KEY)
    app = SimpleNamespace(bluetooth_key=key)
    return FrameBluetooth(hass, "AA0000000001", app), key  # type: ignore[arg-type]


async def fetch(link: FrameBluetooth) -> Outcome:
    return await link.fetch_and_show(75, known=False, on_request=AsyncMock())


def test_the_address_is_the_device_id_with_colons() -> None:
    assert address_of("aa0000000001") == "AA:00:00:00:00:01"


async def test_the_picture_arrives_and_the_key_is_read_once(
    hass: HomeAssistant, ha: Any, client: Client
) -> None:
    link, key = frame_link(hass)
    assert link.reachable
    assert await fetch(link) is Outcome.SHOWN
    assert (link.last_outcome, client.shown, client.disconnects) == ("shown", 75, 1)
    client.shown = 92
    assert await link.fetch_and_show(75, known=True, on_request=AsyncMock()) is Outcome.SHOWN
    key.assert_awaited_once_with("AA0000000001")


async def test_a_reset_frame_gets_its_new_key_next_time(
    hass: HomeAssistant, ha: Any, client: Client
) -> None:
    link, key = frame_link(hass)
    client.refuse_key = True
    assert await fetch(link) is Outcome.UNREACHED
    client.refuse_key = False
    assert await fetch(link) is Outcome.SHOWN
    assert key.await_count == 2


@pytest.mark.parametrize(
    "error",
    [BleakError("gone"), TimeoutError(), EOFError(), BrokenPipeError(), AttributeError("bus")],
)
async def test_bluetooth_errors_end_as_unreached(
    hass: HomeAssistant, ha: Any, client: Client, error: Exception
) -> None:
    client.write_error = error
    assert await fetch(frame_link(hass)[0]) is Outcome.UNREACHED
    assert client.disconnects == 3


async def test_one_try_per_connect_the_fetch_repeats_itself(hass: HomeAssistant, ha: Any) -> None:
    with patch(f"{MODULE}.establish_connection", AsyncMock(side_effect=TimeoutError)) as connect:
        assert await fetch(frame_link(hass)[0]) is Outcome.UNREACHED
    assert [c.kwargs["max_attempts"] for c in connect.await_args_list] == [1, 1, 1]


async def test_a_bad_hangup_does_not_hide_the_result(
    hass: HomeAssistant, ha: Any, client: Client
) -> None:
    client.hangup_error = BleakError("gone")
    assert await fetch(frame_link(hass)[0]) is Outcome.SHOWN


async def test_a_frame_nobody_can_connect_to_is_unreached(hass: HomeAssistant, ha: Any) -> None:
    ha.async_ble_device_from_address = lambda _hass, _address, connectable: None
    assert await fetch(frame_link(hass)[0]) is Outcome.UNREACHED


async def test_the_battery_is_heard_without_connecting(
    hass: HomeAssistant, ha: Any, client: Client
) -> None:
    link, key = frame_link(hass)
    assert link.battery() == 84
    ha.async_last_service_info = lambda _hass, _address, connectable: None
    assert link.battery() is None
    assert client.connections == 0
    key.assert_not_awaited()


def runtime_of(*, fetches: bool) -> tuple[Any, Any, Any]:
    queue = SimpleNamespace(bluetooth=None, resume_after_restart=AsyncMock())
    coordinator = SimpleNamespace(heard_battery=None)
    runtime = SimpleNamespace(
        queues={"AA0000000001": queue},
        coordinators={"AA0000000001": coordinator},
        frames={"AA0000000001": SimpleNamespace(fetches_on_wake=fetches)},
        app=object(),
    )
    return runtime, queue, coordinator


async def test_a_house_without_bluetooth_only_resumes(hass: HomeAssistant, ha: Any) -> None:
    runtime, queue, coordinator = runtime_of(fetches=True)
    await _resume_queues(hass, runtime)
    assert (queue.bluetooth, coordinator.heard_battery) == (None, None)
    queue.resume_after_restart.assert_awaited_once()


async def test_a_delivery_that_goes_on_after_a_restart_has_bluetooth(
    hass: HomeAssistant, ha: Any
) -> None:
    runtime, queue, coordinator = runtime_of(fetches=True)
    hass.config.components.add("bluetooth")
    seen: list[Any] = []
    queue.resume_after_restart = AsyncMock(side_effect=lambda: seen.append(queue.bluetooth))
    await _resume_queues(hass, runtime)
    assert isinstance(seen[0], FrameBluetooth)
    assert coordinator.heard_battery() == 84


async def test_a_second_generation_frame_gets_no_bluetooth(hass: HomeAssistant, ha: Any) -> None:
    runtime, queue, coordinator = runtime_of(fetches=False)
    hass.config.components.add("bluetooth")
    await _resume_queues(hass, runtime)
    assert (queue.bluetooth, coordinator.heard_battery) == (None, None)
