"""Tests for what a frame shows: source, mode, own setting and the cost of a change."""

from __future__ import annotations

from dataclasses import replace
from datetime import datetime, timedelta
from types import SimpleNamespace
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.util import dt as dt_util

from custom_components.artframe_studio.api.limiter import RequestLimiter
from custom_components.artframe_studio.models import DeliveryPhase
from custom_components.artframe_studio.scheduler import RotationScheduler
from custom_components.artframe_studio.scheduler_windows import window_source

from .rule_support import times, window
from .test_scheduler import (  # noqa: F401
    ALL_DAYS,
    FakeLibrary,
    FakeQueue,
    QueuedQueue,
    _make,
    _night,
    _rotation,
    _unload_schedulers,
)

MINUTE = timedelta(minutes=1)


class Library(FakeLibrary):
    """Albums of picture ids; some pictures are gone, some trashed, some have a size and an age."""

    def __init__(
        self,
        albums: dict[str, list[str]],
        *,
        missing: tuple[str, ...] = (),
        trashed: tuple[str, ...] = (),
        sizes: dict[str, tuple[int, int]] | None = None,
        library: list[str] | None = None,
    ) -> None:
        super().__init__(albums)
        self.missing = missing
        self.trashed = trashed
        self.sizes = sizes or {}
        self.library = library or []

    def _image(self, image_id: str, age: int = 0) -> Any:
        width, height = self.sizes.get(image_id, (0, 0))
        return SimpleNamespace(
            id=image_id,
            trashed_at=dt_util.utcnow() if image_id in self.trashed else None,
            width=width,
            height=height,
            created_at=dt_util.utcnow() - timedelta(days=age),
        )

    async def get(self, image_id: str) -> Any:
        if image_id in self.missing:
            raise HomeAssistantError("gone")
        return self._image(image_id)

    async def live_images(self) -> list[Any]:
        """The library list is given oldest first; the newest listed last."""
        return [
            self._image(i, age=len(self.library) - n)
            for n, i in enumerate(self.library)
            if i not in self.trashed
        ]


async def _run_ticks(
    scheduler: RotationScheduler, freezer: FrozenDateTimeFactory, count: int, minutes: int = 15
) -> None:
    for _ in range(count):
        await scheduler.tick()
        freezer.tick(timedelta(minutes=minutes))


def _shown(queue: FakeQueue) -> list[str]:
    return [image for image, _, _ in queue.submitted]


class Stepper:
    """Records the frames the scheduler stepped; may fail."""

    def __init__(self) -> None:
        self.calls: list[str] = []
        self.error: Exception | None = None

    async def __call__(self, device_id: str) -> None:
        self.calls.append(device_id)
        if self.error is not None:
            raise self.error


def _in_flight(queue: FakeQueue) -> None:
    """Make the fake queue report a delivery in flight."""
    delivery = replace(queue._delivery("x", 0, "schedule"), phase=DeliveryPhase.UPLOADING)
    queue.current = lambda: delivery  # type: ignore[method-assign]


def _idle(queue: FakeQueue) -> None:
    queue.current = lambda: None  # type: ignore[method-assign]


# ------------------------------------------------------------------ static and own setting


