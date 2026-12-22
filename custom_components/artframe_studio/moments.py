"""The moment a fitting slideshow chooses for: season, time of day, occasions and own days."""

from __future__ import annotations

from calendar import isleap
from collections.abc import Iterable
from dataclasses import dataclass
import datetime as dt

from .insights_model import OwnDay


@dataclass(frozen=True, slots=True)
class Moment:
    """What today and this hour are."""

    date: dt.date
    season: str
    time: str
    occasions: frozenset[str]
    own_days: tuple[OwnDay, ...]


def season_of(month: int, *, south: bool) -> str:
    """Return the meteorological season of a month."""
    north = ("winter", "spring", "summer", "autumn")[month % 12 // 3]
    if not south:
        return north
    return {"winter": "summer", "spring": "autumn", "summer": "winter", "autumn": "spring"}[north]


def time_of(hour: int) -> str:
    """Return the part of the day an hour belongs to."""
    if 5 <= hour < 10:
        return "morning"
    if 10 <= hour < 17:
        return "day"
    if 17 <= hour < 22:
        return "evening"
    return "night"


def falls_on(month: int, day: int, today: dt.date) -> bool:
    """Return True when a yearly date is today; 29 February moves to the 28th in other years."""
    if (month, day) == (2, 29) and not isleap(today.year):
        day = 28
    return (month, day) == (today.month, today.day)


def _easter_sunday(year: int) -> dt.date:
    """Return Easter Sunday of the Gregorian calendar (the anonymous computus)."""
    a = year % 19
    b, c = divmod(year, 100)
    d, e = divmod(b, 4)
    g = (8 * b + 13) // 25
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    offset = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * offset) // 451
    month, day = divmod(h + offset - 7 * m + 114, 31)
    return dt.date(year, month, day + 1)


def _occasions(today: dt.date) -> frozenset[str]:
    """Return the calendar occasions of a day; birthdays and weddings have no window."""
    month_day = (today.month, today.day)
    from_easter = (today - _easter_sunday(today.year)).days
    windows = {
        "christmas": (12, 1) <= month_day <= (12, 26),
        "new_year": month_day >= (12, 30) or month_day == (1, 1),
        "valentine": month_day == (2, 14),
        "easter": -2 <= from_easter <= 1,
        "halloween": (10, 25) <= month_day <= (10, 31),
    }
    return frozenset(name for name, now in windows.items() if now)


def moment(now: dt.datetime, *, south: bool, days: Iterable[OwnDay]) -> Moment:
    """Return the moment of a local, aware time."""
    today = now.date()
    return Moment(
        date=today,
        season=season_of(today.month, south=south),
        time=time_of(now.hour),
        occasions=_occasions(today),
        own_days=tuple(d for d in days if falls_on(d.month, d.day, today)),
    )
