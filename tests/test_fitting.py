"""Tests for the choice of a fitting slideshow: what fits the moment, how well and why."""

from __future__ import annotations

from datetime import UTC, datetime
import time
from typing import Any

from hypothesis import given, settings, strategies as st
import pytest

from custom_components.artframe_studio.fitting import Fit, fits
from custom_components.artframe_studio.insights_model import (
    OCCASIONS,
    SEASONS,
    TIMES,
    OwnDay,
    Reading,
    Reason,
)
from custom_components.artframe_studio.models import LibraryImage
from custom_components.artframe_studio.moments import Moment, moment

CALENDAR = ("christmas", "new_year", "valentine", "easter", "halloween")
# A winter evening inside the Christmas window.
NOW = datetime(2026, 12, 22, 18, 0, tzinfo=UTC)
ANY = Reason("any")


def img(image_id: str, taken_at: str | None = None) -> LibraryImage:
    return LibraryImage(
        id=image_id,
        sha256=f"sha-{image_id}",
        title=None,
        description=None,
        albums=[],
        tags=[],
        source="upload",
        protected=False,
        width=1600,
        height=1200,
        focal=(0.5, 0.5),
        adjustments={},
        created_at=NOW,
        taken_at=taken_at,
    )


def read(*words: str) -> Reading:
    """Return a reading of these words, each sorted into its list."""
    return Reading(
        seasons=frozenset(words) & frozenset(SEASONS),
        times=frozenset(words) & frozenset(TIMES),
        occasions=frozenset(words) & frozenset(OCCASIONS),
    )


def when(now: datetime = NOW, *, south: bool = False) -> Moment:
    return moment(now, south=south, days=[])


def choose(
    images: list[LibraryImage],
    readings: dict[str, Reading] | None = None,
    own: dict[str, OwnDay] | None = None,
    at: Moment | None = None,
) -> dict[str, Fit]:
    by_sha = {f"sha-{key}": value for key, value in (readings or {}).items()}
    found = fits(images, at or when(), by_sha, own_day_ids=own or {})
    return {f.image_id: f for f in found}


def judge(
    taken_at: str | None = None,
    reading: Reading | None = None,
    at: Moment | None = None,
) -> Fit | None:
    """Return the verdict on one picture among two neutral ones, None when it does not fit."""
    images = [img("x", taken_at), img("n1"), img("n2")]
    return choose(images, {"x": reading} if reading else {}, at=at).get("x")


def test_a_picture_nothing_is_known_about_fits_without_a_rank() -> None:
    assert judge() == Fit("x", 0, ANY)


@pytest.mark.parametrize(
    ("words", "rank", "reason"),
    [
        (("christmas",), 6, Reason("occasion", "christmas")),
        (("christmas", "new_year"), 6, Reason("occasion", "christmas")),
        (("winter",), 3, Reason("season", "winter")),
        (("autumn", "winter"), 3, Reason("season", "winter")),
        (("evening",), 2, Reason("time", "evening")),
        (("morning",), -2, ANY),
        (("birthday",), 0, ANY),
        (("wedding",), 0, ANY),
        ((), 0, ANY),
        (("christmas", "winter", "evening"), 11, Reason("occasion", "christmas")),
        (("winter", "evening"), 5, Reason("season", "winter")),
        (("winter", "day"), 1, Reason("season", "winter")),
    ],
)
def test_rank_and_reason_of_a_read_picture(
    words: tuple[str, ...], rank: int, reason: Reason
) -> None:
    assert judge(reading=read(*words)) == Fit("x", rank, reason)


@pytest.mark.parametrize(
    "words", [("summer",), ("easter",), ("halloween", "winter"), ("valentine", "birthday")]
)
def test_read_pictures_that_do_not_fit(words: tuple[str, ...]) -> None:
    assert judge(reading=read(*words)) is None


@pytest.mark.parametrize(
    ("taken_at", "rank", "reason"),
    [
        ("2020-01-05T18:30:00", 2, Reason("season", "winter")),
        ("2020-01-05T08:00:00", 1, Reason("season", "winter")),
        ("2020-07-05T18:30:00", 0, Reason("time", "evening")),
        ("2020-07-05T08:00:00", -1, ANY),
        ("2020-07-05", -1, ANY),
        ("2020-01-05", 1, Reason("season", "winter")),
    ],
)
def test_capture_date_counts_less_and_never_excludes(
    taken_at: str, rank: int, reason: Reason
) -> None:
    assert judge(taken_at) == Fit("x", rank, reason)


@pytest.mark.parametrize("taken_at", ["", "yesterday", "2020-13-40T99:00:00", "0000-00-00"])
def test_an_odd_capture_date_is_no_capture_date(taken_at: str) -> None:
    assert judge(taken_at) == Fit("x", 0, ANY)