async def test_static_rotation_never_submits(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(
        _rotation(mode="static", **times(window(ALL_DAYS, "08:00", "23:00", "A")))
    )
    await scheduler.sleep.upsert_plan(_night(start="22:00", end="07:00"))
    # Inside the window, across the sleep and its wake, and after a manual pause ends.
    await _run_ticks(scheduler, freezer, 3)
    freezer.move_to("2026-12-14 21:50:00+00:00")
    await _run_ticks(scheduler, freezer, 4)
    freezer.move_to("2026-12-15 07:00:00+00:00")
    await _run_ticks(scheduler, freezer, 2)
    queues["F1"].add_history("manual", 5)
    await scheduler.tick()
    freezer.move_to("2026-12-16 09:00:00+00:00")
    await _run_ticks(scheduler, freezer, 2)
    assert queues["F1"].submitted == []
    assert scheduler.next_runs() == {}


async def test_static_own_setting_stops_the_wall_rotation_on_that_frame(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer, devices=("F1", "F2"), places={"P": ["F1", "F2"]})
    await scheduler.upsert(_rotation(id="wall", target_type="place", target_id="P"))
    await scheduler.upsert(_rotation(id="own", target_id="F1", mode="static", replaces_place=True))
    await scheduler.tick()
    assert queues["F1"].submitted == []
    assert len(queues["F2"].submitted) == 1
    assert scheduler.targets_of(scheduler.rotations()[0]) == ["F2"]


async def test_disabled_own_setting_still_replaces_the_wall(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer, devices=("F1", "F2"), places={"P": ["F1", "F2"]})
    await scheduler.upsert(_rotation(id="wall", target_type="place", target_id="P"))
    await scheduler.upsert(_rotation(id="own", target_id="F1", enabled=False, replaces_place=True))
    await scheduler.tick()
    assert queues["F1"].submitted == []
    assert len(queues["F2"].submitted) == 1
    assert scheduler.next_run_for_frame("F1") is None


async def test_legacy_frame_rotation_runs_beside_the_wall(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer, devices=("F1", "F2"), places={"P": ["F1", "F2"]})
    await scheduler.upsert(_rotation(id="wall", target_type="place", target_id="P"))
    await scheduler.upsert(_rotation(id="legacy", target_id="F1", replaces_place=False))
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 2
    assert len(queues["F2"].submitted) == 1


async def test_own_setting_replaces_other_rotations_of_that_frame_in_one_step(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _ = await _make(hass, freezer, devices=("F1", "F2"), places={"P": ["F1", "F2"]})
    await scheduler.upsert(_rotation(id="legacy", target_id="F1"))
    await scheduler.upsert(_rotation(id="other", target_id="F2"))
    await scheduler.upsert(_rotation(id="own1", target_id="F1", replaces_place=True))
    assert sorted(r.id for r in scheduler.rotations()) == ["other", "own1"]
    # A second own setting for the same frame replaces the first.
    await scheduler.upsert(_rotation(id="own2", target_id="F1", mode="static", replaces_place=True))
    assert sorted(r.id for r in scheduler.rotations()) == ["other", "own2"]


async def test_replacing_on_save_is_checked_against_the_final_state(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _ = await _make(hass, freezer)
    limiter = RequestLimiter(hass, 5000)
    legacy = _rotation(id="legacy", interval_minutes=15)
    scheduler.set_share(limiter.base_load(1) + limiter.rotation_load([legacy], 1) + limiter.reserve)
    await scheduler.upsert(legacy)
    # Legacy plus own would not fit, the final state (own alone) does.
    await scheduler.upsert(_rotation(id="own", interval_minutes=15, replaces_place=True))
    assert [r.id for r in scheduler.rotations()] == ["own"]


async def test_legacy_frame_rotation_beside_an_own_static_setting_stays_inert(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer, devices=("F1", "F2"), places={"P": ["F1", "F2"]})
    await scheduler.upsert(_rotation(id="own", target_id="F1", mode="static", replaces_place=True))
    # An entity, a service or an old panel slipped a legacy rotation in without the replace step.
    legacy = _rotation(id="legacy", target_id="F1", replaces_place=False)
    scheduler._rotations[legacy.id] = legacy
    scheduler._changed()
    await scheduler.tick()
    assert queues["F1"].submitted == []
    assert scheduler.targets_of(legacy) == []
    assert scheduler.next_run_for_frame("F1") is None
    assert scheduler.rotation_for_frame("F1") is not None
    assert scheduler.rotation_for_frame("F1").id == "own"  # type: ignore[union-attr]


async def test_takeover_and_never_runs_with_a_static_own_setting_on_a_wall_member(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _ = await _make(hass, freezer, devices=("F1", "F2"), places={"P": ["F1", "F2"]})
    wall = _rotation(
        id="wall", target_type="place", target_id="P", **times(window(ALL_DAYS, "18:00", "20:00"))
    )
    await scheduler.upsert(wall)
    await scheduler.upsert(_rotation(id="own", target_id="F1", mode="static", replaces_place=True))
    # Nothing runs on F1 (static own setting, the wall skips it), so a manual send pauses nothing.
    await scheduler.manual_takeover("F1")
    assert scheduler.paused_until("F1") is None
    # F2 still follows the wall: its pause ends at the next window start.
    await scheduler.manual_takeover("F2")
    until = scheduler.paused_until("F2")
    assert until is not None and dt_util.as_local(until).hour == 18
    # A static own setting never changes the picture, so it is not a dead rotation either.
    own = next(r for r in scheduler.rotations() if r.id == "own")
    assert not own.runs
    assert scheduler.targets_of(wall) == ["F2"]


async def test_projection_counts_an_overridden_frame_once(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _ = await _make(hass, freezer, devices=("F1", "F2"), places={"P": ["F1", "F2"]})
    limiter = RequestLimiter(hass, 5000)
    wall = _rotation(id="wall", target_type="place", target_id="P", interval_minutes=60)
    own = _rotation(id="own", target_id="F1", interval_minutes=60, replaces_place=True)
    await scheduler.upsert(wall)
    alone = (await scheduler.preview(wall))["projected"]
    both = (await scheduler.preview(own))["projected"]
    one_frame = limiter.rotation_load([wall], 1)
    # The wall reaches F2 only, the own setting F1: still two frames' worth, not three.
    assert both - alone == one_frame - limiter.rotation_load([wall], 1)
    assert both == limiter.base_load(2) + 2 * one_frame
    # Another own setting for that frame takes the place of the first, in the estimate as well.
    await scheduler.upsert(own)
    assert (await scheduler.preview(replace(own, id="again")))["projected"] == both


async def test_planned_changes_and_next_run_ignore_static(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _ = await _make(hass, freezer)
    await scheduler.upsert(_rotation(mode="static"))
    assert scheduler.planned_changes("F1", dt_util.now(), 7) == 0
    assert scheduler.next_runs() == {}
    assert scheduler.next_run_for_frame("F1") is None
    assert scheduler.planned_per_day("F1") == 0


# ------------------------------------------------------------------------------ albums


async def test_shuffle_over_albums_dedupes_skips_empty_and_missing(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    library = Library({"A": ["i1", "i2"], "B": ["i2", "i3"], "C": []})
    scheduler, queues = await _make(hass, freezer, library=library)
    # "D" was deleted, "C" is empty.
    await scheduler.upsert(_rotation(album_ids=["A", "C", "D", "B"]))
    await _run_ticks(scheduler, freezer, 6)
    shown = _shown(queues["F1"])
    # Two rounds over the three distinct pictures, none twice inside a round.
    assert sorted(shown[:3]) == ["i1", "i2", "i3"]
    assert sorted(shown[3:]) == ["i1", "i2", "i3"]
    assert shown[3] != shown[2]


async def test_shuffle_over_albums_applies_the_orientation_pool(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    sizes = {"p1": (3, 4), "p2": (3, 4), "l1": (4, 3)}
    library = Library({"A": ["p1", "l1"], "B": ["p2"]}, sizes=sizes)
    scheduler, queues = await _make(
        hass, freezer, library=library, orientation=lambda _d: "portrait"
    )
    await scheduler.upsert(_rotation(album_ids=["A", "B"]))
    await _run_ticks(scheduler, freezer, 4)
    assert set(_shown(queues["F1"])) == {"p1", "p2"}


async def test_in_order_over_albums_walks_album_order_then_next_album(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    library = Library({"A": ["a1", "a2"], "B": ["b1", "a1"]})
    scheduler, queues = await _make(hass, freezer, library=library)
    await scheduler.upsert(_rotation(album_ids=["B", "A"], order="sequential"))
    await _run_ticks(scheduler, freezer, 6)
    # The picture in both albums counts once, then the walk wraps to the first.
    assert _shown(queues["F1"]) == ["b1", "a1", "a2", "b1", "a1", "a2"]


async def test_single_album_keeps_the_played_key(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer)
    await scheduler.upsert(_rotation(album_id="A"))
    # A round stored by an older version under the album key continues.
    scheduler._played["r1:A"] = ["i1", "i2"]
    await scheduler.tick()
    assert _shown(queues["F1"]) == ["i3"]
    assert set(scheduler._played) == {"r1:A"}
    await scheduler.upsert(_rotation(album_ids=["A", "B"]))
    freezer.tick(timedelta(minutes=15))
    await scheduler.tick()
    assert "r1:albums" in scheduler._played


async def test_library_source_oldest_first_without_trashed(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    library = Library({}, library=["old", "gone", "mid", "new"], trashed=("gone",))
    scheduler, queues = await _make(hass, freezer, library=library)
    await scheduler.upsert(_rotation(source="library", order="sequential", album_id=""))
    await _run_ticks(scheduler, freezer, 4)
    assert _shown(queues["F1"]) == ["old", "mid", "new", "old"]
    assert "r1:library" in scheduler._played


async def test_all_albums_missing_sends_nothing_and_records_no_run(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queues = await _make(hass, freezer, albums={"A": ["i1"]})
    await scheduler.upsert(_rotation(album_ids=["gone", "also-gone"]))
    await scheduler.tick()
    assert queues["F1"].submitted == []
    assert scheduler._last_run == {}


async def test_window_album_outside_the_source_narrows_that_window(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    library = Library({"A": ["a1"], "B": ["b1"], "C": ["c1"]})
    scheduler, queues = await _make(hass, freezer, library=library)
    await scheduler.upsert(
        _rotation(album_ids=["A", "B"], **times(window(ALL_DAYS, "08:00", "18:00", "C")))
    )
    await _run_ticks(scheduler, freezer, 3)
    assert set(_shown(queues["F1"])) == {"c1"}


async def test_a_rule_album_narrows_even_to_an_album_of_the_source(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    await hass.config.async_set_time_zone("UTC")
    rotation = _rotation(
        album_ids=["A", "B"],
        **times(window(ALL_DAYS, "08:00", "18:00", "B")),
    )
    noon = datetime.fromisoformat("2026-12-14 12:00:00+00:00")
    assert window_source(rotation, noon) == ("albums", ["B"])
    assert window_source(rotation, noon.replace(hour=20)) is None
    # No album in the rule, and the legacy record without album_ids.
    bare = replace(rotation, **times(window(ALL_DAYS, "08:00", "18:00")))
    assert window_source(bare, noon) == ("albums", ["A", "B"])
    legacy = _rotation(album_id="A")
    assert window_source(legacy, noon) == ("albums", ["A"])


async def test_in_order_across_midnight_keeps_the_window_source(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    library = Library({"A": ["a1", "a2"], "B": ["b1"]})
    scheduler, queues = await _make(hass, freezer, library=library)
    # Monday's rule runs until Tuesday 06:00 and keeps the whole source after midnight.
    await scheduler.upsert(
        _rotation(
            album_ids=["A", "B"],
            order="sequential",
            interval_minutes=120,
            **times(window([0], "22:00", "06:00")),
        )
    )
    freezer.move_to("2026-12-14 23:00:00+00:00")
    await scheduler.tick()
    freezer.move_to("2026-12-15 01:00:00+00:00")
    await scheduler.tick()
    freezer.move_to("2026-12-15 03:00:00+00:00")
    await scheduler.tick()
    assert _shown(queues["F1"]) == ["a1", "a2", "b1"]
    freezer.move_to("2026-12-15 07:00:00+00:00")
    await scheduler.tick()
    assert len(queues["F1"].submitted) == 3
