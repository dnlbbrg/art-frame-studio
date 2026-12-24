"""The one merge path: duplicates fold into the best picture, every reference follows.

Callers are the tidy and the start merge of frame copies (``auto=True``, a person's "keep both"
wins) and the panel's merge command (``auto=False``, a person's decision wins). The record
changes are ``LibraryAbsorb``'s; this module orders the steps and moves what lives outside the
library: the frame sync maps, the delivery queues and the rotation scheduler.
"""

from __future__ import annotations

from dataclasses import dataclass, field
import logging
from typing import TYPE_CHECKING

from .library_dupes import dupe_input, keeper_order
from .library_errors import LibraryError
from .runtime import async_notify_changed, async_notify_library

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from .library import Library
    from .runtime import ArtFrameRuntime

_LOGGER = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class MergeResult:
    """What a merge did: who stayed, who went to the trash, who was left alone and why."""

    keeper_id: str
    trashed_ids: list[str] = field(default_factory=list)
    # A delivery holds them; nothing changed for them.
    held_ids: list[str] = field(default_factory=list)
    # Automatic merges only: a person kept the pair apart; nothing changed for them.
    apart_ids: list[str] = field(default_factory=list)


async def merge_pictures(
    hass: HomeAssistant,
    rt: ArtFrameRuntime,
    image_ids: list[str],
    *,
    keeper_id: str | None = None,
    auto: bool,
) -> MergeResult:
    """Merge the pictures into ``keeper_id``, else into the first of the keeper order.

    Per loser: albums, origins, text, edit, hashes and variants go to the keeper, the loser goes
    to the trash (a protected frame copy stays protected: the frame's backup), then the frame
    sync maps, the delivery queues and the scheduler point at the keeper. Every step can repeat,
    the journal in the library index lets a cut short merge finish (``complete_pending_merges``).
    Raises LibraryError for an unknown picture or a keeper outside ``image_ids`` or in the trash.
    A keeper that goes to the trash while the merge runs ends it there: the losers not yet
    folded stay live.
    """
    library = rt.library
    images = [library.image(i) for i in dict.fromkeys(image_ids)]
    if keeper_id is None:
        live = [dupe_input(i) for i in images if i.trashed_at is None]
        if not live:
            raise LibraryError("Nothing to merge: every picture is in the trash", "image_in_trash")
        keeper_id = keeper_order(live)[0].id
    elif keeper_id not in {i.id for i in images} or library.image(keeper_id).trashed_at:
        raise LibraryError(
            f"Keeper {keeper_id} is not among the live pictures to merge", "image_in_trash"
        )
    result = MergeResult(keeper_id)
    for loser_id in (i.id for i in images if i.id != keeper_id):
        if library.pinned(loser_id):
            result.held_ids.append(loser_id)
        elif not await library.begin_merge(loser_id, keeper_id, auto=auto):
            result.apart_ids.append(loser_id)
        else:
            try:
                absorbed = await library.absorb(keeper_id, loser_id)
            except LibraryError:
                await library.end_merge(loser_id)
                if _keeper_gone(library, keeper_id):
                    # A person deleted it meanwhile: no later copy follows it into the trash.
                    break
                raise
            if not absorbed:
                await library.end_merge(loser_id)
                result.held_ids.append(loser_id)
                continue
            await _repoint(rt, loser_id, keeper_id)
            await library.end_merge(loser_id)
            result.trashed_ids.append(loser_id)
            async_notify_library(hass, "upsert", [keeper_id])
            # "trashed" drops the loser from the panel's live views and refreshes the "Von Rahmen"
            # counts.
            async_notify_library(hass, "trashed", [loser_id])
            async_notify_changed(hass, "albums")
    return result


def _keeper_gone(library: Library, keeper_id: str) -> bool:
    try:
        return library.image(keeper_id).trashed_at is not None
    except LibraryError:
        return True


async def _repoint(rt: ArtFrameRuntime, loser_id: str, keeper_id: str) -> None:
    for sync in rt.syncs.values():
        await sync.repoint(loser_id, keeper_id)
    # No await from here on: the queues and the scheduler change in one go.
    for queue in rt.queues.values():
        queue.repoint_image(loser_id, keeper_id)
    rt.scheduler.repoint_image(loser_id, keeper_id)


async def complete_pending_merges(hass: HomeAssistant, rt: ArtFrameRuntime) -> int:
    """Finish the merges a restart cut short; return how many are done now.

    A journal entry whose picture was purged meanwhile is dropped, so is one whose pair a person
    kept apart since (the replay is automatic: a person's merge cleared the pair when it began).
    One whose loser a delivery holds stays for the next start.
    """
    library = rt.library
    done = 0
    for loser_id, keeper_id in library.pending_merges().items():
        try:
            result = await merge_pictures(
                hass, rt, [keeper_id, loser_id], keeper_id=keeper_id, auto=True
            )
        except LibraryError as err:
            _LOGGER.debug("Dropped the merge of %s into %s: %s", loser_id, keeper_id, err)
            await library.end_merge(loser_id)
            continue
        if result.apart_ids:
            # A person kept the pair apart since the merge was cut short: that decision stands.
            await library.end_merge(loser_id)
        done += len(result.trashed_ids)
    return done
