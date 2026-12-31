"""Issue #11: a frame the cloud calls offline gets its picture over Bluetooth all the same."""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import replace
from datetime import timedelta
from typing import Any
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
from homeassistant.util import dt as dt_util
import pytest

from custom_components.artframe_studio.api.bluetooth import Outcome, PictureFetch
from custom_components.artframe_studio.api.errors import ApiUnavailableError
from custom_components.artframe_studio.models import DeliveryPhase

from .bluetooth_support import BluetoothFrame
from .delivery_support import Env, delivery_fast_sleep  # noqa: F401
from .eviction_support import eviction_env, send_one  # noqa: F401


class Link:
    """FrameBluetooth without Home Assistant's Bluetooth: the fetch itself is the real one."""

    def __init__(self, env: Env, frame: BluetoothFrame) -> None:
        self.frame = frame
        self.reachable = True
        self.last_outcome: str | None = None
        self.error: Exception | None = None

        def stored(index: int) -> None:
            entry = env.frame.entry(index)
            assert entry is not None, "the frame can only fetch what its album holds"

        frame.on_stored = stored

    async def fetch_and_show(
        self,
        index: int,
        *,
        known: bool,
        on_request: Any,
        over: int | None = None,
        spare: Any = None,
    ) -> Any:
        if self.error is not None:
            raise self.error
        return await PictureFetch(
            self.frame.connect, index, known=known, on_request=on_request, over=over, spare=spare
        ).run()


@pytest.fixture(autouse=True)
def no_waits(freezer: FrozenDateTimeFactory) -> Iterator[None]:
    async def pause(seconds: float) -> None:
        freezer.tick(timedelta(seconds=seconds))

    with (
        patch("custom_components.artframe_studio.api.bluetooth._pause", pause),
        patch("custom_components.artframe_studio.delivery_bluetooth._pause", pause),
    ):
        yield


async def offline(make: Any, generation: int = 1) -> tuple[Env, Link]:
    """Return a frame in Bluetooth reach that the cloud calls offline and never selects for."""
    env = await make(generation, 3)
    env.frame.online = False
    env.frame.display_on_upload = False
    await env.coordinator.async_refresh()
    link = Link(env, BluetoothFrame(tuple(e["index"] for e in env.frame.album)))
    env.queue.bluetooth = link  # type: ignore[assignment]
    return env, link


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


async def full(make: Any) -> tuple[Env, Link, int]:
    """Return a full frame the cloud calls offline, and the number of its oldest picture."""
    env = await make(1, 10)
    env.frame.online = False
    env.frame.display_on_upload = False
    # The cloud drops a picture from its album, but does not reach the frame.
    await env.coordinator.async_refresh()
    link = Link(env, BluetoothFrame(tuple(e["index"] for e in reversed(env.frame.album))))
    env.queue.bluetooth = link  # type: ignore[assignment]
    return env, link, link.frame.listed[0]


async def test_a_full_frame_lets_go_of_what_the_cloud_already_dropped(make: Any) -> None:
    """Seen on a real frame: the album had room again, the frame did not."""
    env, link, oldest = await full(make)
    album = {e["index"] for e in env.frame.album}
    done = await send_one(env)
    assert (done.phase, done.error) == (DeliveryPhase.SHOWN, None)
    assert link.frame.deletes == [oldest]
    assert album - {e["index"] for e in env.frame.album} == {oldest}
    assert len(link.frame.listed) == 10
    assert not env.queue.sync.map.holders(oldest)


@pytest.mark.parametrize("wakes_up", [False, True])
async def test_twelve_pictures_in_a_row_all_arrive(make: Any, wakes_up: bool) -> None:
    """The question of the review of #15, with a cloud that calls the frame online after a fetch.

    Seen on a real frame: online, it still did not carry out what the cloud asked of it.
    """
    env, link, _oldest = await full(make)
    env.frame.asleep = True
    for seed in range(1, 13):
        link.frame.script = [1, 1, 2]
        delivery = await env.send(seed)
        await env.settle()
        done = env.get(delivery)
        assert (done.phase, done.error) == (DeliveryPhase.SHOWN, None), seed
        assert link.frame.shown == env.frame.album[0]["index"]
        assert (len(env.frame.album), len(link.frame.listed)) == (10, 10)
        entry = env.frame.entry(link.frame.shown)
        assert entry is not None
        entry["waiting"] = False
        env.frame.displayed = entry["key"]
        env.frame.stranded = set(link.frame.listed) - {e["index"] for e in env.frame.album}
        env.frame.online = wakes_up
        await env.coordinator.async_refresh()
    assert len(link.frame.deletes) == len(set(link.frame.deletes)) == 12
    assert set(link.frame.listed) == {e["index"] for e in env.frame.album}


async def test_a_picture_that_never_arrived_does_not_block_the_next_ones(make: Any) -> None:
    """Seen on a real frame: the cloud made room by dropping the one that only waited."""
    env, link, _oldest = await full(make)
    env.frame.asleep = True
    link.reachable = False
    assert (await send_one(env)).phase is DeliveryPhase.UNCONFIRMED
    link.reachable = True
    for seed in (2, 3):
        link.frame.script = [1, 1, 2]
        delivery = await env.send(seed)
        await env.settle()
        assert (seed, env.get(delivery).phase) == (seed, DeliveryPhase.SHOWN)
        entry = env.frame.entry(link.frame.shown)
        assert entry is not None
        env.frame.displayed = entry["key"]
        for other in env.frame.album:
            other["waiting"] = other["index"] not in link.frame.listed
        env.frame.stranded = set(link.frame.listed) - {e["index"] for e in env.frame.album}
        env.frame.online = True
        await env.coordinator.async_refresh()


async def test_a_picture_without_an_undamaged_copy_stays_on_the_frame(make: Any) -> None:
    env, link, _oldest = await full(make)
    may_go = env.queue._may_go

    async def damaged(memory: Any) -> int | None:
        with patch.object(env.queue.sync, "copy_intact", return_value=False):
            return await may_go(memory)

    with patch.object(env.queue, "_may_go", damaged):
        done = await send_one(env)
    assert done.phase is DeliveryPhase.UNCONFIRMED
    assert (link.frame.deletes, len(link.frame.listed)) == ([], 10)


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
