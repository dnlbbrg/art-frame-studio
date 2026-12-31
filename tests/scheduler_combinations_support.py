"""Fakes and oracles for the scheduler combination matrix (tests/test_scheduler_combinations.py).

The fakes are copied from tests/test_scheduler.py and extended (trash, manual history). The
oracles are written independently, never from
scheduler.py: they recompute the expected answer the slow, obvious way.
"""

from __future__ import annotations

import ast
from datetime import datetime, timedelta
import functools
from itertools import pairwise
import math
import random
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from custom_components.artframe_studio.api.limiter import RequestLimiter
from custom_components.artframe_studio.models import Album, Delivery, DeliveryPhase
from custom_components.artframe_studio.models_places import Placement
from custom_components.artframe_studio.models_schedule import Rotation
from custom_components.artframe_studio.scheduler import RotationScheduler
from tests.rule_support import times
from tests.sleep_support import make_sleep

MINUTES_PER_DAY = 24 * 60
MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY
# "the minimum interval grows when the battery drops below 30 %"; base dwell 15 min.
BASE_DWELL_MINUTES = 15
LOW_BATTERY_BELOW = 30
# One rotation step costs 11 calls (status read, upload, eight confirmation polls,
# the delete of the image it replaces).
CALLS_PER_STEP = 11
# every frame is polled idle every 15 minutes, 96 status reads a day.
IDLE_POLLS_PER_FRAME = 96
# 500 calls of the share stay back for manual commands.
RESERVE = 500


# ----------------------------------------------------------------------------- fakes


class MatrixQueue:
    """Delivery queue stand-in: records submits, holds manual deliveries in its history."""

    def __init__(self, device_id: str) -> None:
        self.device_id = device_id
        self.submitted: list[dict[str, Any]] = []
        self._history: list[Delivery] = []

    async def submit(
        self,
        image_id: str,
        *,
        fit: str = "cover",
        priority: int,
        source: str,
        temporary_seconds: int | None = None,
    ) -> Delivery:
        now = dt_util.utcnow()
        self.submitted.append(
            {"image_id": image_id, "priority": priority, "source": source, "at": now}
        )
        return self._delivery(image_id, priority, source, now)

    def _delivery(self, image_id: str, priority: int, source: str, now: datetime) -> Delivery:
        return Delivery(
            f"d{len(self._history)}", self.device_id, image_id, "v", priority,
            DeliveryPhase.SHOWN, now, now, source,
        )  # fmt: skip

    def add_manual(self, image_id: str, priority: int, at: datetime) -> Delivery:
        """Record a delivery the user sent (source 'service'), as the queue history shows it."""
        delivery = self._delivery(image_id, priority, "service", at)
        self._history.append(delivery)
        return delivery

    async def cancel(self, delivery_id: str) -> bool:
        return False

    async def restore(self) -> Delivery | None:
        return None

    def current(self) -> Delivery | None:
        return None

    def show_until(self) -> None:
        return None

    def temporary(self) -> tuple[datetime, str] | None:
        return None

    def show_starting(self) -> bool:
        return False

    async def restore_to(self, image_id: str, fit: str) -> bool:
        return False

    def history(self) -> list[Delivery]:
        return list(self._history)


class _Image:
    def __init__(self, trashed: bool) -> None:
        self.trashed_at = dt_util.utcnow() if trashed else None


class MatrixLibrary:
    """Albums as ordered id lists plus a trash set."""

    def __init__(self, albums: dict[str, list[str]]) -> None:
        self.album_images = {k: list(v) for k, v in albums.items()}
        self.trashed: set[str] = set()

    async def albums(self) -> list[Album]:
        now = dt_util.utcnow()
        return [Album(k, k, None, list(v), now) for k, v in self.album_images.items()]

    async def get(self, image_id: str) -> Any:
        return _Image(image_id in self.trashed)

    def live(self, album_id: str) -> list[str]:
        """Album images in album order without trashed ones."""
        return [i for i in self.album_images.get(album_id, []) if i not in self.trashed]


