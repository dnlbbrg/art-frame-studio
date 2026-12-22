"""Timing of a delivery: the wake wait end, work start, the last look and the late look."""

from __future__ import annotations

from datetime import datetime, timedelta
import time
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
from homeassistant.util import dt as dt_util

from custom_components.artframe_studio import wire
from custom_components.artframe_studio.const import (
    PRIORITY_MANUAL,
    WAKE_WAIT_CAP_SECONDS,
)
from custom_components.artframe_studio.delivery_confirm import wake_wait_end
from custom_components.artframe_studio.models import Delivery, DeliveryPhase

from .delivery_support import (
    Env,
    delivery_env,  # noqa: F401
    delivery_fast_sleep,  # noqa: F401
)
from .fakes import pattern
from .test_delivery_wake import ACTIVE_POLLS, DELIVERY, _gen1, _parked, _ticking_wait

T0 = datetime(2026, 12, 14, 12, 0, tzinfo=dt_util.UTC)


def test_wake_wait_end_when_the_last_wake_was_before_the_start() -> None:
    # wakes at -5 min, +10 min, +25 min: the first after the start is +10, the end one rhythm later
    assert wake_wait_end(T0, (T0 - timedelta(minutes=5), 900)) == T0 + timedelta(minutes=25)


def test_wake_wait_end_when_the_last_wake_was_after_the_start() -> None:
    # the wake at +2 min is the first one after the start, the end is one rhythm later (+17 min)
    assert wake_wait_end(T0, (T0 + timedelta(minutes=2), 900)) == T0 + timedelta(minutes=17)


def test_wake_wait_end_is_capped_and_defaults_to_the_cap() -> None:
    cap = T0 + timedelta(seconds=WAKE_WAIT_CAP_SECONDS)
    assert wake_wait_end(T0, None) == cap
    assert wake_wait_end(T0, (T0 - timedelta(hours=3), 7200)) == cap


async def test_work_started_at_is_set_when_work_starts(env: Env) -> None:
    image = await env.image(1)
    with patch.object(env.queue, "_ensure_worker"):
        queued = await env.queue.submit(image.id, priority=PRIORITY_MANUAL, source="test")
    assert queued.work_started_at is None
    await env.queue._run_worker()
    done = env.get(queued)
    assert done.work_started_at is not None
    assert done.work_started_at >= queued.created_at


def test_an_old_stored_delivery_without_the_new_fields_loads() -> None:
    delivery = Delivery(
        id="a", device_id="d", image_id="i", variant_key="", priority=1,
        phase=DeliveryPhase.SHOWN, created_at=T0, updated_at=T0, source="t",
    )  # fmt: skip
    gone = ("wait_until", "work_started_at")
    old = {k: v for k, v in delivery.to_dict().items() if k not in gone}
    loaded = Delivery.from_dict(old)
    assert (loaded.wait_until, loaded.work_started_at) == (None, None)


