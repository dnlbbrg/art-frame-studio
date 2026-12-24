"""Niemand zu Hause as the fourth sleep reason: who is covered, who counts, what it kept and saved.

A covered frame sleeps while every counted person has been away for 15 minutes (the condition
engine decides that). Pictures an automation sent meanwhile are kept, the newest per frame, and
the changes that nobody home alone held back are counted apart from the total of all sleep.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import date, datetime, timedelta
from typing import TYPE_CHECKING, Any

from homeassistant.util import dt as dt_util

from .store_data import stored_dict

if TYPE_CHECKING:
    from homeassistant.helpers.storage import Store

KEEP_SKIPPED_DAYS = 90  # Skipped counts are kept this many days.

type Counts = dict[str, dict[str, int]]
type Spans = list[tuple[datetime, datetime | None]]


def add_count(counts: Counts, device_id: str, local_date: date, count: int) -> bool:
    """Add to a frame's day and drop days older than the keep time; False when nothing counts."""
    if count <= 0:
        return False
    days = counts.setdefault(device_id, {})
    key = local_date.isoformat()
    days[key] = days.get(key, 0) + count
    cutoff = (local_date - timedelta(days=KEEP_SKIPPED_DAYS)).isoformat()
    for old in [d for d in days if d < cutoff]:
        del days[old]
    return True


def sum_days(counts: Counts, device_id: str, days: int, today: date | None) -> int:
    """Return the count of the last `days` local days of a frame, today included."""
    today = today or dt_util.now().date()
    wanted = {(today - timedelta(days=i)).isoformat() for i in range(days)}
    return sum(n for d, n in counts.get(device_id, {}).items() if d in wanted)