class MatrixPlaces:
    """Places as id -> member device ids."""

    def __init__(self, members: dict[str, list[str]] | None = None) -> None:
        self.members = members or {}

    async def list(self) -> list[Any]:
        return [
            type("P", (), {"id": pid, "placements": [Placement(d, 0, 0, 0.1) for d in devs]})()
            for pid, devs in self.members.items()
        ]


def rotation(**kw: Any) -> Rotation:
    """Return a rotation with the defaults of tests/test_scheduler.py, overridden by kw."""
    base: dict[str, Any] = {
        "id": "r1",
        "target_type": "frame",
        "target_id": "F1",
        "album_id": "A",
        "interval_minutes": 15,
        **times(),
        "order": "shuffle",
        "enabled": True,
    }
    base.update(kw)
    base.setdefault("album_ids", [base["album_id"]] if base["album_id"] else [])
    return Rotation(**base)


_store_counter = [0]


def new_store_key() -> str:
    """Return a fresh storage key so every scheduler under test starts empty."""
    _store_counter[0] += 1
    return f"artframe_studio.matrix_rotations_{_store_counter[0]}"


def make_scheduler(
    hass: HomeAssistant,
    store_key: str,
    queues: dict[str, MatrixQueue],
    library: MatrixLibrary,
    places: MatrixPlaces,
    *,
    share: int = 5000,
    battery: dict[str, int | None] | None = None,
    seed: int = 1,
) -> RotationScheduler:
    """Build a real RotationScheduler on fakes; the caller loads and unloads it."""
    levels = battery if battery is not None else {}
    store: Store[dict[str, Any]] = Store(hass, 1, store_key)
    return RotationScheduler(
        hass,
        store,
        queues,  # type: ignore[arg-type]
        library,
        RequestLimiter(hass, share),
        places,  # type: ignore[arg-type]
        sleep=make_sleep(hass, store, places, queues),
        daily_share=share,
        battery=levels.get,
        rng=random.Random(seed),
    )


# ---------------------------------------------------------------------------- oracles


def hm(value: str) -> int:
    """Minutes since midnight of a well-formed HH:MM (oracle side, no validation)."""
    hours, minutes = value.split(":")
    return int(hours) * 60 + int(minutes)


def oracle_quiet(quiet: tuple[str, str] | None, local: datetime) -> bool:
    """Sleep window on every day: equal times all day; start < end: start <= t < end; else wrap."""
    if quiet is None:
        return False
    start, end = hm(quiet[0]), hm(quiet[1])
    t = local.hour * 60 + local.minute
    if start == end:
        return True
    if start < end:
        return start <= t < end
    return t >= start or t < end


def window_minutes(window: dict[str, Any]) -> frozenset[int]:
    """Cached brute-force coverage of one window (see _window_minutes)."""
    return _window_minutes(repr(sorted(window.items())))


@functools.cache
def _window_minutes(key: str) -> frozenset[int]:
    return frozenset(_cover(dict(ast.literal_eval(key))))


def _cover(window: dict[str, Any]) -> set[int]:
    """Brute force: every minute of the week a window covers.

    A window opens on each of its days at start and runs to end; when end <= start it runs past
    midnight into the next day (so the after-midnight part belongs to the previous weekday).
    start == end covers nothing.
    """
    start, end = hm(window["start"]), hm(window["end"])
    if start == end:
        return set()
    length = end - start if end > start else end + MINUTES_PER_DAY - start
    covered: set[int] = set()
    for day in window["days"]:
        first = day * MINUTES_PER_DAY + start
        covered.update((first + k) % MINUTES_PER_WEEK for k in range(length))
    return covered


def minute_of_week(local: datetime) -> int:
    """Monday 00:00 is minute 0."""
    return local.weekday() * MINUTES_PER_DAY + local.hour * 60 + local.minute


