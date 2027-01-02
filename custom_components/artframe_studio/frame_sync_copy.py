"""Landing one downloaded album picture in the library, and the errors of copying it."""

from __future__ import annotations

import hashlib
import logging
from typing import TYPE_CHECKING

from .const import FRAME_IMPORT_SOURCE
from .frame_dedupe import frame_copy_twin, library_twin
from .library_errors import LibraryError
from .library_titles import title_frame_copy

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from .delivery import DeliveryQueue
    from .library import Library
    from .models import FrameOrigin


_LOGGER = logging.getLogger(__name__)


class FrameSyncError(Exception):
    """An album entry could not be copied into the library."""


class DiskFullSyncError(FrameSyncError):
    """The server is below its disk reserve, so the copy was refused."""


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


async def copy_intact(hass: HomeAssistant, library: Library, image_id: str) -> bool:
    """Return True when the original on disk still has the checksum the library recorded."""
    try:
        data = await library.original_bytes(image_id)
        recorded = library.image(image_id).sha256
    except (LibraryError, OSError) as err:
        _LOGGER.warning("The library copy %s cannot be read: %s", image_id, err)
        return False
    return await hass.async_add_executor_job(_sha256, data) == recorded


async def land_picture(
    hass: HomeAssistant,
    library: Library,
    queue: DeliveryQueue | None,
    raw: bytes,
    stored: bytes,
    *,
    title: str | None,
    origin: FrameOrigin,
    link: bool,
    strict: bool,
) -> str:
    """Link a library picture or the one frame copy it shows, else store the upright copy.

    ``raw`` is the buffer as the frame holds it, ``stored`` the same turned upright. A
    delivery of ours comes first (``queue``); a frame copy must be protected when ``strict``.
    Without ``link`` a library picture counts only when it has a protected backup already, so a
    picture sent again and again is backed up once.
    Returns the library image id. Raises FrameSyncError when the stored bytes do not match
    the checksum the library recorded.
    """
    mounting = origin.mounting
    if strict and queue:
        await queue.claim_upload(stored, origin.album_id)
    twin = await queue.delivered_image_for(stored) if link and queue else None
    twin = twin or await library_twin(hass, library, stored)
    if twin is not None and (link or library.backup_of(twin) is not None):
        await library.add_origin(twin, origin)
        return twin
    twin = await frame_copy_twin(hass, library, stored, protected=strict)
    if twin is not None:
        await library.add_origin(twin, origin)
        return twin
    added: list[str] = []
    image = await library.add(
        stored,
        title=title,
        source=FRAME_IMPORT_SOURCE,
        protected=True,
        origin=origin,
        frame_buffer=raw if mounting else None,
        on_new=lambda new: added.append(new.id),
    )
    # The checksum covers the bytes actually stored (the upright copy), not the download. A picture
    # that duplicates were merged into answers their bytes through ``received_sha256``.
    digest = await hass.async_add_executor_job(_sha256, stored)
    if digest != image.sha256 and digest not in image.received_sha256:
        raise FrameSyncError(f"checksum mismatch for album image {origin.album_id}")
    if image.id in added:  # only a copy stored just now: a known picture is the tidy's to settle
        await title_frame_copy(hass, library, image.id)
    return image.id