class NobodyHomeMixin:
    """The nobody home part of SleepManager; it reads and writes the manager's store."""

    _store: Store[dict[str, Any]]

    if TYPE_CHECKING:

        async def _save(self) -> None: ...

        def changed(self) -> None:
            """Tell the listeners that who sleeps may have changed."""

        def _active(self, device_id: str, local: datetime, *, plans_only: bool = False) -> Any: ...

        def _data(self) -> dict[str, Any]: ...

    def _init_nobody_home(
        self,
        is_away: Callable[[list[str]], bool] | None,
        watch_presence: Callable[[list[list[str]]], None] | None,
    ) -> None:
        self._is_away = is_away or (lambda _persons: False)
        self._watch_presence = watch_presence or (lambda _sets: None)
        # Frames that pause, the persons that count (empty: every person), the newest picture
        # an automation sent to each paused frame, and the changes nobody home alone held back.
        self._covered: list[str] = []
        self._persons: list[str] = []
        self._kept: dict[str, dict[str, str]] = {}
        self._skipped_alone: Counts = {}
        # Per frame the stretches in which nobody home was the only reason, for the wake count.
        # In memory only: a restart during a pause loses that pause's share.
        self._alone: dict[str, Spans] = {}

    def _load_nobody_home(self, data: dict[str, Any]) -> None:
        stored = stored_dict(data.get("nobody_home"), "nobody_home")
        self._covered = [str(d) for d in stored.get("device_ids", [])]
        self._persons = [str(p) for p in stored.get("persons", [])]
        self._kept = {
            str(d): {key: str(k[key]) for key in ("image_id", "fit", "at") if key in k}
            for d, k in stored_dict(stored.get("kept"), "kept").items()
            if isinstance(k, dict) and "image_id" in k and "fit" in k
        }
        self._skipped_alone = {
            k: dict(v) for k, v in stored_dict(data.get("skipped_nobody_home"), "skipped").items()
        }
        self._watch_presence([self._persons])

    def _nobody_home_data(self) -> dict[str, Any]:
        return {
            "nobody_home": {
                "device_ids": self._covered,
                "persons": self._persons,
                "kept": self._kept,
            },
            "skipped_nobody_home": self._skipped_alone,
        }

    # ------------------------------------------------------------------ reads

    def nobody_home_holds(self, device_id: str) -> bool:
        """Return True while the frame pauses and nobody counted is home."""
        return device_id in self._covered and self._is_away(self._persons)

    def nobody_home(self) -> tuple[list[str], list[str], bool]:
        """Return the covered frames, the counted persons and whether all of them are away."""
        return list(self._covered), list(self._persons), self._is_away(self._persons)

    def keeps_picture(self, device_id: str) -> bool:
        """Return True while a picture waits for someone to come home."""
        return device_id in self._kept

    def kept_at(self, device_id: str) -> datetime | None:
        """Return when the waiting picture was kept, None without one or from an older version."""
        at = self._kept.get(device_id, {}).get("at")
        return datetime.fromisoformat(at) if at else None

    def alone(self, device_id: str, local: datetime) -> bool:
        """Return True while nobody home is the only reason the frame sleeps."""
        return {kind for kind, _ in self._active(device_id, local)} == {"nobody_home"}

    def skipped_nobody_home(self, device_id: str, days: int = 30, today: date | None = None) -> int:
        """Return the changes only nobody home held back on a frame in the last `days` days."""
        return sum_days(self._skipped_alone, device_id, days, today)

    # ----------------------------------------------------------------- change

    async def set_nobody_home(
        self, device_ids: list[str] | None = None, persons: list[str] | None = None
    ) -> None:
        """Replace the covered frames and the counted persons; None keeps a list as it is."""
        if device_ids is not None:
            self._covered = sorted(set(device_ids))
        if persons is not None:
            self._persons = sorted(set(persons))
        self._watch_presence([self._persons])
        await self._save()
        self.changed()

    # ----------------------------------------------------------------- pictures

    async def keep_picture(self, device_id: str, image_id: str, fit: str) -> None:
        """Keep the newest picture an automation sent to a paused frame; an older one is dropped."""
        at = dt_util.utcnow().isoformat()
        self._kept[device_id] = {"image_id": image_id, "fit": fit, "at": at}
        await self._save()

    def repoint_image(self, old: str, new: str) -> None:
        """Keep ``new`` where a paused frame kept ``old`` (a merged duplicate); saved later."""
        changed = False
        for kept in self._kept.values():
            if kept["image_id"] == old:
                kept["image_id"] = new
                changed = True
        if changed:
            self._store.async_delay_save(self._data, 30)

    async def take_kept(
        self, device_id: str, chosen: datetime | None = None
    ) -> tuple[str, str] | None:
        """Return and forget the kept picture of a frame as (image id, fit).

        None also when a picture was sent to the frame for good (`chosen`) after it was kept:
        the later one wins. A picture an older version stored has no time and is returned.
        """
        if (kept := self._kept.pop(device_id, None)) is None:
            return None
        await self._save()
        if chosen and "at" in kept and chosen >= datetime.fromisoformat(kept["at"]):
            return None
        return kept["image_id"], kept["fit"]

    # ----------------------------------------------------------------- counters

    def track_alone(self, device_id: str, now: datetime) -> None:
        """Open or close the stretch in which nobody home alone holds the frame."""
        spans = self._alone.get(device_id)
        if spans is None and device_id not in self._covered:
            return
        spans = self._alone.setdefault(device_id, [])
        opened = bool(spans) and spans[-1][1] is None
        if self.alone(device_id, now) and not opened:
            spans.append((now, None))
        elif opened and not self.alone(device_id, now):
            spans[-1] = (spans[-1][0], now)

    def held_alone(self, device_id: str, instant: datetime) -> bool:
        """Return True when nobody home alone held the frame at an instant of this sleep."""
        return any(
            start <= instant and (end is None or instant < end)
            for start, end in self._alone.get(device_id, ())
        )

    def forget_alone(self, device_id: str) -> None:
        """Drop the stretches of a sleep that ended."""
        self._alone.pop(device_id, None)

    def record_skipped_nobody_home(self, device_id: str, local_date: date, count: int) -> None:
        """Add changes nobody home alone held back to a frame's day; saved with a delay."""
        if add_count(self._skipped_alone, device_id, local_date, count):
            self._store.async_delay_save(self._data, 30)
