"""The fitting slideshow in the scheduler: what fits now, why, and the preview of it.

A tick never waits for a picture to be read: it takes what insights already knows.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, replace
from datetime import datetime
from typing import TYPE_CHECKING, Any, Protocol

from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from .delivery_restore import SOURCE_RESTORE, SOURCE_TURN
from .fitting import Fit, fits, matching
from .insights_model import OwnDay, Reading
from .models import LibraryImage
from .models_schedule import Rotation
from .moments import Moment, moment
from .scheduler_picking import PickingMixin
from .scheduler_windows import NOT_ON_FRAME, SOURCE, preferred_pool, window_source

# How many pictures the preview shows.
PREVIEW_PICKS = 6
# How many sends per frame keep their reason: the picture on the frame stays behind the newest
# send while that one waits, fails or is cancelled.
REASONS_KEPT = 4


class InsightsLike(Protocol):
    """What the scheduler reads of Insights: both are in memory, nothing here waits."""

    @property
    def readings(self) -> Mapping[str, Reading]:
        """Return what is known about the pictures, by sha256."""
        ...

    @property
    def days(self) -> list[OwnDay]:
        """Return the own days of the household."""
        ...


@dataclass(frozen=True, slots=True)
class _Choice:
    """What a fitting slideshow can show on one frame at one moment."""

    at: Moment
    key: str
    # Every picture of the source, and the ones to draw from now (best first).
    pool: list[str]
    ids: list[str]
    fits: dict[str, Fit]
    images: dict[str, LibraryImage]
    own_day_ids: dict[str, OwnDay]
    readings: Mapping[str, Reading]


class FittingMixin(PickingMixin):
    """The picks of RotationScheduler with order "fitting"; the other orders go to PickingMixin."""

    _hass: HomeAssistant
    _insights: InsightsLike | None
    _rotations: dict[str, Rotation]
    # Frame to its last sends, newest first, each {image_id, reason} (reason None: sent without
    # one), and what the last pick would send.
    _reasons: dict[str, list[dict[str, Any]]]
    _picked: dict[str, dict[str, Any]]

    if TYPE_CHECKING:

        def _targets(self, rotation: Rotation) -> list[str]: ...

    async def _own_pictures(
        self, rotation: Rotation, now: datetime, device_id: str, days: tuple[OwnDay, ...]
    ) -> tuple[dict[str, LibraryImage], dict[str, OwnDay]]:
        """Return the pictures of today's own-day albums and the day each belongs to."""
        images: dict[str, LibraryImage] = {}
        own_day_ids: dict[str, OwnDay] = {}
        for day in days:
            album = replace(rotation, source="albums", album_ids=[day.album_id], rules=[])
            if (found := await self._pool(album, now, device_id)) is None:
                continue
            for image_id in found[1]:
                if image_id in found[2]:
                    images[image_id] = found[2][image_id]
                    own_day_ids.setdefault(image_id, day)
        return images, own_day_ids

    async def _choice(self, rotation: Rotation, now: datetime, device_id: str) -> _Choice | None:
        """Return the one basis of both the pick and the preview; None without pictures."""
        pool = await self._pool(rotation, now, device_id)
        if pool is None:
            return None
        key, order, images = pool
        readings = self._insights.readings if self._insights else {}
        days = self._insights.days if self._insights else []
        at = moment(dt_util.as_local(now), south=self._hass.config.latitude < 0, days=days)
        own, own_day_ids = await self._own_pictures(rotation, now, device_id, at.own_days)
        if own:
            # An own day belongs to its album alone, with a round of its own.
            key, order, images = f"{rotation.id}:own", list(own), own
        live = [i for i in order if i in images]
        found = fits([images[i] for i in live], at, readings, own_day_ids=own_day_ids)
        ids = [f.image_id for f in found]
        if (orientation := self._orientation(device_id)) is not None:
            ids = preferred_pool([(i, images[i].width, images[i].height) for i in ids], orientation)
        return _Choice(
            at,
            f"{key}:fitting",
            live,
            ids,
            {f.image_id: f for f in found},
            images,
            own_day_ids,
            readings,
        )

    async def _pick(self, rotation: Rotation, now: datetime, device_id: str) -> str | None:
        if rotation.order != "fitting":
            self._picked.pop(device_id, None)
            return await super()._pick(rotation, now, device_id)
        choice = await self._choice(rotation, now, device_id)
        if choice is None:
            return None

        def best(candidates: list[str]) -> list[str]:
            floor = max(choice.fits[i].rank for i in candidates) - 1
            return [i for i in candidates if choice.fits[i].rank >= floor]

        chosen = self._draw(
            choice.key,
            choice.ids,
            device_id,
            self._delivered(device_id),
            universe=choice.pool,
            prefer=best,
        )
        self._picked[device_id] = {
            "image_id": chosen,
            "reason": choice.fits[chosen].reason.to_dict(),
        }
        return chosen

    def _note_sent(self, device_id: str, image_id: str) -> None:
        """Keep why the picture just sent is shown; a send without a reason has none."""
        why = self._picked.pop(device_id, None)
        if why is None or why["image_id"] != image_id:
            why = {"image_id": image_id, "reason": None}
        older = [w for w in self._reasons.get(device_id, []) if w["image_id"] != image_id]
        self._reasons[device_id] = [why, *older][:REASONS_KEPT]

    def reason(self, device_id: str, image_id: str | None = None) -> dict[str, Any] | None:
        """Return {image_id, reason} of `image_id` on the frame, else of the newest send."""
        sent = self._reasons.get(device_id)
        if not sent:
            return None
        why = next((w for w in sent if w["image_id"] == image_id), sent[0])
        if not why["reason"] or self._sent_by_hand(device_id, why["image_id"]):
            return None
        return dict(why)

    def _sent_by_hand(self, device_id: str, image_id: str) -> bool:
        """Return True when a person, not a slideshow, last put this picture on the frame."""
        queue = self._queues.get(device_id)
        # A restore and the resend after a turn bring back what was there, for its old reason.
        sent = [
            d
            for d in ([queue.current(), *queue.history()] if queue else [])
            if d is not None
            and d.image_id == image_id
            and d.phase not in NOT_ON_FRAME
            and d.source not in (SOURCE_RESTORE, SOURCE_TURN)
        ]
        return bool(sent) and max(sent, key=lambda d: d.created_at).source != SOURCE

    def repoint_image(self, old: str, new: str) -> None:
        """Let the reasons follow a merged duplicate too."""
        super().repoint_image(old, new)
        for device_id, sent in self._reasons.items():
            self._reasons[device_id] = [
                {**why, "image_id": new} if why["image_id"] == old else why for why in sent
            ]

    async def fitting_images(self) -> list[LibraryImage]:
        """Return what all running fitting slideshows draw from, rule albums too, newest first."""
        now = dt_util.now()
        found: dict[str, LibraryImage] = {}
        for rotation in list(self._rotations.values()):
            # One that drives no frame shows nothing: its pictures need no reading.
            if not (rotation.runs and rotation.order == "fitting" and self._targets(rotation)):
                continue
            own = rotation.album_ids or [rotation.album_id]
            albums = [*own, *(r.album_id for r in rotation.rules if r.album_id)]
            every = replace(rotation, album_ids=albums, rules=[])
            if (pool := await self._pool(every, now, "")) is not None:
                found |= pool[2]
        return sorted(found.values(), key=lambda i: i.created_at, reverse=True)

    async def preview_fitting(
        self, rotation: Rotation, device_id: str | None, at: datetime | None
    ) -> dict[str, Any]:
        """Return what the rotation would show at `at` (now when None); stores nothing.

        The picks are in the order the frame would get them. Outside its rules a slideshow
        sends nothing; the preview then shows its own source.
        """
        now = dt_util.as_local(at or dt_util.now())
        if window_source(rotation, now) is None:
            rotation = replace(rotation, rules=[])
        device = device_id or ""
        choice = await self._choice(rotation, now, device)
        if choice is None:
            days = self._insights.days if self._insights else []
            empty = moment(now, south=self._hass.config.latitude < 0, days=days)
            return _preview(empty, [], 0, 0, 0)
        candidates, _ = self._standing(
            choice.key, choice.ids, device, self._delivered(device), choice.pool
        )
        first = set(candidates)
        ordered = [*candidates, *(i for i in choice.ids if i not in first)]
        pictures = [choice.images[i] for i in choice.pool]
        fitting = matching(pictures, choice.at, choice.readings, own_day_ids=choice.own_day_ids)
        picks = [
            {"image_id": i, "reason": choice.fits[i].reason.to_dict()}
            for i in ordered[:PREVIEW_PICKS]
        ]
        read = sum(1 for image in pictures if image.sha256 in choice.readings)
        return _preview(choice.at, picks, len(pictures), len(fitting), read)


def _preview(
    at: Moment, picks: list[dict[str, Any]], total: int, fitting: int, read: int
) -> dict[str, Any]:
    return {
        "moment": {
            "season": at.season,
            "time": at.time,
            "occasions": sorted(at.occasions),
            "own_days": [day.to_dict() for day in at.own_days],
        },
        "total": total,
        "fitting": fitting,
        "read": read,
        "picks": picks,
    }