async def test_a_parked_delivery_freezes_its_wait_end_on_the_wire(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    _gen1(env)
    env.frame.display_on_upload = False
    delivery = await env.send(1)
    await _parked(env)
    parked = env.get(delivery)
    assert parked.phase is DeliveryPhase.CONFIRMING
    assert parked.wait_until is not None
    assert parked.to_dict()["wait_until"] == parked.wait_until.isoformat()
    frozen = parked.wait_until
    # a rhythm that appears later does not move the stored end
    with patch.object(env.coordinator, "wake_rhythm", lambda: (dt_util.utcnow(), 600)):
        await env.coordinator.async_refresh()
        await env.hass.async_add_executor_job(time.sleep, 0.05)
    assert env.get(delivery).wait_until == frozen
    await env.queue.async_unload()


async def test_a_parked_delivery_keeps_its_wait_end_after_a_restart(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    _gen1(env, app=True)
    env.frame.display_on_upload = False
    delivery = await env.send(1)
    await _parked(env)
    frozen = env.get(delivery).wait_until
    await env.queue.async_unload()
    env.build_queue(app=True)
    waits: list[float] = []
    with patch(f"{DELIVERY}._wait_refresh", _ticking_wait(freezer, waits)):
        await env.queue.resume_after_restart()
        await env.settle()
    assert env.get(delivery).wait_until == frozen
    assert len(waits) == 1


async def test_a_parked_delivery_looks_once_more_at_the_end_of_the_wait(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    """The frame showed the picture but no regular refresh fell inside the wait."""
    _gen1(env)
    env.frame.upload_delay_polls = ACTIVE_POLLS + 1
    waits: list[float] = []
    with patch(f"{DELIVERY}._wait_refresh", _ticking_wait(freezer, waits)):
        delivery = await env.send(1)
        await env.settle()
    done = env.get(delivery)
    assert (done.phase, done.error) == (DeliveryPhase.UNCONFIRMED, "cloud_only")
    assert env.frame.status_calls == 1 + ACTIVE_POLLS + 1
    assert env.frame.status_kinds[-1] == "confirm"


async def test_a_newer_delivery_skips_the_last_look(env: Env) -> None:
    _gen1(env)
    env.frame.display_on_upload = False
    first = await env.send(1)
    await _parked(env)
    calls = env.frame.status_calls
    await env.send(2)
    await env.wait_phase(first, DeliveryPhase.UNCONFIRMED)
    # the polls after the first delivery belong to the newer one
    assert env.frame.status_calls - calls <= ACTIVE_POLLS + 1
    await env.queue.async_unload()


async def _gen2_unconfirmed(env: Env, freezer: FrozenDateTimeFactory) -> Delivery:
    await env.queue.resume_after_restart()
    env.frame.display_on_upload = False
    delivery = await env.send(1)
    await env.settle()
    assert env.phase(delivery) is DeliveryPhase.UNCONFIRMED
    return delivery


async def test_a_late_picture_turns_an_unconfirmed_gen2_delivery_shown(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    delivery = await _gen2_unconfirmed(env, freezer)
    freezer.tick(timedelta(minutes=20))
    env.frame.show(env.frame.uploaded[-1])
    await env.coordinator.async_refresh()
    await env.settle()
    done = env.get(delivery)
    assert done.phase is DeliveryPhase.SHOWN
    assert done.timings["late"] == 1
    assert env.queue._shown_image_id == done.image_id
    await env.queue.async_unload()


async def test_a_late_look_ignores_another_picture(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    delivery = await _gen2_unconfirmed(env, freezer)
    env.frame.show(pattern(777))
    await env.coordinator.async_refresh()
    await env.settle()
    assert env.phase(delivery) is DeliveryPhase.UNCONFIRMED
    await env.queue.async_unload()


def test_confirm_stats_learn_only_from_real_confirmations() -> None:
    def make(i: int, phase: DeliveryPhase, **timings: float) -> Delivery:
        return Delivery(
            id=str(i), device_id="d", image_id="i", variant_key="", priority=1, phase=phase,
            created_at=T0 + timedelta(minutes=i), updated_at=T0, source="t", timings=timings,
        )  # fmt: skip

    history = [
        make(1, DeliveryPhase.SHOWN, confirm=10.0),
        make(2, DeliveryPhase.SHOWN, confirm=20.0),
        make(3, DeliveryPhase.SHOWN, confirm=30.0),
        make(4, DeliveryPhase.UNCONFIRMED, confirm=300.0),
        make(5, DeliveryPhase.REPLACED, confirm=300.0),
        make(6, DeliveryPhase.SHOWN, confirm=900.0, late=1),
        make(7, DeliveryPhase.SHOWN, confirm=900.0, skipped=1),
    ]
    stats = wire._confirm_stats(history)
    assert stats == {"median_s": 20.0, "p90_s": 30.0}
    assert wire._confirm_stats(history[3:]) is None
