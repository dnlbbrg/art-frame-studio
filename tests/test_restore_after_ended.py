"""A temporary picture never comes back for good, whatever ended its show."""

from __future__ import annotations

from datetime import timedelta

from freezegun.api import FrozenDateTimeFactory
import pytest

from custom_components.artframe_studio.api.errors import ApiCommandError, ApiNotSentError
from custom_components.artframe_studio.const import (
    PRIORITY_AUTOMATION,
    PRIORITY_MANUAL,
    PRIORITY_SCHEDULE,
    RESTORE_RETRIES,
    RESTORE_RETRY_SECONDS,
)
from custom_components.artframe_studio.models import Delivery

from .delivery_support import (
    Env,
    delivery_env,  # noqa: F401
    delivery_fast_sleep,  # noqa: F401
)
from .test_delivery_restore import Gate, P, _aged, _later, _restores, _shown_then_temporary


async def _unconfirmed(env: Env, seed: int, *, priority: int = PRIORITY_AUTOMATION) -> Delivery:
    """Send a picture for good that the frame never confirms."""
    env.frame.upload_delay_polls = 999
    sent = await env.send(seed, priority=priority, source="service")
    await env.settle()
    assert env.phase(sent) is P.UNCONFIRMED
    env.frame.pending.clear()
    env.frame.upload_delay_polls = 0
    return sent


async def _temporary_again(env: Env, freezer: FrozenDateTimeFactory, seed: int = 4) -> list[str]:
    """Run one more temporary show to its end and return what the restores sent after it."""
    before = {d.id for d in _restores(env)}
    await env.send(seed, temporary_seconds=60)
    await env.settle()
    await _later(env, freezer, 61)
    return [d.image_id for d in _restores(env) if d.id not in before]


@pytest.mark.parametrize("restart", [False, True])
@pytest.mark.parametrize("seconds", [600, 36000])
@pytest.mark.parametrize("priority", [PRIORITY_AUTOMATION, PRIORITY_MANUAL])
async def test_an_unconfirmed_picture_is_the_way_back_of_the_next_show(
    env: Env, freezer: FrozenDateTimeFactory, priority: int, seconds: int, restart: bool
) -> None:
    await _shown_then_temporary(env, seconds)
    newer = await _unconfirmed(env, 3, priority=priority)
    assert env.queue.temporary() is None
    assert await env.queue.restore() is None
    if restart:
        await env.queue.async_unload()
        env.build_queue()
        await env.queue.resume_after_restart()
        await env.settle()
    assert await _temporary_again(env, freezer) == [newer.image_id]


