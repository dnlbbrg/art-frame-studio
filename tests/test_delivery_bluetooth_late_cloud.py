"""What the frame was last given over Bluetooth while the cloud lags."""

from __future__ import annotations

import asyncio
from collections.abc import Iterator
from datetime import timedelta
import signal
from typing import Any
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
import pytest
from pytest_homeassistant.common import async_fire_time_changed

from custom_components.artframe_studio.const import RESTORE_RECHECK_SECONDS
from custom_components.artframe_studio.models import Delivery, DeliveryPhase

from .delivery_bluetooth_support import Link, bluetooth_no_waits, offline  # noqa: F401
from .delivery_support import Env, delivery_fast_sleep  # noqa: F401
from .eviction_support import eviction_env  # noqa: F401


@pytest.fixture(autouse=True)
def real_time_limit() -> Iterator[None]:
    """Fail a hanging test: the loop clock is frozen here, so only a signal can stop it."""

    def expired(_signum: int, _frame: Any) -> None:
        raise AssertionError("test ran longer than 60 real seconds")

    before = signal.signal(signal.SIGALRM, expired)
    signal.alarm(60)
    yield
    signal.alarm(0)
    signal.signal(signal.SIGALRM, before)


async def _send(env: Env, seed: int, **kwargs: Any) -> Delivery:
    delivery = await env.send(seed, **kwargs)
    await env.settle()
    return env.get(delivery)


async def _later(env: Env, freezer: FrozenDateTimeFactory, seconds: float) -> None:
    freezer.tick(timedelta(seconds=seconds))
    async_fire_time_changed(env.hass)
    await env.settle()


async def _shown_while_cloud_names_old(
    env: Env, link: Link, seed: int
) -> tuple[Delivery, str, int]:
    """Send a picture that only Bluetooth brings. Return it, its cloud key and its index."""
    old = env.frame.displayed
    done = await _send(env, seed)
    entry = env.frame.album[0]
    assert done.phase is DeliveryPhase.SHOWN
    assert link.frame.shown == entry["index"]
    assert env.frame.displayed == old
    assert env.coordinator.cached_key == old
    return done, entry["key"], entry["index"]


def _ready_for_next_fetch(link: Link) -> None:
    """The fake plays its download states once; a real frame does so for every fetch."""
    link.frame.state, link.frame.script = 0, [1, 1, 2]


def _restores(env: Env) -> list[Delivery]:
    return [d for d in env.queue.history() if d.source == "restore"]


async def test_temporary_show_brings_back_the_picture_sent_last(
    make: Any, freezer: FrozenDateTimeFactory
) -> None:
    env, link = await offline(make)
    a, _key, _index = await _shown_while_cloud_names_old(env, link, 1)
    _ready_for_next_fetch(link)
    t = await _send(env, 2, temporary_seconds=3600)
    assert t.phase is DeliveryPhase.SHOWN

    await _later(env, freezer, 3601)

    restored = [d.image_id for d in _restores(env)]
    old = env.queue.sync.image_for_key(env.frame.displayed)
    assert old is not None
    assert restored == [a.image_id], f"A={a.image_id} O={old} restored={restored}"


async def test_a_late_report_of_the_previous_picture_does_not_keep_the_temporary_one(
    make: Any, freezer: FrozenDateTimeFactory
) -> None:
    env, link = await offline(make)
    a, a_key, _index = await _shown_while_cloud_names_old(env, link, 1)
    _ready_for_next_fetch(link)
    t = await _send(env, 2, temporary_seconds=3600)
    assert t.phase is DeliveryPhase.SHOWN
    t_index = link.frame.shown
    env.frame.displayed = a_key  # the cloud selects A late and never selects T

    await _later(env, freezer, 3601)
    await _later(env, freezer, RESTORE_RECHECK_SECONDS + 1)

    restored = [d.image_id for d in _restores(env)]
    assert (restored, link.frame.shown == t_index) == ([a.image_id], False), (
        f"token={env.queue._restore_token} restored={restored} frame shows {link.frame.shown}, "
        f"T is {t_index}"
    )


async def test_a_late_report_of_the_previous_picture_does_not_replace_the_next(
    make: Any,
) -> None:
    env, link = await offline(make)
    _a, a_key, _index = await _shown_while_cloud_names_old(env, link, 1)
    _ready_for_next_fetch(link)
    link.reachable = False  # Bluetooth misses the frame at the first try for B
    asked_before = len(link.frame.requests)
    waits: list[float] = []

    async def wait(seconds: float) -> None:
        # The first wait comes after the upload of B: now the cloud names A, the frame is back.
        if not waits:
            env.frame.displayed = a_key
            link.reachable = True
        waits.append(seconds)

    with patch("custom_components.artframe_studio.delivery_confirm._sleep", wait):
        b = await _send(env, 2)

    ctx = env.queue._ctx[b.id]
    assert ctx["baseline_key"] != a_key
    asked = link.frame.requests[asked_before:]
    assert (b.phase is DeliveryPhase.REPLACED, bool(asked)) == (False, True), (
        f"phase={b.phase} error={b.error} requests for B={asked} "
        f"bluetooth_missed={ctx.get('bluetooth_missed')}"
    )


async def test_a_restart_during_the_upload_leaves_a_newer_choice_on_the_frame(
    make: Any, freezer: FrozenDateTimeFactory
) -> None:
    env, link = await offline(make)
    upload = env.openapi.upload
    landed = asyncio.Event()

    async def no_reply(device_id: str, jpeg: bytes) -> None:
        await upload(device_id, jpeg)
        landed.set()
        await asyncio.Event().wait()  # cancelled by the unload

    env.openapi.upload = no_reply  # type: ignore[method-assign]
    sent = await env.send(1)
    await landed.wait()
    await env.queue.async_unload()
    ctx = env.queue._ctx[sent.id]
    assert env.phase(sent) is DeliveryPhase.UPLOADING
    assert ctx["upload_sent"]
    assert not ctx.get("confirm_started")
    env.openapi.upload = upload  # type: ignore[method-assign]

    freezer.tick(timedelta(hours=3))
    chosen = env.frame.album[-1]  # somebody picks an older picture in the vendor app
    env.frame.displayed = chosen["key"]
    link.frame.shown = chosen["index"]
    await env.coordinator.async_refresh()

    env.build_queue(app=True)
    env.queue.bluetooth = link  # type: ignore[assignment]
    await env.queue.resume_after_restart()
    await env.settle()

    done = env.get(sent)
    assert (link.frame.requests, link.frame.shown) == ([], chosen["index"]), (
        f"phase={done.phase} requests={link.frame.requests} frame shows {link.frame.shown}, "
        f"chosen was {chosen['index']}"
    )
    await env.queue.async_unload()
