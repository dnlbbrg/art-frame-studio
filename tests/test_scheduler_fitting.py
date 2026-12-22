"""Tests for the fitting slideshow in the scheduler: the choice, its reasons and the preview."""

from __future__ import annotations

from dataclasses import replace
from datetime import datetime, timedelta
import itertools
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
import pytest

from custom_components.artframe_studio.insights_model import OwnDay, Reading
from custom_components.artframe_studio.models import LibraryImage
from custom_components.artframe_studio.scheduler import RotationScheduler

from .rule_support import times, window
from .test_scheduler import (
    FakeLibrary,
    _make,
    _rotation,
    _unload_schedulers,  # noqa: F401
)

# The frozen start of _make: Monday 14 December 2026, 12:00 UTC (winter, day, Christmas time).


EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]


def image(image_id: str, *, taken_at: str | None = None, w: int = 3, h: int = 4) -> LibraryImage:
    return LibraryImage(
        id=image_id,
        sha256=f"sha-{image_id}",
        title=None,
        description=None,
        albums=[],
        tags=[],
        source="upload",
        protected=False,
        width=w,
        height=h,
        focal=(0.5, 0.5),
        adjustments={},
        created_at=datetime(2026, 1, 1, tzinfo=dt_util.UTC),
        taken_at=taken_at,
    )


class PictureLibrary(FakeLibrary):
    """Albums over real pictures; every picture is in the library."""

    def __init__(self, albums: dict[str, list[str]], *images: LibraryImage) -> None:
        super().__init__(albums)
        self.pictures = {i: image(i) for ids in albums.values() for i in ids}
        self.pictures |= {i.id: i for i in images}

    async def get(self, image_id: str) -> LibraryImage:
        return self.pictures[image_id]

    async def live_images(self) -> list[LibraryImage]:
        return list(self.pictures.values())


class Known:
    """What insights already knows; anything else (a read, the AI) fails the test."""

    def __init__(self, days: list[OwnDay] | None = None, **words: tuple[str, ...]) -> None:
        self.days = days or []
        self.readings = {
            f"sha-{image_id}": Reading.from_dict(
                {"seasons": list(w), "times": list(w), "occasions": list(w)}
            )
            for image_id, w in words.items()
        }

    def __getattr__(self, name: str) -> Any:
        raise AssertionError(f"the scheduler asked insights for {name}")


def _fitting(**kw: Any) -> Any:
    return _rotation(order="fitting", **kw)


async def _setup(
    hass: HomeAssistant,
    freezer: FrozenDateTimeFactory,
    library: PictureLibrary,
    insights: Known | None,
    **kw: Any,
) -> tuple[RotationScheduler, Any]:
    scheduler, queues = await _make(hass, freezer, library=library, insights=insights, **kw)
    return scheduler, queues["F1"]


async def _picks(scheduler: RotationScheduler, rotation: Any, count: int) -> list[str]:
    now = dt_util.as_local(dt_util.now())
    return [await scheduler._pick(rotation, now, "F1") for _ in range(count)]  # type: ignore[misc]


SEASONAL = {"snow": ("winter",), "lake": ("winter",), "beach": ("summer",), "poppy": ("summer",)}


