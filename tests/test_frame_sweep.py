"""The sweep finishes deletes a frame slept through and frees slots of pictures left behind."""

from __future__ import annotations

from datetime import timedelta
from unittest.mock import AsyncMock, patch

from homeassistant.util import dt as dt_util
import pytest

from custom_components.artframe_studio.api.errors import ApiAuthError, ApiUnavailableError
from custom_components.artframe_studio.capabilities import capabilities_for
from custom_components.artframe_studio.frame_sweep import async_sweep

from .fakes import frame_info
from .frame_sync_support import (
    frame_counted_fetch,  # noqa: F401
    frame_downloads,  # noqa: F401
    frame_library,  # noqa: F401
    settle,
)
from .removal_support import (
    Removal,
    leave_behind,
    listings_pass,
    removal_gen1,  # noqa: F401
    removal_gen2,  # noqa: F401
    removal_rig,  # noqa: F401
    sweep,
)


async def test_pictures_left_behind_are_released(gen1: Removal, freezer) -> None:
    gen1.fill(5)
    left = await leave_behind(gen1, freezer, 1, 2)
    await sweep(gen1)
    assert sorted(gen1.frame.released) == sorted(left)
    assert gen1.frame.stranded == set()
    assert gen1.frame.forgotten == []
    assert gen1.ids() == [3, 4, 5]


async def test_one_listing_without_a_picture_releases_nothing(gen1: Removal) -> None:
    """A partial reply must never make a picture look left behind."""
    gen1.fill(5)
    await gen1.know()
    partial = (await gen1.album())[:2]
    await gen1.map.mark_missing(partial)
    with patch.object(gen1.app, "list_album", AsyncMock(return_value=partial)):
        await sweep(gen1, partial)
    assert gen1.frame.released == []
    assert gen1.map.unknown == set()


async def test_an_empty_or_failing_listing_releases_nothing(gen1: Removal, freezer) -> None:
    gen1.fill(5)
    await leave_behind(gen1, freezer, 1)
    listed = await gen1.album()
    await sweep(gen1, [])
    for answer in ({"return_value": []}, {"side_effect": ApiUnavailableError("HTTP 502")}):
        with patch.object(gen1.app, "list_album", AsyncMock(**answer)):
            await sweep(gen1, listed)
    assert gen1.frame.released == []
    assert gen1.map.unknown == set()


async def test_an_unexplained_index_stays_unknown_across_restarts(gen1: Removal, freezer) -> None:
    gen1.fill(3)
    await gen1.know()
    gen1.frame.stranded = {11, 12}
    await sweep(gen1)
    await gen1.reload()
    assert gen1.map.unknown == {11, 12}
    # a later picture gets the same number and leaves the album again
    gen1.frame.add(b"", None)
    gen1.frame.album[0]["index"] = 11
    await gen1.map.record(4, gen1.sync.library_copy(1)[0], "k", 11)
    gen1.frame.album.pop(0)
    await listings_pass(gen1, freezer)
    await sweep(gen1)
    assert gen1.frame.released == []
    # only once the frame dropped it the number is free again
    gen1.frame.stranded = {12}
    await sweep(gen1)
    assert gen1.map.unknown == {12}


async def test_a_frame_full_of_unknown_pictures_is_left_alone(gen1: Removal) -> None:
    gen1.fill(1)
    gen1.item(1)["waiting"] = True
    gen1.frame.stranded = set(range(11, 21))
    await sweep(gen1)
    assert gen1.frame.released == []
    assert gen1.map.unknown == set(range(11, 21))


async def test_a_number_given_back_never_stands_for_the_old_picture(gen1: Removal, freezer) -> None:
    """The old record has a copy, the picture that holds its number now has none."""
    gen1.fill(4)
    [index] = await leave_behind(gen1, freezer, 1)
    gen1.frame.stranded.clear()  # the frame dropped it by itself
    await sweep(gen1)
    gen1.frame.stranded = {index}
    await sweep(gen1)
    assert gen1.frame.released == []
    assert gen1.map.unknown == {index}


async def test_the_number_of_a_released_picture_is_free_at_once(gen1: Removal, freezer) -> None:
    gen1.fill(4)
    [index] = await leave_behind(gen1, freezer, 1)
    await sweep(gen1)
    gen1.frame.stranded = {index}  # another picture, in no album, got the number
    await sweep(gen1)
    assert gen1.frame.released == [index]
    assert gen1.map.unknown == {index}


async def test_a_newer_picture_on_the_frame_takes_the_number_over(gen1: Removal, freezer) -> None:
    gen1.fill(4)
    [index] = await leave_behind(gen1, freezer, 1)
    gen1.item(2)["index"] = index
    await gen1.map.mark_missing(await gen1.album())
    assert gen1.map.holders(index) == [2]


async def test_a_left_behind_picture_without_a_sound_copy_stays(gen1: Removal, freezer) -> None:
    gen1.fill(5)
    _, second = await leave_behind(gen1, freezer, 1, 2)
    gen1.damage(1)
    await sweep(gen1)
    assert gen1.frame.released == [second]


async def test_a_left_behind_picture_on_display_stays(gen1: Removal, freezer) -> None:
    gen1.fill(4)
    [index] = await leave_behind(gen1, freezer, 1)
    gen1.frame.selected = index
    await sweep(gen1)
    assert gen1.frame.released == []


