"""Folding a duplicate picture into its keeper: the record changes of a merge (library_merge).

``merge_pictures`` calls these in order for each loser; each one is idempotent, so a merge that
was cut short repeats safely from the start.
"""

from __future__ import annotations

from dataclasses import replace
from pathlib import PurePosixPath
import shutil
from typing import TYPE_CHECKING, Any
import unicodedata

from homeassistant.util import dt as dt_util

from .library_errors import LibraryError
from .library_index import LibraryIndex
from .library_origins import with_origin
from .models import LibraryImage

if TYPE_CHECKING:
    from pathlib import Path

# Two pictures of one shape: their aspect ratios differ by at most this much.
SAME_ASPECT = 0.02
# Facts a merge fills in when the keeper has none: when and where it was taken, who made it.
_FACTS = ("taken_at", "taken_subsec", "place", "credit", "original_name")


def typed_title(image: LibraryImage) -> bool:
    """Return True when a person wrote the title (not the integration, not the file name)."""
    if image.title_auto or not image.title:
        return False
    stem = PurePosixPath(image.original_name).stem if image.original_name else None
    clean = unicodedata.normalize("NFC", image.title).strip()
    return stem is None or clean != unicodedata.normalize("NFC", stem).strip()


def _plain(image: LibraryImage) -> bool:
    """Return True when a picture carries no edit, no adjustment and a centred focal point."""
    return image.edit is None and not image.adjustments and tuple(image.focal) == (0.5, 0.5)


def _move_variants(source: Path, target: Path) -> None:
    """Move every rendered frame variant of the loser to the keeper (an existing name stays)."""
    target.mkdir(parents=True, exist_ok=True)
    for path in source.glob("*.jpg"):
        if not (target / path.name).exists():
            shutil.move(path, target / path.name)


def _absorbed(keeper: LibraryImage, loser: LibraryImage) -> LibraryImage:
    """Return the keeper with the loser's origins, text, facts, edit and hashes (steps 5 to 8)."""
    origins = keeper.origins
    for origin in loser.origins:
        origins = with_origin(origins, origin)
    changes: dict[str, Any] = {"origins": origins}
    if not typed_title(keeper) and typed_title(loser):
        changes |= {"title": loser.title, "title_auto": False}
    if keeper.description is None:
        changes["description"] = loser.description
    # What the keeper lacks and the loser knows (a frame copy has no EXIF, no credit, no file name).
    for name in _FACTS:
        if getattr(keeper, name) is None and (value := getattr(loser, name)) is not None:
            changes[name] = value
    changes["tags"] = [*keeper.tags, *(t for t in loser.tags if t not in keeper.tags)]
    ratio = (keeper.width * loser.height) / (keeper.height * loser.width)
    if _plain(keeper) and not _plain(loser) and abs(ratio - 1) <= SAME_ASPECT:
        changes |= {"edit": loser.edit, "adjustments": loser.adjustments, "focal": loser.focal}
    seen = dict.fromkeys([*keeper.received_sha256, loser.sha256, *loser.received_sha256])
    changes["received_sha256"] = [h for h in seen if h != keeper.sha256]
    merged = replace(keeper, **changes)
    if typed_title(keeper) and not typed_title(merged):
        # The loser's file name equals the typed title: taking it over would make the title read
        # as the file name's, and the tidy would then replace it.
        changes.pop("original_name")
        merged = replace(keeper, **changes)
    return merged


class LibraryAbsorb(LibraryIndex):
    """The merge steps that change library records."""

    def pinned(self, image_id: str) -> bool:
        """Return True while a delivery holds the picture."""
        return bool(self._pins.get(image_id))

    def pending_merges(self) -> dict[str, str]:
        """Return the merges a restart cut short: loser id to keeper id."""
        return dict(self._merging)

    async def begin_merge(self, loser_id: str, keeper_id: str, *, auto: bool) -> bool:
        """Write the journal entry of a merge; False when an automatic merge meets a kept pair.

        A person's merge (``auto`` False) clears the kept apart pair: they decided it now.
        """
        async with self._lock:
            pair = (min(loser_id, keeper_id), max(loser_id, keeper_id))
            if pair in self._apart:
                if auto:
                    return False
                self._apart.discard(pair)
            self._merging[loser_id] = keeper_id
            await self._save_index()
            return True

    async def end_merge(self, loser_id: str) -> None:
        """Clear the journal entry once every step of the merge is done."""
        async with self._lock:
            if self._merging.pop(loser_id, None) is not None:
                await self._save_index()

    async def absorb(self, keeper_id: str, loser_id: str) -> bool:
        """Move albums, origins, text, edit, hashes and variants to the keeper, trash the loser.

        Protection never moves: the keeper keeps its own, a protected loser goes to the trash
        protected and stays the frame's backup. The loser keeps its album memberships, so a
        restore puts it back. Returns False, changing nothing, while a delivery holds the loser.
        Raises LibraryError, changing nothing, for a picture that is gone or a keeper in the trash
        (a person deleted it while the merge waited): no copy follows it there.
        """
        async with self._lock:
            keeper, loser = self._require(keeper_id), self._require(loser_id)
            if keeper.trashed_at is not None:
                raise LibraryError(
                    f"Keeper {keeper_id} went to the trash, nothing merged into it",
                    "image_in_trash",
                )
            if self.pinned(loser_id):
                return False
            await self._hass.async_add_executor_job(
                _move_variants, self.variants_dir(loser_id), self.variants_dir(keeper_id)
            )
            async with self._rollback(keeper_id, loser_id):
                for album_id in loser.albums:
                    album = self._albums[album_id]
                    ids = list(album.image_ids)
                    # The keeper takes the loser's place, or the earlier of the two places.
                    place = ids.index(loser_id)
                    if keeper_id not in ids:
                        ids.insert(place, keeper_id)
                    elif ids.index(keeper_id) > place:
                        ids.remove(keeper_id)
                        ids.insert(place, keeper_id)
                    cover = keeper_id if album.cover_image_id == loser_id else album.cover_image_id
                    self._albums[album_id] = replace(album, image_ids=ids, cover_image_id=cover)
                merged = _absorbed(keeper, loser)
                albums = [*keeper.albums, *(a for a in loser.albums if a not in keeper.albums)]
                self._images[keeper_id] = replace(merged, albums=albums)
                self._images[loser_id] = replace(
                    loser, trashed_at=loser.trashed_at or dt_util.utcnow(), merged_into=keeper_id
                )
                self._rebuild_sha_map()
                await self._persist(keeper_id, loser_id)
            return True
