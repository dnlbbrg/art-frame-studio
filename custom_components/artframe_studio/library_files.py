"""Bytes of one image: original, thumbnail, display copy and the variants sent to frames."""

from __future__ import annotations

import asyncio
from dataclasses import replace
import io
import logging
from pathlib import Path
import re
from typing import Literal
from weakref import WeakValueDictionary

from homeassistant.core import HomeAssistant
from PIL import Image

from .const import PROCESSING_VERSION
from .decode_gate import run_gated
from .imaging_color import needs_normalising
from .library_errors import LibraryError
from .library_hints import hints_from_bytes
from .library_index import LibraryIndex
from .library_io import DISPLAY_EDGE, decode, small_rgb, write_atomic
from .models import FrameInfo, LibraryImage

_LOGGER = logging.getLogger(__name__)
_VARIANT_KEY = re.compile(r"[0-9a-f]{64}")


def _stamp(path: Path) -> tuple[Path, int, int] | None:
    """Return what tells a file from its replacement (path, inode, mtime), None when gone."""
    try:
        stat = path.stat()
    except OSError:
        return None
    return path, stat.st_ino, stat.st_mtime_ns


class LibraryFiles(LibraryIndex):
    """The files below an image's folder."""

    def __init__(self, hass: HomeAssistant, root: Path) -> None:
        """Create the library; call ``load`` before use."""
        super().__init__(hass, root)
        # One render per picture at a time: a second request waits and finds the file.
        self._display_locks: WeakValueDictionary[str, asyncio.Lock] = WeakValueDictionary()

    def _original_path(self, image_id: str) -> Path:
        for path in self._dir(image_id).glob("original.*"):
            return path
        raise LibraryError(f"Original of {image_id} is missing", "original_damaged")

    def _read_original(self, image_id: str) -> bytes:
        return self._original_path(image_id).read_bytes()

    async def original_path(self, image_id: str) -> Path:
        """Return the path of the stored original, for streaming it."""
        self._require(image_id)
        return await self._hass.async_add_executor_job(self._original_path, image_id)

    def _rebuild_renders(self, image_id: str) -> tuple[str, bool] | None:
        """Make the thumbnail again when the original has colour data the first one lost.

        Returns its colour hints, None when the original is plain or cannot be read. The display
        copy is dropped and made again on the next request.
        """
        try:
            path = self._original_path(image_id)
            with Image.open(path) as raw:
                if not needs_normalising(raw):
                    return None
            thumb = decode(path.read_bytes())[3]
        except (LibraryError, OSError) as err:
            _LOGGER.debug("Kept the thumbnail of %s: %s", image_id, err)
            return None
        folder = self._dir(image_id)
        write_atomic(folder / "thumb.webp", thumb)
        (folder / "display.webp").unlink(missing_ok=True)
        return hints_from_bytes(thumb)

    async def _ensure_renders(self, image_id: str) -> None:
        """Rebuild the thumbnail and display copy of a picture made before PROCESSING_VERSION.

        Only pictures whose header shows a profile, transparency or 16-bit grey are rebuilt, one
        at a time through the decode gate and on first use, so a start never decodes the library.
        """
        image = self._require(image_id)
        if image.render_version >= PROCESSING_VERSION:
            return
        async with self._render_lock:
            fresh = self._images.get(image_id)
            if fresh is None or fresh.render_version >= PROCESSING_VERSION:
                return
            hints = await run_gated(
                self._hass, fresh.width * fresh.height, self._rebuild_renders, image_id
            )
            async with self._lock:
                current = self._images.get(image_id)
                if current is None:
                    return
                current = replace(current, render_version=PROCESSING_VERSION)
                if hints:
                    current = replace(current, avg_color=hints[0], edge_light=hints[1])
                self._images[image_id] = current
                await self._hass.async_add_executor_job(self._write_sidecar, current)

    async def thumb_bytes(self, image_id: str) -> bytes:
        """Return the WebP thumbnail."""
        self._require(image_id)
        await self._ensure_renders(image_id)
        return await self._hass.async_add_executor_job(
            (self._dir(image_id) / "thumb.webp").read_bytes
        )

    async def thumb_path(self, image_id: str) -> Path:
        """Return the path of the current WebP thumbnail, for an attachment."""
        self._require(image_id)
        await self._ensure_renders(image_id)
        return self._dir(image_id) / "thumb.webp"

    def _cached_display(self, image_id: str) -> bytes | None:
        try:
            return (self._dir(image_id) / "display.webp").read_bytes()
        except FileNotFoundError:
            return None

    def _display(self, image_id: str) -> bytes:
        """Return display.webp, rendering it from the original when it is missing.

        A turn of a frame copy replaces the original and only then removes display.webp. A render
        that read the old original would write it after that removal, so the original is checked
        again after the write: when it changed, the file is dropped and the picture rendered anew.
        """
        if (cached := self._cached_display(image_id)) is not None:
            return cached
        path = self._dir(image_id) / "display.webp"
        for _attempt in range(3):
            original = self._original_path(image_id)
            before = _stamp(original)
            with Image.open(original) as raw:
                out = io.BytesIO()
                small_rgb(raw, DISPLAY_EDGE).save(out, "WEBP", quality=85)
            data = out.getvalue()
            write_atomic(path, data)
            if before is not None and _stamp(self._original_path(image_id)) == before:
                return data
            path.unlink(missing_ok=True)
        return data

    async def display_bytes(self, image_id: str) -> bytes:
        """Return the 1200 px WebP the panel shows large, made once and cached.

        The render waits for the decode budget, and parallel requests for one picture render once.
        """
        image = self._require(image_id)
        await self._ensure_renders(image_id)
        cached = await self._hass.async_add_executor_job(self._cached_display, image_id)
        if cached is not None:
            return cached
        lock = self._display_locks.get(image_id)
        if lock is None:
            lock = self._display_locks[image_id] = asyncio.Lock()
        async with lock:
            data: bytes = await run_gated(
                self._hass, image.width * image.height, self._display, image_id
            )
            return data

    async def original_bytes(self, image_id: str) -> bytes:
        """Return the original file."""
        self._require(image_id)
        return await self._hass.async_add_executor_job(self._read_original, image_id)

    def _make_variant(
        self, image: LibraryImage, frame: FrameInfo, fit: Literal["cover", "contain"]
    ) -> tuple[str, bytes]:
        # PLC0415: the imaging stack loads on the first variant only, not with the library module.
        from .imaging_recipe import effective_recipe  # noqa: PLC0415
        from .imaging_variant import prepare_variant, variant_geometry, variant_key  # noqa: PLC0415

        # Portrait frames get 1200x1600, landscape frames 1600x1200 (the cloud turns it).
        target, turn = variant_geometry(frame.mounting)
        aspect = "3:4" if frame.mounting in (0, 180) else "4:3"
        edit = effective_recipe(image.edit, aspect)
        key = variant_key(
            image.sha256,
            target,
            frame.mounting,
            image.focal,
            fit,
            frame.contain_background,
            frame.mat_percent,
            image.adjustments,
            frame.model,
            edit,
        )
        path = self._dir(image.id) / "variants" / f"{key}.jpg"
        try:
            return key, path.read_bytes()
        except FileNotFoundError:
            pass
        data = prepare_variant(
            self._read_original(image.id),
            target,
            turn,
            image.focal,
            fit,
            frame.contain_background,
            frame.mat_percent,
            image.adjustments,
            edit,
        )
        path.parent.mkdir(exist_ok=True)
        write_atomic(path, data)
        return key, data

    def _read_variant(self, image_id: str, key: str) -> bytes | None:
        if not _VARIANT_KEY.fullmatch(key):
            return None
        try:
            return (self._dir(image_id) / "variants" / f"{key}.jpg").read_bytes()
        except FileNotFoundError:
            return None

    async def sent_variant(self, image_id: str, key: str) -> bytes | None:
        """Return the cached bytes of a variant made earlier under ``key``, None when gone.

        A new render of the same picture can differ (the processing version moved on), so what
        was sent is read back by its key and never made again.
        """
        self._require(image_id)
        data: bytes | None = await self._hass.async_add_executor_job(
            self._read_variant, image_id, key
        )
        return data

    async def variant(
        self, image: LibraryImage, frame: FrameInfo, fit: Literal["cover", "contain"]
    ) -> tuple[str, bytes]:
        """Return the variant key and JPEG bytes for a frame, cached on disk."""
        self._require(image.id)
        result: tuple[str, bytes] = await run_gated(
            self._hass, image.width * image.height, self._make_variant, image, frame, fit
        )
        return result
