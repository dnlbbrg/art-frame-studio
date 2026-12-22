"""Why the picture on the frame was picked: kept, dropped and never claimed for another send."""

from __future__ import annotations

from dataclasses import replace
import random
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.storage import Store
import pytest

from custom_components.artframe_studio.api.limiter import RequestLimiter
from custom_components.artframe_studio.models import DeliveryPhase
from custom_components.artframe_studio.scheduler import RotationScheduler

from .test_scheduler import (
    FakePlaces,
    _created,
    _rotation,
    _unload_schedulers,  # noqa: F401
)
from .test_scheduler_fitting import SEASONAL, Known, PictureLibrary, _fitting, _setup, image


@pytest.mark.parametrize("phase", [DeliveryPhase.QUEUED, DeliveryPhase.CANCELLED])
async def test_the_picture_still_on_the_frame_keeps_its_reason(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory, phase: DeliveryPhase
) -> None:
    # Three pictures of one round: the waiting sends never bring the first one again.
    words = {i: ("winter",) for i in ("snow", "lake", "ice")}
    scheduler, queue = await _setup(
        hass, freezer, PictureLibrary({"A": list(words)}), Known(**words)
    )
    await scheduler.upsert(_fitting())
    await scheduler.tick()
    first = queue.submitted[0][0]
    shown = scheduler.reason("F1", first)
    send = queue.submit

    async def waiting(*args: Any, **kw: Any) -> Any:
        return replace(await send(*args, **kw), phase=phase)

    queue.submit = waiting
    for hour in ("13", "14"):
        freezer.move_to(f"2026-12-14 {hour}:00:00+00:00")
        await scheduler.tick()
    assert len({sent[0] for sent in queue.submitted}) == 3
    assert scheduler.reason("F1", first) == {**shown, "image_id": first}  # type: ignore[dict-item]


async def test_a_send_without_a_reason_ends_that_pictures_reason(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    library = PictureLibrary({"A": ["snow"]})
    scheduler, queue = await _setup(hass, freezer, library, Known(**SEASONAL))
    await scheduler.upsert(_fitting())
    await scheduler.tick()
    assert scheduler.reason("F1", "snow") is not None
    await scheduler.upsert(_rotation(order="shuffle"))
    freezer.move_to("2026-12-14 13:00:00+00:00")
    await scheduler.tick()
    assert len(queue.submitted) == 2
    assert scheduler.reason("F1", "snow") is None


@pytest.mark.parametrize(
    ("source", "phase", "keeps"),
    [
        ("panel", DeliveryPhase.SHOWN, False),
        ("panel", DeliveryPhase.FAILED, True),
        ("restore", DeliveryPhase.SHOWN, True),
        ("turn", DeliveryPhase.SHOWN, True),
        ("schedule", DeliveryPhase.SHOWN, True),
    ],
)
async def test_a_picture_sent_by_hand_has_no_reason_of_a_slideshow(
    hass: HomeAssistant,
    freezer: FrozenDateTimeFactory,
    source: str,
    phase: DeliveryPhase,
    keeps: bool,
) -> None:
    scheduler, queue = await _setup(
        hass, freezer, PictureLibrary({"A": ["snow"]}), Known(**SEASONAL)
    )
    await scheduler.upsert(_fitting())
    await scheduler.tick()
    queue._history.append(queue._delivery("snow", 0, "schedule"))
    freezer.move_to("2026-12-14 12:10:00+00:00")
    queue._history.append(replace(queue._delivery("snow", 0, source), phase=phase))
    assert (scheduler.reason("F1", "snow") is not None) is keeps


async def test_reason_survives_a_restart_follows_a_merge_and_ends_with_a_shuffle(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    library = PictureLibrary({"A": ["snow", "lake"]})
    known = Known(**SEASONAL)
    scheduler, queue = await _setup(hass, freezer, library, known)
    await scheduler.upsert(_fitting())
    await scheduler.tick()
    shown = scheduler.reason("F1")
    assert shown is not None and shown["image_id"] == queue.submitted[0][0]
    scheduler.unload()
    again = RotationScheduler(
        hass,
        Store(hass, 1, "artframe_studio.rotations_test"),
        {"F1": queue},  # type: ignore[dict-item]
        library,
        RequestLimiter(hass, 5000),
        FakePlaces(),  # type: ignore[arg-type]
        sleep=scheduler.sleep,
        insights=known,
        rng=random.Random(1),
    )
    await again.load()
    _created.append(again)
    assert again.reason("F1") == shown
    again.repoint_image(shown["image_id"], "kept")
    assert again.reason("F1")["image_id"] == "kept"  # type: ignore[index]
    library.pictures["kept"] = image("kept")
    await again.upsert(_rotation(order="shuffle"))
    freezer.move_to("2026-12-14 13:00:00+00:00")
    await again.tick()
    assert again.reason("F1") is None


async def test_a_refused_send_keeps_no_reason(
    hass: HomeAssistant, freezer: FrozenDateTimeFactory
) -> None:
    scheduler, queue = await _setup(hass, freezer, PictureLibrary({"A": ["a", "b"]}), None)

    async def refuse(*_args: Any, **_kw: Any) -> Any:
        raise HomeAssistantError("no")

    queue.submit = refuse
    await scheduler.upsert(_fitting())
    await scheduler.tick()
    assert scheduler.reason("F1") is None
