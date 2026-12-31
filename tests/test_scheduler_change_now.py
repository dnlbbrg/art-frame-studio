""" "Change now": one change at once on every frame of a slideshow, on request (issue #18)."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta
import json
from pathlib import Path
from typing import Any
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.util import dt as dt_util
import pytest

from custom_components.artframe_studio.const import PRIORITY_MANUAL

from .rule_support import entity_condition, times, window
from .test_scheduler import (
    ALL_DAYS,
    FakeLibrary,
    _make,
    _night,
    _rotation,
    _unload_schedulers,  # noqa: F401
)
from .test_scheduler_sleep import _tick_at

COMPONENT = Path(__file__).parents[1] / "custom_components" / "artframe_studio"
MORNING = window(ALL_DAYS, "08:00", "09:00")  # the tests start on a Monday at 12:00


def _sent(queue: Any) -> list[tuple[str, int, str]]:
    return queue.submitted  # type: ignore[no-any-return]


def _ok(*devices: str) -> list[dict[str, Any]]:
    return [{"device_id": d, "sent": True, "reason": None} for d in devices]


def _no(reason: str, device: str = "F1") -> list[dict[str, Any]]:
    return [{"device_id": device, "sent": False, "reason": reason}]


# ------------------------------------------------------------- rule 1: a person asked


@pytest.mark.parametrize(
    "held_by",
    ["interval", "times", "condition", "pause", "sleep plan", "nobody home"],
)
async def test_nothing_that_holds_a_tick_back_holds_change_now(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, held_by: str
) -> None:
    scheduler, queues = await _make(hass, freezer)
    fields: dict[str, Any] = {"interval_minutes": 60}
    if held_by == "times":
        fields.update(times(MORNING))
    if held_by == "condition":
        fields["conditions"] = entity_condition("binary_sensor.off")
    await scheduler.upsert(_rotation(**fields))
    if held_by == "interval":
        await scheduler.tick()
        freezer.tick(timedelta(minutes=1))
    if held_by == "pause":
        await scheduler.pause_frame("F1", None)
    if held_by == "sleep plan":
        await scheduler.sleep.upsert_plan(_night("10:00", "14:00"))
    if held_by == "nobody home":
        scheduler.sleep._is_away = lambda _persons: True
        await scheduler.sleep.set_nobody_home(["F1"], [])
    before = len(_sent(queues["F1"]))
    assert await scheduler.change_now("r1") == _ok("F1")
    assert len(_sent(queues["F1"])) == before + 1
    # A person's priority, but never a hand send.
    assert _sent(queues["F1"])[-1][1:] == (PRIORITY_MANUAL, "schedule")


# ------------------------------------------------------------- rule 2: the source


async def test_the_album_of_the_active_time_is_drawn(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer, albums={"A": ["a1", "a2"], "B": ["b1", "b2"]})
    await scheduler.upsert(_rotation(**times(window(ALL_DAYS, "11:00", "13:00", "B"))))
    await scheduler.change_now("r1")
    assert _sent(queues["F1"])[-1][0].startswith("b")


async def test_outside_every_time_the_own_source_goes_on_with_its_round(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(
        hass, freezer, albums={"A": ["a1", "a2", "a3"], "B": ["b1", "b2"]}
    )
    rotation = _rotation(order="sequential", **times(window(ALL_DAYS, "08:00", "09:00", "B")))
    await scheduler.upsert(rotation)
    await scheduler.change_now("r1")
    await scheduler.change_now("r1")
    assert [s[0] for s in _sent(queues["F1"])] == ["a1", "a2"]
    assert scheduler._played == {"r1:A": ["a2"]}
    assert scheduler.rotations() == [rotation]  # settings are untouched


@pytest.mark.parametrize("order", ["shuffle", "fitting"])
async def test_the_other_orders_draw_outside_the_times_too(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, order: str
) -> None:
    scheduler, queues = await _make(hass, freezer, library=SizedFitting({"A": ["a1", "a2"]}))
    await scheduler.upsert(_rotation(order=order, **times(MORNING)))
    assert await scheduler.change_now("r1") == _ok("F1")
    sent = _sent(queues["F1"])[-1][0]
    assert sent in {"a1", "a2"}
    # Why a fitting slideshow chose it reaches the panel; the other orders have nothing to tell.
    why = scheduler.reason("F1")
    assert (why and why["image_id"]) == (sent if order == "fitting" else None)


class SizedFitting(FakeLibrary):
    """A library whose pictures carry what a fitting slideshow reads."""

    async def get(self, image_id: str) -> Any:
        fields = {
            "id": image_id,
            "trashed_at": None,
            "width": 0,
            "height": 0,
            "sha256": image_id,
            "tags": [],
            "title": image_id,
            "description": "",
            "created_at": dt_util.utcnow(),
            "taken_at": None,
        }
        return type("Img", (), fields)()


@pytest.mark.parametrize("age", ["older", "newer"])
async def test_a_kept_picture_older_than_the_request_gives_way_for_good(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, age: str
) -> None:
    scheduler, _ = await _make(hass, freezer)
    await scheduler.upsert(_rotation(interval_minutes=60))
    await scheduler.sleep.keep_picture("F1", "kept", "cover")
    freezer.tick(timedelta(minutes=1))
    if age == "newer":
        # An automation sends one while the pick is under way: it is not older than the request.
        pick = scheduler._pick

        async def slow(*args: Any) -> str | None:
            freezer.tick(timedelta(seconds=5))
            await scheduler.sleep.keep_picture("F1", "kept", "cover")
            return await pick(*args)

        scheduler._pick = slow  # type: ignore[method-assign]
    await scheduler.change_now("r1")
    assert scheduler.sleep.keeps_picture("F1") is (age == "newer")


async def test_a_kept_picture_stays_when_nothing_was_sent(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _ = await _make(hass, freezer, albums={"A": []})
    await scheduler.upsert(_rotation())
    await scheduler.sleep.keep_picture("F1", "kept", "cover")
    freezer.tick(timedelta(minutes=1))
    assert await scheduler.change_now("r1") == _no("no_picture")
    assert scheduler.sleep.keeps_picture("F1")


# ------------------------------------------------------------- rule 3: the interval


async def test_the_interval_starts_anew(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(_rotation(interval_minutes=60))
    await _tick_at(scheduler, freezer, "2026-12-14 12:00:00")
    freezer.move_to("2026-12-14 12:40:00+00:00")
    await scheduler.change_now("r1")
    assert scheduler._last_run["r1:F1"] == dt_util.utcnow()
    for text in ("2026-12-14 13:00:00", "2026-12-14 13:39:00"):
        await _tick_at(scheduler, freezer, text)
    assert len(_sent(queues["F1"])) == 2
    await _tick_at(scheduler, freezer, "2026-12-14 13:40:00")
    assert len(_sent(queues["F1"])) == 3


async def test_without_a_send_the_last_run_stays(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(_rotation(interval_minutes=60))
    await scheduler.tick()
    last = dict(scheduler._last_run)
    freezer.tick(timedelta(minutes=10))
    queue = queues["F1"]

    async def refuse(*_args: Any, **_kwargs: Any) -> Any:
        raise HomeAssistantError("no")

    queue.submit = refuse  # type: ignore[method-assign]
    assert await scheduler.change_now("r1") == _no("failed")
    assert scheduler._last_run == last


# ------------------------------------------------------------- rule 4: hand sends and pause


async def test_an_unseen_hand_send_is_seen_and_its_pause_ends(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(_rotation())
    freezer.tick(timedelta(minutes=1))
    queues["F1"].add_history("panel", PRIORITY_MANUAL)
    freezer.tick(timedelta(seconds=1))
    assert await scheduler.change_now("r1") == _ok("F1")
    assert scheduler.paused_until("F1") is None
    await scheduler.tick()
    assert scheduler.paused_until("F1") is None
    assert len(_sent(queues["F1"])) == 1


async def test_a_pause_stays_when_nothing_was_sent(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer, albums={"A": []})
    await scheduler.upsert(_rotation())
    freezer.tick(timedelta(minutes=1))
    queues["F1"].add_history("panel", PRIORITY_MANUAL)
    assert await scheduler.change_now("r1") == _no("no_picture")
    assert scheduler.paused_until("F1") is not None


# ------------------------------------------------------------- rule 8: refusals and frames


@pytest.mark.parametrize("state", ["gone", "off", "still"])
async def test_a_slideshow_that_is_not_running_is_refused_as_a_whole(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, state: str
) -> None:
    scheduler, queues = await _make(hass, freezer)
    if state != "gone":
        await scheduler.upsert(
            _rotation(enabled=state != "off", mode="static" if state == "still" else "rotate")
        )
    with pytest.raises(ServiceValidationError) as err:
        await scheduler.change_now("r1")
    key = "rotation_not_found" if state == "gone" else "slideshow_not_running"
    assert err.value.translation_key == key
    assert _sent(queues["F1"]) == []


def test_the_new_refusal_has_a_text_in_every_language() -> None:
    texts = {}
    for name in ("strings.json", "translations/en.json", "translations/de.json"):
        exceptions = json.loads((COMPONENT / name).read_text(encoding="utf-8"))["exceptions"]
        texts[name] = exceptions["slideshow_not_running"]["message"]
    assert texts["strings.json"] == texts["translations/en.json"]
    assert texts["translations/de.json"] != texts["translations/en.json"]


async def test_a_wall_of_three_gets_three_pictures(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    devices = ("F1", "F2", "F3")
    scheduler, queues = await _make(
        hass, freezer, devices=devices, places={"w": list(devices)}, albums={"A": ["a", "b", "c"]}
    )
    await scheduler.upsert(_rotation(target_type="place", target_id="w"))
    assert await scheduler.change_now("r1") == _ok(*devices)
    assert {_sent(queues[d])[0][0] for d in devices} == {"a", "b", "c"}


async def test_one_failing_frame_does_not_stop_the_others(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    devices = ("F1", "F2", "F3")
    scheduler, queues = await _make(hass, freezer, devices=devices, places={"w": list(devices)})
    await scheduler.upsert(_rotation(target_type="place", target_id="w"))

    async def crash(*_args: Any, **_kwargs: Any) -> Any:
        raise OSError("disk")

    queues["F2"].submit = crash  # type: ignore[method-assign]
    assert await scheduler.change_now("r1") == [*_ok("F1"), *_no("failed", "F2"), *_ok("F3")]
    assert set(scheduler._last_run) == {"r1:F1", "r1:F3"}


async def test_only_the_frames_the_slideshow_drives(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _ = await _make(hass, freezer, devices=("F1", "F2"), places={"w": ["F1", "X9"]})
    await scheduler.upsert(_rotation(target_type="place", target_id="w"))
    await scheduler.upsert(_rotation(id="own", replaces_place=True))
    assert await scheduler.change_now("r1") == []


# ------------------------------------------------------------- rule 9: beside the tick


async def test_change_now_waits_for_the_tick_and_reads_the_walls_afresh(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    places = {"w": ["F1"]}
    scheduler, _ = await _make(hass, freezer, devices=("F1", "F2"), places=places)
    await scheduler.upsert(_rotation(target_type="place", target_id="w"))
    places["w"] = ["F1", "F2"]  # hung on the wall after the last tick
    async with scheduler._tick_lock:
        task = hass.async_create_task(scheduler.change_now("r1"))
        for _ in range(10):
            await asyncio.sleep(0)
        assert not task.done()
    assert await task == _ok("F1", "F2")


@pytest.mark.parametrize("what", ["deleted", "edited", "switched off", "hand send"])
async def test_what_happens_during_the_pick_counts(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, what: str
) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(_rotation())
    freezer.tick(timedelta(minutes=1))
    pick = scheduler._pick

    async def slow(*args: Any) -> str | None:
        if what == "deleted":
            await scheduler.delete("r1")
        elif what == "edited":
            await scheduler.upsert(_rotation(interval_minutes=30))
        elif what == "switched off":
            await scheduler.set_enabled("r1", False)
        else:
            queues["F1"].add_history("panel", PRIORITY_MANUAL)
        return await pick(*args)

    with patch.object(scheduler, "_pick", slow):
        result = await scheduler.change_now("r1")
    assert result == _no("busy" if what == "hand send" else "failed")
    assert _sent(queues["F1"]) == []


@pytest.mark.parametrize("later", [True, False], ids=["after the request", "before it"])
async def test_a_hand_send_made_while_the_request_waits_wins(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, later: bool
) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(_rotation())
    freezer.tick(timedelta(seconds=1))
    if not later:
        queues["F1"].add_history("panel", PRIORITY_MANUAL)
    async with scheduler._tick_lock:
        task = hass.async_create_task(scheduler.change_now("r1"))
        await asyncio.sleep(0)
        freezer.tick(timedelta(seconds=1))
        if later:
            queues["F1"].add_history("panel", PRIORITY_MANUAL)
    assert await task == (_no("busy") if later else _ok("F1"))
    assert len(_sent(queues["F1"])) == (0 if later else 1)
    # The person's picture stays for its time, as after any hand send.
    assert (scheduler.paused_until("F1") is not None) is later


async def test_two_quick_calls_both_go_through(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer, queued=True, started=False)
    await scheduler.upsert(_rotation())
    both = await asyncio.gather(scheduler.change_now("r1"), scheduler.change_now("r1"))
    assert both == [_ok("F1"), _ok("F1")]
    first, second = (s[0] for s in _sent(queues["F1"]))
    assert first != second


async def test_the_panel_hears_about_the_new_next_change(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _ = await _make(hass, freezer)
    await scheduler.upsert(_rotation(interval_minutes=60))
    heard: list[datetime] = []
    scheduler.async_add_listener(lambda: heard.append(scheduler.next_runs()["r1"]))
    freezer.tick(timedelta(minutes=10))
    await scheduler.change_now("r1")
    assert heard == [dt_util.now().replace(second=0, microsecond=0) + timedelta(minutes=60)]
