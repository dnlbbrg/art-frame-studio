"""Picture choice of the rotation scheduler: what a rotation draws from and which one comes next."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime
import random
from typing import TYPE_CHECKING

from homeassistant.exceptions import HomeAssistantError

from .models import LibraryImage, Orientation
from .models_schedule import Rotation
from .scheduler_windows import (
    NOT_ON_FRAME,
    AlbumSource,
    DeliveryQueueLike,
    preferred_pool,
    window_source,
)

if TYPE_CHECKING:
    from .sleep import SleepManager


def _followed(ids: list[str], old: str, new: str) -> list[str]:
    """Return a played list with ``old`` replaced by ``new``, keeping the later of two entries."""
    swapped = [new if i == old else i for i in ids]
    return [i for n, i in enumerate(swapped) if i not in swapped[n + 1 :]]


class PickingMixin:
    """Choosing methods of RotationScheduler; they read its library and remember what was shown."""

    _queues: dict[str, DeliveryQueueLike]
    _library: AlbumSource
    _played: dict[str, list[str]]
    _shown: dict[str, str]
    _sleep: SleepManager
    _rng: random.Random
    _orientation: Callable[[str], Orientation | None]

    if TYPE_CHECKING:

        def _targets(self, rotation: Rotation) -> list[str]: ...

    def repoint_image(self, old: str, new: str) -> None:
        """Make the frames that were last shown ``old`` (a merged duplicate) show ``new`` instead.

        The rounds follow too (an in-order walk keeps its place), and the picture an automation
        sent to a paused frame. Synchronous, no await between reading and writing, so no pick can
        interleave.

        shortcut: the shown and played lists are not saved here, the next pick saves them; a
        restart before that forgets it, which costs one possible repeat of the picture.
        """
        self._shown = {device_id: new if v == old else v for device_id, v in self._shown.items()}
        self._played = {key: _followed(ids, old, new) for key, ids in self._played.items()}
        self._sleep.repoint_image(old, new)

    async def _pool(
        self, rotation: Rotation, now: datetime, device_id: str
    ) -> tuple[str, list[str], dict[str, LibraryImage]] | None:
        """Return (played key, album order, live images) of what the rotation draws from now.

        The order holds every picture id of the source in play order, trashed or missing ones
        included, so an in-order walk keeps its place when the last shown one is gone. The
        images are the live ones only. None outside the windows and when nothing is left.
        """
        active = window_source(rotation, now)
        if active is None:
            return None
        kind, album_ids = active
        images: dict[str, LibraryImage] = {}
        if kind == "library":
            order = []
            for image in await self._library.live_images():
                images[image.id] = image
                order.append(image.id)
            key = f"{rotation.id}:library"
        else:
            by_id = {a.id: a for a in await self._library.albums()}
            order = list(
                dict.fromkeys(i for a in album_ids if a in by_id for i in by_id[a].image_ids)
            )
            # shortcut: the real library answers from memory, so its sync `image` skips an await
            # per picture (5 ms of a pick from 2000); a stand-in without it keeps the awaited
            # `get`, upgrade when every stand-in has `image`
            sync_get = getattr(self._library, "image", None)
            for image_id in order:
                try:
                    image = sync_get(image_id) if sync_get else await self._library.get(image_id)
                except HomeAssistantError:
                    continue
                if image.trashed_at is None:
                    images[image_id] = image
            # One album keeps the key an older version used, so a round continues.
            single = len(album_ids) == 1
            key = f"{rotation.id}:{album_ids[0] if single else 'albums'}"
        return (key, order, images) if images else None

    def _delivered(self, device_id: str) -> str | None:
        """Return the picture the frame's newest delivery put on it (None when unknown)."""
        queue = self._queues.get(device_id)
        if queue is None:
            return None
        sent = [
            d
            for d in [queue.current(), *queue.history()]
            if d is not None and d.phase not in NOT_ON_FRAME
        ]
        return max(sent, key=lambda d: d.created_at).image_id if sent else None

    async def _pick(self, rotation: Rotation, now: datetime, device_id: str) -> str | None:
        pool = await self._pool(rotation, now, device_id)
        if pool is None:
            return None
        key, order, images = pool
        ids = [i for i in order if i in images]
        delivered = self._delivered(device_id)
        # What the frame shows now: the newest delivery, else the last pick for it.
        on_frame = delivered or self._shown.get(device_id)
        if rotation.order == "sequential":
            # The owner's own order wins over the frame's orientation.
            # Locate the last shown image in the full order, so a trashed or missing
            # image keeps its position and the walk continues after it.
            history = self._played.get(key) or []
            chosen = ids[0]
            if history and (last := history[-1]) in order:
                start = order.index(last)
                chosen = next(
                    (
                        order[(start + step) % len(order)]
                        for step in range(1, len(order) + 1)
                        if order[(start + step) % len(order)] in images
                        # A hand send or another rotation may have put the next one there already.
                        and (len(ids) < 2 or order[(start + step) % len(order)] != on_frame)
                    ),
                    ids[0],
                )
            self._played[key] = [chosen]
            self._shown[device_id] = chosen
            return chosen
        orientation = self._orientation(device_id)
        if orientation is not None:
            fitting = preferred_pool(
                [(i, images[i].width, images[i].height) for i in ids], orientation
            )
            if len(fitting) < len(ids):
                # A round over the fitting pictures: the other orientation keeps its own round.
                ids = fitting
                key = f"{key}:{orientation}"
        return self._draw(rotation, key, ids, device_id, delivered)

    def _hanging(
        self, rotation: Rotation, device_id: str
    ) -> tuple[set[str | None], set[str | None]]:
        """Return the pictures of the wall's other frames, and those of them that hang there now.

        The first set also holds a last pick that a hand send covered or that never arrived.
        Both are empty for a frame off the wall.
        """
        targets = self._targets(rotation)
        others = [d for d in targets if d != device_id] if device_id in targets else []
        picked = {d: self._shown.get(d) for d in others}
        delivered = {d: self._delivered(d) for d in others}
        return (
            {*picked.values(), *delivered.values()},
            {delivered[d] or picked[d] for d in others},
        )

    def _standing(
        self,
        rotation: Rotation,
        key: str,
        ids: list[str],
        device_id: str,
        delivered: str | None,
        *,
        universe: list[str] | None = None,
    ) -> tuple[list[str], list[str]]:
        """Return (candidates of the next draw, the round's list it adds to); reads only.

        `ids` can be drawn now. `universe` (default `ids`) is what the round runs over: a played
        picture that cannot be drawn now stays played, and a new round starts for `ids` alone.
        A picture on another frame of the wall waits: when only such ones are left in the round,
        the next round starts without them, and no two frames show the same one while others are
        free.
        """
        # Sets answer the membership tests: as lists, a round over 2000 pictures asks millions
        known = set(ids if universe is None else universe)
        played = [i for i in self._played.get(key, []) if i in known]
        was_played = set(played)
        remaining = [i for i in ids if i not in was_played]
        # The round's last picture and the picture this frame got last stay out of the next draw.
        # The round is shared by every frame of a wall, so the second guard is per frame and holds
        # across rounds, orientation rounds and pool changes.
        # Whatever put the picture there counts: another rotation or a hand send shows in the queue.
        shown = {self._shown.get(device_id), delivered}
        on_frame = delivered or self._shown.get(device_id)
        avoid = set(shown)
        hanging, on_wall = self._hanging(rotation, device_id)
        if all(i in hanging for i in remaining) and any(
            i not in hanging and i not in shown for i in ids
        ):
            remaining = []
        if not remaining:
            # Source exhausted: a new round that does not open with the last one's picture.
            avoid.add(played[-1] if played else None)
            remaining = ids
            again = set(ids)
            played = [i for i in played if i not in again]
        candidates = [i for i in remaining if i not in avoid]
        if not candidates:
            # Only avoided pictures are left: an early repeat of another one (left out of the
            # round's list) beats a direct repeat. Then only what the frame shows is excluded.
            # A pool of one repeats.
            candidates = (
                [i for i in ids if i not in shown] or [i for i in ids if i != on_frame] or ids
            )
        # Off the other frames comes before the order of the round: an early repeat if need be.
        free = [i for i in candidates if i not in hanging] or [
            i for i in ids if i not in hanging and i not in shown
        ]
        if not free:
            # A small source: what only seemed to hang on a frame is free after all.
            free = [i for i in candidates if i not in on_wall] or [
                i for i in ids if i not in on_wall and i != on_frame
            ]
        return free or candidates, played

    def _draw(
        self,
        rotation: Rotation,
        key: str,
        ids: list[str],
        device_id: str,
        delivered: str | None,
        *,
        universe: list[str] | None = None,
        prefer: Callable[[list[str]], list[str]] | None = None,
    ) -> str:
        """Draw the next picture of a round at random and remember it.

        `prefer` narrows the candidates to the ones that may be drawn first.
        """
        candidates, played = self._standing(
            rotation, key, ids, device_id, delivered, universe=universe
        )
        chosen = self._rng.choice(prefer(candidates) if prefer else candidates)
        self._played[key] = [*played, chosen] if chosen not in played else played
        self._shown[device_id] = chosen
        return chosen
