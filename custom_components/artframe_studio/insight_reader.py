"""Ask the AI Task entity about each picture once, in the background and one at a time.

Everything here fails open: a missing, throwing, hanging or nonsense AI only leaves a picture
without a reading. Nothing waits for this task.
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
import contextlib
from datetime import date, datetime, timedelta
from json import JSONDecodeError
import logging
from typing import TYPE_CHECKING, Any

from homeassistant.core import CALLBACK_TYPE, HassJob, HomeAssistant, callback
from homeassistant.helpers import selector
from homeassistant.helpers.event import async_call_later
from homeassistant.helpers.importlib import async_import_module
from homeassistant.helpers.start import async_at_started
from homeassistant.util import dt as dt_util
import probatio

from .const import DOMAIN
from .insights import Insights, candidates
from .insights_model import OCCASIONS, SEASONS, TIMES, Reading

if TYPE_CHECKING:
    from .library import Library
    from .models import LibraryImage
    from .scheduler import RotationScheduler

_LOGGER = logging.getLogger(__name__)

GAP = 2.0
TIMEOUT = 60.0
DAILY_LIMIT = 300
FAILURES_TO_PAUSE = 3
PAUSE = timedelta(hours=1)

TASK_NAME = "Art Frame Studio picture reading"
INSTRUCTIONS = """\
Look at the attached picture from a private collection of photos and art. A picture frame uses
your answer to choose the days and hours on which it shows the picture. Name only what the picture
clearly shows. An empty list means the picture fits always, and it is the right answer whenever
you are unsure. Do not identify people.

seasons: the season the picture shows outdoors or through unmistakable things.
spring (blossom, fresh green), summer (beach, ripe fields, strong sun), autumn (colored leaves,
harvest), winter (snow, ice, bare frozen land). Indoor scenes, portraits and abstract art
usually have none.

times: the time of day the light shows. morning (sunrise, dawn, morning mist), day (bright
daylight), evening (sunset, golden or blue hour, warm lamps), night (dark sky, stars, city
lights).

