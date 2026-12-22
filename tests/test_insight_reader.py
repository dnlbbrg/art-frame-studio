"""The background reader: one picture at a time, fail open, nothing before consent."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Iterator
from datetime import timedelta
from json import JSONDecodeError
import logging
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock, patch

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.util import dt as dt_util
import pytest

from custom_components.artframe_studio import insight_reader, insights as insights_module
from custom_components.artframe_studio.insight_reader import InsightReader
from custom_components.artframe_studio.insights import Insights
from custom_components.artframe_studio.insights_model import OCCASIONS, SEASONS, TIMES
from custom_components.artframe_studio.library import Library
from custom_components.artframe_studio.models import LibraryImage
from tests.insight_support import (
    ANSWER,
    ENTITY,
    OTHER,
    FakeAiTask,
    add_ai_entity,
    ignores_the_cancel,
    raises,
    settle,
    until,
)
from tests.panel_support import png


@pytest.fixture(autouse=True)
def no_gap() -> Iterator[None]:
    with patch.object(insight_reader, "GAP", 0):
        yield


@pytest.fixture
def ai(hass: HomeAssistant) -> Iterator[FakeAiTask]:
    add_ai_entity(hass)
    fake = FakeAiTask()
    with patch.object(insight_reader, "async_import_module", AsyncMock(return_value=fake)):
        yield fake


class World:
    """A library, its pictures, the facts and the reader over them."""

    def __init__(self, hass: HomeAssistant, root: Path) -> None:
        self.hass = hass
        self.library = Library(hass, root / "library")
        self.pool: list[LibraryImage] = []
        self.insights = Insights(hass)
        self.reader: InsightReader

    async def add(self, shade: int, *, wanted: bool = True) -> LibraryImage:
        image = await self.library.add(png((shade, 10, 10)), title="Private title", source="upload")
        if wanted:
            self.pool.append(image)
        return image

    async def _wanted(self) -> list[LibraryImage]:
        return list(self.pool)

    async def start(self, entity_id: str | None = ENTITY) -> None:
        """Load the facts as a fresh start does, then run the reader."""
        self.insights = Insights(self.hass)
        await self.insights.load()
        await self.insights.configure(entity_id)
        self.reader = InsightReader(self.hass, self.insights, self.library, self._wanted)
        self.reader.start()

    def state(self) -> str:
        return str(self.insights.status(self.pool)["state"])


@pytest.fixture
async def world(hass: HomeAssistant, tmp_path: Path) -> AsyncIterator[World]:
    made = World(hass, tmp_path)
    await made.library.load()
    yield made
    if hasattr(made, "reader"):
        await made.reader.stop()


async def test_nothing_is_sent_before_an_entity_is_chosen(world: World, ai: FakeAiTask) -> None:
    await world.add(1)
    await world.start(None)
    await settle()
    assert ai.calls == []
    assert world.state() == "off"
    assert world.insights.waiting is None


async def test_each_picture_is_read_once_newest_first(world: World, ai: FakeAiTask) -> None:
    old = await world.add(1)
    new = await world.add(2)
    await world.add(3, wanted=False)
    await world.start()
    await until(lambda: world.state() == "done")

    assert ai.sent() == [new.id, old.id]
    reading = world.insights.reading(old.sha256)
    assert reading is not None and reading.to_dict() == ANSWER
    call = ai.calls[0]
    assert call["entity_id"] == ENTITY
    assert call["attachments"] == [
        {
            "media_content_id": f"media-source://artframe_studio/image/{new.id}/preview",
            "media_content_type": "image/webp",
        }
    ]
    options = {str(k): v.config["options"] for k, v in call["structure"].schema.items()}
    assert options == {"seasons": list(SEASONS), "times": list(TIMES), "occasions": list(OCCASIONS)}
    assert all(v.config["multiple"] for v in call["structure"].schema.values())

    await world.reader.stop()
    await world.start()
    await settle()
    assert len(ai.calls) == 2


async def test_a_picture_that_joins_later_is_read_after_a_wake(
    world: World, ai: FakeAiTask
) -> None:
    await world.start()
    await settle()
    late = await world.add(1)
    world.reader.wake()
    await until(lambda: world.insights.reading(late.sha256))


@pytest.mark.parametrize("why", ["not loaded", "gone", "no attachments"])
async def test_an_entity_that_cannot_answer_is_not_asked(
    hass: HomeAssistant, world: World, ai: FakeAiTask, why: str
) -> None:
    await world.add(1)
    if why == "not loaded":
        hass.config.components.remove("ai_task")
    elif why == "gone":
        hass.states.async_remove(ENTITY)
    else:
        add_ai_entity(hass, ENTITY, 1)
    await world.start()
    await until(lambda: world.state() == "paused")
    assert ai.calls == []
    assert world.insights.sent_on(dt_util.now().date()) == 0
    assert world.insights.status(world.pool)["resumes_at"]


async def test_three_failures_pause_and_the_reader_tries_again(
    world: World, ai: FakeAiTask
) -> None:
    ai.answer = raises
    for shade in range(1, 6):
        await world.add(shade)
    soon = (timedelta(seconds=0.5),) * 4
    with (
        patch.object(insight_reader, "PAUSE", timedelta(seconds=0.5)),
        patch.object(insights_module, "RETRY_AFTER", soon),
    ):
        await world.start()
        await until(lambda: world.state() == "paused")
        await settle()
        assert len(ai.calls) == 3
        # A new picture does not end the pause.
        world.reader.wake()
        await settle()
        assert len(ai.calls) == 3
        ai.answer = lambda _call: ANSWER
        await until(lambda: world.state() == "done")
    # The five pictures were read, the first after the pause is one that did not fail.
    assert len(ai.calls) == 8
    assert ai.sent()[3] == world.pool[1].id


async def test_one_picture_that_always_throws_does_not_block_the_rest(
    world: World, ai: FakeAiTask
) -> None:
    others = [await world.add(shade) for shade in (1, 2)]
    bad = await world.add(3)
    ai.answer = lambda call: raises() if bad.id in str(call["attachments"]) else ANSWER
    await world.start()
    await until(lambda: all(world.insights.reading(i.sha256) for i in others))
    assert world.insights.reading(bad.sha256) is None


async def test_a_hanging_ai_is_given_up_and_never_holds_the_stop(
    world: World, ai: FakeAiTask
) -> None:
    release = asyncio.Event()
    first = await world.add(1)
    stuck = await world.add(2)
    ai.answer = lambda call: (
        ignores_the_cancel(release) if stuck.id in str(call["attachments"]) else ANSWER
    )
    with patch.object(insights_module, "RETRY_AFTER", (timedelta(0),) * 4):
        with patch.object(insight_reader, "TIMEOUT", 0.05):
            await world.start()
            await until(lambda: world.insights.reading(first.sha256))
        await until(lambda: len(ai.calls) >= 3)
    async with asyncio.timeout(1):
        await world.reader.stop()
    release.set()
    await settle()
    assert world.insights.reading(stuck.sha256) is None


@pytest.mark.parametrize("answer", [None, "snow", {"mood": "nice"}, {"seasons": "winter"}])
async def test_an_answer_that_does_not_match_is_tried_twice(
    world: World, ai: FakeAiTask, answer: Any
) -> None:
    ai.answer = lambda _call: answer
    image = await world.add(1)
    await world.start()
    await until(lambda: world.state() == "done")
    await settle()
    assert len(ai.calls) == 2
    assert world.insights.status(world.pool)["failed"] == 1
    assert world.insights.reading(image.sha256) is None

    ai.answer = lambda _call: ANSWER
    add_ai_entity(world.hass, OTHER)
    await world.insights.configure(OTHER)
    await until(lambda: world.insights.reading(image.sha256))


async def test_an_answer_the_provider_cannot_parse_is_tried_twice(
    world: World, ai: FakeAiTask
) -> None:
    def unparsable(_call: dict[str, Any]) -> Any:
        try:
            raise JSONDecodeError("Expecting value", "I see snow", 0)
        except JSONDecodeError as err:
            raise HomeAssistantError("Error with structured response") from err

    ai.answer = unparsable
    await world.add(1)
    await world.start()
    await until(lambda: world.state() == "done")
    await settle()
    assert len(ai.calls) == 2
    assert world.insights.status(world.pool)["failed"] == 1


async def test_a_picture_that_always_throws_waits_longer_each_time(
    world: World, ai: FakeAiTask
) -> None:
    ai.answer = raises
    image = await world.add(1)
    await world.start()
    await until(lambda: world.state() == "paused")
    await settle()
    assert len(ai.calls) == 1

    # The wait is stored, and it does not hold back a picture that joins meanwhile.
    await world.reader.stop()
    ai.answer = lambda call: raises() if image.id in str(call["attachments"]) else ANSWER
    await world.start()
    await until(lambda: world.state() == "paused")
    await settle()
    assert len(ai.calls) == 1
    late = await world.add(2)
    world.reader.wake()
    await until(lambda: world.insights.reading(late.sha256))
    await until(lambda: world.state() == "paused")
    assert ai.sent() == [image.id, late.id]


async def test_a_picture_that_throws_after_every_wait_is_left_alone(
    world: World, ai: FakeAiTask
) -> None:
    ai.answer = raises
    await world.add(1)
    with (
        patch.object(insights_module, "RETRY_AFTER", (timedelta(seconds=0.02),) * 4),
        patch.object(insight_reader, "PAUSE", timedelta(seconds=0.02)),
    ):
        await world.start()
        await until(lambda: world.state() == "done")
        await settle()
        assert len(ai.calls) == 5
    assert world.insights.status(world.pool)["failed"] == 1
    assert world.insights.counts()["left_alone"] == 1


async def test_unknown_words_are_dropped(world: World, ai: FakeAiTask) -> None:
    ai.answer = lambda _call: {"seasons": ["winter", "monsoon"], "occasions": ["carnival"]}
    image = await world.add(1)
    await world.start()
    await until(lambda: world.insights.reading(image.sha256))
    reading = world.insights.reading(image.sha256)
    assert reading is not None
    assert reading.to_dict() == {"seasons": ["winter"], "times": [], "occasions": []}


async def test_taking_the_entity_away_stops_at_once(world: World, ai: FakeAiTask) -> None:
    release = asyncio.Event()
    cancelled: list[bool] = []

    async def slow(_call: dict[str, Any]) -> Any:
        try:
            await release.wait()
        except asyncio.CancelledError:
            cancelled.append(True)
            raise
        return ANSWER

    ai.answer = slow
    await world.add(1)
    await world.add(2)
    await world.start()
    await until(lambda: ai.calls)
    await world.insights.configure(None)
    await until(lambda: cancelled)
    release.set()
    await settle()
    assert len(ai.calls) == 1
    assert world.insights.readings == {}


async def test_the_daily_limit_counts_across_restarts(
    hass: HomeAssistant, world: World, ai: FakeAiTask
) -> None:
    for shade in range(1, 5):
        await world.add(shade)
    with patch.object(insight_reader, "DAILY_LIMIT", 2):
        await world.start()
        await until(lambda: world.state() == "limit")
        await settle()
        assert len(ai.calls) == 2
        resumes = dt_util.parse_datetime(world.insights.status(world.pool)["resumes_at"])
        tomorrow = dt_util.now().date() + timedelta(days=1)
        assert resumes == dt_util.start_of_local_day(tomorrow)

        await world.reader.stop()
        await world.start()
        await until(lambda: world.state() == "limit")
        await settle()
        assert len(ai.calls) == 2

        # The next local day the count starts again.
        await world.reader.stop()
        with patch.object(dt_util, "now", return_value=resumes + timedelta(hours=1)):
            await world.start()
            await until(lambda: world.state() == "done")
        assert len(ai.calls) == 4


async def test_an_idle_or_paused_reader_holds_no_background_task(
    hass: HomeAssistant, world: World, ai: FakeAiTask
) -> None:
    await world.add(1)
    await world.start()
    async with asyncio.timeout(3):
        await hass.async_block_till_done(wait_background_tasks=True)
    assert world.state() == "done"

    ai.answer = raises
    for shade in (2, 3, 4):
        await world.add(shade)
    world.reader.wake()
    async with asyncio.timeout(3):
        await hass.async_block_till_done(wait_background_tasks=True)
    assert world.state() == "paused"


async def test_progress_reaches_the_listeners(world: World, ai: FakeAiTask) -> None:
    await world.add(1)
    await world.add(2)
    await world.start()
    seen: list[int] = []
    world.insights.add_listener(lambda: seen.append(world.insights.status(world.pool)["read"]))
    await until(lambda: 2 in seen)


async def test_the_log_never_names_a_picture_above_debug(
    world: World, ai: FakeAiTask, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO)
    ai.answer = raises
    images = [await world.add(shade) for shade in (1, 2, 3)]
    await world.start()
    await until(lambda: world.state() == "paused")
    text = caplog.text
    assert "pauses for an hour" in text
    for image in images:
        assert image.id not in text and image.sha256 not in text
    assert "Private title" not in text
