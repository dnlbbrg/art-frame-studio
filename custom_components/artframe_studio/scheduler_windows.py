"""Scheduler building blocks: the queue and library protocols, time spans and window rules."""

from __future__ import annotations

from contextlib import AbstractContextManager
from datetime import date, datetime, timedelta
from typing import Protocol

from homeassistant.core import valid_entity_id
from homeassistant.exceptions import ServiceValidationError
from homeassistant.util import dt as dt_util

from .const import DOMAIN, ROTATION_MAX_MINUTES, ROTATION_MIN_MINUTES, RULES_MAX
from .local_zone import local_zone
from .models import Album, Delivery, DeliveryPhase, LibraryImage, Orientation
from .models_rules import TimeRule
from .models_schedule import Condition, Rotation
from .time_rules import _EVERY_MAX, problems
from .time_rules_zone import album_rule, is_active

TICK_INTERVAL = timedelta(minutes=1)
SOURCE = "schedule"
# A delivery in one of these phases never put its picture on the frame.
NOT_ON_FRAME = (DeliveryPhase.FAILED, DeliveryPhase.CANCELLED, DeliveryPhase.EXPIRED)
# next_runs() scans minute by minute this far ahead for the next allowed slot.
LOOKAHEAD = timedelta(days=8)


class DeliveryQueueLike(Protocol):
    """The part of DeliveryQueue the scheduler uses."""

    async def submit(
        self,
        image_id: str,
        *,
        fit: str = "cover",
        priority: int,
        source: str,
        temporary_seconds: int | None = None,
    ) -> Delivery:
        """Queue an image for the frame."""
        ...

    async def cancel(self, delivery_id: str, *, error: str = "cancelled") -> bool:
        """Cancel a delivery that has not started uploading."""
        ...

    async def restore(self) -> Delivery | None:
        """Show the image from before a temporary show."""
        ...

    def current(self) -> Delivery | None:
        """Return the delivery in flight."""
        ...

    def history(self) -> list[Delivery]:
        """Return the last finished deliveries."""
        ...

    def temporary(self) -> tuple[datetime, str] | None:
        """Return when a running temporary show ends and the image it restores."""
        ...

    def show_until(self) -> datetime | None:
        """Return when the running temporary show ends, also one without a way back."""
        ...

    def show_starting(self) -> bool:
        """Return True while a temporary show is on its way and nothing says yet what comes back."""
        ...

    async def restore_to(self, image_id: str, fit: str) -> bool:
        """Let a running temporary show give way to this picture; False without a running show."""
        ...

    def holding_restore(self) -> AbstractContextManager[None]:
        """Keep a temporary show from restoring while a change past the queue is under way."""
        ...

    async def end_show(self) -> None:
        """End a running temporary show without bringing anything back."""
        ...


class AlbumSource(Protocol):
    """The part of Library the scheduler uses."""

    async def albums(self) -> list[Album]:
        """Return all albums."""
        ...

    async def get(self, image_id: str) -> LibraryImage:
        """Return one image."""
        ...

    async def live_images(self) -> list[LibraryImage]:
        """Return every picture not in the trash, oldest first."""
        ...


def _minutes(value: str) -> int:
    """Parse HH:MM to minutes since midnight."""
    try:
        hours, minutes = value.split(":")
        total = int(hours) * 60 + int(minutes)
    except ValueError:
        raise _refuse("invalid_sleep_plan") from None
    if not 0 <= total < 24 * 60 or not 0 <= int(minutes) < 60:
        raise _refuse("invalid_sleep_plan")
    return total


def _next_minute(at: datetime) -> datetime:
    """Return the local time one real minute later.

    Aware arithmetic in one zone steps by wall clock and lands on times the spring DST switch
    skips (02:00 to 02:59), which no tick ever sees. Step in UTC and convert back instead.
    """
    return dt_util.as_local(dt_util.as_utc(at) + timedelta(minutes=1))


def fits_orientation(width: int, height: int, orientation: Orientation) -> bool:
    """Return True when a picture hangs the frame's way; square and unknown sizes fit both."""
    if width <= 0 or height <= 0 or width == height:
        return True
    return (width > height) == (orientation == "landscape")


def preferred_pool(images: list[tuple[str, int, int]], orientation: Orientation) -> list[str]:
    """Return the ids a shuffle on a frame of this orientation draws from.

    The pictures that hang the frame's way, once there are at least two of them (one alone
    would repeat on every change); otherwise all. Mirrored by preferredPool in the panel's
    suggestion-logic.ts, both read tests/fixtures/orientation_pick_vectors.json.
    """
    fitting = [i for i, w, h in images if fits_orientation(w, h, orientation)]
    return fitting if len(fitting) >= 2 else [i for i, _, _ in images]


