"""Frame copies fold into the picture they show, at the start and after every frame backup."""

from __future__ import annotations

import io
from typing import Any

from homeassistant.core import HomeAssistant
from PIL import Image
from pytest_homeassistant.test_util.aiohttp import AiohttpClientMocker

from custom_components.artframe_studio.const import FRAME_IMPORT_SOURCE
from custom_components.artframe_studio.frame_dedupe import merge_frame_copies
from custom_components.artframe_studio.library import Library
from custom_components.artframe_studio.models import LibraryImage

from .fakes import pattern
from .frame_sync_support import (  # noqa: F401
    Side,
    frame_library,
    imports,
    merge_runtime,
    settle,
)


async def _copy(library: Library, seed: int, quality: int = 90) -> LibraryImage:
    """Add a frame copy of one picture; another quality makes other bytes of the same look."""
    out = io.BytesIO()
    Image.open(io.BytesIO(pattern(seed))).save(out, "JPEG", quality=quality)
    return await library.add(out.getvalue(), title=None, source=FRAME_IMPORT_SOURCE, protected=True)


async def _merge(hass: HomeAssistant, *sides: Side) -> int:
    return await merge_frame_copies(hass, merge_runtime(sides[0].library, *sides))


async def test_start_merge_goes_through_merge_pictures(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker, library: Library
) -> None:
    side = Side(hass, aioclient_mock, library, app=False)
    album = await library.create_album("Urlaub")
    keeper = await _copy(library, 31, 90)
    twin = await _copy(library, 31, 70)
    await library.set_image_albums(twin.id, [album.id])
    await library.set_album_cover(album.id, twin.id)
    assert await _merge(hass, side) == 1
    after = await library.get(keeper.id)
    assert twin.sha256 in after.received_sha256 and after.albums == [album.id]
    assert (await library.albums())[0].cover_image_id == keeper.id
    gone = await library.get(twin.id)
    assert gone.merged_into == keeper.id and gone.trashed_at and gone.protected
    assert library.backup_of(keeper.id) == twin.id and library.pending_merges() == {}


async def test_restored_merged_copy_is_not_merged_again_by_the_start_merge(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker, library: Library
) -> None:
    side = Side(hass, aioclient_mock, library, app=False)
    keeper = await _copy(library, 32, 90)
    twin = await _copy(library, 32, 70)
    assert await _merge(hass, side) == 1
    await library.restore(twin.id)
    assert await _merge(hass, side) == 0
    assert (await library.get(twin.id)).trashed_at is None
    assert (await library.get(keeper.id)).trashed_at is None


async def test_kept_apart_lookalike_copies_stay_apart(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    library: Library,
    hass_storage: dict[str, Any],
) -> None:
    side = Side(hass, aioclient_mock, library, app=False)
    one = await _copy(library, 33, 90)
    two = await _copy(library, 33, 70)
    await library.keep_apart(one.id, two.id)
    assert await _merge(hass, side) == 0
    assert library.count(view="trash") == 0
    # A pair kept apart is decided, not pending: the run counts as done.
    assert hass_storage["artframe_studio.frame_dedupe"]["data"] == {"merged_v3": True}


async def test_held_copy_sets_retry(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    library: Library,
    hass_storage: dict[str, Any],
) -> None:
    side = Side(hass, aioclient_mock, library, app=False)
    keeper = await _copy(library, 34, 90)
    twin = await _copy(library, 34, 70)
    library.pin(twin.id, "delivery")
    runtime = merge_runtime(library, side)
    assert await merge_frame_copies(hass, runtime) == 0
    assert "artframe_studio.frame_dedupe" not in hass_storage
    library.unpin(twin.id, "delivery")
    assert await merge_frame_copies(hass, runtime) == 1
    assert (await library.get(twin.id)).merged_into == keeper.id


async def _back_up(side: Side) -> None:
    """Copy the whole album the way a delivery to a full frame does before it deletes one."""
    side.coordinator._album_at = float("-inf")  # due, however long the machine is up
    await side.coordinator.async_refresh()
    assert side.coordinator.album is not None
    await side.sync.import_entries(side.coordinator.album, strict=True)
    await settle(side.hass)
    assert all(side.sync.has_entry(e.album_id, protected=True) for e in side.coordinator.album)


async def _delivered(side: Side, seed: int) -> tuple[LibraryImage, Image.Image]:
    """Add a wide library picture and return it with the cropped variant its frame received."""
    wide = io.BytesIO()
    Image.open(io.BytesIO(pattern(seed))).resize((1500, 1000)).save(wide, "JPEG", quality=95)
    image = await side.library.add(wide.getvalue(), title="mine", source="upload")
    _key, variant = await side.library.variant(image, side.info, "cover")
    return image, Image.open(io.BytesIO(variant)).convert("RGB")


def _cloud(picture: Image.Image, quality: int) -> bytes:
    out = io.BytesIO()
    picture.save(out, "JPEG", quality=quality)
    return out.getvalue()


async def test_backups_of_our_own_deliveries_never_show_up_as_second_pictures(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker, library: Library
) -> None:
    side = Side(hass, aioclient_mock, library)

    async def merge() -> None:
        await merge_frame_copies(hass, merge_runtime(library, side), force=True)

    side.sync.merge_copies = merge
    mine, variant = await _delivered(side, 41)
    side.frame.add(_cloud(variant, 70))
    side.frame.add(pattern(42), title="only on the frame")
    await _back_up(side)
    assert [i.title for i in await imports(library)] == ["only on the frame"]
    assert library.backup_of(mine.id) is not None
    assert (await library.get(mine.id)).trashed_at is None
    assert library.count(view="trash") == 1
    # The slideshow sends it again, the cloud encodes it anew: the one backup is enough.
    side.frame.add(_cloud(variant, 60))
    await _back_up(side)
    assert len(await imports(library)) == 1
    assert library.count(view="trash") == 1


async def test_copies_left_by_an_earlier_version_fold_in_at_the_next_start(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    library: Library,
    hass_storage: dict[str, Any],
) -> None:
    side = Side(hass, aioclient_mock, library)
    mine, variant = await _delivered(side, 43)
    side.frame.add(_cloud(variant, 70))
    await _back_up(side)
    assert len(await imports(library)) == 1
    hass_storage["artframe_studio.frame_dedupe"] = {
        "version": 1,
        "minor_version": 1,
        "key": "artframe_studio.frame_dedupe",
        "data": {"merged_v2": True},
    }
    assert await _merge(hass, side) == 1
    assert await imports(library) == []
    assert library.backup_of(mine.id) is not None
