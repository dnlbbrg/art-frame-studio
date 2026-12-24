"""Tests for what an automation or a person sends to a frame that pauses while nobody is home."""

from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import replace
from datetime import timedelta
from typing import Any
from unittest.mock import AsyncMock, patch

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import Context, HomeAssistant
from homeassistant.helpers.storage import Store
import pytest
from pytest_homeassistant.common import MockUser, async_capture_events
from pytest_homeassistant.test_util.aiohttp import AiohttpClientMocker

from custom_components.artframe_studio.api.limiter import RequestLimiter
from custom_components.artframe_studio.const import EVENT_SEND_HELD, PRIORITY_MANUAL
from custom_components.artframe_studio.library import Library
from custom_components.artframe_studio.models import Delivery
from custom_components.artframe_studio.scheduler import RotationScheduler
from custom_components.artframe_studio.sleep import SleepManager

from .fakes import pattern
from .frame_sync_support import (  # noqa: F401
    Side,
    frame_counted_fetch,
    frame_downloads,
    frame_library,
    frame_pauses,
    imports,
)
from .scheduler_combinations_support import MatrixQueue
from .services_support import (
    GEN2,
    _call,
    _device,
    config_dir,
    devices_mock,
    entry,
    mock_deps,
    platforms,
    png,
    spy,
)
from .sleep_support import make_sleep
from .test_scheduler import FakePlaces

__all__ = ["config_dir", "devices_mock", "entry", "mock_deps", "platforms", "spy"]


async def test_nobody_home_leaves_status_polling_running(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker, library: Library
) -> None:
    side = Side(hass, aioclient_mock, library, app=False)
    side.frame.show(pattern(1))
    sleep = await _paused(hass, side.info.device_id)
    await side.coordinator.async_refresh()
    assert sleep.nobody_home_holds(side.info.device_id)
    assert side.frame.status_calls == 1
    assert side.coordinator.cached is not None


async def test_nobody_home_leaves_album_copies_running(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker, library: Library
) -> None:
    side = Side(hass, aioclient_mock, library, app=False)
    side.frame.show(pattern(1))
    sleep = await _paused(hass, side.info.device_id)
    await side.coordinator.async_refresh()
    await side.sync.import_current()
    assert sleep.nobody_home_holds(side.info.device_id)
    assert len(await imports(library)) == 1


async def _paused(hass: HomeAssistant, device_id: str) -> SleepManager:
    """Return a sleep manager that pauses the frame: everybody counts as away."""
    sleep = make_sleep(
        hass,
        Store(hass, 1, "artframe_studio.rotations_paused"),
        FakePlaces(),
        [device_id],
        is_away=lambda _persons: True,
    )
    await sleep.set_nobody_home([device_id], [])
    return sleep


# ----------------------------------------------------------- sends of automations and people


@pytest.fixture
async def away(
    hass: HomeAssistant, spy, entry, freezer: FrozenDateTimeFactory
) -> AsyncIterator[Any]:
    """The covered Gen 2 frame, with its person away for 20 minutes."""
    hass.states.async_set("person.kim", "not_home")
    engine = spy.scheduler.conditions
    await engine.async_load()
    sleep = spy.scheduler.sleep
    await sleep.set_nobody_home([GEN2], [])
    freezer.tick(timedelta(minutes=20))
    assert sleep.nobody_home_holds(GEN2)
    yield sleep
    engine.unload()


async def _show(hass: HomeAssistant, name: str, data: dict[str, Any], **kw: Any) -> Any:
    return await _call(hass, name, {"device_id": _device(hass, GEN2), **data}, **kw)


async def test_automation_show_image_kept_and_sent_on_return(
    hass: HomeAssistant, entry, spy, away: SleepManager
) -> None:
    held = async_capture_events(hass, EVENT_SEND_HELD)
    image = await entry.runtime_data.library.add(png(), title="t", source="upload")
    result = await _show(hass, "show_image", {"image_id": image.id, "fit": "contain"})
    assert result == {"deliveries": [], "held": "nobody_home"}
    assert spy.queues[GEN2].submitted == []
    assert [e.data["device_id"] for e in held] == [GEN2]
    # The kept picture survives in the store and is what the scheduler sends on return.
    assert await away.take_kept(GEN2) == (image.id, "contain")
    assert await away.take_kept(GEN2) is None


