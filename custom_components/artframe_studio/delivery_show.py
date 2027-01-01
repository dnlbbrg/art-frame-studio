"""The temporary show on the frame: when it ends and which picture comes back after it."""

from __future__ import annotations

from dataclasses import replace
from datetime import datetime
import logging
from typing import TYPE_CHECKING, Any

from .delivery_late import LateReportMixin
from .frame_sync_copy import FrameSyncError
from .models import Delivery, DeliveryPhase, FrameInfo, log_id

if TYPE_CHECKING:
    from .coordinator import FrameCoordinator
    from .frame_sync import FrameSync
    from .library import Library

_LOGGER = logging.getLogger(__name__)

# A delivery that ended after its upload reached the frame: its fit is the one the frame shows.
_REACHED_FRAME = (DeliveryPhase.SHOWN, DeliveryPhase.UNCONFIRMED, DeliveryPhase.REPLACED)


class ShowMixin(LateReportMixin):
    """Reads and notes the restore token of a delivery queue."""

    _coordinator: FrameCoordinator
    _library: Library
    _deliveries: dict[str, Delivery]
    _ctx: dict[str, dict[str, Any]]
    _shown_image_id: str | None
    _shown_fit: str
    _restore_token: dict[str, Any] | None
    frame: FrameInfo
    sync: FrameSync

    if TYPE_CHECKING:

        async def _save(self) -> None: ...

        def _clear_restore(self) -> None: ...

        def _end_show(self) -> None: ...

        async def cancel(self, delivery_id: str, *, error: str = ...) -> bool:
            """Cancel a delivery that has not started uploading."""
            ...

        def _live_temporary(self) -> bool: ...

        def _restore_delivery(self) -> Delivery | None: ...

    def repoint_image(self, old: str, new: str) -> None:
        """Point the ended deliveries, the shown picture and the restore token at ``new``.

        A merge moves a duplicate (``old``) into its keeper. Never an active delivery: those pin
        their picture, so the merge leaves it alone. Synchronous on purpose, no await between
        reading and writing, so it cannot interleave with a step of this queue.

        shortcut: not saved here, the next regular save writes it; a restart before that reads the
        old id, a restore token then finds its picture in the trash and drops itself. Save here
        when merges become frequent.
        """
        for delivery_id, delivery in list(self._deliveries.items()):
            if delivery.image_id == old and delivery.phase.is_final:
                self._deliveries[delivery_id] = replace(delivery, image_id=new)
        if self._shown_image_id == old:
            self._shown_image_id = new
        if self._restore_token is not None and self._restore_token.get("image_id") == old:
            self._restore_token["image_id"] = new

    def show_until(self) -> datetime | None:
        """Return when the running temporary show ends, with or without a picture to go back to.

        None once the restore is on its way or waits for another try: the show is over then.
        """
        token = self._restore_token
        if token is None or not token.get("due") or token.get("tries"):
            return None
        if self._restore_delivery() is not None:
            return None
        return datetime.fromisoformat(str(token["due"]))

    def temporary(self) -> tuple[datetime, str] | None:
        """Return when a running temporary show ends and the image it restores, if it has one."""
        until = self.show_until()
        image_id = (self._restore_token or {}).get("image_id")
        return (until, str(image_id)) if until and image_id else None

    def show_starting(self) -> bool:
        """Return True while a temporary show is on its way and nothing says yet what comes back."""
        return self.show_until() is None and self._live_temporary()

    async def end_show(self) -> None:
        """End a running temporary show for a change that goes past this queue (a step)."""
        self._end_show()
        # A restore submitted while that change was under way would cover it again.
        if (pending := self._restore_delivery()) is not None:
            await self.cancel(pending.id, error="superseded")
        await self._save()

    async def restore_to(self, image_id: str, fit: str) -> bool:
        """Let a running temporary show give way to this picture instead of the one before it.

        False without a running show, or for a trashed picture: the caller sends it itself.
        """
        trashed = (await self._library.get(image_id)).trashed_at is not None
        if trashed or self.show_until() is None or self._restore_token is None:
            return False
        self._restore_token.update(image_id=image_id, fit=fit)
        await self._save()
        return True

    def _fit_of(self, image_id: str) -> str:
        """Return the fit the frame got that picture with: the user's choice is part of it."""
        if image_id == self._shown_image_id:
            return self._shown_fit
        sent = [d for d in self._deliveries.values() if d.image_id == image_id]
        reached = [d for d in sent if d.phase in _REACHED_FRAME]
        return max(reached, key=lambda d: d.updated_at).fit if reached else "cover"

    async def _remember_previous(self, delivery: Delivery) -> None:
        """Note the picture the frame shows before a temporary show replaces it.

        The library copy of what the frame reports wins over the last picture this queue
        delivered: the frame may have been changed in the app or rotated by itself since.
        """
        if not delivery.temporary_seconds:
            return
        named = key = self._coordinator.cached_key
        if late := self._is_late(named):
            key = self._last_shown()["bluetooth_key"]
        if (token := self._restore_token) and token["image_id"]:
            # The way back of a running show stays. The note an ended show left holds only while
            # the frame may still report that temporary picture.
            if token.get("due") or not token.get("shown_key") or key in (None, token["shown_key"]):
                return
            self._clear_restore()
        image_id = self.sync.image_for_key(named)
        if image_id is None and named is not None:
            # The copy of a new report is made in the background: finish it now (no request).
            try:
                await self.sync.import_current()
            except FrameSyncError as err:
                # The show goes on: the last picture this queue delivered is the fallback.
                _LOGGER.warning(
                    "Could not keep the picture of %s: %s", log_id(self.frame.device_id), err
                )
            image_id = self.sync.image_for_key(named)
        # A late report: the last picture this queue delivered is on display, not that one.
        if image_id is not None and not late:
            self._ctx[delivery.id].update(previous=image_id, previous_fit=self._fit_of(image_id))
