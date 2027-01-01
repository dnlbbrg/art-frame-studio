"""What the frame's own memory means for the sync map: which picture a stored index stands for.

An index is a random number that can be given out again, so a stored one stands for a picture only
while the map can tell which: a picture that was seen on the frame under it, with no gap in the
listings since it left the album. Everything else is unknown, and an unknown picture is never
touched.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import replace
from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Any

from homeassistant.util import dt as dt_util

from .api.app_frame import STORAGE_SLOTS, FrameStorage
from .frame_kept import KeptMixin

if TYPE_CHECKING:
    from .models import AlbumEntry

# An album entry counts as gone from the frame after this many listings without it.
MISSING_LISTINGS = 2
# After this long without a listing a number may have changed hands unseen.
LISTING_GAP = timedelta(hours=2)
# After this long without a storage reading the frame may show another picture.
READING_LASTS = timedelta(hours=2)
# The album can call a picture waiting a little longer than the frame holds it.
UNKNOWN_AFTER = timedelta(hours=1)
# A frame that did not answer a release is left alone this long, then twice as long each time.
# Less than an hour, so one silence does not cost the next change of an hourly slideshow.
QUIET_FIRST = timedelta(minutes=50)
QUIET_MOST = timedelta(days=1)
# A frame can stop taking pictures although it reports free slots. Measured on 2026-12-23: one
# with three pictures ignored every wake until a release made room. Asked anew after this long.
SLOTS_LAST = timedelta(days=7)


def _read_time(value: str | None) -> datetime | None:
    return datetime.fromisoformat(value) if value else None


class StoredMixin(KeptMixin):
    """The part of ``SyncMap`` about stored indexes, the display and unfinished deletes."""

    entries: dict[int, dict[str, Any]]

    if TYPE_CHECKING:

        async def save(self) -> None:
            """Write the map."""

    def _init_stored(self) -> None:
        # Stored indexes no record or album entry explained when they were first seen.
        self.unknown: set[int] = set()
        # Stored indexes only a waiting picture carries, and since when.
        self.unclear: dict[int, datetime] = {}
        # Album entries whose delete the frame has not carried out yet.
        self.pending: set[int] = set()
        self._init_kept()
        # The last selected index the frame really held: what its panel shows while a newer
        # choice is still waiting in the cloud.
        self.shown: int | None = None
        # The storage as last read, and when this run read it.
        self.storage: FrameStorage | None = None
        self.storage_at: datetime | None = None
        # The last listing with pictures in it.
        self.listed_at: datetime | None = None
        # Releases in a row without an answer, and until when nothing is asked again.
        self.unanswered = 0
        self.quiet_until: datetime | None = None
        # The index of the last release without an answer: once the frame drops it, it answered.
        self.quiet_index: int | None = None
        self.was_offline = False
        # How many pictures the frame takes when that is fewer than it reports, and since when.
        self.slots: int | None = None
        self.slots_at: datetime | None = None
        # When this run last saw a picture leave the frame, so a slot was free then.
        self.freed_at: datetime | None = None
        self.swept_at: datetime | None = None

    def _load_stored(self, data: dict[str, Any]) -> None:
        self.unknown = {int(i) for i in data.get("unknown", [])}
        self.unclear = {
            int(i): datetime.fromisoformat(since) for i, since in data.get("unclear", {}).items()
        }
        self.pending = {int(i) for i in data.get("pending", [])}
        self._load_kept(data)
        self.shown = data.get("shown")
        if storage := data.get("storage"):
            stored = storage["stored"]
            held = None if stored is None else frozenset(map(int, stored))
            twice = frozenset(map(int, storage.get("twice", [])))
            self.storage = FrameStorage(int(storage["selected"]), held, twice)
        self.listed_at = _read_time(data.get("listed_at"))
        self.unanswered = int(data.get("unanswered", 0))
        self.quiet_until = _read_time(data.get("quiet_until"))
        self.quiet_index = data.get("quiet_index")
        self.was_offline = bool(data.get("was_offline"))
        self.slots, self.slots_at = data.get("slots"), _read_time(data.get("slots_at"))

    def memory(self) -> dict[str, Any]:
        """Return what the frame held when last read, for the diagnostics. Numbers, no serials."""
        return {
            **self._stored_data(),
            "wanted": len(self.wanted),
            "read_at": self.storage_at and self.storage_at.isoformat(),
            "on_frame": sum(1 for r in self.entries.values() if r.get("on_frame")),
        }

    def _stored_data(self) -> dict[str, Any]:
        return {
            "unknown": sorted(self.unknown),
            "unclear": {str(i): since.isoformat() for i, since in self.unclear.items()},
            "pending": sorted(self.pending),
            **self._kept_data(),
            "shown": self.shown,
            "storage": self.storage
            and {
                "selected": self.storage.selected,
                "stored": None if self.storage.stored is None else sorted(self.storage.stored),
                "twice": sorted(self.storage.twice),
            },
            "listed_at": self.listed_at and self.listed_at.isoformat(),
            "unanswered": self.unanswered,
            "quiet_until": self.quiet_until and self.quiet_until.isoformat(),
            "quiet_index": self.quiet_index,
            "was_offline": self.was_offline,
            "slots": self.slots,
            "slots_at": self.slots_at and self.slots_at.isoformat(),
        }

    def left(self, album_id: int) -> bool:
        """Return True when enough listings in a row came without this entry."""
        record = self.entries.get(album_id)
        return record is None or record.get("missing", 0) >= MISSING_LISTINGS

    def see_album(self, album: list[AlbumEntry]) -> None:
        """Take over the numbers of a listing; an empty one may be a failed reply and says nothing.

        A picture outside the album gives its number up when the frame holds a newer one under it,
        or when nobody looked for a while: the number may have changed hands twice since.
        """
        if not album:
            return
        now = dt_util.utcnow()
        gap = self.listed_at is None or now - self.listed_at > LISTING_GAP
        self.listed_at = now
        listed = {e.album_id: e for e in album}
        taken = {e.image_index for e in album if e.on_frame}
        self.unclear = {i: since for i, since in self.unclear.items() if i not in taken}
        for album_id, record in self.entries.items():
            if entry := listed.get(album_id):
                record.update(image_index=entry.image_index, on_frame=entry.on_frame)
            elif gap or record.get("image_index") in taken:
                record["image_index"] = None

    def limited(self, storage: FrameStorage) -> FrameStorage:
        """Return the reading with the number of pictures this frame really takes.

        A frame that holds more than that, or was not asked for long, counts as sound again.
        """
        if self.slots is None or self.slots_at is None:
            return storage
        if storage.taken > self.slots or dt_util.utcnow() - self.slots_at > SLOTS_LAST:
            self.slots = self.slots_at = None
            return storage
        return replace(storage, slots=min(self.slots, STORAGE_SLOTS))

    async def note_full(self, storage: FrameStorage) -> None:
        """Note that the frame takes no more pictures than it holds now."""
        self.slots, self.slots_at = storage.taken, dt_util.utcnow()
        self.storage = self.limited(storage)
        await self.save()

    def see_storage(self, storage: FrameStorage) -> bool:
        """Take over a storage reading. Returns True when something to save changed.

        A picture that left both the album and the frame gives its number back, so a later picture
        with the same number is never taken for it. That also ends a delete waiting for it.
        """
        if self.storage and (self.storage.stored or frozenset()) - (storage.stored or frozenset()):
            self.freed_at = dt_util.utcnow()
        changed = storage != self.storage
        self.storage, self.storage_at = storage, dt_util.utcnow()
        if storage.stored is None:
            return changed
        before = (self.shown, set(self.unknown), self.unclear)
        for album_id, record in self.entries.items():
            index = record.get("image_index")
            if index is not None and index not in storage.stored and self.left(album_id):
                record["image_index"], changed = None, True
                self.pending.discard(album_id)
        if self.quiet_index is not None and self.quiet_index not in storage.stored:
            # The frame carried the release out after the last look: that is its answer.
            self.unanswered, self.quiet_until, self.quiet_index = 0, None, None
            changed = True
        self.unknown &= storage.stored
        self.unclear = {i: since for i, since in self.unclear.items() if i in storage.stored}
        if storage.selected in storage.stored:
            self.shown = storage.selected
        elif self.shown not in storage.stored:
            self.shown = None
        return changed or before != (self.shown, self.unknown, self.unclear)

    @property
    def recently_read(self) -> bool:
        """Return True while the last storage reading is recent; one of an earlier run never is."""
        read_at = self.storage_at
        return read_at is not None and dt_util.utcnow() - read_at <= READING_LASTS

    def explained(self, index: int, album: Iterable[AlbumEntry]) -> bool:
        """Return True when a picture seen on the frame under this number accounts for it.

        An entry that still waits in the cloud does not: the frame held the number before it.
        """
        return index not in self.unknown and (
            any(e.on_frame and e.image_index == index for e in album)
            or any(self.entries[a].get("on_frame") for a in self.holders(index))
        )

    def unexplained(self, storage: FrameStorage, album: list[AlbumEntry]) -> set[int]:
        """Return the stored indexes nothing accounts for and that are not noted as unknown yet."""
        return {
            i
            for i in (storage.stored or ())
            if i not in self.unknown and not self.explained(i, album)
        }

    def note_unknown(self, storage: FrameStorage, album: list[AlbumEntry]) -> None:
        """Note what nothing accounts for as unknown, for as long as the frame holds it.

        When a waiting picture carries the number, the frame may just have taken that one and the
        album not know it yet: that counts as unknown only once it lasts.
        """
        now = dt_util.utcnow()
        carried = {e.image_index for e in album}
        for index in self.unexplained(storage, album):
            waiting = index in carried or self.holders(index)
            if waiting and now - self.unclear.setdefault(index, now) < UNKNOWN_AFTER:
                continue
            self.unknown.add(index)
            self.unclear.pop(index, None)

    def holders(self, index: int) -> list[int]:
        """Return the recorded album entries that have this index, oldest first."""
        return sorted(a for a, r in self.entries.items() if r.get("image_index") == index)

    async def free_index(self, index: int) -> None:
        """Give the index of a removed picture back: from now on it can stand for another one."""
        for album_id in self.holders(index):
            self.entries[album_id]["image_index"] = None
        await self.save()

    async def note_answer(self, *, answered: bool, index: int | None = None) -> None:
        """Note whether the frame let go; one that did not is asked again later and later."""
        if answered and not self.unanswered:
            return
        self.unanswered = 0 if answered else self.unanswered + 1
        self.quiet_until = None
        self.quiet_index = None if answered else index
        if not answered:
            wait = min(QUIET_FIRST * 2 ** min(self.unanswered - 1, 5), QUIET_MOST)
            self.quiet_until = dt_util.utcnow() + wait
        await self.save()

    async def note_online(self, *, online: bool) -> None:
        """Note an offline frame; once it is back its silence counts no more."""
        if online != self.was_offline:
            return
        self.was_offline = not online
        if online:
            self.unanswered, self.quiet_until, self.quiet_index = 0, None, None
            self.slots = self.slots_at = None  # it may have been restarted
        await self.save()

    @property
    def quiet(self) -> bool:
        """Return True while the frame is left alone after a release it did not answer."""
        return self.quiet_until is not None and dt_util.utcnow() < self.quiet_until

    def on_display(self, storage: FrameStorage, album: Iterable[AlbumEntry]) -> set[int]:
        """Return the indexes that count as on display: nothing of them is ever deleted.

        The selected picture, and while the frame does not hold that one yet the last selected one
        it did hold. Without knowing that one it is the newest picture the frame holds.
        """
        stored = storage.stored
        shown = {storage.selected} - {0}
        if storage.selected and (stored is None or storage.selected in stored):
            return shown
        if stored is not None and self.shown in stored:
            assert self.shown is not None
            return shown | {self.shown}
        ages: dict[int, int | None] = {e.album_id: e.image_index for e in album}
        if stored is not None:
            # Only a picture seen on the frame can be the one it holds under that number.
            ages = {a: r.get("image_index") for a, r in self.entries.items() if r.get("on_frame")}
            ages |= {e.album_id: e.image_index for e in album if e.on_frame}
            ages = {a: i for a, i in ages.items() if i in stored - self.unknown}
        held = {a: i for a, i in ages.items() if i}
        return shown | ({held[max(held)]} if held else set())

    def marks(self, album: list[AlbumEntry]) -> list[dict[str, Any]]:
        """Return for each album entry whether it can be deleted, by the last storage reading."""
        shown = self.on_display(self.storage, album) if self.storage is not None else set()
        return [
            {
                "pending": e.album_id in self.pending,
                "kept": e.album_id in self.kept,
                "deletable": "on_display" if e.image_index in shown else "yes",
            }
            for e in album
        ]
