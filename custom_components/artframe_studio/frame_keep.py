"""Keeping a picture on a frame or allowing its deletion again, for the panel and the action."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from homeassistant.exceptions import ServiceValidationError

from .const import DOMAIN
from .frame_delete_chosen import require_delete

if TYPE_CHECKING:
    from .runtime import ArtFrameRuntime


def _refused(key: str, **placeholders: str) -> ServiceValidationError:
    return ServiceValidationError(
        translation_domain=DOMAIN,
        translation_key=key,
        translation_placeholders=placeholders or None,
    )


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
        raise _refused(
            "keep_limit", frame=runtime.frames[device_id].name, most=str(sync_map.most_kept)
        )
    return {"kept": len(sync_map.kept), "most_kept": sync_map.most_kept}
