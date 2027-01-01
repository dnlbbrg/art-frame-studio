"""What the frame last got over Bluetooth while the cloud still names an older picture.

The cloud learns what a first generation frame shows only later, sometimes one picture after the
other. Until then its report is old news: not somebody else's choice, and not what is on display.
Kept with the delivery that was shown, so it lasts over a restart. ``bluetooth_late`` there lists
what the cloud may still name, in the order the frame got it, the picture on display last.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from .const import DOMAIN, FRAME_ALBUM_LIMIT, REPLACED_POLLS
from .models import Delivery, DeliveryPhase, FrameInfo, FrameStatus

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from .coordinator import FrameCoordinator


class LateReportMixin:
    """Tells a late report of the cloud from a new choice."""

    # The last report counted, and how many in a row named a picture that is not in the list.
    _counted: FrameStatus | None = None
    _unlisted: int = 0

    _hass: HomeAssistant
    _coordinator: FrameCoordinator
    _deliveries: dict[str, Delivery]
    _ctx: dict[str, dict[str, Any]]
    frame: FrameInfo

    if TYPE_CHECKING:

        async def _save(self) -> None: ...

    def _reported_key(self) -> str | None:
        """Return the picture the cloud names, None when it names none."""
        status = self._coordinator.data
        return status.reported.object_key if status and status.reported else None

    def _last_shown(self) -> dict[str, Any]:
        """Return the notes of the delivery the frame showed last."""
        shown = [d for d in self._deliveries.values() if d.phase is DeliveryPhase.SHOWN]
        last = max(shown, key=lambda d: d.updated_at, default=None)
        return self._ctx.get(last.id, {}) if last else {}

    def _known_key(self, key: str | None) -> bool:
        """Return True for a picture the cloud may still name without anybody having chosen it."""
        return key is not None and key in (self._last_shown().get("bluetooth_late") or ())

    def _is_late(self, key: str | None) -> bool:
        """Return True while the cloud names a picture from before the one on display."""
        return self._known_key(key) and key != self._last_shown().get("bluetooth_key")

    def _still_to_come(self) -> list[str]:
        """Return the list without the pictures the cloud has moved past."""
        listed: list[str] = self._last_shown().get("bluetooth_late") or []
        key = self._reported_key()
        return listed[listed.index(key) :] if key in listed else listed

    def _late_after(self, own: str) -> dict[str, Any]:
        """Return the notes for a picture ``own`` just seen on the frame over Bluetooth."""
        key, listed = self._reported_key(), self._still_to_come()
        if key == own:
            listed = []
        elif key is not None and key not in listed:
            listed = [*listed, key]
        self._unlisted = 0
        # Besides the one it names now, the cloud can only come to one that is still in the album.
        listed = [*listed[:1], *listed[1:][-FRAME_ALBUM_LIMIT:]]
        return {"bluetooth_key": own, "bluetooth_late": [*listed, own]}

    def _see_caught_up(self) -> None:
        """Forget what the cloud has moved past: from then on a report of it is news.

        A picture that is not in the list takes several reports in a row: a first generation frame
        can name another one of its album for a poll.
        """
        status = self._coordinator.data
        notes = self._last_shown()
        if status is self._counted or not (listed := notes.get("bluetooth_late")):
            return
        self._counted = status
        if (key := self._reported_key()) is None:
            return
        self._unlisted = 0 if key in listed else self._unlisted + 1
        left = [] if self._unlisted >= REPLACED_POLLS else self._still_to_come()
        if left != listed:
            notes["bluetooth_late"] = left
            # Home Assistant does not unload its entries when it stops, so this cannot wait.
            self._hass.async_create_task(
                self._save(), f"{DOMAIN} late report {self.frame.device_id}"
            )
