"""The battery readings store: run-length rows, refresh tally, trimming and reload."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from homeassistant.const import EVENT_HOMEASSISTANT_FINAL_WRITE
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from custom_components.artframe_studio.battery_model import Sample
from custom_components.artframe_studio.battery_store import KEEP_DAYS, BatteryReadings
from custom_components.artframe_studio.const import DOMAIN

DEVICE = "AA0000000001"
KEY = f"{DOMAIN}.battery_readings"
T0 = datetime(2026, 12, 11, 8, 0, tzinfo=UTC)
HOUR = timedelta(hours=1)


async def _store(hass: HomeAssistant) -> BatteryReadings:
    readings = BatteryReadings(hass)
    await readings.load([DEVICE])
    return readings


async def _flush(hass: HomeAssistant) -> None:
    hass.bus.async_fire(EVENT_HOMEASSISTANT_FINAL_WRITE)
    await hass.async_block_till_done()


async def test_unchanged_level_moves_until_only(hass: HomeAssistant) -> None:
    readings = await _store(hass)
    for minutes in (0, 15, 30):
        readings.record_poll(DEVICE, 80, T0 + timedelta(minutes=minutes))
    assert readings.readings(DEVICE) == [Sample(T0, 80, T0 + timedelta(minutes=30))]
    assert readings.last_poll(DEVICE) == T0 + timedelta(minutes=30)


async def test_level_change_appends_a_row(hass: HomeAssistant) -> None:
    readings = await _store(hass)
    readings.record_poll(DEVICE, 80, T0)
    readings.record_poll(DEVICE, 80, T0 + timedelta(minutes=15))
    readings.record_poll(DEVICE, 79, T0 + timedelta(minutes=30))
    assert readings.readings(DEVICE) == [
        Sample(T0, 80, T0 + timedelta(minutes=15)),
        Sample(T0 + timedelta(minutes=30), 79, T0 + timedelta(minutes=30)),
    ]


async def test_rows_older_than_120_days_are_trimmed(hass: HomeAssistant) -> None:
    readings = await _store(hass)  # the load trims too, so the first poll below is "a day later"
    now = dt_util.utcnow() + timedelta(days=2)
    old = now - timedelta(days=KEEP_DAYS + 5)
    readings.record_poll(DEVICE, 90, old)
    readings.record_refresh(DEVICE, old)
    readings.record_poll(DEVICE, 89, now - timedelta(days=KEEP_DAYS - 5))
    readings.record_poll(DEVICE, 88, now)
    assert [s.level for s in readings.readings(DEVICE)] == [89, 88]
    assert readings.refreshes(DEVICE) == []


async def test_a_long_plateau_that_ends_recently_is_kept(hass: HomeAssistant) -> None:
    readings = await _store(hass)
    readings.record_poll(DEVICE, 100, T0 - timedelta(days=KEEP_DAYS + 30))
    readings.record_poll(DEVICE, 100, T0)
    readings.trim(T0)
    assert [s.level for s in readings.readings(DEVICE)] == [100]


async def test_refresh_tally_counts_per_hour(hass: HomeAssistant) -> None:
    readings = await _store(hass)
    for minutes in (1, 20, 40):
        readings.record_refresh(DEVICE, T0 + timedelta(minutes=minutes))
    readings.record_refresh(DEVICE, T0 + timedelta(hours=1, minutes=5))
    times = readings.refreshes(DEVICE)
    assert len(times) == 4
    first_hour = [t for t in times if t < T0 + timedelta(hours=1)]
    # Three counts spread evenly over their hour, never outside it.
    assert [(t - T0).total_seconds() / 60 for t in first_hour] == [10, 30, 50]


async def test_store_survives_reload(hass: HomeAssistant, hass_storage: dict[str, Any]) -> None:
    readings = await _store(hass)
    readings.record_poll(DEVICE, 80, T0)
    readings.record_poll(DEVICE, 80, T0 + timedelta(minutes=15))
    readings.record_poll(DEVICE, 79, T0 + timedelta(minutes=30))
    readings.record_refresh(DEVICE, T0)
    readings.add_history(DEVICE, [Sample(T0 - timedelta(days=3), 85)])
    await _flush(hass)
    assert hass_storage[KEY]["data"]["backfilled"] == [DEVICE]

    again = BatteryReadings(hass)
    await again.load([DEVICE, "AA0000000002"])
    assert again.readings(DEVICE) == readings.readings(DEVICE)
    assert again.readings(DEVICE)[0] == Sample(T0 - timedelta(days=3), 85, None)
    assert again.refreshes(DEVICE) == readings.refreshes(DEVICE)
    assert again.last_poll(DEVICE) == T0 + timedelta(minutes=30)
    assert again.backfilled(DEVICE)


async def test_data_of_removed_frames_is_dropped_on_load(
    hass: HomeAssistant, hass_storage: dict[str, Any]
) -> None:
    readings = BatteryReadings(hass)
    await readings.load([DEVICE, "GONE"])
    readings.record_poll("GONE", 50, T0)
    readings.record_poll(DEVICE, 60, T0)
    await _flush(hass)
    again = BatteryReadings(hass)
    await again.load([DEVICE])
    assert again.readings("GONE") == []
    assert len(again.readings(DEVICE)) == 1


async def test_unreadable_rows_are_ignored(
    hass: HomeAssistant, hass_storage: dict[str, Any]
) -> None:
    hass_storage[KEY] = {
        "version": 1,
        "key": KEY,
        "data": {
            "devices": {
                DEVICE: {
                    "rows": [[80, T0.isoformat(), None], ["x", "nope", None], 7],
                    "refreshes": {"bad": 1, T0.isoformat(): 2},
                }
            },
            "backfilled": [],
        },
    }
    readings = await _store(hass)
    assert readings.readings(DEVICE) == [Sample(T0, 80, None)]
    assert len(readings.refreshes(DEVICE)) == 2


async def test_wake_rhythm_reads_the_changes_of_a_sleeping_frame(hass: HomeAssistant) -> None:
    readings = await _store(hass)
    # the measured Gen 1 series: a new reading about every 15 minutes, none without a wake
    for minutes, level in ((0, 43), (15, 46), (30, 40), (46, 46)):
        readings.record_poll(DEVICE, level, T0 + timedelta(minutes=minutes))
    now = T0 + timedelta(minutes=50)
    last, every = readings.wake_rhythm(DEVICE, now) or (None, None)
    assert last == T0 + timedelta(minutes=46)
    assert every is not None
    assert 14 * 60 <= every <= 16 * 60


async def test_wake_rhythm_needs_three_gaps(hass: HomeAssistant) -> None:
    readings = await _store(hass)
    for minutes, level in ((0, 43), (15, 46), (30, 40)):
        readings.record_poll(DEVICE, level, T0 + timedelta(minutes=minutes))
    assert readings.wake_rhythm(DEVICE, T0 + timedelta(minutes=31)) is None


async def test_wake_rhythm_is_none_when_the_gaps_do_not_agree(hass: HomeAssistant) -> None:
    readings = await _store(hass)
    # level changes after 5, 60 and 20 minutes are drain steps, not a rhythm: no time is promised
    for minutes, level in ((0, 50), (5, 49), (65, 48), (85, 47)):
        readings.record_poll(DEVICE, level, T0 + timedelta(minutes=minutes))
    assert readings.wake_rhythm(DEVICE, T0 + timedelta(minutes=90)) is None


async def test_wake_rhythm_is_none_when_the_last_change_is_long_gone(hass: HomeAssistant) -> None:
    readings = await _store(hass)
    for minutes, level in ((0, 43), (15, 46), (30, 40), (46, 46)):
        readings.record_poll(DEVICE, level, T0 + timedelta(minutes=minutes))
    assert readings.wake_rhythm(DEVICE, T0 + timedelta(minutes=46 + 15 * 4 + 5)) is None
    assert readings.wake_rhythm(DEVICE, T0 + timedelta(minutes=46 + 15 * 3)) is not None


async def test_a_frame_missed_for_two_polls_reads_as_no_charge(hass: HomeAssistant) -> None:
    """Bluetooth says 84, the cloud repeats 86 from the last wake (review of #15)."""
    readings = BatteryReadings(hass)
    quarter = timedelta(minutes=15)
    assert readings.record_poll(DEVICE, 86, T0) == 86
    heard = [84, None, None, 84, 83]
    counted = [
        readings.record_poll(DEVICE, 86, T0 + quarter * (i + 1), heard=level)
        for i, level in enumerate(heard)
    ]
    assert counted == [84, 84, 84, 84, 83]
    assert [s.level for s in readings.readings(DEVICE)] == [86, 84, 83]


async def test_the_source_survives_a_restart(hass: HomeAssistant) -> None:
    readings = BatteryReadings(hass)
    now = dt_util.utcnow()
    readings.record_poll(DEVICE, 86, now, heard=84)
    await readings.async_flush()
    again = BatteryReadings(hass)
    await again.load([DEVICE])
    assert again.record_poll(DEVICE, 86, now + timedelta(minutes=15)) == 84
    assert [s.level for s in again.readings(DEVICE)] == [84]


async def test_the_cloud_takes_over_when_bluetooth_is_gone(hass: HomeAssistant) -> None:
    readings = BatteryReadings(hass)
    readings.record_poll(DEVICE, 86, T0, heard=84)
    day = timedelta(days=1)
    # The same old level is no news, however long ago; a new one is.
    assert readings.record_poll(DEVICE, 86, T0 + 3 * day) == 84
    assert readings.record_poll(DEVICE, 80, T0 + 3 * day + HOUR) == 80
    assert readings.record_poll(DEVICE, 79, T0 + 3 * day + 2 * HOUR) == 79


async def test_wakes_are_read_from_the_cloud_also_while_the_battery_is_heard(
    hass: HomeAssistant,
) -> None:
    alone, both = BatteryReadings(hass), BatteryReadings(hass)
    for i in range(6):
        for quarter in range(4):
            at = T0 + timedelta(hours=i, minutes=15 * quarter)
            alone.record_poll(DEVICE, 90 - i, at)
            both.record_poll(DEVICE, 90 - i, at, heard=90 - i - quarter % 2)
    now = T0 + timedelta(hours=6)
    assert alone.wake_rhythm(DEVICE, now) == both.wake_rhythm(DEVICE, now)
    assert both.wake_rhythm(DEVICE, now) is not None


async def test_a_poll_counts_also_while_the_level_is_held(hass: HomeAssistant) -> None:
    readings = BatteryReadings(hass)
    readings.record_poll(DEVICE, 86, T0, heard=84)
    readings.record_poll(DEVICE, 86, T0 + HOUR)
    assert readings.last_poll(DEVICE) == T0 + HOUR
