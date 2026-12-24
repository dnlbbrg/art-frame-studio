"""A kept picture and the hand sends around it: only a newer one holds it back."""

from __future__ import annotations

from dataclasses import replace
from datetime import timedelta
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
import pytest

from custom_components.artframe_studio.models import Delivery, DeliveryPhase

from .delivery_support import (
    Env,
    delivery_env,  # noqa: F401
    delivery_fast_sleep,  # noqa: F401
)
from .test_scheduler import _rotation, _unload_schedulers  # noqa: F401
from .test_sleep_kept_during_show import _kept
from .test_sleep_nobody_home import FitQueue, _home


class ParkedQueue(FitQueue):
    """Holds one hand send that a sleeping first generation frame has not fetched yet.

    Like the real queue, it stops waiting as soon as a newer delivery is queued.
    """

    parked: Delivery | None = None

    def current(self) -> Delivery | None:
        return self.parked

    def history(self) -> list[Delivery]:
        return [*super().history(), *([self.parked] if self.parked else [])]

    async def submit(self, image_id: str, **kw: Any) -> Delivery:
        if self.parked:
            self.parked = replace(self.parked, phase=DeliveryPhase.UNCONFIRMED)
        return await super().submit(image_id, **kw)


@pytest.mark.parametrize("rotation", [True, False])
async def test_a_kept_picture_does_not_wait_for_an_older_hand_send(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, rotation: bool
) -> None:
    home = await _home(hass, freezer, queue=ParkedQueue)
    if rotation:
        await home.scheduler.upsert(_rotation(interval_minutes=15))
        await home.scheduler.tick()
    home.leave()
    await home.move("2026-12-14 12:15:00")
    queue: Any = home.queues["F1"]
    await home.move("2026-12-14 12:30:00", tick=False)
    queue.parked = replace(queue._delivery("hand", 10, "panel"), phase=DeliveryPhase.CONFIRMING)
    await home.scheduler.tick()
    await home.move("2026-12-14 12:40:00")
    await home.sleep.keep_picture("F1", "kept", "cover")
    await home.move("2026-12-14 12:59:00")
    queue.submitted.clear()
    home.come_home()
    await hass.async_block_till_done()
    await home.move("2026-12-14 13:00:00")
    await home.move("2026-12-14 13:01:00")
    assert [s[0] for s in queue.submitted] == ["kept"]


async def test_a_hand_send_while_the_kept_picture_is_taken_wins(
    env: Env, freezer: FrozenDateTimeFactory
) -> None:
    await env.send(1)
    await env.settle()
    scheduler, sleep, _ = await _kept(env)
    freezer.tick(timedelta(minutes=1))
    save, sent = sleep._save, []

    async def slow_save() -> None:
        await save()
        if not sent:
            sent.append(await env.send(2))

    sleep._save = slow_save  # type: ignore[method-assign]
    await scheduler.tick()
    await env.settle()
    assert env.queue.history()[-1].image_id == sent[0].image_id