@pytest.mark.parametrize("known", [True, False], ids=["last shown known", "not known"])
async def test_while_the_selected_one_waits_the_picture_still_shown_stays(
    gen1: Removal, freezer, known: bool
) -> None:
    gen1.fill(4)
    older, newer = await leave_behind(gen1, freezer, 1, 3)
    gen1.item(2)["waiting"] = True
    gen1.item(4)["waiting"] = True
    gen1.frame.selected = gen1.index(4)
    gen1.frame.deaf_wakes = 1  # so the selected one still waits after the wake of the sweep
    if known:
        gen1.map.shown = older
        await gen1.map.save()
        await gen1.reload()
    await sweep(gen1)
    assert gen1.frame.released == [newer if known else older]


async def test_a_sleeping_frame_is_asked_once_per_sweep(gen1: Removal, freezer) -> None:
    gen1.fill(5)
    await leave_behind(gen1, freezer, 1, 2)
    gen1.frame.asleep = True
    await sweep(gen1)
    assert len(gen1.frame.released) == 1
    gen1.frame.asleep = False
    freezer.tick(timedelta(hours=1))
    await sweep(gen1)
    assert gen1.frame.stranded == set()


async def test_a_pending_delete_is_finished(gen1: Removal, freezer) -> None:
    gen1.fill(3)
    gen1.frame.asleep = True
    await gen1.delete(album_id=1)
    await gen1.reload()
    freezer.tick(timedelta(hours=1))
    await sweep(gen1)
    assert (gen1.map.pending, len(gen1.frame.released)) == ({1}, 2)
    gen1.frame.asleep = False
    freezer.tick(timedelta(hours=2))
    await sweep(gen1)
    assert (gen1.ids(), gen1.map.pending) == ([2, 3], set())


async def test_a_pending_delete_of_a_gen2_frame_is_finished(gen2: Removal, freezer) -> None:
    gen2.fill(3)
    gen2.frame.lose_release_reply = True
    await gen2.delete(album_id=1)
    gen2.frame.lose_release_reply = False
    freezer.tick(timedelta(hours=1))
    await sweep(gen2)
    assert (gen2.ids(), gen2.map.pending) == ([2, 3], set())


async def test_a_pending_picture_that_came_on_display_waits(rig: Removal) -> None:
    rig.fill(3)
    await rig.know()
    rig.map.pending = {3}
    await sweep(rig)
    assert (rig.ids(), rig.map.pending, rig.frame.released) == ([1, 2, 3], {3}, [])


async def test_a_pending_delete_ends_once_its_entry_is_really_gone(rig: Removal, freezer) -> None:
    rig.fill(3)
    await rig.know()
    rig.map.pending = {1}
    rig.frame.album.remove(rig.item(1))
    await sweep(rig)
    assert rig.map.pending == {1}  # one listing proves nothing
    await listings_pass(rig, freezer)
    await sweep(rig)
    assert rig.map.pending == set()
    assert rig.frame.released == []


async def test_the_sweep_waits_an_hour_and_never_mixes_with_a_delivery(
    gen1: Removal, freezer
) -> None:
    gen1.fill(4)
    await leave_behind(gen1, freezer, 1)
    album = await gen1.album()
    async with gen1.sync.frame_lock:
        await sweep(gen1)
    assert gen1.frame.storage_calls == 0
    gen1.map.swept_at = dt_util.utcnow() - timedelta(minutes=59)
    await async_sweep(gen1.app, gen1.sync, gen1.info, album)
    assert gen1.frame.storage_calls == 0
    freezer.tick(timedelta(minutes=1))
    await async_sweep(gen1.app, gen1.sync, gen1.info, album)
    assert len(gen1.frame.released) == 1


async def test_the_sweep_keeps_the_last_app_calls_of_the_day(gen1: Removal, freezer) -> None:
    gen1.fill(4)
    await leave_behind(gen1, freezer, 1)
    gen1.app.calls_to_spare = False
    await sweep(gen1)
    assert gen1.frame.storage_calls == 0


async def test_an_unknown_model_is_not_swept(gen1: Removal) -> None:
    gen1.fill(2)
    capabilities = capabilities_for("AI Art Frame Z", "1.0", {"battery"}, True)
    info = frame_info(generation=None, model="AI Art Frame Z", capabilities=capabilities)
    gen1.map.pending = {1}
    listed = await gen1.album()
    await async_sweep(gen1.app, gen1.sync, info, listed)
    assert (gen1.frame.storage_calls, gen1.frame.list_calls) == (0, 1)


async def test_a_signed_out_account_is_tried_again_later(gen1: Removal, freezer) -> None:
    gen1.fill(4)
    await leave_behind(gen1, freezer, 1)
    gen1.frame.storage_error = ApiAuthError("signed out")
    await sweep(gen1)
    gen1.frame.storage_error = None
    await sweep(gen1)
    assert len(gen1.frame.released) == 1


async def test_a_gen2_frame_with_nothing_pending_costs_no_call(gen2: Removal) -> None:
    gen2.fill(3)
    listed = await gen2.album()
    await sweep(gen2, listed)
    assert (gen2.frame.storage_calls, gen2.frame.list_calls) == (0, 1)


async def test_a_new_album_listing_starts_the_sweep(hass, gen1: Removal, freezer) -> None:
    gen1.fill(4)
    await leave_behind(gen1, freezer, 1)
    stop = await gen1.sync.async_start()
    gen1.coordinator.set_album(await gen1.album())
    await settle(hass)
    assert len(gen1.frame.released) == 1
    stop()
    await gen1.sync.async_stop()