occasions: a picture with a calendar occasion is shown only around that date, so name one only
when it cannot be anything else. christmas (Christmas tree or decoration, Santa Claus),
new_year (New Year's Eve fireworks or party), valentine (clearly a Valentine's Day motif),
easter (Easter eggs or bunny), halloween (carved pumpkins, Halloween costumes),
birthday (birthday cake with candles or party), wedding (bride and groom, wedding celebration).
"""


def structure() -> probatio.Schema:
    """Return the shape of the answer: three lists of known words."""
    return probatio.Schema(
        {
            probatio.Required(key): selector.selector(
                {"select": {"multiple": True, "options": list(words)}}
            )
            for key, words in (("seasons", SEASONS), ("times", TIMES), ("occasions", OCCASIONS))
        }
    )


async def async_wanted(scheduler: RotationScheduler) -> list[LibraryImage]:
    """Return the pictures of the enabled fitting slideshows, none when that fails."""
    try:
        found = await scheduler.fitting_images()
    except Exception:
        _LOGGER.exception("Could not list the pictures of the fitting slideshows")
        return []
    return [image for image in found if image.trashed_at is None]


class InsightReader:
    """The background task that fills the readings."""

    def __init__(
        self,
        hass: HomeAssistant,
        insights: Insights,
        library: Library,
        wanted: Callable[[], Awaitable[list[LibraryImage]]],
    ) -> None:
        """Remember the parts; ``start`` begins."""
        self._hass = hass
        self._insights = insights
        self._library = library
        self._wanted = wanted
        # The task only lives while there is work: a task that waits forever would hold
        # whoever waits for Home Assistant's background tasks.
        self._task: asyncio.Task[None] | None = None
        self._timer: CALLBACK_TYPE | None = None
        self._started = False
        self._again = False
        self._request: asyncio.Task[Any] | None = None
        self._unsubs: list[CALLBACK_TYPE] = []
        self._entity = insights.entity_id
        self._failures = 0
        # True from a row of failures to the next answer.
        self._outage = False
        # True while "paused" only means that every picture left is waiting for its retry.
        self._backing_off = False
        self._published: dict[str, Any] | None = None

    @callback
    def start(self) -> None:
        """Read once Home Assistant has started, so the AI integrations are there."""

        @callback
        def begin(_hass: HomeAssistant) -> None:
            self._started = True
            self.wake()

        self._unsubs = [
            self._insights.add_listener(self.wake),
            async_at_started(self._hass, begin),
        ]

    async def stop(self) -> None:
        """Stop without waiting for an AI that does not let go."""
        self._started = False
        self._cancel_timer()
        while self._unsubs:
            self._unsubs.pop()()
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
            self._task = None

    @callback
    def wake(self) -> None:
        """Look again: pictures, slideshows or the entity may have changed."""
        if self._insights.entity_id != self._entity:
            self._entity = self._insights.entity_id
            self._failures = 0
            self._insights.waiting = self._insights.resumes_at = None
            if self._request is not None:
                self._request.cancel()
        self._again = True
        if self._started and (self._task is None or self._task.done()):
            self._task = self._hass.async_create_background_task(
                self._run(), f"{DOMAIN} read pictures", eager_start=False
            )

    async def _run(self) -> None:
        """Step until there is nothing to do before a wake or a time."""
        self._cancel_timer()
        while True:
            self._again = False
            try:
                wait = await self._step()
            except Exception:
                # A bug or a full disk must not spin, and must not end the reading for good.
                _LOGGER.exception("Reading pictures failed")
                wait = PAUSE.total_seconds()
            if wait == 0 or self._again:
                continue
            if wait is not None:
                due = HassJob(self._due, cancel_on_shutdown=True)
                self._timer = async_call_later(self._hass, wait, due)
            return

    @callback
    def _due(self, _now: datetime) -> None:
        self._timer = None
        self.wake()

    @callback
    def _cancel_timer(self) -> None:
        if self._timer is not None:
            self._timer()
            self._timer = None

    async def _step(self) -> float | None:
        """Read one picture; return the seconds to wait (0 go on, None until woken)."""
        insights = self._insights
        images = await self._wanted()
        now = dt_util.utcnow()
        # A wait for retries never holds back a picture that joins meanwhile.
        if self._backing_off or (insights.resumes_at and now >= insights.resumes_at):
            self._backing_off = False
            insights.waiting = insights.resumes_at = None
        entity_id = insights.entity_id
        todo = [
            i
            for i in images
            if not insights.reading(i.sha256) and not insights.left_alone(i.sha256)
        ]
        due = [i for i in todo if (insights.retry_at(i.sha256) or now) <= now]
        today = dt_util.now().date()
        if entity_id and todo and not insights.waiting:
            if insights.sent_on(today) >= DAILY_LIMIT:
                insights.waiting = "limit"
                tomorrow = dt_util.start_of_local_day(today + timedelta(days=1))
                insights.resumes_at = dt_util.as_utc(tomorrow)
            elif not self._available(entity_id):
                self._pause("the AI Task entity is not available")
            elif not due:
                self._backing_off = True
                insights.waiting = "paused"
                insights.resumes_at = min(filter(None, (insights.retry_at(i.sha256) for i in todo)))
        self._publish(images)
        if not entity_id or not todo:
            return None
        if insights.resumes_at:
            return max((insights.resumes_at - now).total_seconds(), 1.0)
        # A picture that failed goes behind the others.
        image = min(
            due, key=lambda i: (insights.attempts(i.sha256), -i.created_at.timestamp(), i.id)
        )
        await self._read(entity_id, image, today)
        await asyncio.sleep(GAP)
        return 0

    def _publish(self, images: list[LibraryImage]) -> None:
        status = self._insights.status(images)
        if status != self._published:
            self._published = status
            self._insights.notify()

    def _available(self, entity_id: str) -> bool:
        return "ai_task" in self._hass.config.components and any(
            c["entity_id"] == entity_id for c in candidates(self._hass)
        )

    def _pause(self, why: str) -> None:
        _LOGGER.warning("Reading pictures pauses for an hour: %s", why)
        self._failures = 0
        self._insights.waiting = "paused"
        self._insights.resumes_at = dt_util.utcnow() + PAUSE

    async def _read(self, entity_id: str, image: LibraryImage, today: date) -> None:
        """Send one picture and keep what comes back."""
        sha = image.sha256
        await self._insights.add_sent(today)
        if self._insights.entity_id != entity_id:
            return  # taken away while the count was saved
        request = self._hass.async_create_background_task(
            self._ask(entity_id, image.id), f"{DOMAIN} read one picture", eager_start=False
        )
        # Retrieved here too: an abandoned request must not log its error later.
        request.add_done_callback(lambda t: t.cancelled() or t.exception())
        self._request = request
        try:
            # wait, not wait_for: a provider that ignores the cancel must not hold this task.
            done, _ = await asyncio.wait([request], timeout=TIMEOUT)
        finally:
            self._request = None
            if not request.done():
                request.cancel()
        if self._insights.entity_id != entity_id or (done and request.cancelled()):
            return
        if not done:
            await self._insights.add_error(sha)
            self._failed("no answer in time")
            return
        error = request.exception()
        # The providers raise on an answer that is no JSON instead of returning it.
        if error and not isinstance(error.__cause__, JSONDecodeError):
            await self._insights.add_error(sha)
            # The type only: a provider's message may quote the request.
            self._failed(type(error).__name__)
            return
        try:
            if error:
                raise ValueError
            reading = Reading.from_dict(request.result())
        except ValueError:
            await self._insights.add_bad_answer(sha)
            self._failed("the answer does not match")
        else:
            self._failures = 0
            await self._insights.add_reading(sha, reading)
            if self._outage:
                self._outage = False
                await self._insights.forgive_errors()

    def _failed(self, why: str) -> None:
        _LOGGER.debug("Could not read a picture: %s", why)
        self._failures += 1
        if self._failures >= FAILURES_TO_PAUSE:
            self._outage = True
            self._pause(f"{FAILURES_TO_PAUSE} failures in a row, the last: {why}")

    async def _ask(self, entity_id: str, image_id: str) -> Any:
        ai_task = await async_import_module(self._hass, "homeassistant.components.ai_task")
        # Makes the thumbnail again when it is stale, the attachment reads it from disk.
        await self._library.thumb_path(image_id)
        result = await ai_task.async_generate_data(
            self._hass,
            task_name=TASK_NAME,
            entity_id=entity_id,
            instructions=INSTRUCTIONS,
            structure=structure(),
            attachments=[
                {
                    "media_content_id": f"media-source://{DOMAIN}/image/{image_id}/preview",
                    "media_content_type": "image/webp",
                }
            ],
        )
        return result.data
