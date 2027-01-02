"""A picture marked to be kept while something is taking it off the frame, and marks that wait."""

from __future__ import annotations

import asyncio
from typing import Any
from unittest.mock import patch

from homeassistant.exceptions import ServiceValidationError
import pytest

from custom_components.artframe_studio.api.errors import ApiCommandError
from custom_components.artframe_studio.frame_keep import async_keep_sent, async_set_kept, kept_entry

from .frame_sync_support import (
    frame_counted_fetch,  # noqa: F401
    frame_downloads,  # noqa: F401
    frame_library,  # noqa: F401
)
from .removal_support import (
    Removal,
    removal_gen1,  # noqa: F401
    removal_gen2,  # noqa: F401
    removal_rig,  # noqa: F401
    sweep,
)


async def keep(rig: Removal, album_id: int, on: bool = True) -> dict[str, Any]:
    return await async_set_kept(rig.runtime, rig.id, album_id=album_id, keep=on)


def while_running(rig: Removal, target: Any, name: str, album_id: int) -> Any:
    """Keep the picture at the moment ``target.name`` is first called."""
    real = getattr(target, name)
    done: list[int] = []

    async def then(*args: Any) -> Any:
        if not done:
            done.append(album_id)
            await keep(rig, album_id)
        return await real(*args)

    return patch.object(target, name, then)


def kept_once_noted(rig: Removal, album_id: int) -> Any:
    """Keep the picture right after a delete was noted as waiting, before its command."""
    save, done = rig.map.save, []

    async def then() -> None:
        await save()
        if rig.map.pending and not done:
            done.append(album_id)
            await keep(rig, album_id)

    return patch.object(rig.map, "save", then)


async def test_kept_while_its_copy_is_checked_it_stays(rig: Removal) -> None:
    rig.fill(4)
    await rig.know()
    with while_running(rig, rig.sync, "copy_intact", 1):
        assert await rig.refused(album_id=1) == "picture_kept"
    assert (rig.map.kept, rig.map.pending, rig.map.going) == ({1}, set(), set())


async def test_kept_while_it_only_waits_in_the_cloud_it_stays(gen1: Removal) -> None:
    gen1.fill(4)
    await gen1.know()
    gen1.item(1)["waiting"] = True
    with while_running(gen1, gen1.sync, "copy_intact", 1):
        assert await gen1.refused(album_id=1) == "picture_kept"
    assert gen1.map.kept == {1}


async def test_a_confirmed_delete_the_cloud_refuses_leaves_the_mark(rig: Removal) -> None:
    rig.fill(4)
    await rig.know()
    await keep(rig, 1)
    rig.frame.release_error = ApiCommandError(500, "x")
    with pytest.raises(ApiCommandError):
        await rig.delete(album_id=1, kept_too=True)
    assert (rig.map.kept, rig.map.pending) == ({1}, set())


async def test_a_copy_kept_while_the_other_one_goes_is_not_reported_as_waiting(
    rig: Removal,
) -> None:
    rig.fill(4)
    await rig.know()
    image_id = rig.map.entries[1]["image_id"]
    rig.map.entries[3]["image_id"] = image_id
    intact = rig.sync.copy_intact

    async def then_kept(album_id: int) -> bool:
        if album_id == 1:  # the newer copy is gone already
            await keep(rig, 1)
        return await intact(album_id)

    with patch.object(rig.sync, "copy_intact", then_kept):
        assert (await rig.delete(image_id=image_id)).state == "done"
    assert (rig.ids(), rig.map.kept, rig.map.pending) == ([1, 2, 4], {1}, set())


async def test_the_mark_of_an_upload_taken_back_goes_to_the_older_copy(rig: Removal) -> None:
    rig.fill(4)
    await rig.know()
    image_id = rig.map.entries[2]["image_id"]
    rig.map.entries[4]["image_id"] = image_id
    await keep(rig, 4)
    await rig.map.taken_back(4, image_id)
    assert (rig.map.kept, rig.map.wanted) == ({2}, {})
    await rig.map.taken_back(2, image_id)
    assert (rig.map.kept, list(rig.map.wanted)) == (set(), [image_id])


@pytest.mark.parametrize("command", ["release_image", "forget_image"])
async def test_once_the_command_is_out_it_cannot_be_kept(rig: Removal, command: str) -> None:
    rig.fill(4)
    await rig.know()
    real, answers = getattr(rig.app, command), []

    async def sent(*args: Any) -> Any:
        with pytest.raises(ServiceValidationError) as err:
            await keep(rig, 1)
        answers.append(err.value.translation_key)
        return await real(*args)

    with patch.object(rig.app, command, sent):
        assert (await rig.delete(album_id=1)).state == "done"
    assert answers == ["keep_too_late"]
    assert (rig.ids(), rig.map.kept, rig.map.going) == ([2, 3, 4], set(), set())
    await keep(rig, 2)
    assert rig.map.kept == {2}


