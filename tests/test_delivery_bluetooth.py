"""Issue #11: a frame the cloud calls offline gets its picture over Bluetooth all the same."""

from __future__ import annotations

from dataclasses import replace
from datetime import timedelta
from typing import Any
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
from homeassistant.util import dt as dt_util
import pytest

from custom_components.artframe_studio.api.bluetooth import Outcome
from custom_components.artframe_studio.api.errors import ApiUnavailableError
from custom_components.artframe_studio.models import DeliveryPhase

from .bluetooth_support import BluetoothFrame
from .delivery_bluetooth_support import Link, bluetooth_no_waits, offline  # noqa: F401
from .delivery_support import Env, delivery_fast_sleep  # noqa: F401
from .eviction_support import eviction_env, send_one  # noqa: F401


async def test_without_bluetooth_the_picture_stays_in_the_album(make: Any) -> None:
    """The control: what an owner of such a frame saw before."""
    env, _link = await offline(make)
    env.queue.bluetooth = None
    done = await send_one(env)
    assert (done.phase, done.error) == (DeliveryPhase.UNCONFIRMED, "landed")


async def test_the_frame_fetches_and_shows_the_upload(make: Any) -> None:
    env, link = await offline(make)
    done = await send_one(env)
    assert (done.phase, done.error) == (DeliveryPhase.SHOWN, None)
    assert link.frame.shown == env.frame.album[0]["index"]
    assert (env.frame.upload_calls, env.frame.wakes) == (1, 0)
    album = env.coordinator.album
    assert album is not None
    assert album[0].on_frame


async def test_a_frame_out_of_reach_goes_the_cloud_way(make: Any) -> None:
    env = await make(1, 3)
    link = Link(env, BluetoothFrame())
    link.reachable = False
    env.queue.bluetooth = link
    done = await send_one(env)
    assert done.phase is DeliveryPhase.SHOWN
    assert (env.frame.wakes, link.frame.commands) == (1, [])


@pytest.mark.parametrize("trouble", ["lost", "failed", "taken", "api", "crash"])
async def test_trouble_with_bluetooth_leaves_the_cloud_way_open(make: Any, trouble: str) -> None:
    env = await make(1, 3)
    link = Link(env, BluetoothFrame())
    env.queue.bluetooth = link
    if trouble == "lost":
        link.frame.present = False
    elif trouble == "failed":
        link.frame.script = [1, 3]
    elif trouble == "taken":
        link.frame.listed = list(range(1, 9))
        env.frame._index = lambda: 5
    else:
        link.error = ApiUnavailableError("HTTP 502") if trouble == "api" else AttributeError("bus")
    done = await send_one(env)
    assert done.phase is DeliveryPhase.SHOWN
    assert env.frame.wakes == 1
    assert env.frame.upload_calls == 1


async def test_a_full_frame_goes_on_waiting_for_the_cloud(make: Any) -> None:
    """The same end as without Bluetooth, not an early one (review of #15)."""
    env, link = await offline(make)
    link.frame.listed = [200 + i for i in range(10)]
    done = await send_one(env)
    assert (done.phase, done.error) == (DeliveryPhase.UNCONFIRMED, "landed")
    assert done.wait_until is not None
    assert link.frame.requests == []


async def test_bluetooth_reach_does_not_make_a_frame_online(make: Any) -> None:
    env, _link = await offline(make)
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert env.coordinator.data.online is False
    assert env.coordinator.data.offline_since is not None


async def test_a_second_generation_frame_is_never_asked(make: Any) -> None:
    env = await make(2, 3)
    link = Link(env, BluetoothFrame())
    env.queue.bluetooth = link
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert link.frame.commands == []


async def cut_off(make: Any) -> tuple[Env, Link, Any, bytes]:
    """Return a delivery that asked for its picture over Bluetooth when a restart came."""
    env, link = await offline(make)
    link.frame.script = [1, 3]
    done = await send_one(env)
    index = env.frame.album[0]["index"]
    assert env.queue._ctx[done.id]["bluetooth_index"] == index
    link.frame.listed.append(index)
    started = dt_util.utcnow().isoformat()
    env.queue._ctx[done.id]["confirm_started"] = started
    return env, link, done, await env.queue._sent_bytes(done)