def test_a_reading_replaces_the_capture_date() -> None:
    assert judge("2020-07-05T08:00:00", read()) == Fit("x", 0, ANY)


def test_the_southern_hemisphere_flips_the_season_of_the_capture_date() -> None:
    south = when(south=True)
    assert judge("2020-01-05T08:00:00", at=south) == Fit("x", 1, Reason("season", "summer"))
    assert judge("2020-07-05T08:00:00", at=south) == Fit("x", -1, ANY)


def test_taken_on_this_day_years_ago() -> None:
    assert judge("2022-12-22T18:00:00") == Fit("x", 10, Reason("years_ago", years=4))
    # This year and a camera clock in the future are no anniversary.
    assert judge("2026-12-22T18:00:00") == Fit("x", 2, Reason("season", "winter"))
    assert judge("2030-12-22T18:00:00") == Fit("x", 2, Reason("season", "winter"))
    assert judge("2022-12-21T18:00:00") == Fit("x", 2, Reason("season", "winter"))


def test_years_ago_outranks_occasion_and_season_as_the_reason() -> None:
    found = judge("2025-12-22T08:00:00", read("christmas", "winter"))
    assert found == Fit("x", 17, Reason("years_ago", years=1))


def test_new_years_eve_and_new_years_day() -> None:
    eve = when(datetime(2026, 12, 31, 23, 59, tzinfo=UTC))
    day = when(datetime(2027, 1, 1, 0, 0, tzinfo=UTC))
    for seen in (eve, day):
        assert judge(reading=read("new_year"), at=seen) == Fit(
            "x", 6, Reason("occasion", "new_year")
        )
    assert judge("2025-12-31T12:00:00", at=day) == Fit("x", 1, Reason("season", "winter"))
    assert judge("2025-01-01T12:00:00", at=day) == Fit("x", 9, Reason("years_ago", years=2))


@pytest.mark.parametrize(
    ("today", "years"),
    [
        (datetime(2027, 2, 28, 12, tzinfo=UTC), 3),
        (datetime(2028, 2, 29, 12, tzinfo=UTC), 4),
        (datetime(2028, 2, 28, 12, tzinfo=UTC), None),
        (datetime(2027, 3, 1, 12, tzinfo=UTC), None),
    ],
)
def test_a_29_february_picture(today: datetime, years: int | None) -> None:
    found = judge("2024-02-29T12:00:00", at=when(today))
    assert found is not None
    assert found.reason.years == years


def test_own_day_leads_and_counts_the_years() -> None:
    wedding = OwnDay("d", "Wedding", 12, 22, 2014, "a")
    plain = OwnDay("e", "Mira", 12, 22, None, "b")
    found = choose(
        [img("p", "2020-12-22T18:00:00"), img("w"), img("m")], own={"w": wedding, "m": plain}
    )
    assert found["w"] == Fit("w", 100, Reason("own_day", "Wedding", 12))
    assert found["m"] == Fit("m", 100, Reason("own_day", "Mira"))
    assert list(found) == ["w", "m", "p"]


@pytest.mark.parametrize("year", [2026, 2031])
def test_own_day_without_a_past_year_counts_nothing(year: int) -> None:
    found = choose([img("w"), img("n")], own={"w": OwnDay("d", "Move", 12, 22, year, "a")})
    assert found["w"].reason == Reason("own_day", "Move")


def test_own_day_pictures_fit_whatever_they_show() -> None:
    day = OwnDay("d", "Wedding", 12, 22, None, "a")
    found = choose(
        [img("w"), img("n1"), img("n2")], {"w": read("halloween", "summer")}, own={"w": day}
    )
    assert found["w"] == Fit("w", 100, Reason("own_day", "Wedding"))


def test_an_empty_own_day_album_changes_nothing() -> None:
    day = OwnDay("d", "Wedding", 12, 22, None, "empty")
    now = moment(NOW, south=False, days=[day])
    found = choose([img("a"), img("b")], at=now)
    assert [f.reason for f in found.values()] == [ANY, ANY]


def test_fewer_than_two_fitting_pictures_give_all_without_a_rank() -> None:
    found = choose(
        [img("summer"), img("easter")],
        {"summer": read("summer"), "easter": read("easter")},
    )
    assert list(found.values()) == [Fit("summer", 0, ANY), Fit("easter", 0, ANY)]


def test_the_fallback_leaves_the_calendar_out_while_two_others_exist() -> None:
    words = {"sun": read("summer"), "snow": read("winter"), "egg": read("easter")}
    pictures = [img("sun"), img("snow"), img("egg")]
    assert list(choose(pictures, words)) == ["snow", "sun"]
    # An own day's picture stays, whatever its calendar word says.
    day = OwnDay("d", "Wedding", 12, 22, None, "a")
    words |= {"own": read("easter")}
    assert list(choose([img("sun"), img("egg"), img("own")], words, own={"own": day})) == [
        "own",
        "sun",
    ]


