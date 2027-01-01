"""Pictures the owner keeps on a frame: what spares them, what ends the mark and what it follows."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from freezegun.api import FrozenDateTimeFactory
from homeassistant.exceptions import ServiceValidationError
import pytest

from custom_components.artframe_studio.frame_keep import async_set_kept
from custom_components.artframe_studio.frame_kept import WISH_LASTS

from .frame_sync_support import (
    frame_counted_fetch,  # noqa: F401
    frame_downloads,  # noqa: F401
    frame_library,  # noqa: F401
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


async def keep(rig: Removal, album_id: int, on: bool = True) -> dict[str, Any]:
    return await async_set_kept(rig.runtime, rig.id, album_id=album_id, keep=on)


async def test_a_kept_picture_is_deleted_only_when_the_request_says_so(rig: Removal) -> None:
    rig.fill(4)
    await rig.know()
    assert await keep(rig, 1) == {"kept": 1, "most_kept": 7}
    image_id = rig.map.entries[1]["image_id"]
    assert await rig.refused(album_id=1) == "picture_kept"
    assert await rig.refused(image_id=image_id) == "picture_kept"
    removed = await rig.delete(album_id=1, kept_too=True)
    assert (removed.state, rig.ids(), rig.map.kept) == ("done", [2, 3, 4], set())


async def test_a_refused_delete_leaves_the_mark(rig: Removal) -> None:
    rig.fill(3)
    await rig.know()
    await keep(rig, 3)  # on display
    assert await rig.refused(album_id=3, kept_too=True) == "picture_on_display"
    assert rig.map.kept == {3}


@pytest.mark.parametrize(("which", "goes"), [("oldest", 2), ("random", 2)])
async def test_a_choice_by_age_skips_what_is_kept(rig: Removal, which: str, goes: int) -> None:
    rig.fill(3)
    await rig.know()
    await keep(rig, 1)
    await rig.delete(which=which)
    assert rig.ids() == [i for i in (1, 2, 3) if i != goes]


async def test_nothing_goes_by_age_when_all_is_kept(rig: Removal) -> None:
    rig.fill(2)
    await rig.know()
    await keep(rig, 1)
    await keep(rig, 2)
    assert await rig.refused(which="oldest") == "only_kept"


async def test_seven_at_most_and_fewer_on_a_frame_that_takes_fewer(rig: Removal) -> None:
    rig.fill(9)
    await rig.know()
    for album_id in range(1, 8):
        await keep(rig, album_id)
    await keep(rig, 7)  # once more changes nothing
    with pytest.raises(ServiceValidationError) as err:
        await keep(rig, 8)
    assert err.value.translation_key == "keep_limit"
    assert err.value.translation_placeholders == {"frame": rig.info.name, "most": "7"}
    rig.map.slots = 5
    assert (rig.map.most_kept, len(rig.map.kept)) == (2, 7)  # what is kept stays kept
    await keep(rig, 1, on=False)
    with pytest.raises(ServiceValidationError):
        await keep(rig, 1)
    assert rig.map.kept == {2, 3, 4, 5, 6, 7}


async def test_the_mark_lasts_over_a_restart(rig: Removal) -> None:
    rig.fill(3)
    await rig.know()
    await keep(rig, 2)
    await rig.reload()
    assert rig.map.kept == {2}
    assert [m["kept"] for m in rig.map.marks(await rig.album())] == [False, True, False]


async def test_keeping_ends_a_delete_that_still_waits(gen1: Removal) -> None:
    gen1.fill(3)
    await gen1.know()
    gen1.map.pending = {1}
    await keep(gen1, 1)
    assert gen1.map.pending == set()
    await sweep(gen1)
    assert gen1.ids() == [1, 2, 3]


async def test_the_mark_moves_to_the_newest_entry_of_its_picture(rig: Removal) -> None:
    rig.fill(3)
    await rig.know()
    await keep(rig, 1)
    image_id = rig.map.entries[1]["image_id"]
    await rig.map.record(4, image_id, "k4", 99)
    assert rig.map.kept == {4}
    # A backup of the new entry is a picture of its own until it folds into the library's.
    await rig.map.record(4, "backup", "k4", 99)
    assert rig.map.kept == {4}
    await rig.map.repoint("backup", image_id)
    assert rig.map.kept == {4}


async def test_the_mark_ends_when_the_picture_left_the_album(
    rig: Removal, freezer: FrozenDateTimeFactory
) -> None:
    rig.fill(3)
    await rig.know()
    await keep(rig, 1)
    rig.frame.album.remove(rig.item(1))
    await rig.map.mark_missing(await rig.album())
    assert rig.map.kept == {1}  # one listing may be a partial reply
    await listings_pass(rig, freezer)
    assert rig.map.kept == set()


async def test_a_kept_picture_the_frame_still_holds_is_not_released(
    gen1: Removal, freezer: FrozenDateTimeFactory
) -> None:
    gen1.fill(4)
    [index] = await leave_behind(gen1, freezer, 1)
    gen1.map.kept = {1}
    await sweep(gen1)
    assert index in gen1.frame.stored()
    gen1.map.kept = set()
    await sweep(gen1)
    assert index not in gen1.frame.stored()


@pytest.mark.parametrize("why", ["no app", "not there"])
async def test_what_cannot_be_kept_is_refused(rig: Removal, why: str) -> None:
    rig.fill(2)
    await rig.know()
    if why == "no app":
        rig.runtime.app = None
    with pytest.raises(ServiceValidationError) as err:
        await keep(rig, 1 if why == "no app" else 77)
    assert err.value.translation_key == (
        "delete_needs_app" if why == "no app" else "delete_not_found"
    )


async def test_a_sent_picture_is_kept_once_the_frame_has_it(rig: Removal) -> None:
    rig.fill(3)
    await rig.know()
    image_id = rig.map.entries[1]["image_id"]
    await rig.map.want(image_id)
    rig.map.follow_kept()
    assert rig.map.kept == set()  # the older copy on the frame is not the one that was sent
    await rig.reload()
    await rig.map.record(4, "backup", "k4", 99)
    assert rig.map.kept == set()
    await rig.map.repoint("backup", image_id)
    assert (rig.map.kept, rig.map.wanted) == ({4}, {})


async def test_a_wish_follows_a_merge_and_ends_after_a_day(
    rig: Removal, freezer: FrozenDateTimeFactory
) -> None:
    await rig.map.want("loser")
    await rig.map.repoint("loser", "keeper")
    assert list(rig.map.wanted) == ["keeper"]
    freezer.tick(WISH_LASTS + timedelta(seconds=1))
    rig.map.follow_kept()
    assert rig.map.wanted == {}


async def test_pictures_on_their_way_count_toward_the_limit(rig: Removal) -> None:
    rig.fill(9)
    await rig.know()
    for album_id in range(1, 7):
        await keep(rig, album_id)
    assert rig.map.can_want(["new"])
    assert not rig.map.can_want(["new", "other"])
    await rig.map.want("new")
    assert rig.map.can_want(["new"])
    # One that is kept already takes no place of its own when it is sent again.
    assert rig.map.can_want([rig.map.entries[1]["image_id"]])
    with pytest.raises(ServiceValidationError) as err:
        await keep(rig, 7)
    assert err.value.translation_key == "keep_limit"
    await rig.map.unwant(["new"])
    await keep(rig, 7)
    assert not rig.map.can_want(["new"])
