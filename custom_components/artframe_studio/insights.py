"""What a fitting slideshow keeps: the AI entity, own days and one reading per picture.

Readings are keyed by the picture's sha256, so unchanged bytes are never sent twice and a lost
store only costs new readings.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from datetime import date, datetime, timedelta
import logging
from typing import TYPE_CHECKING, Any, Literal

from homeassistant.core import HomeAssistant, callback
from homeassistant.util import dt as dt_util

from .insights_model import OwnDay, Reading
from .storage import VersionedStore
from .store_data import stored_dict

if TYPE_CHECKING:
    from .models import LibraryImage

_LOGGER = logging.getLogger(__name__)

# A picture whose answers never match the structure is left alone after this many.
MAX_TRIES = 2
# A request that fails cannot be told from an outage, so it only makes the picture wait, longer
# each time. It is left alone after the failure that follows the last wait, over a week in.
RETRY_AFTER = (timedelta(hours=1), timedelta(days=1), timedelta(days=2), timedelta(days=5))
# GENERATE_DATA and SUPPORT_ATTACHMENTS of AITaskEntityFeature: importing ai_task is optional.
AI_FEATURES = 1 | 2

State = Literal["off", "reading", "done", "paused", "limit"]


@callback
def candidates(hass: HomeAssistant) -> list[dict[str, str]]:
    """Return the AI Task entities that can look at a picture, by name."""
    found = [
        {"entity_id": state.entity_id, "name": state.name}
        for state in hass.states.async_all("ai_task")
        if int(state.attributes.get("supported_features") or 0) & AI_FEATURES == AI_FEATURES
    ]
    return sorted(found, key=lambda c: (c["name"].casefold(), c["entity_id"]))


class Insights:
    """The stored facts, and what the reader is doing right now."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Create the store; call ``load`` before use."""
        self._store: VersionedStore = VersionedStore(hass, "insights", atomic_writes=True)
        self.entity_id: str | None = None
        self.days: list[OwnDay] = []
        self._readings: dict[str, Reading] = {}
        # sha256 -> answers that did not match the structure.
        self._tries: dict[str, int] = {}
        # sha256 -> failed requests, and the time before which it is not sent again.
        self._errors: dict[str, tuple[int, datetime]] = {}
        self._forgiven: set[str] = set()  # not kept over a restart
        # The entity the tries and errors belong to, kept while the reading is off.
        self._tried_with: str | None = None
        # Pictures sent on one local day, saved before each send so a restart counts them.
        self._sent_day = ""
        self._sent = 0
        # Set by the reader while it waits: "paused" or "limit", and until when.
        self.waiting: Literal["paused", "limit"] | None = None
        self.resumes_at: datetime | None = None
        self._listeners: list[Callable[[], None]] = []

    async def load(self) -> None:
        """Read the store; a broken entry is dropped, never a failed setup."""
        data = stored_dict(await self._store.async_load(), self._store.key)
        entity_id = data.get("entity_id")
        self.entity_id = entity_id if isinstance(entity_id, str) else None
        days = data.get("days")
        self.days = []
        for item in days if isinstance(days, list) else []:
            try:
                self.days.append(OwnDay.from_dict(item))
            except TypeError, ValueError, KeyError, AttributeError:
                _LOGGER.warning("Ignoring a stored own day that cannot be read")
        readings = data.get("readings")
        for sha, item in (readings if isinstance(readings, dict) else {}).items():
            try:
                self._readings[sha] = Reading.from_dict(item)
            except ValueError:
                _LOGGER.debug("Ignoring a stored reading that cannot be read")
        tries = data.get("tries")
        self._tries = {
            k: v for k, v in (tries if isinstance(tries, dict) else {}).items() if type(v) is int
        }
        errors = data.get("errors")
        for sha, item in (errors if isinstance(errors, dict) else {}).items():
            try:
                count, after = item["count"], dt_util.parse_datetime(item["after"])
            except TypeError, ValueError, KeyError:
                continue
            if type(count) is int and after is not None and after.tzinfo is not None:
                self._errors[sha] = (count, after)
        tried_with = data.get("tried_with")
        self._tried_with = tried_with if isinstance(tried_with, str) else self.entity_id
        sent = data.get("sent")
        if isinstance(sent, dict) and type(sent.get("count")) is int:
            self._sent_day, self._sent = str(sent.get("day")), sent["count"]

    async def _save(self) -> None:
        await self._store.async_save(
            {
                "entity_id": self.entity_id,
                "days": [d.to_dict() for d in self.days],
                "readings": {sha: r.to_dict() for sha, r in self._readings.items()},
                "tries": dict(self._tries),
                "errors": {
                    sha: {"count": count, "after": after.isoformat()}
                    for sha, (count, after) in self._errors.items()
                },
                "tried_with": self._tried_with,
                "sent": {"day": self._sent_day, "count": self._sent},
            }
        )

    @property
    def readings(self) -> Mapping[str, Reading]:
        """Return the readings by sha256."""
        return self._readings

    def reading(self, sha: str) -> Reading | None:
        """Return what is known about these bytes."""
        return self._readings.get(sha)

    def left_alone(self, sha: str) -> bool:
        """Return True when these bytes are not sent again."""
        return sha not in self._readings and (
            self._tries.get(sha, 0) >= MAX_TRIES or self._errors_of(sha) > len(RETRY_AFTER)
        )

    def attempts(self, sha: str) -> int:
        """Return how often these bytes were sent to no avail."""
        return self._tries.get(sha, 0) + self._errors_of(sha)

    def retry_at(self, sha: str) -> datetime | None:
        """Return the time before which these bytes are not sent again."""
        error = self._errors.get(sha)
        return error[1] if error else None

    def _errors_of(self, sha: str) -> int:
        error = self._errors.get(sha)
        return error[0] if error else 0

    async def add_reading(self, sha: str, reading: Reading) -> None:
        """Keep a reading."""
        self._readings[sha] = reading
        self._tries.pop(sha, None)
        self._errors.pop(sha, None)
        self._forgiven.discard(sha)
        await self._save()

    async def add_bad_answer(self, sha: str) -> None:
        """Count an answer that did not match the structure."""
        self._tries[sha] = self._tries.get(sha, 0) + 1
        await self._save()

    async def add_error(self, sha: str) -> None:
        """Count a request that failed and set when the next one may go."""
        count = self._errors_of(sha) + 1
        wait = RETRY_AFTER[min(count, len(RETRY_AFTER)) - 1]
        self._errors[sha] = (count, dt_util.utcnow() + wait)
        await self._save()

    async def forgive_errors(self) -> None:
        """Forget the failed requests: they were the outage's fault, not the pictures'.

        Once per picture: one that fails again keeps its waits, or a few no provider reads would
        cause the next pause after every answer.
        """
        if forgiven := self._errors.keys() - self._forgiven:
            self._forgiven |= forgiven
            for sha in forgiven:
                del self._errors[sha]
            await self._save()

    def sent_on(self, day: date) -> int:
        """Return how many pictures were sent on this local day."""
        return self._sent if self._sent_day == day.isoformat() else 0

    async def add_sent(self, day: date) -> None:
        """Count one picture before it leaves."""
        self._sent = self.sent_on(day) + 1
        self._sent_day = day.isoformat()
        await self._save()

    async def configure(self, entity_id: str | None) -> None:
        """Set or take away the AI entity."""
        if entity_id == self.entity_id:
            return
        if entity_id is not None and entity_id != self._tried_with:
            # Another model may answer what the last one could not.
            self._tries.clear()
            self._tried_with = entity_id
        if entity_id is not None:
            # Switched on by a person, perhaps after mending the provider: no wait is left.
            self._errors.clear()
            self._forgiven.clear()
        self.entity_id = entity_id
        self.waiting = self.resumes_at = None
        # Before the save: a request on its way must stop at once when the reading is taken away.
        self.notify()
        await self._save()

    async def set_days(self, days: list[OwnDay]) -> None:
        """Replace the own days."""
        self.days = list(days)
        await self._save()
        self.notify()

    def status(self, images: Sequence[LibraryImage]) -> dict[str, Any]:
        """Return the progress over the pictures a fitting slideshow can show."""
        read = sum(i.sha256 in self._readings for i in images)
        failed = sum(self.left_alone(i.sha256) for i in images)
        state: State = "done" if read + failed == len(images) else "reading"
        if self.entity_id is None:
            state = "off"
        elif self.waiting and state == "reading":
            state = self.waiting
        return {
            "entity_id": self.entity_id,
            "state": state,
            "resumes_at": (
                self.resumes_at.isoformat()
                if self.resumes_at and state in ("paused", "limit")
                else None
            ),
            "total": len(images),
            "read": read,
            "failed": failed,
        }

    def counts(self) -> dict[str, Any]:
        """Return the numbers for diagnostics: no names, ids or hashes."""
        return {
            "configured": self.entity_id is not None,
            "readings": len(self._readings),
            "left_alone": sum(self.left_alone(sha) for sha in {*self._tries, *self._errors}),
            "own_days": len(self.days),
            "sent_today": self.sent_on(dt_util.now().date()),
        }

    @callback
    def add_listener(self, listener: Callable[[], None]) -> Callable[[], None]:
        """Call ``listener`` after a change; returns the unsubscribe."""
        self._listeners.append(listener)
        return lambda: self._listeners.remove(listener)

    @callback
    def notify(self) -> None:
        """Tell the listeners."""
        for listener in list(self._listeners):
            listener()
