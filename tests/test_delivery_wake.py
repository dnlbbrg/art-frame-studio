"""Tests for a delivery to a frame that fetches an uploaded picture only when it wakes."""

from __future__ import annotations

import asyncio
from dataclasses import replace
from datetime import timedelta
import time
from types import SimpleNamespace
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
from homeassistant.util import dt as dt_util
import pytest

from custom_components.artframe_studio import wire
from custom_components.artframe_studio.api.errors import ApiNotSentError
from custom_components.artframe_studio.capabilities import capabilities_for
from custom_components.artframe_studio.const import (
    CONFIRM_DEADLINE_SECONDS,
    WAKE_WAIT_CAP_SECONDS,
)
from custom_components.artframe_studio.models import Capability, Delivery, DeliveryPhase, Support

from .delivery_support import (
    Env,
    delivery_env,  # noqa: F401
    delivery_fast_sleep,  # noqa: F401
)
from .fakes import frame_info, pattern

DELIVERY = "custom_components.artframe_studio.delivery_confirm"
ACTIVE_POLLS = 8


def _gen1(env: Env, *, app: bool = False) -> None:
    env.info = frame_info(
        generation=1,
        model="AI Art Frame",
        capabilities=capabilities_for("AI Art Frame", "V0.7-1.4", set(), app),
    )
    env.build_queue(app=app)


async def _parked(env: Env) -> None:
    """Wait until the delivery has used up its active polls and listens for a refresh.

    A resumed queue has the late look's listener from the start, so look for the wait's own.
    """
    for _ in range(500):
        if any(update == env.queue._woken.set for update, _ in env.coordinator._listeners.values()):
            return
        await env.hass.async_add_executor_job(time.sleep, 0.01)
    raise AssertionError("the delivery never parked")


def _ticking_wait(freezer: FrozenDateTimeFactory, waits: list[float]):
    """A _wait_refresh that lets the whole wait pass at once, with no refresh."""

    async def wait(_refreshed: object, seconds: float) -> bool:
        waits.append(seconds)
        freezer.tick(timedelta(seconds=seconds))
        return False

    return wait


def test_only_a_frame_without_rotation_join_and_display_mode_fetches_on_wake() -> None:
    gen1 = capabilities_for("AI Art Frame", None, set(), False)
    gen2 = capabilities_for("AI Art Frame 2", None, set(), False)
    unknown = capabilities_for("Other Frame", None, set(), False)
    assert frame_info(capabilities=gen1).fetches_on_wake
    assert not frame_info(capabilities=gen2).fetches_on_wake
    assert not frame_info(capabilities=unknown).fetches_on_wake
    odd = {**gen1, Capability.UPLOAD: Support.UNVERIFIED}
    assert not replace(frame_info(), capabilities=odd).fetches_on_wake


def test_the_wire_sends_the_wake_and_its_cap_only_for_a_frame_that_fetches_on_wake() -> None:
    gen1 = frame_info(capabilities=capabilities_for("AI Art Frame", None, set(), False))
    runtime = SimpleNamespace(
        coordinators={gen1.device_id: SimpleNamespace(wake_rhythm=lambda: None)}
    )
    assert wire._wake(runtime, gen1) == {  # type: ignore[arg-type]
        "last_at": None,
        "every_s": None,
        "cap_s": WAKE_WAIT_CAP_SECONDS,
    }
    assert wire._wake(runtime, frame_info()) is None  # type: ignore[arg-type]