def window_source(rotation: Rotation, now: datetime) -> tuple[str, list[str]] | None:
    """Return what the rotation draws from at `now`: (source, album ids), None while it is off.

    Without rules the full source. With rules, the first active rule that has an album narrows
    an albums or library rotation to that album; else the full source while any rule is active
    or the rotation keeps running outside its rules; else None (1.6).
    """
    own = rotation.album_ids or ([rotation.album_id] if rotation.album_id else [])
    if not rotation.rules:
        return rotation.source, own
    zone = local_zone()
    narrowing = album_rule(rotation.rules, now, zone)
    if narrowing is not None and rotation.source != "frame":
        return "albums", [narrowing.album_id]
    if (
        narrowing is not None
        or rotation.outside == "source"
        or any(is_active(rule, now, zone) for rule in rotation.rules)
    ):
        return rotation.source, own
    return None


def window_album(rotation: Rotation, now: datetime) -> str | None:
    """Return the album of the rule active at `now`, the rotation album without rules."""
    active = window_source(rotation, now)
    if active is None:
        return None
    return active[1][0] if active[1] else rotation.album_id


def _refuse(key: str, **placeholders: str) -> ServiceValidationError:
    return ServiceValidationError(
        translation_domain=DOMAIN,
        translation_key=key,
        translation_placeholders=placeholders or None,
    )


def _rule_field(rule: TimeRule) -> str:
    """Name the field that makes a rule `rule_invalid`, for the message."""
    if set(rule.skip) & set(rule.add):
        return "add"
    if not 1 <= rule.every <= _EVERY_MAX.get(rule.repeat, 0):
        return "every"
    if (rule.repeat != "weekly" and rule.weekdays) or not all(0 <= d <= 6 for d in rule.weekdays):
        return "weekdays"
    return "month_day"


def _validate_rules(rotation: Rotation, today: date | None) -> None:
    ids = [rule.id for rule in rotation.rules]
    if len(set(ids)) != len(ids):
        raise _refuse("rule_invalid", rule=next(i for i in ids if ids.count(i) > 1), error="id")
    for rule in rotation.rules:
        if found := problems(rule, today):
            error = _rule_field(rule) if found[0] == "rule_invalid" else ""
            raise _refuse(found[0], rule=rule.id, error=error)
    if len(rotation.rules) > RULES_MAX:
        raise _refuse("rule_too_many")
    if rotation.source == "frame" and any(rule.album_id for rule in rotation.rules):
        raise _refuse("rule_album_source")
    if rotation.outside not in ("hold", "source"):
        raise _refuse("invalid_rotation", error="outside")
    if rotation.outside == "source" and not any(rule.album_id for rule in rotation.rules):
        raise _refuse("rule_outside_needs_album")


def _validate_condition(condition: Condition) -> None:
    kind = str(condition.kind)
    if condition.kind == "entity":
        entity = condition.entity_id
        if condition.state not in ("on", "off"):
            raise _refuse("invalid_condition", kind=kind, error="state")
        if not isinstance(entity, str) or not valid_entity_id(entity):
            raise _refuse("invalid_condition", kind=kind, error="entity_id")
        if entity.startswith("person."):
            raise _refuse("condition_entity_domain", entity=entity)
    elif condition.kind == "presence":
        if condition.state not in ("home", "away"):
            raise _refuse("invalid_condition", kind=kind, error="state")
        if not all(p.startswith("person.") and valid_entity_id(p) for p in condition.persons):
            raise _refuse("invalid_condition", kind=kind, error="persons")
    else:
        raise _refuse("invalid_condition", kind=kind, error="kind")


def validate(rotation: Rotation, today: date | None = None) -> None:
    """Raise ServiceValidationError for an interval, a rule or a condition that cannot run.

    `today` adds the one year limit of the rule dates (`rule_far`); loading stored rotations
    never passes it, so an old rule is not refused for the date alone.
    """
    if rotation.interval_minutes < ROTATION_MIN_MINUTES:
        raise _refuse("interval_too_short")
    if rotation.interval_minutes > ROTATION_MAX_MINUTES:
        raise _refuse("interval_too_long")
    _validate_rules(rotation, today)
    for condition in rotation.conditions:
        _validate_condition(condition)
    if len({c.kind for c in rotation.conditions}) != len(rotation.conditions):
        raise _refuse("condition_duplicate")
