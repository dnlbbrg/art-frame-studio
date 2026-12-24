"""A whole day of hourly pictures on four full frames: what it costs in app calls and wakes."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any
from unittest.mock import AsyncMock, patch

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
import pytest
from pytest_homeassistant.test_util.aiohttp import AiohttpClientMocker

from custom_components.artframe_studio.api.app_frame import APP_CALLS_KEPT, AppFrameMixin
from custom_components.artframe_studio.api.limiter import RequestLimiter
from custom_components.artframe_studio.api.limiter_budget import APP_DAILY_SOFT_CAP
from custom_components.artframe_studio.const import PRIORITY_SCHEDULE
from custom_components.artframe_studio.library import Library
from custom_components.artframe_studio.models import DeliveryPhase

from .delivery_combinations_app import MatrixApp
from .delivery_combinations_fixtures import (
    matrix_fast_sleep,  # noqa: F401
    matrix_library,  # noqa: F401
    matrix_limiter,  # noqa: F401
    settle,
)
from .delivery_combinations_support import Rig
from .fakes import pattern

MOST_APP_CALLS = APP_DAILY_SOFT_CAP - APP_CALLS_KEPT
# Each hour one wake to evict and one to fetch the upload, and a few for a sweep with work to do.
MOST_WAKES = 54


# The fourth frame: offline, or silent although nothing reports it offline.
UNREACHABLE = {"OFF": "gen1", "OFF2": "gen2", "MUTE": "gen1"}


class DayApp(MatrixApp):
    """Books every request of the real client and knows its background limit."""

    calls_to_spare = AppFrameMixin.calls_to_spare  # type: ignore[assignment]

    @property
    def _limiter(self) -> RequestLimiter:
        return self.limiter


@pytest.mark.parametrize("fourth", UNREACHABLE)
@pytest.mark.usefixtures("fast_sleep", "memoised_cloud_hash")
async def test_a_day_of_hourly_changes_stays_inside_the_app_budget(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    library: Library,
    limiter: RequestLimiter,
    freezer: FrozenDateTimeFactory,
    fourth: str,
) -> None:
    midnight = dt_util.start_of_local_day() + timedelta(days=1)
    freezer.move_to(midnight + timedelta(minutes=1))
    rigs: dict[str, Rig] = {}
    due: dict[str, datetime] = {}
    frames = {"ON1": "gen1", "ON2": "gen1", "TWO": "gen2", fourth: UNREACHABLE[fourth]}
    for name, generation in frames.items():
        rig = Rig(hass, aioclient_mock, library, limiter, name, generation=generation, app=True)
        rig.app = DayApp(rig.frame, limiter)
        rig.coordinator._app = rig.app  # type: ignore[assignment]
        rig.frame.online = not name.startswith("OFF")
        rig.frame.asleep = name == "MUTE"
        for number in range(10):
            rig.frame.show(pattern(100 * len(rigs) + number, (90, 120)))
        # Its panel keeps the picture it had when the frame was last reached.
        rig.frame.display_on_upload = name != fourth
        rig.queue = rig._new_queue()
        rigs[name], due[name] = rig, dt_util.utcnow()
    with (
        patch("custom_components.artframe_studio.frame_sync._pause", AsyncMock()),
        # No wake comes while a picture waits for one.
        patch(
            "custom_components.artframe_studio.delivery_confirm._wait_refresh",
            AsyncMock(return_value=False),
        ),
    ):
        stops = [await rig.queue.sync.async_start() for rig in rigs.values()]
        sent: list[tuple[Rig, Any]] = []
        for step in range(24 * 12):
            now = midnight + timedelta(minutes=1 + 5 * step)
            if dt_util.utcnow() < now:
                freezer.move_to(now)
            for name, rig in rigs.items():
                if dt_util.utcnow() >= due[name]:
                    await rig.coordinator.async_refresh()
                    due[name] = dt_util.utcnow() + (rig.coordinator.update_interval or timedelta())
                    await settle(hass)
            if step % 12 == 6:
                image = await library.add(pattern(5000 + step), title=f"h{step}", source="test")
                for rig in rigs.values():
                    sent.append(
                        (
                            rig,
                            await rig.queue.submit(
                                image.id, priority=PRIORITY_SCHEDULE, source="test"
                            ),
                        )
                    )
                    await settle(hass)
        for stop in stops:
            stop()
    calls = limiter.usage_snapshot()["app_calls"]
    wakes = {name: rig.frame.wakes for name, rig in rigs.items()}
    public = {name: rig.frame.public_deletes for name, rig in rigs.items()}
    print(f"app calls {calls}, wakes {wakes}, public deletes {public}")
    assert len(sent) == 24 * len(rigs)
    assert all(rig.frame.upload_calls == 24 for rig in rigs.values())
    reached = {rig.phase(delivery.id) for rig, delivery in sent if rig is not rigs[fourth]}
    assert reached <= {DeliveryPhase.SHOWN, None}
    assert [rig.frame.violations for rig in rigs.values()] == [[]] * 4
    assert calls < MOST_APP_CALLS
    assert 0 < wakes["ON1"] <= MOST_WAKES
    assert 0 < wakes["ON2"] <= MOST_WAKES
    # Every eviction of an online frame went the targeted way, so no slot was stranded.
    assert public["ON1"] == public["ON2"] == public["TWO"] == 0
    assert rigs["ON1"].frame.stranded == rigs["ON2"].frame.stranded == set()
    # The other one ran out of public deletes once the picture on its panel was its oldest.
    last = rigs[fourth].frame
    assert (public[fourth], len(last.forgotten)) == (9, 15)
    assert 10 in [e["id"] for e in last.album]
    if fourth != "MUTE":
        assert (last.wakes, last.released) == (0, [])
