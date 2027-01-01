"""The pictures of a frame its owner chose to keep: nothing makes room with them.

Noted by album entry, because a backup can point an entry at another library copy. A picture that
is sent again gets a new entry, so the mark follows the picture to its newest one. A picture that
is kept while it is sent has no entry yet: the wish waits for it.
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
        self.wanted: dict[str, dict[str, Any]] = {}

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

    def holds_kept(self, album_ids: Collection[int]) -> bool:
        """Return True when one of these album entries is kept."""
        return not self.kept.isdisjoint(album_ids)

    async def keep(self, album_id: int) -> bool:
        """Keep the picture of a recorded entry. False: as many as possible are kept already.

        A delete that still waits for the frame ends with it.
        """
        newest = self.newest_entry(self.entries[album_id]["image_id"])
        album_id = album_id if newest is None else newest
        if album_id not in self.kept and self.spoken_for >= self.most_kept:
            return False
        self.kept.add(album_id)
        self.pending.discard(album_id)
        await self.save()
        return True

    def can_want(self, image_ids: Collection[str]) -> bool:
        """Return True when all these library images can be kept once they arrive."""
        new = set(image_ids) - self.wanted.keys() - set(self.kept_images())
        return not new or self.spoken_for + len(new) <= self.most_kept

    async def want(self, image_id: str) -> None:
        """Keep a library image as soon as the frame has it. A kept one stays kept anyway."""
        if image_id in self.kept_images():
            return
        since = dt_util.utcnow().isoformat()
        self.wanted[image_id] = {"after": max(self.entries, default=0), "since": since}
        await self.save()

    async def unwant(self, image_ids: Collection[str]) -> None:
        """Forget the wish for pictures that do not come or need not stay."""
        if self.wanted.keys() & set(image_ids):
            self.wanted = {i: w for i, w in self.wanted.items() if i not in image_ids}
            await self.save()

    def _meet_wishes(self) -> None:
        now = dt_util.utcnow()
        for image_id, wish in list(self.wanted.items()):
            newest = self.newest_entry(image_id)
            if newest is not None and newest > wish["after"]:
                del self.wanted[image_id]
                if len(self.kept) < self.most_kept:
                    self.kept.add(newest)
            elif now - datetime.fromisoformat(wish["since"]) > WISH_LASTS:
                del self.wanted[image_id]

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
