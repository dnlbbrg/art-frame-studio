"""Rewriting what a stored picture is made of: its facts, its optimised original, its tidy version.

The tidy (library_tidy) calls these one picture at a time; each one is a single atomic step, so a
run that stops or crashes between two steps leaves every picture whole.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
import hashlib
from pathlib import Path
from typing import Any

from PIL import Image

from .auto_title import is_auto_title
from .const import DISK_RESERVE_BYTES, FRAME_IMPORT_SOURCE, STARTER_SOURCE, TIDY_VERSION
from .decode_gate import pixel_count, run_gated
from .library_errors import DiskFullError, LibraryError
from .library_files import LibraryFiles
from .library_intake import optimise_original
from .library_io import write_atomic
from .library_titles import title_input
from .models import LibraryImage
from .runtime import async_notify_library


@dataclass(frozen=True, slots=True)
class Rewritten:
    """What optimising one original did (or would do): its size before and after."""

    before: int
    after: int
    kept: bool


def _digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class LibraryRewrite(LibraryFiles):
    """Steps of the tidy that change one picture's record or original."""

    def tidy_pending(self) -> int:
        """Return how many live pictures are not at the current tidy version (starters excluded)."""
        return sum(
            1
            for i in self._images.values()
            if i.trashed_at is None and i.source != STARTER_SOURCE and i.tidy < TIDY_VERSION
        )

    def apart_pairs(self) -> set[tuple[str, str]]:
        """Return the pairs of pictures a person kept apart (each sorted)."""
        return set(self._apart)

    async def set_auto_title(self, image_id: str, title: str) -> LibraryImage:
        """Store a title the integration wrote (place and date); it may be rewritten later.

        A title a person typed since the plan was made stays: it is checked again here, on the
        current record under the lock. The panel is told like for any other change.
        """
        async with self._lock:
            image = self._require(image_id)
            if not is_auto_title(title_input(image, {})):
                return image
            async with self._rollback(image_id):
                self._images[image_id] = replace(image, title=title, title_auto=True)
                await self._persist(image_id)
        async_notify_library(self._hass, "upsert", [image_id])
        return self._images[image_id]

    async def set_facts(self, image_id: str, **facts: Any) -> LibraryImage:
        """Store look, capture time, place or tidy version of a picture (one persist)."""
        async with self._lock:
            image = self._require(image_id)
            async with self._rollback(image_id):
                self._images[image_id] = replace(image, **facts)
                await self._persist(image_id)
            return self._images[image_id]

    async def mark_tidied(self, image_ids: list[str]) -> None:
        """Put pictures at the current tidy version, one persist for all."""
        async with self._lock:
            ids = [i for i in image_ids if i in self._images]
            async with self._rollback(*ids):
                for image_id in ids:
                    self._images[image_id] = replace(self._images[image_id], tidy=TIDY_VERSION)
                await self._persist(*ids)

    def _settle_original(self, image_id: str) -> tuple[str, int, int] | None:
        """Make the folder hold one original again after a crash; return what to adopt, if any.

        Two originals: the one the record names stays. One original the record does not name,
        on a picture the tidy has not finished: a write that was cut short before its record
        was saved, adopted as the picture's original (hash, width and height).
        """
        image = self._images[image_id]
        paths = sorted(self._dir(image_id).glob("original.*"))
        if len(paths) > 1:
            named = [p for p in paths if _digest(p) == image.sha256]
            if len(named) != 1:
                raise LibraryError(
                    f"Originals of {image_id} do not match the record", "original_damaged"
                )
            for path in paths:
                if path != named[0]:
                    path.unlink()
            return None
        if not paths or image.tidy >= TIDY_VERSION:
            return None
        sha = _digest(paths[0])
        if sha == image.sha256:
            return None
        with Image.open(paths[0]) as stored:
            return sha, *stored.size

    async def _adopt(self, image_id: str, adopted: tuple[str, int, int]) -> None:
        sha, width, height = adopted
        async with self._lock:
            image = self._require(image_id)
            received = [
                h for h in dict.fromkeys([*image.received_sha256, image.sha256]) if h != sha
            ]
            async with self._rollback(image_id):
                self._images[image_id] = replace(
                    image, sha256=sha, received_sha256=received, width=width, height=height
                )
                self._by_sha[sha] = image_id
                await self._persist(image_id)

    def _write_original(self, image_id: str, data: bytes, ext: str) -> None:
        folder = self._dir(image_id)
        old = list(folder.glob("original.*"))
        write_atomic(folder / f"original.{ext}", data)
        for path in old:
            if path.name != f"original.{ext}":
                path.unlink()

    async def _record_original(
        self, image_id: str, stored: tuple[bytes, str, int, int] | None
    ) -> bool:
        """Write the new original and its record in one step; False while a delivery holds it.

        ``stored`` is bytes, extension, width and height, None for a picture that stays as it is
        and only gets its tidy version.
        """
        async with self._lock:
            if self._pins.get(image_id):
                return False
            current = self._require(image_id)
            changes: dict[str, Any] = {"tidy": TIDY_VERSION}
            if stored is not None:
                data, ext, width, height = stored
                await self._hass.async_add_executor_job(self._write_original, image_id, data, ext)
                sha = hashlib.sha256(data).hexdigest()
                received = dict.fromkeys([*current.received_sha256, current.sha256])
                changes |= {
                    "sha256": sha,
                    "received_sha256": [h for h in received if h != sha],
                    "width": width,
                    "height": height,
                }
            async with self._rollback(image_id):
                self._images[image_id] = replace(current, **changes)
                if "sha256" in changes:
                    self._by_sha[changes["sha256"]] = image_id
                await self._persist(image_id)
        return True

    async def optimise_stored(self, image_id: str, *, write: bool) -> Rewritten | None:
        """Store a picture's original as ``optimise_original`` makes it; None while it is pinned.

        Without ``write`` nothing changes and the result is what the write would give. Raises
        DiskFullError when the new file would leave less than the reserve, LibraryError or
        InvalidImageError for an original that cannot be read. A frame copy or a starter picture is
        never touched (the frame sync checks the copy's checksum).
        """
        image = self._require(image_id)
        if image.source in (FRAME_IMPORT_SOURCE, STARTER_SOURCE):
            raise LibraryError(f"The original of {image_id} is never re-encoded")
        if write:
            if self._pins.get(image_id):
                return None
            if adopted := await self._hass.async_add_executor_job(self._settle_original, image_id):
                await self._adopt(image_id, adopted)
        data = await self.original_bytes(image_id)
        new, ext, width, height, kept = await run_gated(
            self._hass, pixel_count(data), optimise_original, data
        )
        result = Rewritten(len(data), len(data) if kept else len(new), kept)
        if not write:
            return result
        if not kept:
            free = await self._hass.async_add_executor_job(self.free_bytes)
            if free - len(new) < DISK_RESERVE_BYTES:
                raise DiskFullError(f"Only {free} bytes free, the library keeps a reserve")
        stored = None if kept else (new, ext, width, height)
        return result if await self._record_original(image_id, stored) else None