async def test_a_waiting_delete_does_not_come_back_once_the_picture_is_kept(
    gen1: Removal,
) -> None:
    gen1.fill(4)
    await gen1.know()
    gen1.map.pending = {1}
    with while_running(gen1, gen1.app, "wake_frame", 1):
        await sweep(gen1)
    assert (gen1.map.kept, gen1.map.pending) == ({1}, set())
    await keep(gen1, 1, on=False)
    await sweep(gen1)
    assert gen1.ids() == [1, 2, 3, 4]


@pytest.mark.parametrize("by", ["album_id", "image_id"])
async def test_a_kept_picture_one_listing_misses_is_refused_all_the_same(
    rig: Removal, by: str
) -> None:
    rig.fill(4)
    await rig.know()
    await keep(rig, 1)
    pick = {by: 1 if by == "album_id" else rig.map.entries[1]["image_id"]}
    album, rig.frame.album = rig.frame.album, []
    assert await rig.refused(**pick) == "picture_kept"
    assert (rig.map.kept, rig.map.pending) == ({1}, set())
    # Asked and confirmed: it waits for the frame and is not kept any more.
    assert (await rig.delete(**pick, kept_too=True)).state == "pending"
    assert (rig.map.kept, rig.map.pending) == (set(), {1})
    rig.frame.album = album
    await sweep(rig)
    assert rig.ids() == [2, 3, 4]


async def test_a_confirmed_delete_that_is_cut_off_leaves_the_mark(rig: Removal) -> None:
    rig.fill(4)
    await rig.know()
    await keep(rig, 1)

    async def cut_off(_album_id: int) -> bool:
        raise asyncio.CancelledError

    with patch.object(rig.sync, "copy_intact", cut_off), pytest.raises(asyncio.CancelledError):
        await rig.delete(album_id=1, kept_too=True)
    await rig.reload()
    assert (rig.map.kept, rig.map.pending) == ({1}, set())


async def test_a_confirmed_delete_a_sleeping_frame_puts_off_ends_the_mark(gen1: Removal) -> None:
    gen1.fill(4)
    await gen1.know()
    await keep(gen1, 1)
    gen1.frame.asleep = True
    assert (await gen1.delete(album_id=1, kept_too=True)).state == "pending"
    assert (gen1.map.kept, gen1.map.pending) == (set(), {1})
    gen1.frame.asleep = False
    gen1.map.quiet_until = None
    await sweep(gen1)
    assert gen1.ids() == [2, 3, 4]


async def test_keeping_the_older_copy_marks_the_newest(rig: Removal) -> None:
    rig.fill(4)
    await rig.know()
    rig.map.entries[3]["image_id"] = rig.map.entries[1]["image_id"]
    await keep(rig, 1)
    assert rig.map.kept == {3}


async def test_a_mark_that_moves_to_a_waiting_entry_ends_its_delete(rig: Removal) -> None:
    rig.fill(4)
    await rig.know()
    await keep(rig, 1)
    rig.map.pending = {2}
    await rig.map.repoint(rig.map.entries[2]["image_id"], rig.map.entries[1]["image_id"])
    assert (rig.map.kept, rig.map.pending) == ({2}, set())


async def test_the_wish_for_a_picture_takes_no_second_place(rig: Removal) -> None:
    rig.fill(9)
    await rig.know()
    for album_id in range(1, 7):
        await keep(rig, album_id)
    image_id = rig.map.entries[7]["image_id"]
    await rig.map.want(image_id)
    entry = kept_entry(rig.runtime, rig.id)
    assert entry is not None
    assert (entry["coming"], entry["taken"]) == ([image_id], 7)
    await keep(rig, 7)
    assert (len(rig.map.kept), rig.map.wanted, rig.map.spoken_for) == (7, {}, 7)


async def test_the_panel_hears_when_a_place_is_taken_or_free_again(rig: Removal) -> None:
    rig.fill(2)
    await rig.know()
    told: list[Any] = []
    with patch(
        "custom_components.artframe_studio.frame_sync_map.async_notify_changed",
        lambda _hass, _topic, _data: told.append(rig.map.spoken_for),
    ):
        await rig.map.want("new")
        await rig.map.save()
        await rig.map.unwant(["new"])
    assert told == [1, 0]


