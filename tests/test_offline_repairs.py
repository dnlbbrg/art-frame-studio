"""A frame without a connection for a day is named under Repairs, and only then (issue #11)."""

from __future__ import annotations

from datetime import timedelta
from types import SimpleNamespace
from typing import Any
from unittest.mock import patch

from homeassistant.core import HomeAssistant
from homeassistant.helpers import issue_registry as ir
from homeassistant.util import dt as dt_util
import pytest
from pytest_homeassistant.test_util.aiohttp import AiohttpClientMocker

from custom_components.artframe_studio.const import DOMAIN
from custom_components.artframe_studio.offline_repairs import (
    async_start_offline_repairs,
    frame_offline_issue_id,
)
from tests.module_fakes import (
    FakeCoordinator,
    Spy,
    config_dir,
    devices_mock,
    mock_deps,
    platforms,
    setup_integration,
    spy,
)

__all__ = ["config_dir", "devices_mock", "mock_deps", "platforms", "spy"]

NOW = dt_util.parse_datetime("2026-12-23T10:00:00+00:00")
assert NOW is not None


class _Coordinator:
    """The parts of a frame coordinator the repair reads."""

    def __init__(self) -> None:
        self.data: Any = None
        self.last_update_success = True
        self.listeners: list[Any] = []

    def async_add_listener(self, listener: Any) -> Any:
        self.listeners.append(listener)
        return lambda: self.listeners.remove(listener)

    def poll(self, offline: timedelta | None, *, answered: bool = True) -> None:
        """Report the frame offline for so long (None: online) and tell the listeners."""
        since = None if offline is None else NOW - offline
        self.data = SimpleNamespace(offline_since=since, observed_at=NOW)
        self.last_update_success = answered
        for listener in list(self.listeners):
            listener()


class _House:
    """Two frames whose repairs run."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.coordinators = {"F1": _Coordinator(), "F2": _Coordinator()}
        self.frames = {"F1": SimpleNamespace(name="Hall"), "F2": SimpleNamespace(name="Office")}
        self.unload: list[Any] = []

    def start(self) -> None:
        entry = SimpleNamespace(async_on_unload=self.unload.append)
        async_start_offline_repairs(self.hass, entry, self)  # type: ignore[arg-type]

    def issue(self, device_id: str = "F1") -> ir.IssueEntry | None:
        return ir.async_get(self.hass).async_get_issue(DOMAIN, frame_offline_issue_id(device_id))


@pytest.fixture
def house(hass: HomeAssistant) -> _House:
    return _House(hass)


async def test_only_a_whole_day_offline_raises_it(house: _House) -> None:
    house.start()
    house.coordinators["F1"].poll(timedelta(hours=23, minutes=59))
    assert house.issue() is None
    house.coordinators["F1"].poll(timedelta(days=1))
    assert house.issue() is not None
    assert house.issue("F2") is None


async def test_it_goes_when_the_frame_is_back(house: _House) -> None:
    house.start()
    house.coordinators["F1"].poll(timedelta(days=3))
    house.coordinators["F1"].poll(None)
    assert house.issue() is None


async def test_a_frame_already_offline_at_the_start_is_named_at_once(house: _House) -> None:
    house.coordinators["F1"].poll(timedelta(days=3))
    house.start()
    assert house.issue() is not None


async def test_a_cloud_that_does_not_answer_changes_nothing(house: _House) -> None:
    house.start()
    house.coordinators["F1"].poll(timedelta(days=3), answered=False)
    assert house.issue() is None
    house.coordinators["F1"].poll(timedelta(days=3))
    house.coordinators["F1"].poll(None, answered=False)
    assert house.issue() is not None


@pytest.mark.parametrize(
    ("language", "day"),
    [("de", "20.12.2026"), ("en", "20 December 2026"), ("fr", "20 December 2026")],
)
async def test_it_names_the_frame_and_the_local_day(
    hass: HomeAssistant, house: _House, language: str, day: str
) -> None:
    await hass.config.async_set_time_zone("Europe/Berlin")
    hass.config.language = language
    house.start()
    # 23:30 on the 19th in UTC is already the 20th in Berlin.
    house.coordinators["F1"].poll(timedelta(days=3, hours=10, minutes=30))
    issue = house.issue()
    assert issue is not None
    assert issue.translation_placeholders is not None
    assert issue.translation_placeholders["frame"] == "Hall"
    assert issue.translation_placeholders["since"] == day
    assert issue.learn_more_url is not None
    assert issue.learn_more_url.endswith("#repair-frame_offline")


async def test_a_renamed_frame_is_named_anew(house: _House) -> None:
    house.start()
    house.coordinators["F1"].poll(timedelta(days=3))
    house.frames["F1"] = SimpleNamespace(name="Kitchen")
    house.coordinators["F1"].poll(timedelta(days=3))
    issue = house.issue()
    assert issue is not None
    assert (issue.translation_placeholders or {})["frame"] == "Kitchen"


async def test_an_ignored_notice_stays_ignored(house: _House) -> None:
    house.start()
    house.coordinators["F1"].poll(timedelta(days=3))
    ir.async_ignore_issue(house.hass, DOMAIN, frame_offline_issue_id("F1"), True)
    house.coordinators["F1"].poll(timedelta(days=4))
    house.start()  # a reload
    issue = house.issue()
    assert issue is not None
    assert issue.dismissed_version is not None


async def test_the_notice_of_a_frame_that_left_the_account_goes(house: _House) -> None:
    house.start()
    house.coordinators["F1"].poll(timedelta(days=3))
    del house.frames["F1"]
    house.start()
    assert house.issue() is None


async def test_the_setup_of_the_integration_starts_it(
    hass: HomeAssistant, spy: Spy, config_dir: Any, devices_mock: AiohttpClientMocker
) -> None:
    """A frame offline since before a restart is named right after the start."""
    status = SimpleNamespace(
        offline_since=NOW - timedelta(days=3), observed_at=NOW, battery=None, online=False
    )

    async def refresh(coordinator: Any) -> None:
        if coordinator.frame.device_id == "AA0000000001":
            coordinator.data = status

    with patch.object(FakeCoordinator, "async_refresh", refresh):
        await setup_integration(hass)
    named = [i for d, i in ir.async_get(hass).issues if d == DOMAIN and i.startswith("frame_off")]
    assert named == [frame_offline_issue_id("AA0000000001")]
