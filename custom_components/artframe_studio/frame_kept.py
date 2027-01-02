"""The pictures of a frame its owner chose to keep: nothing makes room with them.

Noted by album entry, because a backup can point an entry at another library copy. A picture that
is sent again gets a new entry, so the mark follows the picture to its newest one. A picture that
is kept while it is sent has no entry yet: the wish waits for it.

Keeping takes no lock, so it answers at once. Whatever removes a picture therefore asks again right
before its command and notes the entry as ``going``: from then on it cannot be kept any more.
"""

from __future__ import annotations

from collections.abc import Collection
from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Any

from homeassistant.util import dt as dt_util

from .const import FRAME_ALBUM_LIMIT

# Always free to go: the picture on display, one on its way to it and one that makes room.
NEVER_KEPT = 3
# A sent picture that never arrived is forgotten after this long. Until then "Send again" keeps it.
WISH_LASTS = timedelta(days=1)


class KeptMixin:
    """The part of ``SyncMap`` about kept pictures."""

    entries: dict[int, dict[str, Any]]
    pending: set[int]
    slots: int | None

    if TYPE_CHECKING:

        async def save(self) -> None:
            """Write the map."""

        def left(self, album_id: int) -> bool:
            """Return True when enough listings in a row came without this entry."""

    def _init_kept(self) -> None:
        # Album entries the owner keeps, one for each picture.
        self.kept: set[int] = set()
        # Library images to keep once they arrive -> {"after": newest entry back then, "since"}.
        # An upload known by its look adds "entry": its backup can be a picture of its own.
        self.wanted: dict[str, dict[str, Any]] = {}
        # Library images whose send is still being queued: their wish belongs to no delivery yet.
        self.sending: set[str] = set()
        # Album entries a command is removing right now.
        self.going: set[int] = set()

    def _load_kept(self, data: dict[str, Any]) -> None:
        self.kept = {int(i) for i in data.get("kept", [])}
        self.wanted = {str(k): dict(v) for k, v in data.get("wanted", {}).items()}

    def _kept_data(self) -> dict[str, Any]:
        return {"kept": sorted(self.kept), "wanted": self.wanted}

    @property
    def most_kept(self) -> int:
        """Return how many pictures can be kept: some frames take fewer than they report."""
        return max(0, min(FRAME_ALBUM_LIMIT, self.slots or FRAME_ALBUM_LIMIT) - NEVER_KEPT)

    @property
    def spoken_for(self) -> int:
        """Return how many places are taken: kept pictures and those that come to be kept."""
        return len(self.kept) + len(self.wanted)

    def places(self) -> set[str]:
        """Return the library images that take a place: kept ones and those that come to be."""
        return {*self.kept_images(), *self.wanted}

    def kept_state(self) -> tuple[list[str], list[str], int]:
        """Return what the panel shows of it: kept images, those on their way and the limit."""
        return self.kept_images(), sorted(self.wanted), self.most_kept

    def kept_images(self) -> list[str]:
        """Return the library images of the kept pictures."""
        records = (self.entries.get(a) for a in sorted(self.kept))
        return list(dict.fromkeys(r["image_id"] for r in records if r))

    def newest_entry(self, image_id: str) -> int | None:
        """Return the newest listed album entry of a library image, None when it has none."""
        return max(
            (
                a
                for a, r in self.entries.items()
                if r["image_id"] == image_id and not r.get("missing")
            ),
            default=None,
        )

    def kept_entries(self, image_id: str) -> set[int]:
        """Return the kept entries of a library image, also one the latest listing missed."""
        return {a for a in self.kept if self.entries.get(a, {}).get("image_id") == image_id}

    def holds_kept(self, album_ids: Collection[int]) -> bool:
        """Return True when one of these album entries is kept."""
        return not self.kept.isdisjoint(album_ids)

    def newest_copy(self, album_id: int) -> int:
        """Return the newest entry of the picture of a recorded entry: the one a mark goes to."""
        newest = self.newest_entry(self.entries[album_id]["image_id"])
        return album_id if newest is None else newest

    async def keep(self, album_id: int) -> bool:
        """Keep the picture of a recorded entry. False: as many as possible are kept already.

        A delete that still waits for the frame ends with it, and so does the wish to keep the
        picture once it arrives: the mark follows it to its next entry anyway.
        """
        image_id = self.entries[album_id]["image_id"]
        album_id = self.newest_copy(album_id)
        others = self.spoken_for - (image_id in self.wanted)
        if album_id not in self.kept and others >= self.most_kept:
            return False
        self.wanted.pop(image_id, None)
        self.kept.add(album_id)
        self.pending.discard(album_id)
        await self.save()
        return True

    def can_want(self, image_ids: Collection[str]) -> bool:
        """Return True when all these library images can be kept once they arrive."""
        new = set(image_ids) - self.wanted.keys() - set(self.kept_images())
        return not new or self.spoken_for + len(new) <= self.most_kept

    def note_wishes(self, image_ids: Collection[str]) -> None:
        """Keep library images as soon as the frame has them. A kept one stays kept anyway.

        The caller saves: between ``can_want`` and this nothing may wait, or two sends at once
        take the same places.
        """
        wish = {"after": max(self.entries, default=0), "since": dt_util.utcnow().isoformat()}
        for image_id in set(image_ids) - set(self.kept_images()):
            self.wanted[image_id] = dict(wish)
            self.sending.add(image_id)

    async def want(self, image_id: str) -> None:
        """Keep one library image as soon as the frame has it."""
        self.note_wishes([image_id])
        await self.save()

    async def unwant(self, image_ids: Collection[str]) -> None:
        """Forget the wish for pictures that do not come or need not stay."""
        if self.wanted.keys() & set(image_ids):
            self.wanted = {i: w for i, w in self.wanted.items() if i not in image_ids}
            await self.save()

    def claim(self, image_id: str, album_id: int) -> None:
        """Note which entry a picture that was sent to be kept arrived as."""
        wish = self.wanted.get(image_id)
        if wish is not None and album_id > wish["after"]:
            wish["entry"] = album_id

    async def already_there(self, image_id: str) -> None:
        """Keep the entry a frame has: it shows the picture, so nothing is sent."""
        if wish := self.wanted.get(image_id):
            wish["after"] = 0
            self._meet_wishes()
            await self.save()

    def note_gone(self, album_id: int) -> None:
        """Count an entry the cloud just dropped like a first listing without it.

        Until the next listing a mark for its picture would go to this entry otherwise, and an
        older copy would lose it.
        """
        if (record := self.entries.get(album_id)) and not record.get("missing"):
            record["missing"], record["missing_at"] = 1, dt_util.utcnow().isoformat()

    async def taken_back(self, album_id: int, image_id: str) -> None:
        """Move the mark of an upload that left the album so its picture can be sent again.

        An older copy on the frame keeps it until the next upload arrives. Without one the
        picture is kept as soon as it does.
        """
        self.note_gone(album_id)
        self.kept.discard(album_id)
        if self.entries.get(album_id, {}).get("on_frame"):
            # The frame took it right before the cloud dropped it: the sweep frees that slot.
            self.pending.add(album_id)
        if (older := self.newest_entry(image_id)) is not None:
            self.kept.add(older)
        else:
            self.wanted[image_id] = {
                "after": album_id - 1,
                "since": dt_util.utcnow().isoformat(),
            }
        await self.save()

    def _meet_wishes(self) -> None:
        now = dt_util.utcnow()
        for image_id, wish in list(self.wanted.items()):
            claimed = wish.get("entry")
            newest = claimed if claimed in self.entries else self.newest_entry(image_id)
            if newest is not None and newest > wish["after"]:
                del self.wanted[image_id]
                if len(self.kept) < self.most_kept:
                    self.kept.add(newest)
            elif now - datetime.fromisoformat(wish["since"]) > WISH_LASTS:
                del self.wanted[image_id]

    def keep_again(self, album_id: int, before: set[str]) -> None:
        """Give a picture its mark back after a refused delete, unless the place is taken now.

        ``before`` holds the ``places`` while it still had its mark. What is kept stays kept on a
        frame that takes fewer pictures than it did, so only a new one can have taken the place.
        """
        if self.spoken_for < self.most_kept or self.places() <= before:
            self.kept.add(album_id)

    async def let_go(self, album_ids: Collection[int]) -> set[int]:
        """Allow deletion again. Returns the entries that were kept."""
        ended = self.kept.intersection(album_ids)
        if ended:
            self.kept -= ended
            await self.save()
        return ended

    def follow_kept(self, listed: Collection[int] = ()) -> None:
        """Move each mark to the newest entry of its picture; it ends once the picture is gone.

        While an entry of the listing has no record yet, it may be the new one of that picture.
        """
        unknown = any(a not in self.entries for a in listed)
        kept: set[int] = set()
        for album_id in self.kept:
            record = self.entries.get(album_id)
            newest = self.newest_entry(record["image_id"]) if record else None
            if newest is not None:
                kept.add(newest)
            elif unknown or not self.left(album_id):
                kept.add(album_id)
        self.kept = kept
        self._meet_wishes()
        self.pending -= self.kept
