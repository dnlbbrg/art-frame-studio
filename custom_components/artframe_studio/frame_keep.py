"""Keeping a picture on a frame or allowing its deletion again, for the panel and the action."""

from __future__ import annotations

from collections.abc import Collection
from typing import TYPE_CHECKING, Any

from homeassistant.exceptions import ServiceValidationError

from .const import DOMAIN
from .frame_delete_chosen import require_delete
from .models import Capability, DeliveryPhase

if TYPE_CHECKING:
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
        "taken": sync_map.spoken_for,
        "most": sync_map.most_kept,
    }


async def _check_room(runtime: ArtFrameRuntime, device_id: str, image_ids: Collection[str]) -> None:
    """Refuse when the frame cannot keep these pictures as well."""
    require_delete(runtime, device_id)
    sync_map = runtime.syncs[device_id].map
    # Newest last: a picture that gave way to another one before it arrived does not come.
    ends = {d.image_id: d.phase for d in runtime.queues[device_id].history()}
    gone = (DeliveryPhase.REPLACED, DeliveryPhase.CANCELLED)
    await sync_map.unwant([i for i in sync_map.wanted if ends.get(i) in gone])
    if not sync_map.can_want(image_ids):
        raise _full(runtime, device_id)


async def async_keep_sent(
    runtime: ArtFrameRuntime, device_ids: Collection[str], image_ids: Collection[str], *, keep: bool
) -> None:
    """Note whether pictures about to be sent stay on their frames, or refuse for all of them."""
    for device_id in device_ids if keep else ():
        await _check_room(runtime, device_id, image_ids)
    for device_id in device_ids:
        if (sync := runtime.syncs.get(device_id)) is None:
            continue
        if not keep:
            await sync.map.unwant(image_ids)
            continue
        for image_id in image_ids:
            await sync.map.want(image_id)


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
    if album_id is None or album_id not in sync_map.entries or sync_map.left(album_id):
        raise _refused("delete_not_found")
    if not keep:
        await sync_map.let_go([album_id])
    elif not await sync_map.keep(album_id):
        raise _full(runtime, device_id)
    return {"kept": len(sync_map.kept), "most_kept": sync_map.most_kept}
