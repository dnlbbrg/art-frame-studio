"""The stored facts of the fitting slideshow."""

from __future__ import annotations

from datetime import date
from pathlib import Path
import re
from typing import Any
from unittest.mock import patch

import homeassistant
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from custom_components.artframe_studio.insights import (
    AI_FEATURES,
    RETRY_AFTER,
    Insights,
    candidates,
)
from custom_components.artframe_studio.insights_model import OwnDay, Reading
from tests.insight_support import ENTITY, OTHER, add_ai_entity
from tests.test_fitting import img as image

KEY = "artframe_studio.insights"
DAY = OwnDay("d1", "Anniversary", 6, 14, 2014, "a1")
READING = Reading(frozenset({"winter"}), frozenset(), frozenset())


async def loaded(hass: HomeAssistant) -> Insights:
    insights = Insights(hass)
    await insights.load()
    return insights


async def test_everything_survives_a_restart(hass: HomeAssistant) -> None:
    first = await loaded(hass)
    await first.configure(ENTITY)
    await first.set_days([DAY])
    await first.add_reading("s1", READING)
    await first.add_bad_answer("s2")
    await first.add_bad_answer("s2")
    await first.add_sent(date(2026, 12, 22))

    again = await loaded(hass)

    assert (again.entity_id, again.days) == (ENTITY, [DAY])
    assert again.readings == {"s1": READING}
    assert again.left_alone("s2")
    assert again.sent_on(date(2026, 12, 22)) == 1
    assert again.sent_on(date(2026, 12, 23)) == 0


async def test_a_broken_store_starts_with_what_can_be_read(
    hass: HomeAssistant, hass_storage: dict[str, Any]
) -> None:
    hass_storage[KEY] = {
        "version": 1,
        "minor_version": 1,
        "key": KEY,
        "data": {
            "entity_id": 7,
            "days": [{"nonsense": True}, DAY.to_dict()],
            "readings": {"bad": "snow", "good": {"seasons": ["winter"]}},
            "tries": {"x": "many"},
            "sent": {"day": "2026-12-22", "count": "many"},
        },
    }

    insights = await loaded(hass)

    assert insights.entity_id is None
    assert insights.days == [DAY]
    assert list(insights.readings) == ["good"]
    assert not insights.left_alone("x")
    assert insights.sent_on(date(2026, 12, 22)) == 0


async def test_status_counts_the_pictures_of_the_slideshows(hass: HomeAssistant) -> None:
    insights = await loaded(hass)
    images = [image("a"), image("b"), image("c")]
    await insights.add_reading(images[0].sha256, READING)
    await insights.add_reading("not in any slideshow", READING)
    for _ in range(2):
        await insights.add_bad_answer(images[1].sha256)

    assert insights.status(images)["state"] == "off"
    await insights.configure(ENTITY)
    # Choosing an entity forgets the failures of the one before.
    assert insights.status(images) == {
        "entity_id": ENTITY,
        "state": "reading",
        "resumes_at": None,
        "total": 3,
        "read": 1,
        "failed": 0,
    }
    for _ in range(2):
        await insights.add_bad_answer(images[1].sha256)
    await insights.add_reading(images[2].sha256, READING)
    status = insights.status(images)
    assert (status["state"], status["read"], status["failed"]) == ("done", 2, 1)


async def test_failed_requests_wait_longer_and_survive_a_restart(hass: HomeAssistant) -> None:
    insights = await loaded(hass)
    await insights.configure(ENTITY)
    start = dt_util.utcnow()
    with patch.object(dt_util, "utcnow", return_value=start):
        for wait in (*RETRY_AFTER, RETRY_AFTER[-1]):
            assert not insights.left_alone("x")
            await insights.add_error("x")
            assert insights.retry_at("x") == start + wait
    again = await loaded(hass)
    assert again.left_alone("x")
    assert again.retry_at("x") == start + RETRY_AFTER[-1]


async def test_only_another_entity_forgets_the_bad_answers(hass: HomeAssistant) -> None:
    insights = await loaded(hass)
    await insights.configure(ENTITY)
    for _ in range(2):
        await insights.add_bad_answer("x")
    await insights.add_error("y")

    # Off and on again, with a restart in between: the same model gives the same answers,
    # but its provider may be mended, so no request waits any longer.
    await insights.configure(None)
    insights = await loaded(hass)
    await insights.configure(ENTITY)
    assert insights.left_alone("x")
    assert insights.retry_at("y") is None

    await insights.configure(None)
    await insights.configure(OTHER)
    assert not insights.left_alone("x")
    assert insights.attempts("y") == 0


async def test_listeners_hear_changes_until_they_leave(hass: HomeAssistant) -> None:
    insights = await loaded(hass)
    heard: list[str] = []
    unsub = insights.add_listener(lambda: heard.append("x"))
    await insights.configure(ENTITY)
    await insights.configure(ENTITY)
    await insights.set_days([])
    unsub()
    await insights.set_days([DAY])
    assert heard == ["x", "x"]


async def test_only_entities_that_take_attachments_are_offered(hass: HomeAssistant) -> None:
    add_ai_entity(hass, ENTITY, 3)
    add_ai_entity(hass, "ai_task.text_only", 1)
    add_ai_entity(hass, "ai_task.pictures_only", 4)
    assert candidates(hass) == [{"entity_id": ENTITY, "name": "Example AI"}]


def test_the_feature_numbers_are_those_of_ai_task() -> None:
    # Read as text: importing ai_task needs the conversation requirements.
    component = Path(homeassistant.__file__).parent / "components" / "ai_task"
    source = (component / "const.py").read_text()
    numbers = dict(re.findall(r"^    (\w+) = (\d+)$", source, re.M))
    needed = int(numbers["GENERATE_DATA"]) | int(numbers["SUPPORT_ATTACHMENTS"])
    assert needed == AI_FEATURES


async def test_taking_the_ai_away_tells_the_reader_before_the_save(hass: HomeAssistant) -> None:
    insights = await loaded(hass)
    await insights.configure(ENTITY)
    told: list[str | None] = []
    insights.add_listener(lambda: told.append(insights.entity_id))

    async def slow(_data: Any) -> None:
        assert told == [None]

    with patch.object(insights._store, "async_save", slow):
        await insights.configure(None)
    assert told == [None]