def oracle_window_album(
    windows: list[dict[str, Any]], album_id: str, local: datetime
) -> str | None:
    """Q2: no windows -> rotation album; else the first covering window with an album wins.

    A covering window without an album leaves the rotation album, a minute no window covers
    is off.
    """
    if not windows:
        return album_id
    now = minute_of_week(local)
    covering = [w for w in windows if now in window_minutes(w)]
    if not covering:
        return None
    return next((str(w["album_id"]) for w in covering if w.get("album_id")), album_id)


def inside(windows: list[dict[str, Any]], local: datetime) -> bool:
    """True when some window covers the local minute."""
    return any(minute_of_week(local) in window_minutes(w) for w in windows)


def oracle_dwell(interval: int, battery: int | None) -> timedelta:
    """Matrix A: max(interval, 15 x 2 when battery < 30) minutes."""
    low = battery is not None and battery < LOW_BATTERY_BELOW
    return timedelta(minutes=max(interval, BASE_DWELL_MINUTES * (2 if low else 1)))


def oracle_projected(
    interval: int,
    frames: int,
    enabled: bool = True,
    windows: list[dict[str, Any]] | None = None,
) -> int:
    """Q4: ceil(1440 / interval) x 11 x frames for an enabled rotation, else 0.

    With windows the busiest weekday counts: its covered minutes (at most a day) over the
    interval rounded up, plus one change at each opening. DST days are ignored (the cap keeps
    the autumn day at the normal one), so the oracle only holds for windows clear of 02:00.
    """
    if not enabled:
        return 0
    if not windows:
        return math.ceil(MINUTES_PER_DAY / interval) * CALLS_PER_STEP * frames
    covered = frozenset().union(*(window_minutes(w) for w in windows))
    busiest = max(
        math.ceil(len({m for m in covered if m // MINUTES_PER_DAY == day}) / interval)
        + sum(1 for w in windows if day in w["days"] and w["start"] != w["end"])
        for day in range(7)
    )
    return busiest * CALLS_PER_STEP * frames


def oracle_base(frames: int) -> int:
    """Idle polls of every known frame a day, whether a rotation runs or not."""
    return frames * IDLE_POLLS_PER_FRAME


def oracle_fits(base_frames: int, rotations_total: int, share: int) -> bool:
    """A setup fits when idle polls plus rotations stay within the share minus the reserve."""
    return oracle_base(base_frames) + rotations_total <= share - RESERVE


def oracle_next_window_start(windows: list[dict[str, Any]], local: datetime) -> datetime | None:
    """First minute after `local` (8-day scan) at which some window opens.

    A window opens at a minute it covers and did not cover the minute before.
    """
    if not windows:
        return None
    covers = [window_minutes(w) for w in windows]
    start = minute_of_week(local)
    for k in range(1, 8 * MINUTES_PER_DAY + 1):
        now, before = (start + k) % MINUTES_PER_WEEK, (start + k - 1) % MINUTES_PER_WEEK
        if any(now in cover and before not in cover for cover in covers):
            return local.replace(second=0, microsecond=0) + timedelta(minutes=k)
    return None


def submission_gaps(queue: MatrixQueue) -> list[timedelta]:
    """The time between two consecutive submissions of the queue."""
    return [b - a for a, b in pairwise(s["at"] for s in queue.submitted)]


def oracle_sequential(
    order: list[str], live: list[str], history: list[str], on_frame: str | None
) -> str:
    """Return the picture after the last one in the full album order, even when that is trashed.

    Without history it is the first. The picture already on the frame is skipped, unless it is
    the only one.
    """
    if not history or history[-1] not in order:
        return live[0]
    start = order.index(history[-1])
    rotated = order[start + 1 :] + order[: start + 1]
    return next(i for i in rotated if i in live and (len(live) < 2 or i != on_frame))