async def test_sleeping_frame_waits_past_the_confirm_deadline_and_confirms_on_a_refresh(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    _gen1(env)
    env.frame.upload_delay_polls = ACTIVE_POLLS + 1
    delivery = await env.send(1)
    await _parked(env)
    assert env.phase(delivery) is DeliveryPhase.CONFIRMING
    calls = env.frame.status_calls
    freezer.tick(timedelta(seconds=CONFIRM_DEADLINE_SECONDS + 60))
    # nothing polls while it waits
    assert env.frame.status_calls == calls
    await env.coordinator.async_refresh()
    await env.settle()
    # Without the app account the cloud's report is all there is, and it is no proof.
    done = env.get(delivery)
    assert (done.phase, done.error) == (DeliveryPhase.UNCONFIRMED, "cloud_only")
    # the only status read after the active window is the coordinator's own refresh
    assert env.frame.status_calls == calls + 1
    assert env.frame.status_kinds[-1] == "status"
    assert not env.coordinator._listeners


async def test_without_a_rhythm_a_stuck_delivery_ends_unconfirmed_after_the_cap(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    _gen1(env)
    env.frame.display_on_upload = False
    waits: list[float] = []
    with patch(f"{DELIVERY}._wait_refresh", _ticking_wait(freezer, waits)):
        delivery = await env.send(1)
        await env.settle()
    assert env.phase(delivery) is DeliveryPhase.UNCONFIRMED
    assert len(waits) == 1
    assert WAKE_WAIT_CAP_SECONDS - 600 < waits[0] <= WAKE_WAIT_CAP_SECONDS
    # the active polls and the last look at the end of the wait
    assert env.frame.status_calls == 1 + ACTIVE_POLLS + 1


async def test_a_wake_rhythm_ends_the_wait_after_the_next_wake_and_one_rhythm(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    _gen1(env)
    env.frame.display_on_upload = False
    waits: list[float] = []
    last = dt_util.utcnow() - timedelta(minutes=5)
    with (
        patch.object(env.coordinator, "wake_rhythm", lambda: (last, 900)),
        patch(f"{DELIVERY}._wait_refresh", _ticking_wait(freezer, waits)),
    ):
        delivery = await env.send(1)
        await env.settle()
    assert env.phase(delivery) is DeliveryPhase.UNCONFIRMED
    # the next wake is 10 min after confirming began, one rhythm (15 min) later it gives up
    assert 1500 - 300 < waits[0] <= 1500


async def test_a_newer_delivery_ends_the_wait_of_the_parked_one(env: Env) -> None:
    _gen1(env)
    env.frame.display_on_upload = False
    first = await env.send(1)
    await _parked(env)
    await env.send(2)
    await env.wait_phase(first, DeliveryPhase.UNCONFIRMED)
    await env.queue.async_unload()


async def test_a_key_that_lags_is_unconfirmed_landed_never_replaced(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    """Gen 1 keeps reporting the old key: nothing new was seen, so it cannot be 'replaced'."""
    env.frame.show(pattern(50))
    await env.coordinator.async_refresh()
    _gen1(env, app=True)
    env.frame.display_on_upload = False
    waits: list[float] = []
    with patch(f"{DELIVERY}._wait_refresh", _ticking_wait(freezer, waits)):
        delivery = await env.send(1)
        await env.settle()
    done = env.get(delivery)
    assert (done.phase, done.error) == (DeliveryPhase.UNCONFIRMED, "landed")


# ---- a Gen 1 frame hung at 90 degrees (the cloud turns every upload by it)


def _gen1_at_90(env: Env, *, app: bool = False) -> None:
    env.info = replace(
        frame_info(
            generation=1,
            model="AI Art Frame",
            capabilities=capabilities_for("AI Art Frame", "V0.7-1.4", set(), app),
        ),
        mounting=90,
    )
    env.coordinator.frame = env.info
    env.frame.cloud_mounting = 90
    env.build_queue(app=app)


async def test_gen1_at_mounting_90_parks_and_confirms_on_a_refresh(env: Env) -> None:
    _gen1_at_90(env)
    env.frame.upload_delay_polls = ACTIVE_POLLS + 1
    delivery = await env.send(1)
    await _parked(env)
    assert env.phase(delivery) is DeliveryPhase.CONFIRMING
    await env.coordinator.async_refresh()
    await env.settle()
    assert (env.get(delivery).phase, env.get(delivery).error) == (
        DeliveryPhase.UNCONFIRMED,
        "cloud_only",
    )


async def test_gen1_at_mounting_90_that_only_landed_is_unconfirmed_landed(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    _gen1_at_90(env, app=True)
    env.frame.display_on_upload = False
    waits: list[float] = []
    with patch(f"{DELIVERY}._wait_refresh", _ticking_wait(freezer, waits)):
        delivery = await env.send(1)
        await env.settle()
    done = env.get(delivery)
    assert (done.phase, done.error) == (DeliveryPhase.UNCONFIRMED, "landed")
    assert env.frame.cloud_mounting == 90


async def test_gen1_at_mounting_90_resumes_a_parked_delivery_after_a_restart(
    env: Env,
) -> None:
    _gen1_at_90(env, app=True)
    # the picture shows later than both active windows, so the resume parks again
    env.frame.upload_delay_polls = 3 * ACTIVE_POLLS
    delivery = await env.send(1)
    await _parked(env)
    await env.queue.async_unload()
    env.build_queue(app=True)
    await env.queue.resume_after_restart()
    await _parked(env)
    env.frame.pending[0][0] = 1  # the frame wakes and fetches it
    await env.coordinator.async_refresh()
    await env.settle()
    assert env.phase(delivery) is DeliveryPhase.SHOWN
    assert env.frame.upload_calls == 1


# ---- one foreign report is one poll, however often a parked delivery wakes


def _count_compares(env: Env) -> list[bool | None]:
    """Record the outcome of every comparison of a reported picture from now on."""
    seen: list[bool | None] = []
    original = env.queue._compare_reported

    async def spy(*args: object) -> bool | None:
        outcome = await original(*args)  # type: ignore[arg-type]
        seen.append(outcome)
        return outcome

    env.queue._compare_reported = spy  # type: ignore[method-assign]
    return seen


async def _foreign_report(env: Env, seen: list[bool | None], *, count: int) -> None:
    """The frame shows other content and the coordinator refreshes; wait until it was judged."""
    env.frame.show(pattern(900 + count))
    await env.coordinator.async_refresh()
    for _ in range(500):
        if len(seen) == count:
            return
        await env.hass.async_add_executor_job(time.sleep, 0.01)
    raise AssertionError("the parked delivery never judged the report")


async def _park_after_foreign_report(
    env: Env, *, in_last_active_poll: bool
) -> tuple[Delivery, list[bool | None]]:
    """Park a Gen 1 delivery that has seen exactly one report of other content."""
    env.frame.show(pattern(5))
    await env.coordinator.async_refresh()
    _gen1(env)
    env.frame.upload_delay_polls = 99
    if in_last_active_poll:
        env.frame.pending.append([ACTIVE_POLLS, env.frame.add(pattern(998))])
    delivery = await env.send(1)
    await _parked(env)
    seen = _count_compares(env)
    if not in_last_active_poll:
        await _foreign_report(env, seen, count=1)
        assert seen == [False]
    return delivery, seen


@pytest.mark.parametrize("in_last_active_poll", [False, True])
async def test_one_foreign_report_is_not_counted_twice_when_a_newer_delivery_wakes_the_wait(
    env: Env, in_last_active_poll: bool
) -> None:
    delivery, _ = await _park_after_foreign_report(env, in_last_active_poll=in_last_active_poll)
    await env.send(2)
    await env.wait_phase(delivery, DeliveryPhase.UNCONFIRMED)
    await env.queue.async_unload()


@pytest.mark.parametrize("in_last_active_poll", [False, True])
async def test_one_foreign_report_is_not_counted_twice_when_the_album_view_wakes_the_wait(
    env: Env, in_last_active_poll: bool
) -> None:
    delivery, seen = await _park_after_foreign_report(env, in_last_active_poll=in_last_active_poll)
    env.coordinator.set_album([])
    for _ in range(5):
        await asyncio.sleep(0)
    assert env.phase(delivery) is DeliveryPhase.CONFIRMING
    assert len(seen) == (0 if in_last_active_poll else 1)
    await env.send(2)
    await env.wait_phase(delivery, DeliveryPhase.UNCONFIRMED)
    await env.queue.async_unload()


async def test_two_separate_foreign_reports_while_parked_end_replaced(env: Env) -> None:
    delivery, seen = await _park_after_foreign_report(env, in_last_active_poll=False)
    await _foreign_report(env, seen, count=2)
    await env.send(2)
    await env.wait_phase(delivery, DeliveryPhase.REPLACED)
    await env.queue.async_unload()


# ---- an upload that never left the house is not confirmed


@pytest.mark.parametrize("generation", [1, 2])
async def test_upload_without_a_connection_fails_at_once_instead_of_confirming(
    env: Env, generation: int
) -> None:
    if generation == 1:
        _gen1(env)
    env.frame.upload_error = ApiNotSentError("no connection was made")
    delivery = await env.send(1)
    await env.settle()
    done = env.get(delivery)
    assert (done.phase, done.error) == (DeliveryPhase.FAILED, "unreachable")
    assert env.frame.upload_calls == 1
    # no confirm poll, no wait for a wake
    assert env.frame.status_calls == 1
    assert not env.queue._ctx[delivery.id].get("upload_sent")
