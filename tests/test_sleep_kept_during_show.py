"""A kept picture never cuts a temporary show short: it is what follows the show."""

from __future__ import annotations

from datetime import timedelta

from freezegun.api import FrozenDateTimeFactory
from homeassistant.helpers.storage import Store
import pytest

from custom_components.artframe_studio.api.limiter import RequestLimiter
from custom_components.artframe_studio.const import PRIORITY_AUTOMATION
from custom_components.artframe_studio.models import DeliveryPhase
from custom_components.artframe_studio.scheduler import RotationScheduler
from custom_components.artframe_studio.sleep import SleepManager

from .delivery_support import (
    Env,
    delivery_env,  # noqa: F401
    delivery_fast_sleep,  # noqa: F401
)
from .sleep_support import make_sleep
from .test_delivery_restore import Gate, _later, _restores, _shown_then_temporary
from .test_scheduler import FakePlaces


async def _kept(env: Env) -> tuple[RotationScheduler, SleepManager, str]:
    """Return a scheduler on the real queue with a picture kept for its frame."""
    device_id = env.info.device_id
    store = Store(env.hass, 1, "artframe_studio.rotations_kept")
    sleep = make_sleep(env.hass, store, FakePlaces(), [device_id])
    scheduler = RotationScheduler(
        env.hass,
        store,
        {device_id: env.queue},
        env.library,
        RequestLimiter(env.hass, 5000),
        FakePlaces(),
        sleep=sleep,
    )
    image = await env.image(3)
    await sleep.keep_picture(device_id, image.id, "contain")
    return scheduler, sleep, image.id


def _automation_sends(env: Env) -> list[str]:
    return [d.image_id for d in env.queue.history() if d.priority == PRIORITY_AUTOMATION]


async def test_kept_picture_follows_a_running_temporary_show(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    await env.send(1)
    await env.settle()
    scheduler, sleep, kept = await _kept(env)
    await env.send(2, temporary_seconds=300)  # by hand, after the picture was kept
    await env.settle()
    await scheduler.tick()
    await env.settle()
    assert _automation_sends(env) == []
    assert await sleep.take_kept(env.info.device_id) is None
    assert env.queue.temporary() is not None
    await _later(env, freezer, 301)
    assert [(d.image_id, d.fit, d.phase) for d in _restores(env)] == [
        (kept, "contain", DeliveryPhase.SHOWN)
    ]


async def test_kept_picture_waits_for_a_temporary_show_still_on_its_way(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    await env.send(1)
    await env.settle()
    scheduler, _, kept = await _kept(env)
    with Gate(env, freezer, "upload") as gate:
        show = await env.send(2, temporary_seconds=300)
        await gate.wait_held(env, show, "upload")
        await scheduler.tick()
        gate.event.set()
        await env.settle()
    assert _automation_sends(env) == []
    freezer.tick(timedelta(minutes=1))
    await scheduler.tick()
    await env.settle()
    assert _automation_sends(env) == []
    await _later(env, freezer, 301)
    assert [d.image_id for d in _restores(env)] == [kept]


async def test_trashed_kept_picture_leaves_the_restore_alone(
    env: Env, freezer: FrozenDateTimeFactory, caplog: pytest.LogCaptureFixture
) -> None:
    first = await _shown_then_temporary(env, 300)
    scheduler, _, kept = await _kept(env)
    await env.library.trash(kept)
    await scheduler.tick()
    await env.settle()
    assert "could not be sent" in caplog.text
    await _later(env, freezer, 301)
    assert [d.image_id for d in _restores(env)] == [first.image_id]


@pytest.mark.parametrize("show_lands_first", [True, False])
async def test_a_newer_automation_picture_beats_the_kept_one(
    env: Env, freezer: FrozenDateTimeFactory, show_lands_first: bool
) -> None:
    await env.send(1)
    await env.settle()
    scheduler, sleep, kept = await _kept(env)
    freezer.tick(timedelta(minutes=1))
    with Gate(env, freezer, "upload") as gate:
        show = await env.send(2, temporary_seconds=300)
        await gate.wait_held(env, show, "upload")
        await scheduler.tick()  # the kept picture waits for the show
        newer = await env.send(4, priority=PRIORITY_AUTOMATION, source="service")
        if show_lands_first:
            gate.event.set()
            await env.settle()
        else:
            await scheduler.tick()
            gate.event.set()
            await env.settle()
    await scheduler.tick()
    await env.settle()
    await _later(env, freezer, 301)
    assert not sleep.keeps_picture(env.info.device_id)
    assert kept not in [d.image_id for d in env.queue.history()]
    assert env.queue.history()[-1].image_id == newer.image_id
