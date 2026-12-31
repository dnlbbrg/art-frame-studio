"""What the rotation scheduler keeps in its store, and how it comes back after a restart."""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING, Any

from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .models_schedule import ORDERS, Rotation, normalized
from .scheduler_windows import DeliveryQueueLike
from .store_data import stored_dict


class StoreMixin:
    """Persistence methods of RotationScheduler; they read and write all of its run state."""

    _store: Store[dict[str, Any]]
    _queues: dict[str, DeliveryQueueLike]
    _rotations: dict[str, Rotation]
    _played: dict[str, list[str]]
    _shown: dict[str, str]
    _last_run: dict[str, datetime]
    _paused: dict[str, datetime | None]
    _slept: dict[str, datetime]
    _missed: dict[str, tuple[int, int]]
    _pending: dict[str, tuple[str, datetime | None]]
    _reasons: dict[str, list[dict[str, Any]]]
    _started: datetime

    if TYPE_CHECKING:

        async def _refresh_members(self) -> None: ...

        async def _start_conditions(self) -> None: ...

    async def load(self) -> None:
        """Restore rotations and run state; ``start`` begins the minute tick."""
        data = stored_dict(await self._store.async_load(), self._store.key)
        # An order of a newer version shuffles here.
        self._rotations = {
            r["id"]: normalized(
                Rotation.from_dict(r if r.get("order") in ORDERS else {**r, "order": "shuffle"})
            )
            for r in data.get("rotations", [])
        }
        self._played = {k: list(v) for k, v in data.get("played", {}).items()}
        # Older versions keyed the guard rotation:frame; fold those to the frame.
        self._shown = {k.rsplit(":", 1)[-1]: str(v) for k, v in data.get("shown", {}).items()}
        self._last_run = {k: datetime.fromisoformat(v) for k, v in data.get("last_run", {}).items()}
        # Older versions stored an open pause (no end) that nothing cleared: drop those.
        self._paused = {
            k: datetime.fromisoformat(v) for k, v in data.get("paused", {}).items() if v
        }
        # The sleeps in progress, so a restart neither announces them again nor forgets them.
        # Stores of 0.1.7 hold none.
        self._slept = {
            k: datetime.fromisoformat(v)
            for k, v in data.get("slept", {}).items()
            if k in self._queues
        }
        self._missed = {k: (int(v[0]), int(v[1])) for k, v in data.get("missed", {}).items()}
        # The changes that waited in a queue: a delivery the queue restores as queued is still
        # undone when its frame falls asleep or its rule ends. One whose rotation or frame is gone
        # has nothing to undo. Entries of an older version are missing.
        self._pending = {
            key: (str(entry[0]), datetime.fromisoformat(entry[1]) if entry[1] else None)
            for key, entry in data.get("pending", {}).items()
            if key.rsplit(":", 1)[0] in self._rotations and key.rsplit(":", 1)[-1] in self._queues
        }
        # Why the frames show what they show; stores of older versions hold none.
        self._reasons = {k: v for k, v in data.get("reasons", {}).items() if k in self._queues}
        self._started = dt_util.utcnow()
        await self._refresh_members()
        await self._start_conditions()

    async def _save(self) -> None:
        await self._store.async_save(
            {
                "rotations": [r.to_dict() for r in self._rotations.values()],
                "played": self._played,
                "shown": self._shown,
                "last_run": {k: v.isoformat() for k, v in self._last_run.items()},
                "paused": {k: v.isoformat() if v else None for k, v in self._paused.items()},
                "reasons": self._reasons,
                "slept": {k: v.isoformat() for k, v in self._slept.items()},
                "missed": self._missed,
                "pending": {
                    k: [i, previous.isoformat() if previous else None]
                    for k, (i, previous) in self._pending.items()
                },
            }
        )
