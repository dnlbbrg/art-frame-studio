"""Data model of the schedule: rotations and sleep (plans and holds)."""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from datetime import datetime
from typing import Any, Literal

from .models_rules import Outside, TimeRule
from .serializable import Serializable

type RotationSource = Literal["albums", "library", "frame"]
# "fitting" picks what fits the day (season, hour, occasions, own days).
ORDERS = ("shuffle", "sequential", "fitting")
type RotationMode = Literal["rotate", "static"]
type ConditionKind = Literal["presence", "entity"]
type ConditionState = Literal["on", "off", "home", "away"]


@dataclass(frozen=True, slots=True)
class Condition(Serializable):
    """One state condition of a rotation; the rotation runs only while all of them hold."""

    kind: ConditionKind
    entity_id: str | None = None  # entity kind
    persons: list[str] = field(default_factory=list)  # presence only; empty means every person
    state: ConditionState = "on"  # presence "home" | "away"; entity "on" | "off"


@dataclass(frozen=True, slots=True)
class Rotation(Serializable):
    """Automatic image rotation for a frame or a place (a frame's own setting when it replaces)."""

    id: str
    target_type: Literal["frame", "place"]
    target_id: str
    album_id: str
    interval_minutes: int
    order: Literal["shuffle", "sequential", "fitting"]
    enabled: bool
    # Optional own name; the panel falls back to the album name.
    name: str | None = None
    # Where the pictures come from. "albums" reads album_ids (album_id mirrors album_ids[0] for the
    # entities and older panels), "library" every live library picture, "frame" the frame's own
    # pictures through the vendor's next command (frame target and "sequential" only).
    source: RotationSource = "albums"
    album_ids: list[str] = field(default_factory=list)
    # "static" is stored but never run: the frame keeps its picture, the other fields wait.
    mode: RotationMode = "rotate"
    # A frame rotation with this flag is the frame's own setting: place rotations skip the frame.
    replaces_place: bool = False
    # When it runs: any of the rules is active ("Immer" without rules), and every condition holds.
    rules: list[TimeRule] = field(default_factory=list)
    # "hold": outside every rule nothing is sent; "source": the own source keeps running.
    outside: Outside = "hold"
    conditions: list[Condition] = field(default_factory=list)

    @property
    def runs(self) -> bool:
        """Return True when the scheduler acts on this rotation."""
        return self.enabled and self.mode == "rotate"


def normalized(rotation: Rotation) -> Rotation:
    """Return the rotation with album_ids, album_id, replaces_place and the lists made consistent.

    Rule weekdays and exception dates and the condition persons are sorted and deduplicated.
    Rule albums and exceptions are never touched: what would need changing is refused by validation.
    """
    album_ids = list(dict.fromkeys(rotation.album_ids))
    album_id = rotation.album_id
    if rotation.source != "albums":
        album_ids, album_id = [], ""
    elif album_ids:
        album_id = album_ids[0]
    elif album_id:
        album_ids = [album_id]
    return replace(
        rotation,
        album_ids=album_ids,
        album_id=album_id,
        replaces_place=rotation.replaces_place and rotation.target_type == "frame",
        rules=[
            replace(
                rule,
                weekdays=sorted(set(rule.weekdays)),
                skip=sorted(set(rule.skip)),
                add=sorted(set(rule.add)),
            )
            for rule in rotation.rules
        ],
        outside=rotation.outside if rotation.rules else "hold",
        conditions=[replace(c, persons=sorted(set(c.persons))) for c in rotation.conditions],
    )


@dataclass(frozen=True, slots=True)
class SleepPlan(Serializable):
    """A named list of weekly windows in which the frames it reaches get no scheduled change."""

    id: str
    name: str | None
    # The rotation whose old quiet hours this plan came from, None for a plan made in the panel.
    origin_rotation_id: str | None
    target_type: Literal["home", "place", "frame"]
    target_id: str | None
    windows: list[dict[str, Any]]
    enabled: bool = True


@dataclass(frozen=True, slots=True)
class SleepHold(Serializable):
    """Sleep without a weekly rhythm: away until a return date, or open until woken."""

    id: str
    target_type: Literal["home", "place", "frame"]
    target_id: str | None
    # UTC instant, None for an open hold.
    until: datetime | None
    source: Literal["away", "switch", "service"]
    created_at: datetime