async def test_a_show_sent_while_an_automation_picture_confirms_goes_back_to_that_picture(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    await _shown_then_temporary(env, 3600)
    env.frame.upload_delay_polls = 999
    with Gate(env, freezer, "confirm") as gate:
        newer = await env.send(3, priority=PRIORITY_AUTOMATION, source="service")
        await gate.wait_held(env, newer, "confirm")
        second = await env.send(4, temporary_seconds=60)
        gate.event.set()
        await env.wait_phase(newer, P.UNCONFIRMED)
        env.frame.upload_delay_polls = 0
        await env.settle()
    assert env.phase(second) is P.SHOWN
    await _later(env, freezer, 61)
    assert [d.image_id for d in _restores(env)] == [newer.image_id]


async def test_a_hand_send_that_fails_leaves_the_way_back_of_the_show_it_ended(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    first = await _shown_then_temporary(env, 3600)
    env.frame.upload_errors = [ApiNotSentError("offline")]
    failed = await env.send(3)
    await env.settle()
    assert env.phase(failed) is P.FAILED
    assert await _temporary_again(env, freezer) == [first.image_id]


@pytest.mark.parametrize("what", ["app", "rotation"])
async def test_the_way_back_noted_for_an_ended_show_gives_way_to_what_the_frame_shows(
    env: Env, freezer: FrozenDateTimeFactory, what: str
) -> None:
    await _shown_then_temporary(env, 3600)
    await _unconfirmed(env, 3)
    if what == "rotation":
        now_shown = await env.send(5, priority=PRIORITY_SCHEDULE, source="schedule")
        await env.settle()
        expected = now_shown.image_id
    else:
        env.frame.displayed = env.frame.album[0]["key"]  # chosen in the vendor app
        await env.coordinator.poll()
        expected = None  # copied into the library by the next show
    key = env.coordinator.cached_key
    restored = await _temporary_again(env, freezer)
    assert restored == [expected or env.queue.sync.image_for_key(key)]


@pytest.mark.parametrize("how", ["restore_unconfirmed", "given_up"])
async def test_a_restore_that_never_landed_is_still_the_way_back(
    env: Env, freezer: FrozenDateTimeFactory, how: str
) -> None:
    first = await _shown_then_temporary(env)
    if how == "given_up":
        env.frame.upload_error = ApiCommandError(500, "refused")
        await _later(env, freezer, 61)
        for _ in range(RESTORE_RETRIES):
            await _later(env, freezer, RESTORE_RETRY_SECONDS + 1)
        env.frame.upload_error = None
    else:
        env.frame.upload_delay_polls = 999
        await _later(env, freezer, 61)
        assert [d.phase for d in _restores(env)] == [P.UNCONFIRMED]
        env.frame.pending.clear()
        env.frame.upload_delay_polls = 0
    assert await _temporary_again(env, freezer) == [first.image_id]


async def test_back_now_behind_an_unconfirmed_picture_is_tried_again(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    first = await _shown_then_temporary(env, 3600)
    env.frame.upload_delay_polls = 999
    with Gate(env, freezer, "confirm") as gate:
        newer = await env.send(3, priority=PRIORITY_AUTOMATION, source="service")
        await gate.wait_held(env, newer, "confirm")
        freezer.tick(timedelta(seconds=1))
        back = await env.queue.restore()
        assert back is not None
        env.frame.upload_errors = [ApiNotSentError("offline")]
        gate.event.set()
        await env.settle()
    assert (env.phase(newer), env.phase(back)) == (P.UNCONFIRMED, P.FAILED)
    env.frame.upload_delay_polls = 0
    await _later(env, freezer, RESTORE_RETRY_SECONDS + 1)
    assert [(d.image_id, d.phase) for d in _restores(env)] == [
        (first.image_id, P.FAILED),
        (first.image_id, P.SHOWN),
    ]


@pytest.mark.parametrize("newer_fails", [False, True])
async def test_a_restore_that_fails_after_a_newer_hand_send_is_not_tried_again(
    env: Env, freezer: FrozenDateTimeFactory, newer_fails: bool
) -> None:
    await _shown_then_temporary(env, 3600)
    with Gate(env, freezer, "upload") as gate:
        back = await env.queue.restore()
        assert back is not None
        await gate.wait_held(env, back, "upload")
        newer = await env.send(3)
        env.frame.upload_errors = [ApiNotSentError("offline")] * (2 if newer_fails else 1)
        gate.event.set()
        await env.settle()
    assert (env.phase(back), env.phase(newer)) == (P.FAILED, P.FAILED if newer_fails else P.SHOWN)
    await _later(env, freezer, RESTORE_RETRY_SECONDS + 1)
    assert len(_restores(env)) == 1


async def test_a_restore_that_expired_in_the_queue_is_tried_again(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    first = await _shown_then_temporary(env, 3600)
    with Gate(env, freezer, "upload") as gate:
        blocker = await env.send(4, priority=PRIORITY_SCHEDULE, source="schedule")
        await gate.wait_held(env, blocker, "upload")
        back = await env.queue.restore()
        assert back is not None
        env.queue._deliveries[back.id] = _aged(env.queue._deliveries[back.id])
        await env.queue._expire_stale()
        assert env.phase(back) is P.EXPIRED
        env.frame.upload_errors = [ApiNotSentError("offline")]  # the rotation's picture
        gate.event.set()
        await env.settle()
    await _later(env, freezer, RESTORE_RETRY_SECONDS + 1)
    assert [(d.image_id, d.phase) for d in _restores(env)][-1] == (first.image_id, P.SHOWN)


async def test_a_show_over_an_unknown_picture_brings_nothing_back(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    env.frame.displayed = None  # a new frame: nothing to remember
    await env.coordinator.async_refresh()
    show = await env.send(2, temporary_seconds=60)
    await env.settle()
    assert env.phase(show) is P.SHOWN
    assert env.queue.show_until() is not None
    assert env.queue.temporary() is None
    assert await env.queue.restore() is None
    await _later(env, freezer, 61)
    assert _restores(env) == []
    assert env.queue.show_until() is None
