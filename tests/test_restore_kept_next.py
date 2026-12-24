"""Newer pictures, kept pictures and shows without a way back, and the next change after a hold."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
import pytest

from custom_components.artframe_studio.api.errors import ApiNotSentError
from custom_components.artframe_studio.const import PRIORITY_AUTOMATION, PRIORITY_SCHEDULE

from .delivery_support import (
    Env,
    delivery_env,  # noqa: F401
    delivery_fast_sleep,  # noqa: F401
)
from .test_delivery_restore import Gate, P, _later, _restores, _shown_then_temporary
from .test_scheduler import _make, _rotation, _unload_schedulers  # noqa: F401
from .test_scheduler_rules import _rule
from .test_sleep_kept_during_show import _automation_sends, _kept


@pytest.mark.parametrize(
    ("failed_try", "priority", "source"),
    [
        (True, PRIORITY_AUTOMATION, "service"),
        (True, PRIORITY_SCHEDULE, "schedule"),
        (False, PRIORITY_AUTOMATION, "service"),
    ],
)
async def test_unconfirmed_newer_picture_is_not_overwritten(
    env: Env, freezer: FrozenDateTimeFactory, failed_try: bool, priority: int, source: str
) -> None:
    await _shown_then_temporary(env, 60 if failed_try else 3600)
    if failed_try:
        env.frame.upload_errors = [ApiNotSentError("offline")]
        await _later(env, freezer, 61)
    before = len(_restores(env))
    env.frame.upload_delay_polls = 999
    newer = await env.send(3, priority=priority, source=source)
    await env.settle()
    assert env.phase(newer) is P.UNCONFIRMED
    for _ in range(3):
        await _later(env, freezer, 3601)
    assert len(_restores(env)) == before


@pytest.mark.parametrize("error", [ApiNotSentError("offline"), None])
async def test_failed_hand_send_does_not_drop_the_kept_picture(
    env: Env, freezer: FrozenDateTimeFactory, error: Exception | None
) -> None:
    await env.send(1)
    await env.settle()
    scheduler, sleep, kept = await _kept(env)
    freezer.tick(timedelta(minutes=1))
    env.frame.upload_errors = [error] if error else []
    hand = await env.send(2)
    await env.settle()
    assert env.phase(hand) is (P.FAILED if error else P.SHOWN)
    freezer.tick(timedelta(minutes=1))
    await scheduler.tick()
    await env.settle()
    assert _automation_sends(env) == ([kept] if error else [])
    assert not sleep.keeps_picture(env.info.device_id)


async def test_kept_picture_waits_for_a_hand_send_on_its_way(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    await env.send(1)
    await env.settle()
    scheduler, sleep, kept = await _kept(env)
    freezer.tick(timedelta(minutes=1))
    env.frame.upload_errors = [ApiNotSentError("offline")]
    with Gate(env, freezer, "upload") as gate:
        hand = await env.send(2)
        await gate.wait_held(env, hand, "upload")
        await scheduler.tick()
        assert sleep.keeps_picture(env.info.device_id)
        gate.event.set()
        await env.settle()
    assert env.phase(hand) is P.FAILED
    await scheduler.tick()
    await env.settle()
    assert _automation_sends(env) == [kept]


async def test_kept_picture_follows_a_show_of_the_picture_already_on_the_frame(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    first = await env.send(1)
    await env.settle()
    scheduler, _, kept = await _kept(env)
    await env.queue.submit(first.image_id, priority=100, source="panel", temporary_seconds=1800)
    await env.settle()
    assert env.queue.show_until() is not None
    assert env.queue.temporary() is None  # nothing to go back to, so no restore is offered
    assert await env.queue.restore() is None
    freezer.tick(timedelta(minutes=1))
    await scheduler.tick()
    await env.settle()
    assert _automation_sends(env) == []
    await _later(env, freezer, 1800)
    assert [(d.image_id, d.phase) for d in _restores(env)] == [(kept, P.SHOWN)]


async def test_show_without_a_way_back_ends_without_sending(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    first = await env.send(1)
    await env.settle()
    await env.queue.submit(first.image_id, priority=100, source="panel", temporary_seconds=60)
    await env.settle()
    await _later(env, freezer, 61)
    assert env.queue.show_until() is None
    assert _restores(env) == []


async def test_second_show_over_one_without_a_way_back_returns_to_the_first(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    first = await env.send(1)
    await env.settle()
    await env.queue.submit(first.image_id, priority=100, source="panel", temporary_seconds=600)
    await env.settle()
    await env.send(2, temporary_seconds=60)
    await env.settle()
    await _later(env, freezer, 61)
    assert [d.image_id for d in _restores(env)] == [first.image_id]


@pytest.mark.parametrize("rules", [True, False])
@pytest.mark.parametrize("days", [5, 10, 30])
async def test_next_change_is_announced_after_a_dated_hold(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, days: int, rules: bool
) -> None:
    scheduler, _ = await _make(hass, freezer)
    fields: dict[str, Any] = {"interval_minutes": 60}
    fields["rules"] = [_rule(start="08:00", end="18:00")] if rules else []
    await scheduler.upsert(_rotation(**fields))
    until = dt_util.utcnow() + timedelta(days=days)
    await scheduler.sleep.add_hold(("home", None), until, "away")
    assert scheduler.next_runs() == {"r1": until}


async def test_no_next_change_is_announced_during_an_open_hold(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _ = await _make(hass, freezer)
    await scheduler.upsert(_rotation(interval_minutes=60))
    await scheduler.sleep.add_hold(("home", None), None, "switch")
    assert scheduler.next_runs() == {}
