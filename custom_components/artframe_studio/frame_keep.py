"""Keeping a picture on a frame or allowing its deletion again, for the panel and the action."""

from __future__ import annotations

from collections.abc import Collection
from typing import TYPE_CHECKING, Any

from homeassistant.exceptions import ServiceValidationError

from .const import DOMAIN
from .frame_delete_chosen import require_delete
from .models import Capability

if TYPE_CHECKING:
    from .frame_sync_map import SyncMap
    from .runtime import ArtFrameRuntime


def _refused(key: str, **placeholders: str) -> ServiceValidationError:
    return ServiceValidationError(
        translation_domain=DOMAIN,
        translation_key=key,
        translation_placeholders=placeholders or None,
    )


def _full(runtime: ArtFrameRuntime, device_id: str) -> ServiceValidationError:
    most = runtime.syncs[device_id].map.most_kept
    return _refused("keep_limit", frame=runtime.frames[device_id].name, most=str(most))


def kept_entry(runtime: ArtFrameRuntime, device_id: str) -> dict[str, Any] | None:
    """Return what the panel knows about a frame's kept pictures; None: it can keep none."""
    sync = runtime.syncs.get(device_id)
    if runtime.app is None or sync is None:
        return None
    if not runtime.frames[device_id].supports(Capability.DELETE):
        return None
    sync_map = sync.map
    return {
        "image_ids": sync_map.kept_images(),
        # Sent to be kept and not there yet: each has its place already.
        "coming": sorted(sync_map.wanted),
        "taken": sync_map.spoken_for,
        "most": sync_map.most_kept,
    }


def _check_room(runtime: ArtFrameRuntime, device_id: str, image_ids: Collection[str]) -> None:
    """Refuse when the frame cannot keep these pictures as well."""
    require_delete(runtime, device_id)
    if not runtime.syncs[device_id].map.can_want(image_ids):
        raise _full(runtime, device_id)


async def async_keep_sent(
    runtime: ArtFrameRuntime, device_ids: Collection[str], image_ids: Collection[str], *, keep: bool
) -> None:
    """Note whether pictures about to be sent stay on their frames, or refuse for all of them."""
    for device_id in device_ids if keep else ():
        _check_room(runtime, device_id, image_ids)
    maps = [runtime.syncs[d].map for d in device_ids if d in runtime.syncs]
    if not keep:
        for sync_map in maps:
            await sync_map.unwant(image_ids)
        return
    # All noted before the first save: another send must find the places taken.
    for sync_map in maps:
        sync_map.note_wishes(image_ids)
    for sync_map in maps:
        await sync_map.save()


async def async_not_sent(runtime: ArtFrameRuntime, pairs: Collection[tuple[str, str]]) -> None:
    """Free the places of pictures no delivery was queued for; ``pairs`` are image and frame."""
    for image_id, device_id in pairs:
        if (sync := runtime.syncs.get(device_id)) is not None:
            sync.map.sending.discard(image_id)
            await sync.map.unwant([image_id])


def _answer(sync_map: SyncMap) -> dict[str, Any]:
    return {"kept": len(sync_map.kept), "most_kept": sync_map.most_kept}


async def async_set_kept(
    runtime: ArtFrameRuntime,
    device_id: str,
    *,
    album_id: int | None = None,
    image_id: str | None = None,
    keep: bool,
) -> dict[str, Any]:
    """Keep one picture of a frame or let it go. Returns how many are kept and can be.

    Changes nothing on the frame itself. Like deleting it needs the app account: without it
    nobody knows what the frame holds.
    """
    require_delete(runtime, device_id)
    sync_map = runtime.syncs[device_id].map
    if image_id is not None:
        album_id = sync_map.newest_entry(image_id)
    elif album_id not in sync_map.entries:
        # The panel lists the frame's album, which can be ahead of the copies in the library.
        raise _refused("keep_not_copied")
    else:
        image_id = sync_map.entries[album_id]["image_id"]
    there = album_id is not None and not sync_map.left(album_id)
    if not keep:
        marked = sync_map.kept_entries(image_id)
        if not (there or marked or image_id in sync_map.wanted):
            raise _refused("delete_not_found")
        await sync_map.let_go(marked)
        # It may be on its way to be kept: that ends too, whether an older copy is there or not.
        await sync_map.unwant([image_id])
        return _answer(sync_map)
    # The latest listing came without it, or it was deleted just now.
    if album_id is None or not there or sync_map.newest_entry(image_id) is None:
        raise _refused("delete_not_found")
    if sync_map.newest_copy(album_id) in sync_map.going:
        raise _refused("keep_too_late")
    if not await sync_map.keep(album_id):
        raise _full(runtime, device_id)
    return _answer(sync_map)
