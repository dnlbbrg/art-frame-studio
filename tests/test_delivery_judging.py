"""How a reported picture is judged: mounting, fresh reports, two polls for REPLACED."""

from __future__ import annotations

from dataclasses import replace
from datetime import timedelta
from pathlib import Path

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
import pytest
from pytest_homeassistant.test_util.aiohttp import AiohttpClientMocker

from custom_components.artframe_studio.const import CONFIRM_SCHEDULE, PRIORITY_MANUAL
from custom_components.artframe_studio.models import DeliveryPhase, log_id

from .delivery_support import (
    Env,
    delivery_env,  # noqa: F401
    delivery_fast_sleep,  # noqa: F401
)
from .fakes import cloud_copy, frame_info, pattern


async def _env(
    hass: HomeAssistant, tmp_path: Path, mock: AiohttpClientMocker, **info: object
) -> Env:
    env = Env(hass, tmp_path, mock)
    env.info = frame_info(**info)
    env.coordinator.frame = env.info
    await env.start()
    return env


# ------------------------------------------------------------------ A: mounting


@pytest.mark.parametrize(("configured", "measured"), [(0, 180), (90, 270), (270, 90)])
async def test_confirm_accepts_a_picture_turned_against_the_configured_mounting(
    hass: HomeAssistant,
    tmp_path: Path,
    aioclient_mock: AiohttpClientMocker,
    caplog: pytest.LogCaptureFixture,
    configured: int,
    measured: int,
) -> None:
    env = await _env(hass, tmp_path, aioclient_mock, mounting=configured)
    env.frame.cloud_mounting = measured
    delivery = await env.send(1)
    await env.settle()
    assert env.phase(delivery) is DeliveryPhase.SHOWN
    assert env.info.mounting == configured
    warnings = [r for r in caplog.records if "mounting" in r.getMessage().lower()]
    assert len(warnings) == 1
    assert str(configured) in warnings[0].getMessage()
    assert str(measured) in warnings[0].getMessage()
    assert log_id(env.info.device_id) in warnings[0].getMessage()
    assert env.info.name not in warnings[0].getMessage()
    assert env.info.device_id not in warnings[0].getMessage()


async def test_turn_warning_is_rate_limited_per_frame(
    hass: HomeAssistant,
    tmp_path: Path,
    aioclient_mock: AiohttpClientMocker,
    caplog: pytest.LogCaptureFixture,
) -> None:
    env = await _env(hass, tmp_path, aioclient_mock, mounting=0)
    env.frame.cloud_mounting = 180
    for seed in (1, 2):
        await env.send(seed)
        await env.settle()
    assert len([r for r in caplog.records if "mounting" in r.getMessage().lower()]) == 1


async def test_delivered_image_for_accepts_a_half_turned_copy(
    hass: HomeAssistant, tmp_path: Path, aioclient_mock: AiohttpClientMocker
) -> None:
    env = await _env(hass, tmp_path, aioclient_mock, mounting=0)
    delivery = await env.send(1)
    await env.settle()
    stored = cloud_copy(env.frame.uploaded[-1], 180)
    assert await env.queue.delivered_image_for(stored) == env.get(delivery).image_id


# ------------------------------------------------------------------ D: skip check


async def test_skip_needs_a_report_taken_after_the_delivery(
    hass: HomeAssistant,
    tmp_path: Path,
    aioclient_mock: AiohttpClientMocker,
    freezer: FrozenDateTimeFactory,
) -> None:
    env = await _env(hass, tmp_path, aioclient_mock)
    image = await env.image(1)
    _, variant = await env.library.variant(image, env.info, "cover")
    env.frame.show(variant)
    await env.coordinator.async_refresh()
    freezer.tick(timedelta(seconds=30))
    delivery = await env.queue.submit(image.id, priority=PRIORITY_MANUAL, source="test")
    await env.settle()
    done = env.get(delivery)
    assert done.phase is DeliveryPhase.SHOWN
    assert "skipped" not in done.timings
    assert env.frame.upload_calls == 1


async def test_skip_with_a_fresh_report_of_a_trusted_frame(
    hass: HomeAssistant,
    tmp_path: Path,
    aioclient_mock: AiohttpClientMocker,
    freezer: FrozenDateTimeFactory,
) -> None:
    env = await _env(hass, tmp_path, aioclient_mock)
    image = await env.image(1)
    _, variant = await env.library.variant(image, env.info, "cover")
    env.frame.show(variant)
    env.poll_during_prepare(freezer)
    delivery = await env.queue.submit(image.id, priority=PRIORITY_MANUAL, source="test")
    await env.settle()
    assert env.get(delivery).timings["skipped"] == 1
    assert env.frame.upload_calls == 0


async def test_no_skip_on_a_frame_whose_report_may_lag(
    hass: HomeAssistant,
    tmp_path: Path,
    aioclient_mock: AiohttpClientMocker,
    freezer: FrozenDateTimeFactory,
) -> None:
    env = await _env(hass, tmp_path, aioclient_mock, generation=1)
    image = await env.image(1)
    _, variant = await env.library.variant(image, env.info, "cover")
    env.frame.show(variant)
    env.poll_during_prepare(freezer)
    delivery = await env.queue.submit(image.id, priority=PRIORITY_MANUAL, source="test")
    await env.settle()
    done = env.get(delivery)
    assert "skipped" not in done.timings
    assert env.frame.upload_calls == 1


# ------------------------------------------------------------------ F: replaced


async def test_one_other_picture_between_does_not_end_replaced(env: Env) -> None:
    original = env.frame.show(pattern(5))
    await env.coordinator.async_refresh()
    blip = env.frame.add(pattern(999))
    env.frame.upload_delay_polls = 99
    env.frame.pending.append([1, blip])
    env.frame.pending.append([2, original])
    delivery = await env.send(1)
    await env.settle()
    assert env.phase(delivery) is DeliveryPhase.UNCONFIRMED


async def test_two_other_pictures_in_a_row_end_replaced(env: Env) -> None:
    """Other content in exactly the last two polls is enough: REPLACED_POLLS is two."""
    env.frame.show(pattern(5))
    await env.coordinator.async_refresh()
    other = env.frame.add(pattern(998))
    env.frame.upload_delay_polls = 99
    # Counted in status calls of the fake (the refresh above already ran): the other picture
    # appears one poll before the last, so exactly the last two confirm polls see it. With
    # REPLACED_POLLS at three this ends UNCONFIRMED (checked by hand).
    env.frame.pending.append([len(CONFIRM_SCHEDULE) - 1, other])
    delivery = await env.send(1)
    await env.settle()
    assert env.phase(delivery) is DeliveryPhase.REPLACED


@pytest.mark.parametrize("phase", [DeliveryPhase.UPLOADING, DeliveryPhase.CONFIRMING])
async def test_delivered_image_for_knows_a_picture_the_frame_has_not_fetched_yet(
    hass: HomeAssistant,
    tmp_path: Path,
    aioclient_mock: AiohttpClientMocker,
    phase: DeliveryPhase,
) -> None:
    # The cloud reports it at once, a frame that fetches on wake may take hours: a second copy
    # in the library at every change would be the price of not knowing it.
    env = await _env(hass, tmp_path, aioclient_mock, mounting=0)
    delivery = await env.send(1)
    await env.settle()
    env.queue._deliveries[delivery.id] = replace(env.get(delivery), phase=phase)
    stored = cloud_copy(env.frame.uploaded[-1], 0)
    assert await env.queue.delivered_image_for(stored) == env.get(delivery).image_id
