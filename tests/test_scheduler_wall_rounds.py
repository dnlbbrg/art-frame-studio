"""A slideshow on a wall: with more pictures than frames no two show the same one after a change."""

from __future__ import annotations

from collections import Counter
import random

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
import pytest

from custom_components.artframe_studio.scheduler import RotationScheduler

from .test_scheduler import (
    _make,
    _rotation,
    _unload_schedulers,  # noqa: F401
)

FRAMES = ("F1", "F2", "F3")


async def _wall(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, count: int
) -> tuple[RotationScheduler, list[str]]:
    pictures = [f"p{n}" for n in range(count)]
    scheduler, _ = await _make(
        hass, freezer, albums={"A": pictures}, devices=FRAMES, places={"P": list(FRAMES)}
    )
    await scheduler._refresh_members()
    scheduler._rng = random.Random(count)
    return scheduler, pictures


@pytest.mark.parametrize("count", [4, 5, 7, 10, 20])
async def test_a_change_never_puts_one_picture_on_two_frames(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, count: int
) -> None:
    scheduler, pictures = await _wall(hass, freezer, count)
    rotation = _rotation(target_type="place", target_id="P")
    drawn: list[str] = []
    for _ in range(1000):
        wall = [await scheduler._pick(rotation, dt_util.utcnow(), device) for device in FRAMES]
        assert len(set(wall)) == len(FRAMES)
        drawn += [picture for picture in wall if picture is not None]
    # The wall still shares one round: every picture had its turn before any comes back.
    rounds = [drawn[n : n + count] for n in range(0, len(drawn) - count, count)]
    assert all(sorted(r) == sorted(pictures) for r in rounds)


@pytest.mark.parametrize("count", [4, 6, 20])
@pytest.mark.parametrize("every", [8, 0])
async def test_a_frame_that_changes_less_often_keeps_its_picture_to_itself(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, count: int, every: int
) -> None:
    """F3 takes part in every eighth change, or rests for good (0)."""
    scheduler, pictures = await _wall(hass, freezer, count)
    rotation = _rotation(target_type="place", target_id="P")
    now = dt_util.utcnow()
    wall = {device: await scheduler._pick(rotation, now, device) for device in FRAMES}
    rests = wall["F3"]
    seen: Counter[str | None] = Counter()
    for change in range(1, 1000):
        for device in FRAMES if every and change % every == 0 else FRAMES[:2]:
            wall[device] = await scheduler._pick(rotation, now, device)
            assert len(set(wall.values())) == len(FRAMES)
            seen[wall[device]] += 1
    if every:
        assert set(seen) == set(pictures)
    else:
        assert set(seen) == set(pictures) - {rests}
        # The pictures left still take turns.
        assert max(seen.values()) - min(seen.values()) <= 2


async def test_the_own_picture_and_one_on_another_frame_left_in_the_round(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    """Neither may come next: a free one repeats early and the round stays as it is."""
    scheduler, _ = await _wall(hass, freezer, 5)
    rotation = _rotation(target_type="place", target_id="P")
    await scheduler._pick(rotation, dt_util.utcnow(), "F1")
    (key,) = scheduler._played
    for _ in range(50):
        scheduler._shown = {"F1": "p0", "F2": "p1", "F3": "p2"}
        scheduler._played[key] = ["p2", "p3", "p4"]
        assert await scheduler._pick(rotation, dt_util.utcnow(), "F1") in {"p3", "p4"}
        assert scheduler._played[key] == ["p2", "p3", "p4"]
        # The last picture of a round hangs nowhere: better that one than a second copy.
        scheduler._shown = {"F1": "p0", "F2": "p1", "F3": "p2"}
        scheduler._played[key] = ["p0", "p1", "p2", "p4", "p3"]
        assert await scheduler._pick(rotation, dt_util.utcnow(), "F1") == "p4"
        scheduler._shown = {"F1": "p0", "F2": "p1", "F3": "p4"}
        scheduler._played[key] = ["p0", "p1", "p2", "p4", "p3"]
        assert await scheduler._pick(rotation, dt_util.utcnow(), "F1") == "p2"


@pytest.mark.parametrize("count", [4, 5, 7])
async def test_hand_sends_and_failed_deliveries_leave_no_second_copy(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, count: int
) -> None:
    """The last pick is not on the frame then: with one picture to spare it is the free one."""
    scheduler, pictures = await _wall(hass, freezer, count)
    rotation = _rotation(target_type="place", target_id="P")
    chance = random.Random(count)
    wall: dict[str, str | None] = dict(zip(FRAMES, pictures, strict=False))
    scheduler._delivered = wall.get  # type: ignore[method-assign,assignment]
    for _ in range(3000):
        device, event = chance.choice(FRAMES), chance.random()
        if event < 0.2:
            taken = [wall[d] for d in FRAMES if d != device]
            wall[device] = chance.choice([p for p in pictures if p not in taken])
            continue
        chosen = await scheduler._pick(rotation, dt_util.utcnow(), device)
        assert chosen not in wall.values()
        if event < 0.8:
            wall[device] = chosen  # else the delivery failed


@pytest.mark.parametrize("count", [1, 2, 3])
async def test_too_few_pictures_still_change_the_wall(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, count: int
) -> None:
    scheduler, pictures = await _wall(hass, freezer, count)
    rotation = _rotation(target_type="place", target_id="P")
    last: dict[str, str | None] = {}
    for _ in range(300):
        for device in FRAMES:
            chosen = await scheduler._pick(rotation, dt_util.utcnow(), device)
            assert chosen in pictures
            assert count == 1 or chosen != last.get(device)
            last[device] = chosen
