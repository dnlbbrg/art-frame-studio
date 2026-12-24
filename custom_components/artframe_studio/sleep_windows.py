"""Sleep window rules: validation and the weekly-window coverage test."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from homeassistant.exceptions import ServiceValidationError

from .const import DOMAIN
from .models_schedule import SleepPlan
from .scheduler_windows import _minutes


def _invalid() -> ServiceValidationError:
    return ServiceValidationError(translation_domain=DOMAIN, translation_key="invalid_sleep_plan")


def validate_plan(plan: SleepPlan) -> None:
    """Raise ServiceValidationError for a plan that cannot be stored."""
    for window in plan.windows:
        validate_window(window)
    # The whole home has no target id, a place or a frame needs one.
    home = plan.target_type == "home"
    if plan.target_id is not None if home else not plan.target_id:
        raise _invalid()


def validate_window(window: dict[str, Any]) -> None:
    """Raise ServiceValidationError for a malformed sleep window."""
    if not all(k in window for k in ("days", "start", "end")):
        raise _invalid()
    _minutes(window["start"])
    _minutes(window["end"])
    days = window["days"]
    if not days or any(d not in range(7) for d in days):
        raise _invalid()


def windows_cover_week(windows: list[dict[str, Any]]) -> bool:
    """Return True when the windows together leave no minute of the week."""
    week = 7 * 24 * 60
    spans: list[tuple[int, int]] = []
    for window in windows:
        start, end = _minutes(window["start"]), _minutes(window["end"])
        length = (end - start) % (24 * 60) or 24 * 60
        for day in window["days"]:
            first = day * 24 * 60 + start
            spans.append((first, min(first + length, week)))
            if first + length > week:  # Sunday night runs into Monday morning
                spans.append((0, first + length - week))
    reached = 0
    for first, last in sorted(spans):
        if first > reached:
            return False
        reached = max(reached, last)
    return reached >= week


def sleep_window_covers(window: dict[str, Any], local: datetime) -> bool:
    """Return True when the weekly window covers the local time.

    A window with start after end crosses midnight and belongs to the day it starts on. In
    sleep only, equal times mean 24 hours from the start (a rotation rule with equal times
    never occurs).
    In the repeated hour of the autumn switch the second pass reads as its last minute, so
    nothing flips back and no second wake change happens.
    """
    start, end = _minutes(window["start"]), _minutes(window["end"])
    minute = local.hour * 60 + (59 if local.fold else local.minute)
    days = window["days"]
    if start < end:
        return local.weekday() in days and start <= minute < end
    if minute >= start and local.weekday() in days:
        return True
    return minute < end and (local.weekday() - 1) % 7 in days
