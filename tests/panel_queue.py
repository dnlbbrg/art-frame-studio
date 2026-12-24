"""The delivery queue of the panel backend tests: records what the panel sends and cancels."""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime
from typing import Any, Literal

from homeassistant.util import dt as dt_util

from custom_components.artframe_studio.models import Delivery, DeliveryPhase


class FakeQueue:
    """Records submissions."""

    def __init__(self, device_id: str) -> None:
        self.device_id = device_id
        self.submitted: list[dict[str, Any]] = []
        self.cancelled: list[str] = []
        self.restored = 0
        self.deliveries: list[Delivery] = []
        self.listeners: list[Callable[[Delivery], None]] = []
        # The mountings the frame was turned from, and the shape a resend is queued for.
        self.turned_from: list[int] = []
        self.resend: Literal["portrait", "landscape"] | None = None

    async def submit(
        self,
        image_id: str,
        *,
        fit: Literal["cover", "contain"] = "cover",
        priority: int,
        source: str,
        temporary_seconds: int | None = None,
    ) -> Delivery:
        self.submitted.append(
            {
                "image_id": image_id,
                "fit": fit,
                "priority": priority,
                "source": source,
                "temporary_seconds": temporary_seconds,
            }
        )
        now = dt_util.utcnow()
        delivery = Delivery(
            id=f"d{len(self.submitted)}-{self.device_id}",
            device_id=self.device_id,
            image_id=image_id,
            variant_key="k",
            priority=priority,
            phase=DeliveryPhase.QUEUED,
            created_at=now,
            updated_at=now,
            source=source,
            fit=fit,
            temporary_seconds=temporary_seconds,
        )
        self.deliveries.append(delivery)
        return delivery

    def push(self, delivery: Delivery) -> None:
        for listener in list(self.listeners):
            listener(delivery)

    def async_add_listener(self, listener: Callable[[Delivery], None]) -> Callable[[], None]:
        self.listeners.append(listener)
        return lambda: self.listeners.remove(listener)

    def show_until(self) -> None:
        return None

    def temporary(self) -> tuple[datetime, str] | None:
        return None

    def note_turn(self, before: int) -> None:
        self.turned_from.append(before)

    def turn_resend(self) -> Literal["portrait", "landscape"] | None:
        return self.resend

    async def restore(self) -> Delivery | None:
        self.restored += 1
        return None

    async def async_unload(self) -> None:
        return None

    async def cancel(self, delivery_id: str) -> bool:
        self.cancelled.append(delivery_id)
        return True

    def current(self) -> Delivery | None:
        return None

    def history(self) -> list[Delivery]:
        return list(self.deliveries)

    def arrivals(self) -> list[dict[str, Any]]:
        return []
