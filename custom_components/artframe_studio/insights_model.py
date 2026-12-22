"""What a fitting slideshow knows: the words a picture is read with, own days and reasons.

No Home Assistant imports: the choice, the reader and the scheduler share these shapes.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, Self

from .serializable import Serializable

SEASONS = ("spring", "summer", "autumn", "winter")
TIMES = ("morning", "day", "evening", "night")
OCCASIONS = ("christmas", "new_year", "valentine", "easter", "halloween", "birthday", "wedding")

_WORDS = {"seasons": SEASONS, "times": TIMES, "occasions": OCCASIONS}


@dataclass(frozen=True, slots=True)
class Reading:
    """What a picture shows; an empty set means it fits always."""

    seasons: frozenset[str]
    times: frozenset[str]
    occasions: frozenset[str]

    def to_dict(self) -> dict[str, list[str]]:
        """Return sorted lists."""
        return {key: sorted(getattr(self, key)) for key in _WORDS}

    @classmethod
    def from_dict(cls, data: object) -> Self:
        """Build from a stored or answered dict, dropping unknown words.

        The data comes from a model or a file, so anything that is not lists of words under
        at least one known key raises ValueError instead of passing as "fits always".
        """
        if not isinstance(data, dict) or not _WORDS.keys() & data.keys():
            raise ValueError("not a reading")
        found: dict[str, frozenset[str]] = {}
        for key, known in _WORDS.items():
            words = data.get(key, [])
            if not isinstance(words, list) or not all(isinstance(w, str) for w in words):
                raise ValueError(f"reading: {key} is not a list of words")
            found[key] = frozenset(words) & frozenset(known)
        return cls(**found)


@dataclass(frozen=True, slots=True)
class OwnDay(Serializable):
    """A day of the household and the album that belongs to it."""

    id: str
    name: str
    month: int
    day: int
    year: int | None
    album_id: str


@dataclass(frozen=True, slots=True)
class Reason(Serializable):
    """Why a picture is shown.

    `value` is the own day's name or the word of an occasion, season or time; `years` counts
    an anniversary.
    """

    kind: Literal["own_day", "years_ago", "occasion", "season", "time", "any"]
    value: str = ""
    years: int | None = None