async def test_a_restart_after_the_request_knows_the_picture(make: Any) -> None:
    env, _link, done, variant = await cut_off(make)
    assert await env.queue._shown_over_bluetooth(done, variant)
    assert env.get(done).phase is DeliveryPhase.SHOWN


@pytest.mark.parametrize("newer", ["old", "queued", "cloud", "frame"])
async def test_a_restart_never_puts_an_old_picture_over_a_newer_choice(
    make: Any, freezer: FrozenDateTimeFactory, newer: str
) -> None:
    env, link, done, variant = await cut_off(make)
    queue = env.queue
    if newer == "old":
        freezer.tick(timedelta(minutes=16))
    elif newer == "queued":
        waiting = replace(done, id="newer", phase=DeliveryPhase.QUEUED)
        queue._deliveries["newer"], queue._ctx["newer"] = waiting, {}
    elif newer == "cloud":
        env.frame.displayed = env.frame.album[-1]["key"]
        await env.coordinator.async_refresh()
    else:
        link.frame.shown = link.frame.listed[1]
    shown = link.frame.shown
    assert not await queue._shown_over_bluetooth(done, variant)
    assert link.frame.shown == shown


async def test_a_restart_does_not_start_the_resend_limit_anew(make: Any) -> None:
    env, link = await offline(make)
    starts: list[str] = []

    async def note(_index: int, **_kwargs: Any) -> Any:
        starts.append(next(iter(env.queue._ctx.values()))["confirm_started"])
        return Outcome.UNREACHED

    link.fetch_and_show = note  # type: ignore[method-assign]
    done = await send_one(env)
    assert env.queue._ctx[done.id]["confirm_started"] == starts[-1]


@pytest.mark.parametrize("report", ["late", "never", "other"])
async def test_a_temporary_picture_gives_way_again(
    make: Any, freezer: FrozenDateTimeFactory, report: str
) -> None:
    """Also when the cloud still named the old picture as this one ended (review of #15)."""
    env, _link = await offline(make)
    queue, frame = env.queue, env.frame
    queue._shown_image_id = "before"
    sent = await env.send(1, temporary_seconds=3600)
    await env.settle()
    assert env.get(sent).phase is DeliveryPhase.SHOWN
    queue._clear_timer()
    if report == "late":
        frame.displayed = frame.album[0]["key"]
    elif report == "other":
        frame.displayed = frame.album[-1]["key"]
    freezer.tick(timedelta(seconds=3601))
    with patch.object(queue, "restore") as restore:
        await queue._restore_due(dt_util.utcnow())
    queue._clear_timer()
    assert restore.called is (report != "other")


@pytest.mark.parametrize("late", [False, True])
async def test_the_panel_shows_the_new_picture_once_it_is_on_the_frame(
    make: Any, late: bool
) -> None:
    env, link = await offline(make)
    before = env.coordinator.cached_key
    show = link.frame._answer

    def answer(command: str) -> bytes:
        if command.startswith("0f7a02"):  # the cloud learns it from the frame, or a poll later
            key = env.frame.album[0]["key"]
            if late:
                env.frame.pending.append([1, key])
            else:
                env.frame.displayed = key
        return show(command)

    link.frame._answer = answer  # type: ignore[method-assign]
    polls = env.frame.status_calls
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert env.coordinator.cached_key == env.frame.album[0]["key"] != before
    assert env.coordinator.data.reported is not None
    assert env.coordinator.data.reported.shown_since is not None
    assert env.frame.status_calls - polls <= 3


async def test_a_cloud_that_never_reports_it_does_not_hold_the_delivery(make: Any) -> None:
    env, _link = await offline(make)
    polls = env.frame.status_calls
    assert (await send_one(env)).phase is DeliveryPhase.SHOWN
    assert env.frame.status_calls - polls <= 3


async def test_the_level_heard_over_bluetooth_replaces_the_one_of_the_cloud(make: Any) -> None:
    env = await make(1, 3)
    assert env.coordinator.data.battery == 80
    env.coordinator.heard_battery = lambda: 42
    await env.coordinator.async_refresh()
    assert env.coordinator.data.battery == 42
    env.coordinator.heard_battery = lambda: None
    await env.coordinator.async_refresh()
    assert env.coordinator.data.battery == 80