async def test_automation_older_kept_picture_dropped(
    hass: HomeAssistant, entry, spy, away: SleepManager
) -> None:
    library = entry.runtime_data.library
    album = await library.create_album("Loop")
    await library.add(png(), title="a", source="upload", albums=[album.id])
    second = await library.add(png((10, 200, 10)), title="b", source="upload")
    await _show(hass, "show_random", {"album_id": album.id})
    await _show(hass, "show_image", {"image_id": second.id})
    assert await away.take_kept(GEN2) == (second.id, "cover")
    assert spy.queues[GEN2].submitted == []


async def test_automation_temporary_next_previous_skipped(
    hass: HomeAssistant, entry, spy, away: SleepManager
) -> None:
    image = await entry.runtime_data.library.add(png(), title="t", source="upload")
    openapi = entry.runtime_data.openapi
    with (
        patch.object(openapi, "next", new=AsyncMock()) as nxt,
        patch.object(openapi, "previous", new=AsyncMock()) as prev,
    ):
        results = [
            await _show(
                hass, "show_temporarily", {"image_id": image.id, "duration": {"minutes": 5}}
            ),
            await _show(hass, "next", {}),
            await _show(hass, "previous", {}),
        ]
    assert [r["held"] for r in results] == ["nobody_home"] * 3
    assert [r.get("frames") for r in results[1:]] == [[], []]
    nxt.assert_not_awaited()
    prev.assert_not_awaited()
    assert spy.queues[GEN2].submitted == []
    assert await away.take_kept(GEN2) is None  # a temporary show is never kept for later


async def test_user_send_goes_through_while_nobody_home(
    hass: HomeAssistant, entry, spy, away: SleepManager, hass_admin_user: MockUser
) -> None:
    image = await entry.runtime_data.library.add(png(), title="t", source="upload")
    context = Context(user_id=hass_admin_user.id)
    result = await _show(hass, "show_image", {"image_id": image.id}, context=context)
    assert "held" not in result
    assert [s["priority"] for s in spy.queues[GEN2].submitted] == [PRIORITY_MANUAL]
    with patch.object(entry.runtime_data.openapi, "next", new=AsyncMock()) as nxt:
        stepped = await _show(hass, "next", {}, context=context)
    assert "held" not in stepped
    nxt.assert_awaited_once_with(GEN2)
    assert await away.take_kept(GEN2) is None


async def test_restore_after_temporary_show_always_runs(
    hass: HomeAssistant, entry, spy, away: SleepManager
) -> None:
    result = await _show(hass, "restore", {})
    assert spy.queues[GEN2].restored == 1
    assert "held" not in result


class _HistoryQueue(MatrixQueue):
    """A queue whose sends stay in the history, as those of the real queue do."""

    async def submit(self, image_id: str, **kw: Any) -> Delivery:
        delivery = await super().submit(image_id, **kw)
        if kw.get("temporary_seconds"):
            delivery = replace(delivery, temporary_seconds=kw["temporary_seconds"])
        self._history.append(delivery)
        return delivery

    async def async_unload(self) -> None:
        """The entry unloads its queues at the end of the test."""


async def test_hand_send_after_a_kept_picture_wins(
    hass: HomeAssistant,
    entry,
    spy,
    away: SleepManager,
    hass_admin_user: MockUser,
    freezer: FrozenDateTimeFactory,
) -> None:
    library = entry.runtime_data.library
    queue = entry.runtime_data.queues[GEN2] = _HistoryQueue(GEN2)
    scheduler = RotationScheduler(
        hass,
        Store(hass, 1, "artframe_studio.rotations_kept"),
        {GEN2: queue},
        library,
        RequestLimiter(hass, 5000),
        FakePlaces(),
        sleep=away,
    )
    kept = await library.add(png(), title="a", source="upload")
    hand = await library.add(png((10, 200, 10)), title="b", source="upload")
    await scheduler.tick()  # the frame falls asleep: nobody is home
    await _show(hass, "show_image", {"image_id": kept.id})
    freezer.tick(timedelta(minutes=1))
    context = Context(user_id=hass_admin_user.id)
    await _show(hass, "show_image", {"image_id": hand.id}, context=context)
    hass.states.async_set("person.kim", "home")
    await hass.async_block_till_done(wait_background_tasks=True)
    freezer.tick(timedelta(minutes=1))
    await scheduler.tick()
    assert [s["image_id"] for s in queue.submitted] == [hand.id]
    assert await away.take_kept(GEN2) is None