async def test_only_fitting_pictures_and_each_once_before_a_repeat(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    library = PictureLibrary({"A": ["snow", "beach", "lake", "poppy", "any"]})
    scheduler, _ = await _setup(hass, freezer, library, Known(**SEASONAL))
    picked = await _picks(scheduler, _fitting(), 12)
    assert set(picked) == {"snow", "lake", "any"}
    # The two winter pictures (+3) come before the one that fits always, then a new round.
    assert set(picked[:2]) == {"snow", "lake"}
    assert picked[2] == "any"
    assert all(a != b for a, b in itertools.pairwise(picked))


async def test_a_round_survives_a_change_of_the_moment(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    library = PictureLibrary({"A": ["a", "b", "c", "d"]})
    scheduler, _ = await _setup(hass, freezer, library, Known(c=("christmas",), d=("christmas",)))
    first = await _picks(scheduler, _fitting(), 3)
    assert set(first[:2]) == {"c", "d"}
    freezer.move_to("2026-12-27 12:00:00+00:00")
    # The other plain picture is still due; then a new round for the plain ones alone.
    assert set(await _picks(scheduler, _fitting(), 1)) == {"a", "b"} - {first[2]}
    assert await _picks(scheduler, _fitting(), 1) == [first[2]]
    assert set(scheduler._played["r1:A:fitting"]) == {first[2], "c", "d"}


async def test_frame_orientation_is_preferred(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    library = PictureLibrary(
        {"A": ["p1", "p2", "l1", "l2"]}, image("l1", w=4, h=3), image("l2", w=4, h=3)
    )
    scheduler, _ = await _setup(hass, freezer, library, None, orientation=lambda _d: "landscape")
    assert set(await _picks(scheduler, _fitting(), 6)) == {"l1", "l2"}


async def test_without_insights_the_capture_date_counts(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    library = PictureLibrary(
        {"A": ["then", "other", "july"]},
        image("then", taken_at="2022-12-14T12:30:00"),
        image("july", taken_at="2022-07-02T12:30:00"),
    )
    scheduler, queue = await _setup(hass, freezer, library, None)
    await scheduler.upsert(_fitting())
    await scheduler.tick()
    assert queue.submitted[0][0] == "then"
    assert scheduler.reason("F1") == {
        "image_id": "then",
        "reason": {"kind": "years_ago", "value": "", "years": 4},
    }


async def test_southern_hemisphere_and_the_local_hour(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    words = {"a": ("winter",), "b": ("winter",), "c": ("summer", "night"), "d": ("summer", "night")}
    scheduler, _ = await _setup(hass, freezer, PictureLibrary({"A": list(words)}), Known(**words))
    hass.config.latitude = -33.9
    # 12:00 UTC is 23:00 in Sydney.
    await hass.config.async_set_time_zone("Australia/Sydney")
    result = await scheduler.preview_fitting(_fitting(), "F1", None)
    assert (result["moment"]["season"], result["moment"]["time"]) == ("summer", "night")
    assert {p["image_id"] for p in result["picks"]} == {"c", "d"}
    await scheduler.upsert(_fitting())
    await scheduler.tick()
    assert scheduler.reason("F1")["image_id"] in {"c", "d"}  # type: ignore[index]


async def test_own_day_shows_only_its_album_while_it_lasts(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    library = PictureLibrary({"A": ["a", "b"], "Wedding": ["w1", "w2"]})
    day = OwnDay("d1", "Hochzeitstag", 12, 14, 2014, "Wedding")
    scheduler, _ = await _setup(hass, freezer, library, Known([day]))
    assert set(await _picks(scheduler, _fitting(), 4)) == {"w1", "w2"}
    await scheduler.upsert(_fitting())
    await scheduler.tick()
    assert scheduler.reason("F1")["reason"] == {  # type: ignore[index]
        "kind": "own_day",
        "value": "Hochzeitstag",
        "years": 12,
    }
    freezer.move_to("2026-12-15 12:00:00+00:00")
    assert set(await _picks(scheduler, _fitting(), 4)) == {"a", "b"}


async def test_own_day_without_pictures_changes_nothing(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    day = OwnDay("d1", "Gone", 12, 14, None, "deleted")
    scheduler, _ = await _setup(hass, freezer, PictureLibrary({"A": ["a", "b"]}), Known([day]))
    assert set(await _picks(scheduler, _fitting(), 4)) == {"a", "b"}


async def test_preview_and_pick_agree_and_preview_stores_nothing(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    words = {f"w{n}": ("winter",) for n in range(3)} | {f"s{n}": ("summer",) for n in range(4)}
    library = PictureLibrary({"A": [*words, *(f"x{n}" for n in range(8))]})
    scheduler, queue = await _setup(hass, freezer, library, Known(**words))
    result = await scheduler.preview_fitting(_fitting(), "F1", None)
    assert (result["total"], result["fitting"], result["read"]) == (15, 11, 7)
    assert result["moment"] == {
        "season": "winter",
        "time": "day",
        "occasions": ["christmas"],
        "own_days": [],
    }
    assert len(result["picks"]) == 6
    assert {p["image_id"] for p in result["picks"][:3]} == {"w0", "w1", "w2"}
    assert result["picks"][0]["reason"] == {"kind": "season", "value": "winter", "years": None}
    assert (scheduler._played, scheduler._shown, scheduler.reason("F1")) == ({}, {}, None)
    await scheduler.upsert(_fitting())
    await scheduler.tick()
    assert queue.submitted[0][0] in {p["image_id"] for p in result["picks"][:3]}
    # What was just shown moves behind what comes next.
    after = await scheduler.preview_fitting(_fitting(), "F1", None)
    assert queue.submitted[0][0] not in {p["image_id"] for p in after["picks"]}


async def test_preview_counts_what_fits_when_too_little_does(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    words = {"a": ("summer",), "b": ("summer",), "c": ("winter",)}
    scheduler, _ = await _setup(hass, freezer, PictureLibrary({"A": list(words)}), Known(**words))
    result = await scheduler.preview_fitting(_fitting(), "F1", None)
    assert (result["total"], result["fitting"], len(result["picks"])) == (3, 1, 3)
    assert [p["reason"]["kind"] for p in result["picks"]] == ["season", "any", "any"]


async def test_christmas_stays_away_in_july_when_hardly_anything_fits(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    words = {"sun": ("summer",), "santa": ("winter", "christmas")}
    words |= {f"snow{n}": ("winter",) for n in range(3)}
    scheduler, _ = await _setup(hass, freezer, PictureLibrary({"A": list(words)}), Known(**words))
    freezer.move_to("2026-07-15 12:00:00+00:00")
    assert set(await _picks(scheduler, _fitting(), 12)) == {"sun", "snow0", "snow1", "snow2"}
    result = await scheduler.preview_fitting(_fitting(), "F1", None)
    assert "santa" not in {p["image_id"] for p in result["picks"]}


async def test_preview_looks_ahead_and_outside_the_rules(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    words = {"a": ("evening",), "b": ("evening",), "c": ("day",), "d": ("day",)}
    scheduler, _ = await _setup(hass, freezer, PictureLibrary({"A": list(words)}), Known(**words))
    rotation = _fitting(**times(window(EVERY_DAY, "08:00", "10:00")))
    at = dt_util.now() + timedelta(hours=7)
    result = await scheduler.preview_fitting(rotation, None, at)
    assert result["moment"]["time"] == "evening"
    assert {p["image_id"] for p in result["picks"][:2]} == {"a", "b"}


async def test_an_older_store_loads_and_an_unknown_order_shuffles(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    store: Store[dict[str, Any]] = Store(hass, 1, "artframe_studio.rotations_test")
    stored = _rotation().to_dict()
    await store.async_save(
        {"rotations": [stored, {**stored, "id": "r2", "order": "newest"}], "played": {}}
    )
    scheduler, _ = await _setup(hass, freezer, PictureLibrary({"A": ["a"]}), None)
    assert {r.id: r.order for r in scheduler.rotations()} == {"r1": "shuffle", "r2": "shuffle"}
    assert scheduler.reason("F1") is None


@pytest.mark.parametrize("source", ["albums", "library"])
async def test_fitting_images_is_the_pool_of_running_fitting_slideshows(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, source: str
) -> None:
    library = PictureLibrary({"A": ["a"], "B": ["b"], "C": ["c"]})
    scheduler, _ = await _setup(hass, freezer, library, None)
    assert await scheduler.fitting_images() == []
    rules = times(window(EVERY_DAY, "08:00", "20:00", "B"))
    await scheduler.upsert(_fitting(source=source, **rules))
    await scheduler.upsert(_rotation(id="r2", album_id="C"))
    await scheduler.upsert(replace(_fitting(id="r3", album_id="C"), enabled=False))
    # A frame the account does not list: nothing would ever show these.
    await scheduler.upsert(_fitting(id="r4", target_id="gone", album_id="C"))
    wanted = {"albums": {"a", "b"}, "library": {"a", "b", "c"}}[source]
    assert {i.id for i in await scheduler.fitting_images()} == wanted


async def test_an_empty_source_previews_and_picks_nothing(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, _ = await _setup(hass, freezer, PictureLibrary({"A": []}), None)
    result = await scheduler.preview_fitting(_fitting(), "F1", None)
    assert (result["total"], result["fitting"], result["picks"]) == (0, 0, [])
    assert result["moment"]["season"] == "winter"
    assert await _picks(scheduler, _fitting(), 1) == [None]
