"""Battery readings and refresh counts per frame, kept across restarts.

The SwitchBot API sends the level only when we poll, and the recorder keeps just the
changes. This store keeps run-length rows ``[level, at, until]`` (``at`` is the first poll
that saw the level, ``until`` the last) and a tally of image refreshes per hour, so the
runtime estimate sees how long a level really held and how often the frame changed.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta
import itertools
import logging
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .battery_model import Sample
from .const import WAKE_WAIT_CAP_SECONDS
from .storage import VersionedStore

_LOGGER = logging.getLogger(__name__)

KEEP_DAYS = 120
SAVE_DELAY_SECONDS = 30
TRIM_EVERY = timedelta(days=1)
HOUR = timedelta(hours=1)
# The wake rhythm is read from the level changes of this window, none further apart than the cap.
WAKE_WINDOW = timedelta(hours=24)
WAKE_MAX_GAP = timedelta(seconds=WAKE_WAIT_CAP_SECONDS)
WAKE_MIN_GAPS = 3
# A rhythm counts as backed only when the gaps agree (all within this share around their median)
# and the last change is not older than this many gaps (else the frame stopped waking as it did).
WAKE_GAP_SPREAD = 0.5
WAKE_STALE_GAPS = 4
# A frame not heard over Bluetooth for this long gets its level from the cloud again.
HEARD_HOLD = timedelta(days=1)


@dataclass(slots=True)
class _CloudLevel:
    """What the cloud says about a frame whose level is heard over Bluetooth."""

    rows: list[Sample]
    heard_at: datetime

    def counts(self, at: datetime) -> bool:
        """Return True when Bluetooth is gone and the cloud has a level from after that."""
        since = self.rows[-1].at if self.rows else self.heard_at
        return since > self.heard_at and at - self.heard_at >= HEARD_HOLD


class BatteryReadings:
    """Run-length battery rows and hourly refresh counts per frame."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Create the store; call ``load`` once before use."""
        self._store: Store[dict[str, Any]] = VersionedStore(
            hass, "battery_readings", atomic_writes=True
        )
        self._rows: dict[str, list[Sample]] = {}
        self._tally: dict[str, dict[str, int]] = {}
        self._backfilled: set[str] = set()
        self._last_poll: dict[str, datetime] = {}
        # Frames whose rows hold the level heard over Bluetooth.
        self._cloud: dict[str, _CloudLevel] = {}
        self._trimmed: datetime | None = None

    async def load(self, device_ids: Iterable[str]) -> None:
        """Read the stored data of these frames; data of removed frames is dropped."""
        raw = await self._store.async_load()
        known = set(device_ids)
        self._rows, self._tally, self._backfilled, self._last_poll = {}, {}, set(), {}
        self._cloud = {}
        data = raw.get("devices") if isinstance(raw, dict) else None
        for device_id, item in (data if isinstance(data, dict) else {}).items():
            if device_id not in known or not isinstance(item, dict):
                continue
            rows = _parse_rows(item.get("rows"))
            self._rows[device_id] = rows
            self._tally[device_id] = _parse_tally(item.get("refreshes"))
            if rows and rows[-1].until is not None:
                self._last_poll[device_id] = rows[-1].until
            if (cloud := _parse_cloud(item.get("cloud"))) is not None:
                self._cloud[device_id] = cloud
        backfilled = raw.get("backfilled") if isinstance(raw, dict) else None
        if isinstance(backfilled, list):
            self._backfilled = {d for d in backfilled if d in known}
        self.trim(dt_util.utcnow())

    def record_poll(
        self, device_id: str, level: int | None, at: datetime, *, heard: int | None = None
    ) -> int | None:
        """Note a successful poll: the level held until now, or a new row starts.

        ``level`` is the cloud's, ``heard`` the one the frame sent out over Bluetooth. The cloud
        repeats the level of the last wake, so in between two heard levels it would read as a
        charge and a drain. Returns the level that counts.
        """
        rows = self._rows.setdefault(device_id, [])
        if heard is not None or device_id in self._cloud:
            level = self._one_source(device_id, level, at, heard)
            if level is None:
                self._last_poll[device_id] = at
                self._schedule_save()
                return rows[-1].level if rows else None
        if level is None:
            return None
        self._last_poll[device_id] = at
        _note_level(rows, level, at)
        if self._trimmed is None or at - self._trimmed >= TRIM_EVERY:
            self.trim(at)
        self._schedule_save()
        return level

    def _one_source(
        self, device_id: str, level: int | None, at: datetime, heard: int | None
    ) -> int | None:
        """Return the level to record for a frame heard over Bluetooth, None for none."""
        rows = self._rows[device_id]
        cloud = self._cloud.get(device_id)
        if cloud is None:
            # Up to now the rows are the cloud's.
            cloud = self._cloud[device_id] = _CloudLevel(list(rows), at)
        if level is not None:
            _note_level(cloud.rows, level, at)
            cloud.rows = [s for s in cloud.rows[:-1] if at - s.at <= WAKE_WINDOW] + cloud.rows[-1:]
        if heard is not None:
            cloud.heard_at = at
            return heard
        if level is None or (rows and rows[-1].level == level):
            return level
        if not cloud.counts(at):
            return None
        del self._cloud[device_id]
        return level

    def record_refresh(self, device_id: str, at: datetime) -> None:
        """Count one image refresh in its hour."""
        hour = at.astimezone(dt_util.UTC).replace(minute=0, second=0, microsecond=0).isoformat()
        tally = self._tally.setdefault(device_id, {})
        tally[hour] = tally.get(hour, 0) + 1
        self._schedule_save()

    def readings(self, device_id: str) -> list[Sample]:
        """Return the rows of a frame, oldest first."""
        return list(self._rows.get(device_id, []))

    def refreshes(self, device_id: str) -> list[datetime]:
        """Return refresh times, each hour's count spread evenly over that hour."""
        times: list[datetime] = []
        for hour, count in sorted(self._tally.get(device_id, {}).items()):
            start = datetime.fromisoformat(hour)
            times += [start + HOUR * ((i + 0.5) / count) for i in range(count)]
        return times

    def wake_rhythm(self, device_id: str, now: datetime) -> tuple[datetime, int] | None:
        """Return (latest level change, seconds between changes) for a frame that sleeps.

        A Gen 1 frame reports a new battery reading only when it wakes, so the starts of the
        last day's level rows are its wakes. The rhythm is the median gap of at least three
        gaps under WAKE_MAX_GAP that agree within WAKE_GAP_SPREAD of that median and end no
        longer than WAKE_STALE_GAPS gaps ago, else None.

        shortcut: the status the cloud sends has no last-seen or refresh-interval field (fixtures
        in tests/fixtures/openapi_status_*), and the device record's update_time is months old
        on Gen 1, so battery level changes are the only trace of a wake; upgrade when the vendor
        reports one. Gaps that do not agree are noise, then no time is promised.
        """
        # A level heard over Bluetooth changes at any time: then only the cloud's shows the wakes.
        cloud = self._cloud.get(device_id)
        rows = cloud.rows if cloud else self._rows.get(device_id, [])
        starts = [s.at for s in rows if now - s.at <= WAKE_WINDOW]
        gaps = sorted(
            int((b - a).total_seconds())
            for a, b in itertools.pairwise(starts)
            if b - a <= WAKE_MAX_GAP
        )
        if len(gaps) < WAKE_MIN_GAPS:
            return None
        median = gaps[len(gaps) // 2]
        if gaps[0] < median * (1 - WAKE_GAP_SPREAD) or gaps[-1] > median * (1 + WAKE_GAP_SPREAD):
            return None
        if (now - starts[-1]).total_seconds() > WAKE_STALE_GAPS * median:
            return None
        return starts[-1], median

    def last_poll(self, device_id: str) -> datetime | None:
        """Return the time of the last successful poll, None before the first."""
        return self._last_poll.get(device_id)

    def backfilled(self, device_id: str) -> bool:
        """Return True once the recorder backfill ran for this frame."""
        return device_id in self._backfilled

    def add_history(self, device_id: str, rows: list[Sample]) -> None:
        """Put older rows (from the recorder) before the stored ones and mark the frame done."""
        own = self._rows.get(device_id, [])
        first = own[0].at if own else None
        older = [s for s in rows if first is None or s.at < first]
        self._rows[device_id] = sorted(older, key=lambda s: s.at) + own
        self._backfilled.add(device_id)
        self._schedule_save()

    def trim(self, now: datetime) -> None:
        """Drop rows and counts older than KEEP_DAYS."""
        self._trimmed = now
        cutoff = now - timedelta(days=KEEP_DAYS)
        for device_id, rows in self._rows.items():
            self._rows[device_id] = [s for s in rows if (s.until or s.at) >= cutoff]
        for tally in self._tally.values():
            for hour in [h for h in tally if datetime.fromisoformat(h) < cutoff]:
                del tally[hour]

    async def async_flush(self) -> None:
        """Write the data now instead of after the save delay."""
        await self._store.async_save(self._serialize())

    def _schedule_save(self) -> None:
        self._store.async_delay_save(self._serialize, SAVE_DELAY_SECONDS)

    def _serialize(self) -> dict[str, Any]:
        devices = set(self._rows) | set(self._tally)
        return {
            "devices": {
                d: {
                    "rows": _dump_rows(self._rows.get(d, [])),
                    "refreshes": dict(self._tally.get(d, {})),
                }
                | (
                    {"cloud": {"rows": _dump_rows(c.rows), "heard_at": c.heard_at.isoformat()}}
                    if (c := self._cloud.get(d))
                    else {}
                )
                for d in devices
            },
            "backfilled": sorted(self._backfilled),
        }


def _note_level(rows: list[Sample], level: int, at: datetime) -> None:
    """Extend the last row while the level holds, else start one."""
    if rows and rows[-1].level == level and rows[-1].until is not None:
        rows[-1] = Sample(rows[-1].at, level, at)
    else:
        rows.append(Sample(at, level, at))


def _dump_rows(rows: list[Sample]) -> list[list[Any]]:
    return [[s.level, s.at.isoformat(), s.until.isoformat() if s.until else None] for s in rows]


def _parse_cloud(raw: Any) -> _CloudLevel | None:
    if not isinstance(raw, dict):
        return None
    try:
        return _CloudLevel(_parse_rows(raw.get("rows")), datetime.fromisoformat(raw["heard_at"]))
    except KeyError, TypeError, ValueError:
        _LOGGER.debug("Ignoring an unreadable cloud level")
        return None


def _parse_rows(raw: Any) -> list[Sample]:
    rows: list[Sample] = []
    for item in raw if isinstance(raw, list) else []:
        try:
            level, at, until = item
            rows.append(
                Sample(
                    datetime.fromisoformat(at),
                    int(level),
                    datetime.fromisoformat(until) if until else None,
                )
            )
        except TypeError, ValueError:
            _LOGGER.debug("Ignoring an unreadable battery row")
    return sorted(rows, key=lambda s: s.at)


def _parse_tally(raw: Any) -> dict[str, int]:
    tally: dict[str, int] = {}
    for hour, count in (raw if isinstance(raw, dict) else {}).items():
        try:
            datetime.fromisoformat(hour)
            tally[hour] = int(count)
        except TypeError, ValueError:
            _LOGGER.debug("Ignoring an unreadable refresh count")
    return tally
