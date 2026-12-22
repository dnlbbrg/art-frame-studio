"""Which pictures fit a moment, how well and why. Pure: nothing here waits or stores."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import datetime

from .insights_model import OCCASIONS, OwnDay, Reading, Reason
from .models import LibraryImage
from .moments import Moment, falls_on, season_of, time_of

# Birthday and wedding have no window: only an own day lifts them.
_CALENDAR = tuple(o for o in OCCASIONS if o not in ("birthday", "wedding"))
_ANY = Reason("any")


@dataclass(frozen=True, slots=True)
class Fit:
    """A picture that fits, its rank and the reason to tell."""

    image_id: str
    rank: int
    reason: Reason


def _taken(value: str | None) -> tuple[datetime, bool] | None:
    """Return the capture time and whether it has a clock time; None when unreadable."""
    if not value:
        return None
    try:
        # A date alone would parse as midnight and pass for a night picture.
        return datetime.fromisoformat(value), len(value) > len("2000-01-01")
    except ValueError:
        return None


def _own_day(image_id: str, day: OwnDay, at: Moment) -> Fit:
    years = at.date.year - day.year if day.year is not None else 0
    return Fit(image_id, 100, Reason("own_day", day.name, years if years > 0 else None))


def _occasion(reading: Reading | None, at: Moment) -> tuple[int, Reason | None] | None:
    shown = [o for o in _CALENDAR if reading and o in reading.occasions]
    if not shown:
        return 0, None
    now = next((o for o in shown if o in at.occasions), None)
    return (6, Reason("occasion", now)) if now else None


def _season(
    reading: Reading | None, taken: tuple[datetime, bool] | None, at: Moment
) -> tuple[int, Reason | None] | None:
    now = Reason("season", at.season)
    if reading:
        if not reading.seasons:
            return 0, None
        return (3, now) if at.season in reading.seasons else None
    if not taken:
        return 0, None
    # The moment's season tells the hemisphere.
    south = season_of(at.date.month, south=False) != at.season
    # A date says little (an indoor picture from January is no winter picture): never excluded.
    return (1, now) if season_of(taken[0].month, south=south) == at.season else (-1, None)


def _time(
    reading: Reading | None, taken: tuple[datetime, bool] | None, at: Moment
) -> tuple[int, Reason | None]:
    now = Reason("time", at.time)
    if reading:
        if not reading.times:
            return 0, None
        return (2, now) if at.time in reading.times else (-2, None)
    if taken and taken[1] and time_of(taken[0].hour) == at.time:
        return 1, now
    return 0, None


def _judge(image: LibraryImage, reading: Reading | None, at: Moment) -> Fit | None:
    """Return the verdict on one picture, None when it does not fit."""
    taken = _taken(image.taken_at)
    occasion = _occasion(reading, at)
    season = _season(reading, taken, at)
    if occasion is None or season is None:
        return None
    anniversary: tuple[int, Reason | None] = (0, None)
    if taken and taken[0].year < at.date.year and falls_on(taken[0].month, taken[0].day, at.date):
        anniversary = (8, Reason("years_ago", years=at.date.year - taken[0].year))
    # Strongest reason first: the first one found is told.
    parts = (anniversary, occasion, season, _time(reading, taken, at))
    reason = next((r for _, r in parts if r), _ANY)
    return Fit(image.id, sum(points for points, _ in parts), reason)


def matching(
    images: Sequence[LibraryImage],
    at: Moment,
    readings: Mapping[str, Reading],
    *,
    own_day_ids: Mapping[str, OwnDay],
) -> list[Fit]:
    """Return the pictures that really fit the moment, in the given order."""
    found: list[Fit] = []
    for image in images:
        if day := own_day_ids.get(image.id):
            found.append(_own_day(image.id, day, at))
        elif fit := _judge(image, readings.get(image.sha256), at):
            found.append(fit)
    return found


def fits(
    images: Sequence[LibraryImage],
    at: Moment,
    readings: Mapping[str, Reading],
    *,
    own_day_ids: Mapping[str, OwnDay],
) -> list[Fit]:
    """Return the pictures that fit the moment, best first, else in the given order.

    `readings` is keyed by sha256, `own_day_ids` holds the pictures of today's own-day albums,
    which fit whatever they show. With fewer than two fitting pictures the others come too,
    behind it and without a rank, so one picture never repeats on every change.
    A calendar picture outside its window stays out as long as two others are left.
    """
    found = matching(images, at, readings, own_day_ids=own_day_ids)
    if len(found) < 2:
        # Ahead by more than the one rank the draw treats as equal.
        kept = {f.image_id: replace(f, rank=max(f.rank, 2)) for f in found}
        others = [i for i in images if i.id in kept or _occasion(readings.get(i.sha256), at)]
        if len(others) < 2:
            others = list(images)
        found = [kept.get(i.id) or Fit(i.id, 0, _ANY) for i in others]
    return sorted(found, key=lambda f: -f.rank)
