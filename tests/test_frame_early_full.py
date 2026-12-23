"""A Gen 1 frame that stops taking pictures although it reports free slots.

Measured on 2026-12-23: a frame with three pictures in ten slots ignored every wake for hours. The
only uploads that reached it were those with a release right before them.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from freezegun.api import FrozenDateTimeFactory
import pytest

from custom_components.artframe_studio.api.app_frame import FrameStorage
from custom_components.artframe_studio.api.errors import ApiUnavailableError
from custom_components.artframe_studio.frame_stored import SLOTS_LAST
from custom_components.artframe_studio.frame_sync import SyncMap
from custom_components.artframe_studio.models import DeliveryPhase

from .delivery_support import Env, delivery_fast_sleep  # noqa: F401
from .eviction_support import eviction_env, not_shown, send_one  # noqa: F401


@pytest.fixture(name="hours")
def polls_pass_time(monkeypatch: pytest.MonkeyPatch, freezer: FrozenDateTimeFactory) -> Any:
    """Let the time between two polls pass, so the later wakes of a delivery come due."""

    def install(env: Env) -> None:
        async def refresh(_refreshed: Any, seconds: float) -> bool:
            freezer.tick(timedelta(seconds=min(seconds, 300)))
            await env.coordinator.async_refresh()
            return seconds >= 300

        monkeypatch.setattr(
            "custom_components.artframe_studio.delivery_confirm._wait_refresh", refresh
        )

    return install


async def test_the_next_upload_reaches_a_frame_that_is_full_with_three(
    make: Any, hours: Any
) -> None:
    env = await make(1, 3)
    hours(env)
    env.frame.takes = 3
    held = set(env.frame.stored())
    not_shown(await send_one(env), "waiting")
    assert env.frame.released == []
    assert env.queue.sync.map.slots == 3
    second = await env.send(2)
    await env.settle()
    assert env.get(second).phase is DeliveryPhase.SHOWN
    assert env.frame.album[0]["index"] in env.frame.stored()
    # Only pictures the frame held left it, and never more than it had to give for the new one.
    assert set(env.frame.released) < held
    assert len(env.frame.stored()) <= 3


async def test_two_unheard_wakes_do_not_make_a_frame_full(make: Any, hours: Any) -> None:
    env = await make(1, 3)
    hours(env)
    env.frame.deaf_wakes = 2
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert env.frame.wakes == 3
    assert env.queue.sync.map.slots is None


@pytest.mark.parametrize("why", ["owes a release", "one picture", "memory changed", "slot freed"])
async def test_other_reasons_do_not_make_a_frame_full(make: Any, hours: Any, why: str) -> None:
    env = await make(1, 1 if why == "one picture" else 3)
    hours(env)
    env.frame.deaf_wakes = 99
    known, wake = env.queue.sync.map, env.queue._app.wake_frame
    if why == "slot freed":
        env.frame.stranded = {200}
        known.see_storage(await env.queue._app.frame_storage(env.info.device_id))

    async def and_then(device_id: str) -> None:
        await wake(device_id)
        if why == "memory changed":
            env.frame.stranded |= {200 + env.frame.wakes}
        elif why == "slot freed":
            env.frame.stranded = set()
        elif why == "owes a release":
            # Its quiet time ran out, the release is still open.
            known.unanswered = 1

    env.queue._app.wake_frame = and_then
    await send_one(env)
    assert env.frame.wakes == 4
    assert known.slots is None


async def test_a_known_limit_never_sinks(make: Any, hours: Any) -> None:
    """A frame that sleeps through every upload must not lose one picture more each time."""
    env = await make(1, 5)
    hours(env)
    env.frame.deaf_wakes = 99
    for seed in (1, 2, 3):
        await env.send(seed)
        await env.settle()
        assert env.queue.sync.map.slots == 5
    assert len(env.frame.stored()) == 4


async def test_a_wake_nobody_could_look_after_does_not_count(make: Any, hours: Any) -> None:
    env = await make(1, 3)
    hours(env)
    env.frame.deaf_wakes = 99
    wake = env.queue._app.wake_frame

    async def lost(device_id: str) -> None:
        await wake(device_id)
        if env.frame.wakes <= 2:
            raise ApiUnavailableError("HTTP 502")

    env.queue._app.wake_frame = lost
    await send_one(env)
    assert env.frame.wakes == 4
    assert env.queue.sync.map.slots is None


def _reading(count: int) -> FrameStorage:
    return FrameStorage(99, frozenset(range(1, count + 1)))


async def _full_with_three(hass: Any) -> SyncMap:
    sync_map = SyncMap(hass, None, "AA0000000001")  # type: ignore[arg-type]
    await sync_map.note_full(_reading(3))
    return sync_map


async def test_a_frame_that_takes_more_again_is_no_longer_limited(hass: Any) -> None:
    sync_map = await _full_with_three(hass)
    assert [sync_map.limited(_reading(n)).full for n in (2, 3)] == [False, True]
    assert not sync_map.limited(_reading(4)).full
    assert not sync_map.limited(_reading(3)).full


async def test_the_limit_is_asked_anew_after_a_while(
    hass: Any, freezer: FrozenDateTimeFactory
) -> None:
    sync_map = await _full_with_three(hass)
    freezer.tick(SLOTS_LAST - timedelta(minutes=1))
    assert sync_map.limited(_reading(3)).full
    freezer.tick(timedelta(minutes=2))
    assert not sync_map.limited(_reading(3)).full


async def test_a_frame_back_online_is_asked_anew(hass: Any) -> None:
    sync_map = await _full_with_three(hass)
    await sync_map.note_online(online=False)
    assert sync_map.slots == 3
    await sync_map.note_online(online=True)
    assert sync_map.slots is None


async def test_the_limit_survives_a_restart(hass: Any) -> None:
    before = await _full_with_three(hass)
    after = SyncMap(hass, None, "AA0000000001")  # type: ignore[arg-type]
    after._load_stored(before._stored_data())
    assert after.limited(_reading(3)).full
    after._load_stored({k: v for k, v in before._stored_data().items() if "slots" not in k})
    assert not after.limited(_reading(3)).full
