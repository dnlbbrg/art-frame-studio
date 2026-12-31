"""The Bluetooth commands of a first generation frame, against one that speaks them."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import timedelta
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
import pytest

from custom_components.artframe_studio.api.app_frame import parse_key
from custom_components.artframe_studio.api.bluetooth import (
    FETCH_TIMEOUT,
    BluetoothAuthError,
    FrameMemory,
    Outcome,
    PictureFetch,
    advertised_battery,
)
from custom_components.artframe_studio.api.errors import ApiError

from .bluetooth_support import KEY, BluetoothFrame


@pytest.fixture(autouse=True)
def no_waits(freezer: FrozenDateTimeFactory) -> Iterator[None]:
    async def pause(seconds: float) -> None:
        freezer.tick(timedelta(seconds=seconds))

    with patch("custom_components.artframe_studio.api.bluetooth._pause", pause):
        yield


async def fetch(frame: BluetoothFrame, index: int = 75, *, known: bool = False) -> Outcome:
    async def on_request() -> None:
        frame.commands.append("noted")

    return await PictureFetch(frame.connect, index, known=known, on_request=on_request).run()


@pytest.mark.parametrize("gcm", [False, True])
async def test_wifi_starts_before_the_fetch_and_the_picture_is_shown(gcm: bool) -> None:
    frame = BluetoothFrame(gcm=gcm)
    assert await fetch(frame) is Outcome.SHOWN
    assert frame.shown == 75
    assert frame.commands.index("noted") < frame.commands.index("0f7a00")
    assert frame.commands.index("0f7a00") < frame.commands.index("0f7a01014b")
    assert len(frame.requests) == 1


async def test_a_picture_it_holds_already_is_only_shown() -> None:
    frame = BluetoothFrame((75, 92))
    assert await fetch(frame, known=True) is Outcome.SHOWN
    assert (frame.shown, frame.requests) == (75, [])


async def test_a_number_that_stands_for_an_older_picture_is_left_alone() -> None:
    frame = BluetoothFrame((75, 92))
    assert await fetch(frame) is Outcome.TAKEN
    assert (frame.shown, frame.requests) == (92, [])


@pytest.mark.parametrize("command", ["0f7a00", "0f7a01014b", "0f7b00", "0f7a024b", "02"])
async def test_a_lost_connection_is_waited_out(command: str) -> None:
    frame = BluetoothFrame()
    frame.drop_on = [command]
    assert await fetch(frame) is Outcome.SHOWN
    assert frame.connections == 2


async def test_a_connection_lost_while_downloading_asks_no_second_time() -> None:
    frame = BluetoothFrame()
    frame.script = [1, 1, 1, 2]
    real, polls = frame.write_gatt_char, 0

    async def write(uuid: str, data: bytes, response: bool) -> None:
        nonlocal polls
        await real(uuid, data, response)
        if frame.commands and frame.commands[-1] == "0f7b00":
            polls += 1
            if polls == 2:
                frame.drop_on = ["02"]

    frame.write_gatt_char = write  # type: ignore[method-assign]
    assert await fetch(frame) is Outcome.SHOWN
    assert (len(frame.requests), frame.connections) == (1, 2)


async def test_a_download_that_never_starts_is_asked_for_twice() -> None:
    frame = BluetoothFrame()
    frame.script = []
    assert await fetch(frame) is Outcome.FAILED
    assert len(frame.requests) == 2


async def test_a_download_that_failed_is_not_repeated() -> None:
    frame = BluetoothFrame()
    frame.script = [1, 3]
    assert await fetch(frame) is Outcome.FAILED
    assert len(frame.requests) == 1


async def test_an_old_failure_does_not_count() -> None:
    frame = BluetoothFrame()
    frame.state, frame.script = 3, [3, 3, 1, 2]
    assert await fetch(frame) is Outcome.SHOWN
    assert len(frame.requests) == 1


async def test_a_full_frame_is_asked_for_nothing() -> None:
    frame = BluetoothFrame(tuple(range(1, 11)))
    assert await fetch(frame) is Outcome.FULL
    assert frame.requests == []


async def test_a_frame_out_of_reach_was_asked_for_nothing() -> None:
    frame = BluetoothFrame()
    frame.present = False
    assert await fetch(frame) is Outcome.UNREACHED


async def test_a_frame_that_falls_silent_ends_in_time(freezer: FrozenDateTimeFactory) -> None:
    frame = BluetoothFrame()
    frame.drop_on = ["0f7a01014b"]
    start = freezer.time_to_freeze

    async def write(uuid: str, data: bytes, response: bool) -> None:
        if frame.requests:
            frame.present = False
        await BluetoothFrame.write_gatt_char(frame, uuid, data, response)
        if frame.requests:
            frame.present = False

    frame.on_stored = lambda _index: None
    frame.write_gatt_char = write  # type: ignore[method-assign]
    real = frame.connect

    def connect():
        frame.present = not frame.requests
        return real()

    frame.connect = connect  # type: ignore[method-assign]
    assert await fetch(frame) is Outcome.FAILED
    assert (freezer.time_to_freeze - start).total_seconds() < FETCH_TIMEOUT + 30


async def test_a_refused_key_is_told_apart() -> None:
    frame = BluetoothFrame()
    frame.refuse_key = True
    with pytest.raises(BluetoothAuthError):
        await fetch(frame)


def test_zeros_and_repeats_are_no_pictures_but_take_a_slot() -> None:
    memory = FrameMemory(7, (7, 7, 8, 0, 1, 2, 3, 4, 5, 6))
    assert memory.stored == frozenset(range(1, 9))
    assert memory.full


@pytest.mark.parametrize(
    ("data", "level"),
    [
        (None, None),
        (bytes(9), None),
        (bytes([0] * 7 + [84, 75, 0]), 84),
        (bytes([0] * 7 + [0x80 | 84, 75, 0]), 84),  # charging
        (bytes([0] * 7 + [127, 75, 0]), None),
    ],
)
def test_the_battery_level_a_frame_sends_out(data: bytes | None, level: int | None) -> None:
    assert advertised_battery(data) == level


def test_the_key_is_read_and_never_printed() -> None:
    reply = {"communicationKey": {"keyId": KEY.key_id.hex(), "key": KEY.key.hex()}}
    assert parse_key(reply) == KEY
    assert KEY.key.hex() not in repr(parse_key(reply))
    assert str(KEY.key) not in repr(parse_key(reply))


@pytest.mark.parametrize(
    "reply",
    [
        None,
        {},
        {"communicationKey": None},
        {"communicationKey": {"keyId": "2a", "key": "secret"}},
        {"communicationKey": {"keyId": "2a", "key": "00"}},
    ],
)
def test_an_unknown_key_reply_is_an_error_without_its_text(reply: object) -> None:
    with pytest.raises(ApiError) as err:
        parse_key(reply)
    assert "secret" not in str(err.value)
