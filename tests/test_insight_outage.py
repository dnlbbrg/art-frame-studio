"""After an outage of the AI no picture waits for days, and a mended provider goes on at once."""

from __future__ import annotations

from datetime import timedelta
from unittest.mock import patch

from custom_components.artframe_studio import insight_reader, insights as insights_module
from tests.insight_support import ANSWER, FakeAiTask, raises, settle, until
from tests.test_insight_reader import World, ai, no_gap, world

__all__ = ["ai", "no_gap", "world"]

DAYS = (timedelta(days=2),) * 4


async def test_the_first_answer_after_an_outage_ends_every_wait(
    world: World, ai: FakeAiTask
) -> None:
    for shade in (1, 2, 3):
        await world.add(shade)
    ai.answer = raises
    with (
        patch.object(insight_reader, "PAUSE", timedelta(seconds=0.2)),
        patch.object(insights_module, "RETRY_AFTER", DAYS),
    ):
        await world.start()
        await until(lambda: len(ai.calls) == 3)
        await settle()
        ai.answer = lambda _call: ANSWER
        await world.add(4)
        world.reader.wake()
        await until(lambda: world.state() == "done")
    assert len(ai.calls) == 7


async def test_one_bad_picture_is_no_outage(world: World, ai: FakeAiTask) -> None:
    bad = await world.add(1)
    ai.answer = lambda call: raises() if bad.id in str(call["attachments"]) else ANSWER
    with patch.object(insights_module, "RETRY_AFTER", DAYS):
        await world.start()
        await until(lambda: world.insights.attempts(bad.sha256) == 1)
        good = await world.add(2)
        world.reader.wake()
        await until(lambda: world.insights.reading(good.sha256))
        await settle()
    assert ai.sent() == [bad.id, good.id]


async def test_switching_off_and_on_again_asks_at_once(world: World, ai: FakeAiTask) -> None:
    await world.add(1)
    ai.answer = raises
    with patch.object(insights_module, "RETRY_AFTER", DAYS):
        await world.start()
        await until(lambda: world.state() == "paused")
        ai.answer = lambda _call: ANSWER
        entity_id = world.insights.entity_id
        await world.insights.configure(None)
        await world.insights.configure(entity_id)
        await until(lambda: world.state() == "done")


async def test_pictures_no_provider_reads_do_not_hold_up_the_others(
    world: World, ai: FakeAiTask
) -> None:
    good = [(await world.add(shade)).id for shade in (1, 2, 3)]
    bad = [(await world.add(shade)).id for shade in (4, 5, 6)]  # the newest go first
    ai.answer = lambda call: raises() if any(i in str(call["attachments"]) for i in bad) else ANSWER
    with (
        patch.object(insight_reader, "PAUSE", timedelta(seconds=0.2)),
        patch.object(insights_module, "RETRY_AFTER", DAYS),
    ):
        await world.start()
        await until(lambda: len(world.insights.readings) == len(good))
        await settle()
    # Once more after the first answer, never at every pause.
    assert [ai.sent().count(i) for i in bad] == [2, 2, 2]
