"""Deleting the picture a person or an automation picked, for the panel command and the action."""

from __future__ import annotations

from dataclasses import dataclass
import logging
import random
from typing import TYPE_CHECKING, Literal

from homeassistant.exceptions import ServiceValidationError

from .api.errors import ApiError
from .const import DOMAIN
from .frame_delete import FrameRemoval, RemovalError, Removed
from .models import AlbumEntry, Capability, log_id

if TYPE_CHECKING:
    from .runtime import ArtFrameRuntime

_LOGGER = logging.getLogger(__name__)


@dataclass(frozen=True, slots=True)
class Pick:
    """Which picture to delete: exactly one of the three is set."""

    album_id: int | None = None
    image_id: str | None = None
    which: Literal["oldest", "newest", "random"] | None = None
    # A person was asked and wants a kept picture gone as well.
    kept_too: bool = False


class _ChosenDelete(FrameRemoval):
    """One delete a person or an automation asked for."""

    async def run(self, pick: Pick) -> Removed:
        """Find the picked entries in a fresh listing and remove them."""
        # The numbers before the listing, which gives one up when another picture has it now.
        self.kept_too = pick.kept_too
        indexes = {a: r.get("image_index") or 0 for a, r in self._map.entries.items()}
        album = await self.album()
        if pick.which is not None:
            return await self.remove(await self._by_age(pick.which, album))
        if pick.album_id is not None:
            known = [pick.album_id] if pick.album_id in indexes else []
            entries = [e for e in album if e.album_id == pick.album_id]
        else:
            known = [a for a, r in self._map.entries.items() if r["image_id"] == pick.image_id]
            entries = [e for e in album if e.album_id in known]
        # One listing may miss a kept picture, so what the map knows counts as well.
        concerned = [*known, *(e.album_id for e in entries)]
        self._spare_kept(concerned)
        self.kept_too = self._map.holds_kept(concerned)
        if not entries:
            if not known:
                raise RemovalError("delete_not_found")
            return await self._unlisted(max(known), indexes[max(known)], album)
        if len(entries) > 1:
            # A picture sent several times goes as a whole or not at all.
            storage = await self.storage()
            for entry in entries:
                if entry.image_index in self._map.on_display(storage, album):
                    raise RemovalError("picture_on_display")
        # Each mark ends as its delete is noted, so one that fails or is cut off before stays kept.
        return await self._remove_all(entries)

    async def _remove_all(self, entries: list[AlbumEntry]) -> Removed:
        """Remove every entry. Once one went, a refused one stays pending for the sweep."""
        last: Removed | None = None
        pending = False
        for entry in entries:
            try:
                last = await self.remove(entry)
            except ApiError as err:
                if last is None:
                    raise
                _LOGGER.debug("Another copy on %s stays for now: %s", log_id(self._id), err)
                await self._settle(entry.album_id, pending=True)
                pending = pending or entry.album_id in self._map.pending
            else:
                pending = pending or last.state == "pending"
        assert last is not None
        return Removed(last.index, last.album, "pending" if pending else "done")

    async def _by_age(
        self, which: Literal["oldest", "newest", "random"], album: list[AlbumEntry]
    ) -> AlbumEntry:
        entries = sorted(
            (e for e in album if e.album_id not in self._map.pending), key=lambda e: e.album_id
        )
        if entries and not (entries := [e for e in entries if e.album_id not in self._map.kept]):
            raise RemovalError("only_kept")
        if which == "random":
            shown = self._map.on_display(await self.storage(), album)
            free = [e for e in entries if e.image_index not in shown]
            if entries and not free:
                raise RemovalError("picture_on_display")
            entries = free
        if not entries:
            raise RemovalError("delete_not_found")
        if which == "random":
            return random.choice(entries)
        return entries[0 if which == "oldest" else -1]


def _refused(key: str, **placeholders: str) -> ServiceValidationError:
    return ServiceValidationError(
        translation_domain=DOMAIN,
        translation_key=key,
        translation_placeholders=placeholders or None,
    )


def require_delete(runtime: ArtFrameRuntime, device_id: str) -> None:
    """Refuse a frame whose pictures cannot be listed or deleted."""
    if runtime.app is None:
        raise _refused("delete_needs_app")
    frame = runtime.frames[device_id]
    if not frame.supports(Capability.DELETE):
        raise _refused("unsupported_for_frame", frame=frame.name)


async def async_delete_chosen(runtime: ArtFrameRuntime, device_id: str, pick: Pick) -> Removed:
    """Delete the picked picture of one frame; a refusal is a translated error."""
    require_delete(runtime, device_id)
    assert runtime.app is not None
    sync = runtime.syncs[device_id]
    async with sync.frame_lock:
        try:
            return await _ChosenDelete(runtime.app, sync, runtime.frames[device_id]).run(pick)
        except RemovalError as err:
            raise _refused(err.key) from err


async def async_read_storage(runtime: ArtFrameRuntime, device_id: str) -> None:
    """Read what is on display for the album view; the view works without it."""
    sync, frame = runtime.syncs.get(device_id), runtime.frames[device_id]
    if runtime.app is None or sync is None or not frame.supports(Capability.DELETE):
        return
    try:
        await FrameRemoval(runtime.app, sync, frame).storage()
    except ApiError as err:
        _LOGGER.debug("Storage of %s not read: %s", log_id(device_id), err)