def test_a_lone_picture_of_this_day_leads_the_rest() -> None:
    pictures = [img("s1"), img("s2"), img("then", taken_at="2018-12-22T12:00:00")]
    found = choose(pictures, {"s1": read("summer"), "s2": read("summer")})
    assert next(iter(found.values())).reason == Reason("years_ago", years=8)
    assert [f.rank for f in found.values()][1:] == [0, 0]


def test_a_lone_picture_that_fits_a_little_leads_by_more_than_the_draw_allows() -> None:
    # The draw takes everything within one rank of the best.
    words = {"s1": read("summer"), "s2": read("summer"), "night": read("winter", "night")}
    found = list(choose([img("s1"), img("s2"), img("night")], words).values())
    assert found[0].image_id == "night"
    assert found[0].rank - found[1].rank > 1


def test_a_lone_own_day_picture_keeps_its_reason_among_the_rest() -> None:
    day = OwnDay("d", "Wedding", 12, 22, None, "a")
    found = choose([img("s"), img("w")], {"s": read("summer")}, own={"w": day})
    assert list(found.values()) == [
        Fit("w", 100, Reason("own_day", "Wedding")),
        Fit("s", 0, ANY),
    ]


def test_equal_ranks_keep_the_given_order() -> None:
    images = [img("c"), img("a"), img("x", "2020-01-01T18:00:00"), img("b")]
    assert [f.image_id for f in fits(images, when(), {}, own_day_ids={})] == ["x", "c", "a", "b"]


def test_nothing_in_gives_nothing_out() -> None:
    assert fits([], when(), {}, own_day_ids={}) == []


def words(values: tuple[str, ...]) -> st.SearchStrategy[frozenset[str]]:
    return st.frozensets(st.sampled_from(values), max_size=3)


READINGS = st.none() | st.builds(Reading, words(SEASONS), words(TIMES), words(OCCASIONS))
TAKEN = st.none() | st.text(max_size=8) | st.datetimes().map(datetime.isoformat)
PICTURES = st.lists(st.tuples(TAKEN, READINGS), max_size=12)
MOMENTS = st.builds(
    lambda now, south: moment(now.replace(tzinfo=UTC), south=south, days=[]),
    st.datetimes(min_value=datetime(2000, 1, 1), max_value=datetime(2100, 1, 1)),
    st.booleans(),
)


def library(
    pictures: list[tuple[Any, Any]],
) -> tuple[list[LibraryImage], dict[str, Reading]]:
    images = [img(str(i), taken) for i, (taken, _) in enumerate(pictures)]
    readings = {f"sha-{i}": reading for i, (_, reading) in enumerate(pictures) if reading}
    return images, readings


@settings(max_examples=200, deadline=None)
@given(PICTURES, MOMENTS)
def test_property_a_calendar_picture_stays_in_its_window(
    pictures: list[tuple[Any, Any]], at: Moment
) -> None:
    # Two neutral pictures always fit, so the fallback to everything never applies.
    images, readings = library([*pictures, (None, None), (None, None)])
    chosen = {f.image_id for f in fits(images, at, readings, own_day_ids={})}
    for image in images:
        reading = readings.get(image.sha256)
        if reading is None:
            continue
        calendar = reading.occasions & set(CALENDAR)
        if calendar and calendar == reading.occasions and not calendar & at.occasions:
            assert image.id not in chosen


@settings(max_examples=200, deadline=None)
@given(PICTURES, MOMENTS)
def test_property_never_empty_and_best_first(pictures: list[tuple[Any, Any]], at: Moment) -> None:
    images, readings = library(pictures)
    found = fits(images, at, readings, own_day_ids={})
    assert bool(found) == bool(images)
    assert len({f.image_id for f in found}) == len(found)
    assert [f.rank for f in found] == sorted((f.rank for f in found), reverse=True)


def test_five_thousand_pictures_take_well_under_a_tenth_of_a_second() -> None:
    images = [img(str(i), f"20{i % 26:02d}-12-22T{i % 24:02d}:00:00") for i in range(5000)]
    readings = {
        f"sha-{i}": read(SEASONS[i % 4], TIMES[i % 4], OCCASIONS[i % 7]) for i in range(0, 5000, 2)
    }
    at = when()
    took = []
    for _ in range(3):
        start = time.perf_counter()
        fits(images, at, readings, own_day_ids={})
        took.append(time.perf_counter() - start)
    assert min(took) < 0.1


def test_a_date_without_a_clock_time_is_no_night_picture() -> None:
    night = when(datetime(2026, 12, 22, 23, 0, tzinfo=UTC))
    assert judge("2020-07-05", at=night) == Fit("x", -1, ANY)
    assert judge("2020-07-05T00:00:00", at=night) == Fit("x", 0, Reason("time", "night"))
