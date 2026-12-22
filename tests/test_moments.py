"""Tests for the moment a fitting slideshow chooses for, and for the words it chooses with."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from custom_components.artframe_studio.insights_model import OwnDay, Reading, Reason
from custom_components.artframe_studio.moments import Moment, moment

BERLIN = ZoneInfo("Europe/Berlin")


def at(*parts: int, south: bool = False, days: list[OwnDay] | None = None) -> Moment:
    return moment(datetime(*parts, tzinfo=BERLIN), south=south, days=days or [])


def own(month: int, day: int, year: int | None = None, day_id: str = "d") -> OwnDay:
    return OwnDay(id=day_id, name="Wedding", month=month, day=day, year=year, album_id="a")


@pytest.mark.parametrize(
    ("month", "north", "south"),
    [
        (1, "winter", "summer"),
        (2, "winter", "summer"),
        (3, "spring", "autumn"),
        (5, "spring", "autumn"),
        (6, "summer", "winter"),
        (8, "summer", "winter"),
        (9, "autumn", "spring"),
        (11, "autumn", "spring"),
        (12, "winter", "summer"),
    ],
)
def test_season_by_hemisphere(month: int, north: str, south: str) -> None:
    assert at(2026, month, 15, 12).season == north
    assert at(2026, month, 15, 12, south=True).season == south


@pytest.mark.parametrize(
    ("hour", "minute", "time"),
    [
        (0, 0, "night"),
        (4, 59, "night"),
        (5, 0, "morning"),
        (9, 59, "morning"),
        (10, 0, "day"),
        (16, 59, "day"),
        (17, 0, "evening"),
        (21, 59, "evening"),
        (22, 0, "night"),
        (23, 59, "night"),
    ],
)
def test_time_of_day_boundaries(hour: int, minute: int, time: str) -> None:
    assert at(2026, 6, 15, hour, minute).time == time


def test_midnight_moves_the_date_but_not_the_night() -> None:
    before = at(2026, 10, 31, 23, 59)
    after = at(2026, 11, 1, 0, 0)
    assert (before.date, before.time, before.occasions) == (
        date(2026, 10, 31),
        "night",
        {"halloween"},
    )
    assert (after.date, after.time, after.occasions) == (date(2026, 11, 1), "night", set())


def test_the_local_wall_clock_counts_not_utc() -> None:
    now = datetime(2026, 12, 31, 23, 30, tzinfo=UTC).astimezone(BERLIN)
    seen = moment(now, south=False, days=[])
    assert (seen.date, seen.time) == (date(2027, 1, 1), "night")


@pytest.mark.parametrize(
    ("day", "occasions"),
    [
        (date(2026, 11, 30), set()),
        (date(2026, 12, 1), {"christmas"}),
        (date(2026, 12, 26), {"christmas"}),
        (date(2026, 12, 27), set()),
        (date(2026, 12, 29), set()),
        (date(2026, 12, 30), {"new_year"}),
        (date(2026, 12, 31), {"new_year"}),
        (date(2027, 1, 1), {"new_year"}),
        (date(2027, 1, 2), set()),
        (date(2026, 2, 13), set()),
        (date(2026, 2, 14), {"valentine"}),
        (date(2026, 2, 15), set()),
        (date(2026, 10, 24), set()),
        (date(2026, 10, 25), {"halloween"}),
        (date(2026, 10, 31), {"halloween"}),
        (date(2026, 11, 1), set()),
    ],
)
def test_occasion_windows(day: date, occasions: set[str]) -> None:
    assert at(day.year, day.month, day.day, 12).occasions == occasions


@pytest.mark.parametrize(
    "sunday",
    [
        date(2019, 4, 21),
        date(2024, 3, 31),
        date(2025, 4, 20),
        date(2026, 4, 5),
        date(2027, 3, 28),
        date(2030, 4, 21),
        date(2038, 4, 25),
        date(2049, 4, 18),
        date(2285, 3, 22),
    ],
)
def test_easter_runs_from_good_friday_to_easter_monday(sunday: date) -> None:
    def occasions(offset: int) -> frozenset[str]:
        day = sunday + timedelta(days=offset)
        return at(day.year, day.month, day.day, 12).occasions

    for offset in (-2, -1, 0, 1):
        assert "easter" in occasions(offset), offset
    assert "easter" not in occasions(-3)
    assert "easter" not in occasions(2)


def test_only_todays_own_days_in_their_order() -> None:
    days = [own(6, 14, 2014, "a"), own(6, 15, None, "b"), own(6, 14, None, "c")]
    assert [d.id for d in at(2026, 6, 14, 12, days=days).own_days] == ["a", "c"]
    assert at(2026, 6, 16, 12, days=days).own_days == ()


def test_own_day_on_29_february_counts_on_28_february_in_other_years() -> None:
    days = [own(2, 29)]
    assert at(2027, 2, 28, 12, days=days).own_days == (days[0],)
    assert at(2028, 2, 28, 12, days=days).own_days == ()
    assert at(2028, 2, 29, 12, days=days).own_days == (days[0],)
    assert at(2027, 3, 1, 12, days=days).own_days == ()


def test_reading_round_trip_sorts_and_drops_unknown_words() -> None:
    reading = Reading.from_dict(
        {
            "seasons": ["winter", "monsoon", "autumn"],
            "times": ["night"],
            "occasions": ["wedding", "christmas", "carnival"],
            "note": "ignored",
        }
    )
    assert reading.to_dict() == {
        "seasons": ["autumn", "winter"],
        "times": ["night"],
        "occasions": ["christmas", "wedding"],
    }
    assert Reading.from_dict(reading.to_dict()) == reading
    assert Reading.from_dict({"seasons": []}) == Reading(frozenset(), frozenset(), frozenset())


@pytest.mark.parametrize(
    "data",
    [
        None,
        "winter",
        ["winter"],
        {},
        {"answer": "winter"},
        {"seasons": "winter"},
        {"seasons": [], "times": None},
        {"occasions": [1]},
        {"occasions": [["christmas"]]},
    ],
)
def test_reading_refuses_nonsense(data: object) -> None:
    with pytest.raises(ValueError, match="reading"):
        Reading.from_dict(data)


def test_own_day_and_reason_wire_shapes() -> None:
    day = own(6, 14, 2014)
    assert day.to_dict() == {
        "id": "d",
        "name": "Wedding",
        "month": 6,
        "day": 14,
        "year": 2014,
        "album_id": "a",
    }
    assert OwnDay.from_dict(day.to_dict()) == day
    assert OwnDay.from_dict(own(6, 14).to_dict()).year is None
    assert Reason("season", "winter").to_dict() == {
        "kind": "season",
        "value": "winter",
        "years": None,
    }
