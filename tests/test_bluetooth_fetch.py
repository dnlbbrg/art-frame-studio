"""The Bluetooth commands of a first generation frame, against one that speaks them."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from datetime import timedelta
from typing import Any
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
import pytest

from custom_components.artframe_studio.api.app_frame import parse_key
from custom_components.artframe_studio.api.bluetooth import (
    FETCH_TIMEOUT,
    REACH_TIMEOUT,
    BluetoothAuthError,
    FrameLink,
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


async def fetch(
    frame: BluetoothFrame,
    index: int = 75,
    *,
    known: bool = False,
    over: int | None = None,
    spare: Any = None,
) -> Outcome:
    async def on_request(shown: int) -> None:
        frame.commands.append(f"noted {shown}")

    return await PictureFetch(
        frame.connect, index, known=known, on_request=on_request, over=over, spare=spare
    ).run()


@pytest.mark.parametrize("gcm", [False, True])
async def test_wifi_starts_before_the_fetch_and_the_picture_is_shown(gcm: bool) -> None:
    frame = BluetoothFrame(gcm=gcm)
    assert await fetch(frame) is Outcome.SHOWN
    assert frame.shown == 75
    assert frame.commands.index("noted 206") < frame.commands.index("0f7a00")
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


def names(index: int | None) -> Any:
    async def spare(_memory: FrameMemory) -> int | None:
        return index

    return spare


@pytest.mark.parametrize("index", [None, 10, 99])
async def test_a_full_frame_loses_nothing_that_may_not_go(index: int | None) -> None:
    """Nothing to spare, the picture on display, or one the frame does not hold."""
    frame = BluetoothFrame(tuple(range(1, 11)))
    assert await fetch(frame, spare=names(index)) is Outcome.FULL
    assert (frame.requests, frame.deletes, len(frame.listed)) == ([], [], 10)


async def test_a_number_in_two_slots_is_never_deleted() -> None:
    frame = BluetoothFrame((3, 3, *range(4, 12)))
    assert await fetch(frame, spare=names(3)) is Outcome.FULL
    assert frame.deletes == []


async def test_a_full_frame_hears_the_cloud_first() -> None:
    frame = BluetoothFrame(tuple(range(1, 11)))
    frame.on_wifi = lambda: frame.listed.remove(1) if len(frame.listed) == 10 else None
    assert await fetch(frame, spare=names(2)) is Outcome.SHOWN
    assert (frame.deletes, 2 in frame.listed) == ([], True)


async def test_a_frame_that_stays_full_loses_the_one_named() -> None:
    frame = BluetoothFrame(tuple(range(1, 11)))
    assert await fetch(frame, spare=names(2)) is Outcome.SHOWN
    assert (frame.deletes, frame.listed) == ([2], [1, *range(3, 11), 75])


@pytest.mark.parametrize("heard", [False, True])
async def test_a_lost_reply_to_a_delete_never_costs_a_second_picture(heard: bool) -> None:
    frame = BluetoothFrame(tuple(range(1, 11)))
    frame.drop_on, frame.heard = ["0f7a010202"], heard
    assert await fetch(frame, spare=names(2)) is Outcome.SHOWN
    # Unheard, the same one is asked for again.
    assert frame.deletes == ([2] if heard else [2, 2])
    assert frame.listed == [1, *range(3, 11), 75]


async def test_after_a_lost_delete_no_other_picture_is_named() -> None:
    frame = BluetoothFrame(tuple(range(1, 11)))
    frame.drop_on, frame.heard = ["0f7a010202"], False
    named = iter((2, 3))

    async def spare(_memory: FrameMemory) -> int | None:
        return next(named)

    assert await fetch(frame, spare=spare) is Outcome.FULL
    assert (frame.deletes, frame.listed) == ([2], [*range(1, 11)])


async def test_a_delete_that_does_nothing_is_asked_twice_at_most() -> None:
    frame = BluetoothFrame(tuple(range(1, 11)))
    frame.drop_on, frame.heard = ["0f7a010202"] * 5, False
    assert await fetch(frame, spare=names(2)) is Outcome.FULL
    assert len(frame.drop_on) == 3


async def test_a_frame_out_of_reach_was_asked_for_nothing() -> None:
    frame = BluetoothFrame()
    frame.present = False
    assert await fetch(frame) is Outcome.UNREACHED


@pytest.mark.parametrize(
    ("hang_from", "outcome", "limit"),
    [(1, Outcome.UNREACHED, REACH_TIMEOUT), (2, Outcome.FAILED, FETCH_TIMEOUT)],
)
async def test_a_connection_that_hangs_is_cut_off(
    hang_from: int, outcome: Outcome, limit: int
) -> None:
    """The cloud waits for the frame lock meanwhile (review of #15)."""
    frame = BluetoothFrame()
    frame.drop_on = ["0f7a01014b"]
    real, tries = frame.connect, 0
    limits: list[float] = []

    @asynccontextmanager
    async def connect() -> AsyncIterator[FrameLink]:
        nonlocal tries
        tries += 1
        if tries >= hang_from:
            when = fetch_run._limit.when()
            assert when is not None
            limits.append(when - asyncio.get_running_loop().time())
            fetch_run._limit.reschedule(0)
            await asyncio.Event().wait()
        async with real() as link:
            yield link

    async def on_request(_shown: int) -> None: ...

    fetch_run = PictureFetch(connect, 75, known=False, on_request=on_request)
    assert await fetch_run.run() is outcome
    assert limits[0] == pytest.approx(limit, abs=30)
    assert limits[0] <= limit


@pytest.mark.parametrize("index", [0, 256, 1000])
async def test_a_number_the_commands_cannot_carry_is_left_to_the_cloud(index: int) -> None:
    frame = BluetoothFrame()
    assert await fetch(frame, index) is Outcome.UNREACHED
    assert frame.connections == 0


@pytest.mark.parametrize(
    ("shown", "outcome"), [(206, Outcome.SHOWN), (75, Outcome.SHOWN), (92, Outcome.CHANGED)]
)
async def test_a_newer_choice_on_the_frame_is_left_alone(shown: int, outcome: Outcome) -> None:
    frame = BluetoothFrame((75, 92, 206))
    frame.shown = shown
    assert await fetch(frame, known=True, over=206) is outcome
    assert frame.shown == (92 if outcome is Outcome.CHANGED else 75)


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


async def test_a_frame_that_lists_a_deleted_picture_a_little_longer() -> None:
    frame = BluetoothFrame(tuple(range(1, 11)))
    answer, looks = frame._answer, 0

    def slow(command: str) -> bytes:
        nonlocal looks
        if command == "0f7a010202":
            return b""
        if command == "02" and frame.deletes:
            looks += 1
            if looks == 4:
                frame.listed.remove(2)
        return answer(command)

    frame._answer = slow  # type: ignore[method-assign]
    assert await fetch(frame, spare=names(2)) is Outcome.SHOWN
    assert frame.deletes == [2]
