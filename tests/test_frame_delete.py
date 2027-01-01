"""Deleting one chosen picture from a frame: only with a verified copy, never the one on display."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
import re
from typing import Any
from unittest.mock import patch

import pytest

from custom_components.artframe_studio import frame_delete, frame_delete_chosen
from custom_components.artframe_studio.api.errors import (
    ApiAuthError,
    ApiBudgetError,
    ApiError,
    ApiUnavailableError,
)

from .frame_sync_support import (
    frame_counted_fetch,  # noqa: F401
    frame_downloads,  # noqa: F401
    frame_library,  # noqa: F401
    imports,
)
from .removal_support import (
    Removal,
    removal_gen1,  # noqa: F401
    removal_gen2,  # noqa: F401
    removal_rig,  # noqa: F401
)

LOST = ApiUnavailableError("reply lost")


async def test_the_chosen_picture_goes_and_its_copy_stays(rig: Removal) -> None:
    rig.fill(4)
    index = rig.index(2)
    removed = await rig.delete(album_id=2)
    assert removed.wire() == {"deleted_index": index, "remaining": 3, "state": "done"}
    assert (rig.frame.released, rig.frame.forgotten) == ([index], [index])
    assert rig.ids() == [1, 3, 4]
    assert rig.frame.public_deletes == 0
    assert index not in rig.frame.stored()
    [copy] = await imports(rig.library)  # only the named picture had to be copied
    assert copy.protected
    assert rig.map.pending == set()


async def test_the_copy_is_complete_before_anything_is_sent(rig: Removal) -> None:
    rig.fill(2)
    seen: list[int] = []

    async def check() -> None:
        seen.append(len([i for i in await imports(rig.library) if i.protected]))

    rig.frame.before_delete = check
    await rig.delete(album_id=1)
    assert seen == [1]


async def test_a_backup_that_cannot_be_made_keeps_the_picture(rig: Removal, aioclient_mock) -> None:
    rig.fill(2)
    aioclient_mock.clear_requests()
    aioclient_mock.get(re.compile(".*"), status=404)
    assert await rig.refused(album_id=1) == "backup_failed"


async def test_a_full_disk_keeps_the_picture(rig: Removal) -> None:
    rig.fill(2)
    with patch.object(rig.library, "free_bytes", return_value=0):
        assert await rig.refused(album_id=1) == "disk_full"


async def test_a_damaged_copy_keeps_the_picture(rig: Removal) -> None:
    rig.fill(2)
    await rig.know()
    rig.damage(1)
    assert await rig.refused(album_id=1) == "backup_failed"


async def test_a_missing_file_keeps_the_picture(rig: Removal) -> None:
    rig.fill(2)
    await rig.know()
    rig.library._original_path(rig.map.protected_copy(1)).unlink()
    assert await rig.refused(album_id=1) == "backup_failed"


async def test_the_picture_on_display_stays(rig: Removal) -> None:
    rig.fill(3)
    assert await rig.refused(album_id=3) == "picture_on_display"
    assert await rig.refused(which="newest") == "picture_on_display"
    assert rig.map.pending == set()


async def test_a_picture_shown_only_during_the_backup_stays(rig: Removal) -> None:
    rig.fill(3)
    real = rig.sync.import_entries

    async def then_shown(entries: Any, *, strict: bool) -> None:
        await real(entries, strict=strict)
        rig.frame.displayed = rig.item(1)["key"]

    with patch.object(rig.sync, "import_entries", then_shown):
        assert await rig.refused(album_id=1) == "picture_on_display"


@pytest.mark.parametrize("pick", [{"album_id": 99}, {"image_id": "nope"}])
async def test_a_picture_nobody_knows_is_not_found(rig: Removal, pick: dict[str, Any]) -> None:
    rig.fill(2)
    assert await rig.refused(**pick) == "delete_not_found"


async def test_an_empty_frame_has_no_oldest_picture(rig: Removal) -> None:
    for which in ("oldest", "newest", "random"):
        assert await rig.refused(which=which) == "delete_not_found"


async def test_a_picture_already_gone_is_done_and_a_reused_index_is_left_alone(
    rig: Removal,
) -> None:
    rig.fill(3)
    await rig.know()
    index = rig.index(1)
    rig.frame.album.remove(rig.item(1))
    rig.item(2)["index"] = index  # a newer picture got the number
    removed = await rig.delete(album_id=1)
    assert (removed.state, len(removed.album)) == ("done", 2)
    assert (rig.frame.released, rig.frame.forgotten) == ([], [])


async def test_an_index_that_changed_hands_during_the_backup_is_not_sent(rig: Removal) -> None:
    rig.fill(3)
    real = rig.sync.import_entries

    async def then_replaced(entries: Any, *, strict: bool) -> None:
        await real(entries, strict=strict)
        index = rig.index(1)
        rig.frame.album.remove(rig.item(1))
        rig.item(2)["index"] = index

    with patch.object(rig.sync, "import_entries", then_replaced):
        assert (await rig.delete(album_id=1)).state == "done"
    assert rig.ids() == [2, 3]
    assert (rig.frame.released, rig.frame.forgotten) == ([], [])


async def test_index_zero_is_never_sent(rig: Removal) -> None:
    rig.fill(2)
    rig.item(1)["index"] = 0
    assert await rig.refused(album_id=1) == "delete_not_found"


async def test_an_index_two_entries_share_is_never_sent(rig: Removal) -> None:
    rig.fill(3)
    rig.item(1)["index"] = rig.index(2)
    assert await rig.refused(album_id=1) == "backup_failed"


async def _same_picture_twice(rig: Removal) -> str:
    rig.fill(4)
    await rig.know()
    image_id = rig.sync.library_copy(1)[0]
    await rig.sync.repoint(rig.sync.library_copy(3)[0], image_id)
    return image_id


async def test_an_image_on_the_frame_twice_goes_completely(rig: Removal) -> None:
    image_id = await _same_picture_twice(rig)
    removed = await rig.delete(image_id=image_id)
    assert (removed.state, len(removed.album), rig.ids()) == ("done", 2, [2, 4])


async def test_an_image_on_display_in_one_place_stays_in_all(rig: Removal) -> None:
    image_id = await _same_picture_twice(rig)
    rig.frame.displayed = rig.item(3)["key"]
    assert await rig.refused(image_id=image_id) == "picture_on_display"


async def test_age_is_the_album_id_not_the_index(rig: Removal) -> None:
    rig.fill(4)
    rig.item(1)["index"], rig.item(2)["index"] = 240, 1
    await rig.delete(which="oldest")
    assert rig.ids() == [2, 3, 4]


async def test_random_never_picks_the_picture_on_display(rig: Removal) -> None:
    rig.fill(3)
    await rig.delete(which="random")
    await rig.delete(which="random")
    assert rig.ids() == [3]
    assert await rig.refused(which="random") == "picture_on_display"


async def test_a_sleeping_gen1_frame_leaves_the_delete_pending(gen1: Removal) -> None:
    gen1.fill(3)
    gen1.frame.asleep = True
    index = gen1.index(1)
    waits: list[float] = []

    async def pause(seconds: float) -> None:
        waits.append(seconds)

    with patch("custom_components.artframe_studio.frame_delete._pause", pause):
        removed = await gen1.delete(album_id=1)
    assert removed.wire() == {"deleted_index": index, "remaining": 3, "state": "pending"}
    assert waits == [5, 10, 20]
    assert gen1.frame.forgotten == []  # the album must not lose what the frame still holds
    await gen1.reload()
    assert gen1.map.pending == {1}
    # "oldest" goes on with the next one instead of asking for the same again
    gen1.frame.asleep = False
    await gen1.delete(which="oldest")
    assert gen1.ids() == [1, 3]
    # and asking for it again finishes it
    assert (await gen1.delete(album_id=1)).state == "done"
    assert gen1.map.pending == set()


async def test_a_lost_release_reply_is_settled_by_the_storage(gen1: Removal) -> None:
    gen1.fill(2)
    gen1.frame.lose_release_reply = True
    assert (await gen1.delete(album_id=1)).state == "done"
    assert len(gen1.frame.released) == 1


async def test_a_lost_release_reply_on_gen2_forgets_nothing(gen2: Removal) -> None:
    """No storage list tells whether the frame took it, so the cloud keeps the entry."""
    gen2.fill(2)
    gen2.frame.lose_release_reply = True
    assert (await gen2.delete(album_id=1)).state == "pending"
    assert (len(gen2.frame.released), gen2.frame.forgotten) == (1, [])
    assert gen2.map.pending == {1}


async def test_a_lost_forget_reply_is_settled_by_the_album(rig: Removal) -> None:
    rig.fill(2)
    rig.frame.lose_delete_reply = True
    assert (await rig.delete(album_id=1)).state == "done"
    assert len(rig.frame.forgotten) == 1


@pytest.mark.parametrize(
    "error", [ApiError("190"), ApiAuthError("signed out"), ApiBudgetError("x")]
)
async def test_a_refused_release_is_an_error_and_not_pending(rig: Removal, error) -> None:
    rig.fill(2)
    rig.frame.release_error = error
    with pytest.raises(ApiError):
        await rig.delete(album_id=1)
    assert rig.map.pending == set()
    assert rig.ids() == [1, 2]


async def test_an_unread_storage_stops_the_delete(rig: Removal) -> None:
    """Without it nobody knows what is on display (the request cap answers like this too)."""
    rig.fill(2)
    rig.frame.storage_error = LOST
    with pytest.raises(ApiUnavailableError):
        await rig.delete(album_id=1)
    assert (rig.frame.released, rig.frame.forgotten) == ([], [])


async def test_a_gen1_frame_without_a_storage_list_stops_the_delete(gen1: Removal) -> None:
    gen1.fill(2)
    gen1.frame.generation = 2  # the reply lacks the list
    with pytest.raises(ApiError):
        await gen1.delete(album_id=1)
    assert gen1.frame.released == []


async def test_a_restart_between_release_and_forget_stays_pending(gen1: Removal) -> None:
    gen1.fill(2)

    async def killed(device_id: str, index: int) -> None:
        raise asyncio.CancelledError

    with patch.object(gen1.app, "forget_image", killed), pytest.raises(asyncio.CancelledError):
        await gen1.delete(album_id=1)
    await gen1.reload()
    assert gen1.map.pending == {1}


async def test_a_waiting_picture_is_only_dropped_in_the_cloud(gen1: Removal) -> None:
    gen1.fill(3)
    gen1.item(1)["waiting"] = True
    assert (await gen1.delete(album_id=1)).state == "done"
    assert gen1.frame.released == []
    assert gen1.ids() == [2, 3]


async def test_a_number_the_frame_uses_for_an_unknown_picture_is_not_released(
    gen1: Removal,
) -> None:
    gen1.fill(3)
    await gen1.know()
    gen1.item(1)["waiting"] = True
    gen1.frame.stranded = {gen1.index(1)}
    gen1.map.unknown = {gen1.index(1)}
    assert await gen1.refused(album_id=1) == "backup_failed"


async def test_a_waiting_picture_shares_its_number_with_one_left_behind(gen1: Removal) -> None:
    """The release would drop the older picture too, so that one needs a sound copy as well."""
    gen1.fill(4)
    await gen1.know()
    index = gen1.index(1)
    gen1.frame.album.remove(gen1.item(1))
    gen1.frame.stranded = {index}
    gen1.item(2).update(index=index, waiting=True)
    gen1.damage(1)
    assert await gen1.refused(album_id=2) == "backup_failed"


async def test_two_deletes_of_one_frame_never_overlap(rig: Removal) -> None:
    rig.fill(4)
    running = 0

    async def alone() -> None:
        nonlocal running
        running += 1
        assert running == 1
        await asyncio.sleep(0)
        running -= 1

    rig.frame.before_delete = alone
    await asyncio.gather(rig.delete(album_id=1), rig.delete(album_id=2))
    assert rig.ids() == [3, 4]


@pytest.mark.parametrize("language", ["en", "de"])
def test_every_refusal_has_a_text(language: str) -> None:
    source = Path(frame_delete.__file__)
    code = "".join(
        Path(module.__file__).read_text(encoding="utf-8")
        for module in (frame_delete, frame_delete_chosen)
    )
    keys = set(re.findall(r'RemovalError\("(\w+)"\)', code))
    kept = {"picture_kept", "only_kept"}
    assert keys - kept == {"picture_on_display", "delete_not_found", "backup_failed", "disk_full"}
    path = source.parent / "translations" / f"{language}.json"
    texts = json.loads(path.read_text(encoding="utf-8"))["exceptions"]
    assert keys <= set(texts)


# ------------------------------------------------ the selected picture still waits (Gen 1)


def _select_waiting(rig: Removal, album_id: int) -> None:
    rig.item(album_id)["waiting"] = True
    rig.frame.selected = rig.index(album_id)


async def test_while_the_selected_picture_waits_the_last_shown_one_stays(gen1: Removal) -> None:
    gen1.fill(4)
    gen1.frame.displayed = gen1.item(2)["key"]
    await gen1.delete(album_id=1)  # reads the storage: 2 is on display
    _select_waiting(gen1, 4)
    assert await gen1.refused(album_id=2) == "picture_on_display"
    assert await gen1.refused(album_id=4) == "picture_on_display"
    await gen1.reload()
    assert await gen1.refused(album_id=2) == "picture_on_display"
    gen1.frame.displayed = None
    assert (await gen1.delete(album_id=3)).state == "done"


async def test_without_a_last_shown_picture_the_newest_stored_one_stays(gen1: Removal) -> None:
    gen1.fill(4)
    _select_waiting(gen1, 4)
    gen1.frame.displayed = None
    assert await gen1.refused(album_id=3) == "picture_on_display"
    assert await gen1.refused(album_id=4) == "picture_on_display"
    assert (await gen1.delete(album_id=2)).state == "done"


async def test_an_unknown_picture_is_not_mistaken_for_the_newest(gen1: Removal) -> None:
    gen1.fill(4)
    await gen1.know()
    gen1.item(3)["waiting"] = True
    gen1.frame.stranded = {gen1.index(3)}
    gen1.map.unknown = {gen1.index(3)}
    _select_waiting(gen1, 4)
    gen1.frame.displayed = None
    assert await gen1.refused(album_id=2) == "picture_on_display"


async def test_a_last_shown_picture_that_left_the_frame_counts_no_more(gen1: Removal) -> None:
    gen1.fill(4)
    gen1.map.shown = 254
    _select_waiting(gen1, 4)
    gen1.frame.displayed = None
    assert await gen1.refused(album_id=3) == "picture_on_display"
    assert gen1.map.shown is None
