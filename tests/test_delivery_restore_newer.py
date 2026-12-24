"""A picture sent for good after a temporary show must never be replaced by the older one."""

from __future__ import annotations

from datetime import timedelta

from freezegun.api import FrozenDateTimeFactory
import pytest
from pytest_homeassistant.common import async_fire_time_changed

from custom_components.artframe_studio.api.errors import ApiCommandError, ApiNotSentError
from custom_components.artframe_studio.const import (
    PRIORITY_AUTOMATION,
    PRIORITY_SCHEDULE,
    RESTORE_RECHECK_SECONDS,
    RESTORE_RETRY_SECONDS,
)

from .delivery_support import (
    Env,
    delivery_env,  # noqa: F401
    delivery_fast_sleep,  # noqa: F401
)
from .test_delivery_restore import Gate, P, _later, _restores, _shown_then_temporary

SENDERS = [(PRIORITY_AUTOMATION, "service"), (PRIORITY_SCHEDULE, "schedule")]


async def test_automation_picture_between_two_temporary_shows_is_what_comes_back(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    await _shown_then_temporary(env, 600)
    permanent = await env.send(3, priority=PRIORITY_AUTOMATION, source="service")
    await env.settle()
    await env.send(4, priority=PRIORITY_AUTOMATION, source="service", temporary_seconds=60)
    await env.settle()
    await _later(env, freezer, 61)
    assert [d.image_id for d in _restores(env)] == [permanent.image_id]


@pytest.mark.parametrize(("priority", "source"), SENDERS)
async def test_retried_restore_leaves_a_newer_picture_alone(
    env: Env, freezer: FrozenDateTimeFactory, priority: int, source: str
) -> None:
    await _shown_then_temporary(env, 60)
    env.frame.upload_errors = [ApiNotSentError("offline")]
    await _later(env, freezer, 61)
    newer = await env.send(3, priority=priority, source=source)
    await env.settle()
    assert env.phase(newer) is P.SHOWN
    await _later(env, freezer, RESTORE_RETRY_SECONDS + 1)
    assert [d.phase for d in _restores(env)] == [P.FAILED]


@pytest.mark.parametrize(
    ("priority", "source", "retried"),
    [
        (PRIORITY_AUTOMATION, "service", False),
        (PRIORITY_AUTOMATION, "service", True),
        # Before the first try a schedule send is older than the show: see the queue's tests.
        (PRIORITY_SCHEDULE, "schedule", True),
    ],
)
async def test_restore_waits_for_a_picture_still_on_its_way(
    env: Env, freezer: FrozenDateTimeFactory, priority: int, source: str, retried: bool
) -> None:
    await _shown_then_temporary(env, 60)
    if retried:
        env.frame.upload_errors = [ApiNotSentError("offline")]
        await _later(env, freezer, 61)
    before = len(_restores(env))
    with Gate(env, freezer, "upload") as gate:
        newer = await env.send(3, priority=priority, source=source)
        await gate.wait_held(env, newer, "upload")
        freezer.tick(timedelta(seconds=RESTORE_RETRY_SECONDS + 1))
        async_fire_time_changed(env.hass)
        await env.hass.async_block_till_done()
        assert len(_restores(env)) == before
        gate.event.set()
        await env.settle()
    assert env.phase(newer) is P.SHOWN
    await _later(env, freezer, RESTORE_RECHECK_SECONDS + 1)
    assert len(_restores(env)) == before


async def test_restore_comes_after_all_when_the_newer_picture_fails(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    first = await _shown_then_temporary(env, 60)
    env.frame.upload_errors = [ApiCommandError(190, "no")]
    with Gate(env, freezer, "upload") as gate:
        newer = await env.send(3, priority=PRIORITY_AUTOMATION, source="service")
        await gate.wait_held(env, newer, "upload")
        freezer.tick(timedelta(seconds=61))
        async_fire_time_changed(env.hass)
        await env.hass.async_block_till_done()
        gate.event.set()
        await env.settle()
    assert env.phase(newer) is P.FAILED
    await _later(env, freezer, RESTORE_RECHECK_SECONDS + 1)
    assert [d.image_id for d in _restores(env)] == [first.image_id]