async def test_kept_again_during_a_confirmed_delete_it_stays(rig: Removal) -> None:
    """The person agreed to end the mark they saw, not one made after it."""
    rig.fill(4)
    await rig.know()
    await keep(rig, 1)
    with kept_once_noted(rig, 1):
        assert await rig.refused(album_id=1, kept_too=True) == "picture_kept"
    assert (rig.ids(), rig.map.kept, rig.map.pending) == ([1, 2, 3, 4], {1}, set())


async def test_a_deleted_picture_cannot_be_kept_any_more(rig: Removal) -> None:
    rig.fill(4)
    await rig.know()
    await rig.delete(album_id=1)
    with pytest.raises(ServiceValidationError) as refused:
        await keep(rig, 1)
    assert refused.value.translation_key == "delete_not_found"
    assert rig.map.kept == set()


async def test_a_refused_delete_gives_no_place_back_that_is_taken(rig: Removal) -> None:
    rig.fill(9)
    await rig.know()
    for album_id in range(1, 8):
        await keep(rig, album_id)
    rig.frame.release_error = ApiCommandError(500, "x")
    with kept_once_noted(rig, 8), pytest.raises(ApiCommandError):
        await rig.delete(album_id=1, kept_too=True)
    assert rig.map.kept == set(range(2, 9))


async def test_a_refused_delete_gives_the_mark_back_on_a_frame_that_takes_fewer(
    rig: Removal,
) -> None:
    rig.fill(9)
    await rig.know()
    for album_id in range(1, 8):
        await keep(rig, album_id)
    rig.map.slots = 8
    assert rig.map.most_kept == 5
    rig.frame.release_error = ApiCommandError(500, "x")
    with pytest.raises(ApiCommandError):
        await rig.delete(album_id=1, kept_too=True)
    assert (rig.map.kept, rig.map.pending) == (set(range(1, 8)), set())


async def test_a_place_taken_on_a_frame_that_takes_fewer_is_not_given_back(rig: Removal) -> None:
    rig.fill(9)
    await rig.know()
    for album_id in range(1, 8):
        await keep(rig, album_id)
    rig.map.slots = 8
    rig.frame.release_error = ApiCommandError(500, "x")

    async def others_change() -> None:
        for album_id in (2, 3):
            await keep(rig, album_id, on=False)
        await rig.map.want("new")

    rig.frame.before_delete = others_change
    with pytest.raises(ApiCommandError):
        await rig.delete(album_id=1, kept_too=True)
    assert (rig.map.kept, list(rig.map.wanted)) == ({4, 5, 6, 7}, ["new"])


@pytest.mark.parametrize("by", ["album_id", "image_id"])
@pytest.mark.parametrize("older", [True, False])
async def test_deletion_is_allowed_for_a_mark_the_latest_listing_missed(
    rig: Removal, by: str, older: bool
) -> None:
    rig.fill(4)
    await rig.know()
    image_id = rig.map.entries[3]["image_id"]
    if older:
        rig.map.entries[1]["image_id"] = image_id
    await keep(rig, 3)
    rig.map.note_gone(3)
    assert rig.map.kept_images() == [image_id]
    pick = {"image_id": image_id} if by == "image_id" else {"album_id": 1 if older else 3}
    answer = await async_set_kept(rig.runtime, rig.id, **pick, keep=False)
    assert (answer["kept"], rig.map.kept_images()) == (0, [])


async def test_allowing_deletion_ends_the_wish_as_well(rig: Removal) -> None:
    rig.fill(4)
    await rig.know()
    there = rig.map.entries[1]["image_id"]
    for image_id in (there, "on its way"):
        await rig.map.want(image_id)
    for image_id in (there, "on its way"):
        await async_set_kept(rig.runtime, rig.id, image_id=image_id, keep=False)
    assert rig.map.wanted == {}
    await rig.map.want(there)
    await keep(rig, 1, on=False)
    assert rig.map.wanted == {}


async def test_two_sends_at_once_share_the_places(rig: Removal) -> None:
    rig.fill(1)
    await rig.know()
    save = rig.map.save

    async def slowly() -> None:
        await asyncio.sleep(0)
        await save()

    sends = [[f"{send}{n}" for n in range(5)] for send in "ab"]
    with patch.object(rig.map, "save", slowly):
        answers = await asyncio.gather(
            *(async_keep_sent(rig.runtime, [rig.id], ids, keep=True) for ids in sends),
            return_exceptions=True,
        )
    assert [getattr(a, "translation_key", None) for a in answers] == [None, "keep_limit"]
    assert sorted(rig.map.wanted) == sends[0]
