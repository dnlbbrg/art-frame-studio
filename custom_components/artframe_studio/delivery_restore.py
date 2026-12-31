"""Temporary show and restore timer of a delivery queue."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timedelta
import logging
from typing import TYPE_CHECKING, Any

from homeassistant.core import CALLBACK_TYPE
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers.event import async_call_later
from homeassistant.util import dt as dt_util

from .api.errors import ApiLimitError
from .const import (
    DOMAIN,
    PRIORITY_MANUAL,
    REPLACED_POLLS,
    RESTORE_RECHECK_SECONDS,
    RESTORE_RETRIES,
    RESTORE_RETRY_SECONDS,
)
from .delivery_show import ShowMixin
from .library_errors import LibraryError
from .models import Delivery, DeliveryPhase, log_id

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant


_LOGGER = logging.getLogger(__name__)

SOURCE_SCHEDULE = "schedule"
SOURCE_RESTORE = "restore"
# The shown picture sent again after the frame turned between portrait and landscape.
SOURCE_TURN = "turn"


class RestoreMixin(ShowMixin):
    """Remembers the image before a temporary show and restores it when the time is up.

    One token, no stack: a second temporary show keeps the picture the first one replaced.
    The token lives until the restore delivery ended, so a failed restore is tried again. A show
    that ends without bringing anything back leaves the token without a time (``_end_show``).
    """

    _hass: HomeAssistant
    _closed: bool
    _restore_unsub: CALLBACK_TYPE | None
    _restore_held = False

    if TYPE_CHECKING:

        async def submit(
            self, image_id: str, *, fit: Any = ..., priority: int, source: str
        ) -> Delivery:
            """Queue an image for this frame."""
            ...

    def _ensure_open(self) -> None:
        """Refuse work on a queue that was unloaded: a new one owns the frame now."""
        if self._closed:
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="not_loaded")

    @contextmanager
    def holding_restore(self) -> Iterator[None]:
        """Keep the timer from restoring while a change past this queue is under way."""
        self._restore_held = True
        try:
            yield
        finally:
            self._restore_held = False

    def _live_temporary(self) -> bool:
        """Return True while a temporary show is still on its way to the frame."""
        return any(not d.phase.is_final and d.temporary_seconds for d in self._deliveries.values())

    def _restore_delivery(self) -> Delivery | None:
        """Return the restore delivery that has not ended yet."""
        return next(
            (
                d
                for d in self._deliveries.values()
                if d.source == SOURCE_RESTORE and not d.temporary_seconds and not d.phase.is_final
            ),
            None,
        )

    def _manual_choice_pending(self) -> bool:
        """Return True while a manual choice that ends a temporary show is still on its way."""
        return any(
            not d.phase.is_final
            and d.priority >= PRIORITY_MANUAL
            and not d.temporary_seconds
            and d.source != SOURCE_RESTORE
            for d in self._deliveries.values()
        )

    def _newer_send_pending(self) -> bool:
        """Return True while a newer picture for good is still on its way to the frame.

        A rotation does not send during a temporary show, so before the first restore try a
        schedule send is one from before the show. After a failed try the rotation is free again.
        """
        older = [SOURCE_RESTORE, SOURCE_TURN]
        if not (self._restore_token or {}).get("tries"):
            older.append(SOURCE_SCHEDULE)
        return any(
            not d.phase.is_final and not d.temporary_seconds and d.source not in older
            for d in self._deliveries.values()
        )

    @staticmethod
    def _gives_way(queued: Delivery, priority: int, source: str) -> bool:
        """Return True when a send replaces this queued schedule change.

        One asked for by a person (change now) carries their priority: no tick replaces it.
        """
        return queued.source == SOURCE_SCHEDULE and (
            priority >= PRIORITY_MANUAL
            or (source == SOURCE_SCHEDULE and queued.priority < PRIORITY_MANUAL)
        )

    def _after_shown(self, delivery: Delivery) -> None:
        # Called before the queue notes this delivery as the one shown: those still hold the last.
        if delivery.temporary_seconds:
            noted = self._ctx.get(delivery.id, {})
            previous = noted.get("previous") or self._shown_image_id
            # A show without a way back (the same picture, or an unknown one before) has a
            # token with an empty image: it still runs until its time is up.
            show = self._restore_token or {"image_id": "", "fit": "cover"}
            self._restore_token = show
            if not show["image_id"] and previous and previous != delivery.image_id:
                fit = noted["previous_fit"] if noted.get("previous") else self._shown_fit
                show.update(image_id=previous, fit=fit)
            show["shown_key"] = self._shown_key(delivery)
            show["strays"] = show["tries"] = 0
            if self._manual_choice_pending():
                # A manual choice submitted while this show was on its way already replaced it.
                self._end_show()
                return
            due = dt_util.utcnow() + timedelta(seconds=delivery.temporary_seconds)
            show["due"] = due.isoformat()
            self._arm_restore(due)
        elif delivery.source == SOURCE_TURN:
            # The same picture in another shape: a temporary show goes on with the key now reported.
            if (token := self._restore_token) is not None:
                token["shown_key"] = self._shown_key(delivery)
        elif self._restore_delivery() is None and (
            self._ends_show(delivery) or not (self._restore_token or {}).get("due")
        ):
            # A restore still waiting was asked for after this picture: it keeps the token.
            self._clear_restore()

    def _shown_key(self, delivery: Delivery) -> str | None:
        """Return the picture the cloud names for this delivery, now or once it catches up."""
        own: str | None = self._ctx.get(delivery.id, {}).get("bluetooth_key")
        reported = self._coordinator.data.reported if self._coordinator.data else None
        return own or (reported.object_key if reported else None)

    def _ends_show(self, delivery: Delivery) -> bool:
        """Return True for a newer picture for good: nothing older comes back after it.

        Of a person or an automation, the restore itself, or a rotation after a failed try.
        """
        return not delivery.temporary_seconds and (
            delivery.priority >= PRIORITY_MANUAL
            or delivery.source not in (SOURCE_SCHEDULE, SOURCE_TURN)
            or bool((self._restore_token or {}).get("tries"))
        )

    def _after_ended(self, delivery: Delivery) -> None:
        """React to a delivery that ended failed, cancelled, expired or unconfirmed."""
        token = self._restore_token
        if token is None:
            return
        if delivery.source == SOURCE_RESTORE and not delivery.temporary_seconds:
            if delivery.phase in (DeliveryPhase.FAILED, DeliveryPhase.EXPIRED):
                self._retry_restore(token, delivery)
            else:
                self._end_show()
        elif delivery.source == SOURCE_TURN:
            if delivery.phase is DeliveryPhase.UNCONFIRMED:
                token["shown_key"] = None
        elif delivery.temporary_seconds:
            if delivery.phase is DeliveryPhase.UNCONFIRMED:
                # The frame may already show it: the old key must not read as somebody else.
                token["shown_key"] = None
            if not self._live_temporary() and self._past_due(token):
                # The timer fired while this show was on its way and left the token alone.
                self._arm_restore(dt_util.utcnow())
        elif (
            delivery.phase is DeliveryPhase.UNCONFIRMED
            and self._ends_show(delivery)
            and self._restore_delivery() is None
        ):
            # The frame may still show the newer picture later: never send the older over it.
            # It is what a next show goes back to, not the temporary one still on the frame.
            token.update(image_id=delivery.image_id, fit=delivery.fit)
            self._end_show()

    def _retry_restore(self, token: dict[str, Any], delivery: Delivery) -> None:
        """Try a restore that failed again later, a bounded number of times."""
        token["tries"] = token.get("tries", 0) + 1
        if token["tries"] > RESTORE_RETRIES:
            _LOGGER.warning(
                "Giving up to restore the previous image on %s", log_id(self.frame.device_id)
            )
            self._end_show()
            return
        wait = max(RESTORE_RETRY_SECONDS, self._ctx.get(delivery.id, {}).get("retry_after") or 0)
        self._arm_restore(dt_util.utcnow() + timedelta(seconds=wait))

    def _note_retry_after(self, delivery: Delivery, err: Exception) -> None:
        """Keep how long the cloud asked for quiet, for the next try of a failed restore."""
        if isinstance(err, ApiLimitError) and delivery.id in self._ctx:
            self._ctx[delivery.id]["retry_after"] = err.retry_after

    @staticmethod
    def _past_due(token: dict[str, Any]) -> bool:
        return bool(token.get("due")) and datetime.fromisoformat(token["due"]) <= dt_util.utcnow()

    def _clear_timer(self) -> None:
        if self._restore_unsub is not None:
            self._restore_unsub()
            self._restore_unsub = None

    def _clear_restore(self) -> None:
        self._clear_timer()
        self._restore_token = None

    def _end_show(self) -> None:
        """End the show without bringing anything back.

        The temporary picture may stay on the frame, so the token stays as a note without a time:
        a next show goes back to its ``image_id``, never to that temporary picture.
        """
        self._clear_timer()
        if self._restore_token is not None:
            self._restore_token.update(due=None, strays=0, tries=0)

    def _arm_restore(self, due: datetime) -> None:
        self._clear_timer()
        delay = max((due - dt_util.utcnow()).total_seconds(), 0)
        self._restore_unsub = async_call_later(self._hass, delay, self._restore_due)

    def _load_restore(self, token: dict[str, Any]) -> None:
        """Take over the persisted token (an older store has no fit and no counters)."""
        self._restore_token = {
            "image_id": token["image_id"],
            "fit": token.get("fit", "cover"),
            "due": token["due"],
            "shown_key": token.get("shown_key"),
            "strays": token.get("strays", 0),
            "tries": token.get("tries", 0),
        }
        if token["due"]:
            self._arm_restore(datetime.fromisoformat(token["due"]))

    async def restore(self) -> Delivery | None:
        """Show the image from before the last temporary show, if that is still wanted.

        The token stays until the restore delivery ended. A restore already on its way is
        returned, never sent twice.
        """
        token = self._restore_token
        if token is None or not token["image_id"] or not token.get("due"):
            return None
        if (pending := self._restore_delivery()) is not None:
            return pending
        self._ensure_open()
        self._clear_timer()
        try:
            return await self.submit(
                str(token["image_id"]),
                fit=token.get("fit", "cover"),
                priority=PRIORITY_MANUAL,
                source=SOURCE_RESTORE,
            )
        except LibraryError as err:
            await self._drop_restore()
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="image_not_found"
            ) from err
        except ServiceValidationError as err:
            if err.translation_key == "image_in_trash":
                await self._drop_restore()
            raise

    async def _drop_restore(self) -> None:
        """Forget a restore whose picture is gone: no restore button and no retry either."""
        self._clear_restore()
        await self._save()

    async def _restore_due(self, _now: datetime) -> None:
        self._restore_unsub = None
        token = self._restore_token
        if token is None or self._closed or self._live_temporary():
            # A temporary show still on its way sets the time again when it ends.
            return
        if not token["image_id"] or self._manual_choice_pending():
            # No way back, or a newer manual choice is still on its way: never restore over it.
            self._end_show()
            await self._save()
            return
        if self._restore_held or self._newer_send_pending():
            # An automation (or, after a failed try, a rotation) is sending: it ends the show when
            # it reaches the frame. Until then look again, so a failed send still restores.
            self._arm_restore(dt_util.utcnow() + timedelta(seconds=RESTORE_RECHECK_SECONDS))
            return
        if token.get("shown_key") and not token.get("tries"):
            status = await self._coordinator.poll()
            if (
                self._closed
                or self._restore_token is not token
                or self._live_temporary()
                or not self._past_due(token)
            ):
                return
            if self._restore_held or self._newer_send_pending():
                # Started during the poll.
                self._arm_restore(dt_util.utcnow() + timedelta(seconds=RESTORE_RECHECK_SECONDS))
                return
            if (
                status is not None
                and status.reported is not None
                and status.reported.object_key != token["shown_key"]
                and not self._is_late(status.reported.object_key)
            ):
                # Other content: somebody else changed the frame since. One stray report is no
                # proof (Gen 1 points at another album picture for a poll): look again soon.
                # A frame that reports nothing (or a failed poll) is no such sign: restore.
                token["strays"] = token.get("strays", 0) + 1
                if token["strays"] >= REPLACED_POLLS:
                    self._clear_restore()
                else:
                    self._arm_restore(dt_util.utcnow() + timedelta(seconds=RESTORE_RECHECK_SECONDS))
                await self._save()
                return
            token["strays"] = 0
        try:
            await self.restore()
        except (ServiceValidationError, LibraryError) as err:
            _LOGGER.warning(
                "Could not restore the previous image on %s: %s", log_id(self.frame.device_id), err
            )
