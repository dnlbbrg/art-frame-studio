"""Cancelling a delivery that has not started uploading."""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING, Any

from .delivery_expiry import PRE_UPLOAD
from .delivery_restore import SOURCE_TURN
from .delivery_show import _REACHED_FRAME
from .models import Delivery, DeliveryPhase

if TYPE_CHECKING:
    from .frame_sync import FrameSync


class Cancelled(Exception):
    """The delivery was cancelled before the upload started."""


class CancelMixin:
    """The user's (or the scheduler's) cancel and the checkpoints where the worker obeys it."""

    _deliveries: dict[str, Delivery]
    _ctx: dict[str, dict[str, Any]]
    _current_id: str | None
    sync: FrameSync

    if TYPE_CHECKING:

        @staticmethod
        def _gives_way(queued: Delivery, priority: int, source: str) -> bool: ...

        async def _save(self) -> None: ...

        async def _finish(
            self, delivery: Delivery, phase: DeliveryPhase, error: str | None = None
        ) -> None: ...

    async def cancel(self, delivery_id: str, *, error: str = "cancelled") -> bool:
        """Cancel a delivery that has not started uploading. Return True when it will stop.

        `error` is the reason recorded on the cancelled delivery ("asleep" when the scheduler
        undoes it as the frame falls asleep).
        """
        delivery = self._deliveries.get(delivery_id)
        if delivery is None or delivery.phase not in PRE_UPLOAD:
            return False
        if delivery.phase is DeliveryPhase.QUEUED and delivery_id != self._current_id:
            await self._finish(delivery, DeliveryPhase.CANCELLED, error)
        else:
            # The worker already holds it (its stored phase stays queued while it reads the
            # picture), so it stops at its next checkpoint with the reason given here. Saved
            # before the answer: a restart before then must not resume it.
            self._ctx[delivery_id]["cancel"] = error
            await self._save()
            await self._end_wish(delivery)
        return True

    async def _supersede(self, image_id: str, priority: int, source: str) -> None:
        """End the queued deliveries the send of ``image_id`` replaces."""
        # The same picture comes with this send, so a wish to keep it goes on.
        self.sync.map.sending.add(image_id)
        for other in list(self._deliveries.values()):
            if other.phase is not DeliveryPhase.QUEUED:
                continue
            # A newer schedule tick replaces a pending one; a manual choice replaces all of them;
            # a picture sent again after a turn gives way to anything newer.
            if other.source == SOURCE_TURN or self._gives_way(other, priority, source):
                await self._finish(other, DeliveryPhase.CANCELLED, "superseded")

    async def _end_wish(self, delivery: Delivery) -> None:
        """Free the place of a picture that was to be kept and is cancelled, whoever did it.

        Not when another send brings the same picture or already did. A delivery that failed or
        expired keeps its wish, because "Send again" keeps the earlier choice: only a cancelled
        send from the panel takes that back, a slideshow or an automation never does.
        """
        sync_map, image_id = self.sync.map, delivery.image_id
        wish = sync_map.wanted.get(image_id)
        if wish is None or image_id in sync_map.sending:
            return
        since = datetime.fromisoformat(wish["since"])
        # A picture that reached the frame waits in the album for the next listing, which ties
        # the wish to its entry. One that failed or expired waits for "Send again".
        holds = set(_REACHED_FRAME)
        if delivery.source != "panel":
            holds |= {DeliveryPhase.FAILED, DeliveryPhase.EXPIRED}
        for other in self._deliveries.values():
            if other.id == delivery.id or other.image_id != image_id:
                continue
            if not other.phase.is_final:
                keeps = not self._ctx[other.id].get("cancel")
            else:
                keeps = other.phase in holds and other.updated_at >= since
            if keeps:
                return
        await sync_map.unwant([image_id])

    def _checkpoint(self, delivery: Delivery) -> None:
        if self._ctx[delivery.id].get("cancel"):
            raise Cancelled

    def _cancel_reason(self, delivery: Delivery) -> str:
        """Return the reason saved with the cancel (a mark an older version saved is True)."""
        reason = self._ctx[delivery.id].get("cancel")
        return reason if isinstance(reason, str) else "cancelled"
