"""What the frame last got over Bluetooth while the cloud still names an older picture.

The cloud learns what a first generation frame shows only later, sometimes one picture after the
other. Until then its report is old news: not somebody else's choice, and not what is on display.
Kept with the delivery that was shown, so it lasts over a restart.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from .models import Delivery, DeliveryPhase

if TYPE_CHECKING:
    from .coordinator import FrameCoordinator


class LateReportMixin:
    """Tells a late report of the cloud from a new choice."""

    _coordinator: FrameCoordinator
    _deliveries: dict[str, Delivery]
    _ctx: dict[str, dict[str, Any]]

    def _reported_key(self) -> str | None:
        """Return the picture the cloud names, None when it names none."""
        status = self._coordinator.data
        return status.reported.object_key if status and status.reported else None

    def _last_shown(self) -> dict[str, Any]:
        """Return the notes of the delivery the frame showed last."""
        shown = [d for d in self._deliveries.values() if d.phase is DeliveryPhase.SHOWN]
        last = max(shown, key=lambda d: d.updated_at, default=None)
        return self._ctx.get(last.id, {}) if last else {}

    def _is_late(self, key: str | None) -> bool:
        """Return True while the cloud names a picture from before the one on display."""
        return key is not None and key in (self._last_shown().get("bluetooth_late") or ())

    def _known_key(self, key: str | None) -> bool:
        """Return True for the picture last shown over Bluetooth and for those before it."""
        return self._is_late(key) or (
            key is not None and key == self._last_shown().get("bluetooth_key")
        )

    def _late_after(self, own: str) -> dict[str, Any]:
        """Return the notes for a picture ``own`` just seen on the frame over Bluetooth."""
        key, last = self._reported_key(), self._last_shown()
        late: list[str] = []
        if key is not None and key != own:
            # Still behind the last one: that one may be named on the way as well.
            late = [*last["bluetooth_late"], last["bluetooth_key"]] if self._is_late(key) else [key]
        return {"bluetooth_key": own, "bluetooth_late": late}

    def _see_caught_up(self) -> None:
        """Forget the older pictures once the cloud names another one: from then on it is news."""
        key = self._reported_key()
        if key is not None and (last := self._last_shown()).get("bluetooth_late"):
            last["bluetooth_late"] = last["bluetooth_late"] if self._is_late(key) else []
