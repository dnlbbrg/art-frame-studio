"""Confirming a delivery: polls, the wait for a sleeping frame and the late look."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta
import logging
import math
import random
from typing import TYPE_CHECKING, Any

from homeassistant.core import CALLBACK_TYPE, callback
from homeassistant.util import dt as dt_util

from .api.errors import ApiUnclearError, ApiUploadFailedError, FrameFullError
from .const import (
    CONFIRM_DEADLINE_SECONDS,
    CONFIRM_JITTER,
    CONFIRM_SCHEDULE,
    DOMAIN,
    REPLACED_POLLS,
    UPLOAD_RETRY_PAUSES,
    WAKE_WAIT_CAP_SECONDS,
)
from .delivery_arrival import CLOUD_ONLY, ArrivalMixin
from .delivery_bluetooth import AGAIN_AFTER, BluetoothMixin
from .delivery_judging import JudgeMixin
from .delivery_resend import ResendMixin
from .imaging import InvalidImageError
from .library_errors import LibraryError
from .models import Delivery, DeliveryPhase, FrameInfo

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from .api.openapi import OpenApiClient
    from .coordinator import FrameCoordinator
    from .library import Library

_LOGGER = logging.getLogger(__name__)


async def _sleep(seconds: float) -> None:
    """Wait between confirmation polls (a module level hook so tests can skip it)."""
    await asyncio.sleep(seconds)


async def _wait_refresh(refreshed: asyncio.Event, seconds: float) -> bool:
    """Wait for the coordinator's next regular refresh (a hook so tests can skip it).

    Return False when ``seconds`` passed without one. Costs no request: it only listens.
    """
    try:
        async with asyncio.timeout(seconds):
            await refreshed.wait()
    except TimeoutError:
        return False
    return True


def wake_wait_end(started: datetime, rhythm: tuple[datetime, int] | None) -> datetime:
    """Return when a parked delivery gives up: the first wake after ``started`` plus one rhythm.

    Without a rhythm, and never later than that, WAKE_WAIT_CAP_SECONDS after ``started``. The
    result is frozen on the delivery (``wait_until``) when the wait starts; the panel reads that.
    """
    cap = started + timedelta(seconds=WAKE_WAIT_CAP_SECONDS)
    if rhythm is None:
        return cap
    last, every = rhythm
    if last >= started:
        first = last
    else:
        first = last + timedelta(
            seconds=every * math.ceil((started - last).total_seconds() / every)
        )
    return min(cap, first + timedelta(seconds=every))


class ConfirmMixin(ArrivalMixin, BluetoothMixin, ResendMixin, JudgeMixin):
    """Polls for the uploaded picture and ends the delivery as shown, replaced or unconfirmed."""

    _hass: HomeAssistant
    _coordinator: FrameCoordinator
    _library: Library
    _deliveries: dict[str, Delivery]
    _ctx: dict[str, dict[str, Any]]
    _woken: asyncio.Event
    _late_unsub: CALLBACK_TYPE | None
    _late_seen: tuple[str, str] | None
    _late_task: asyncio.Task[None] | None
    frame: FrameInfo
    _openapi: OpenApiClient

    if TYPE_CHECKING:

        async def _set(self, delivery: Delivery, **changes: Any) -> Delivery: ...

        def _timing(self, delivery: Delivery, name: str, since: datetime) -> dict[str, float]: ...

        async def _finish(
            self, delivery: Delivery, phase: DeliveryPhase, error: str | None = None
        ) -> None: ...

    async def _sent_bytes(self, delivery: Delivery) -> bytes:
        """Return the bytes the delivery sent, to compare with what the frame reports.

        They are read back by the stored key: a render made now can differ from what was sent
        before an update changed the processing, and the frame would look like foreign content.
        Only a variant that is gone is made again.
        """
        image = await self._library.get(delivery.image_id)
        if delivery.variant_key:
            kept = await self._library.sent_variant(image.id, delivery.variant_key)
            if kept is not None:
                return kept
        _key, variant = await self._library.variant(image, self.frame, delivery.fit)
        return variant

    async def _upload_with_retries(self, delivery: Delivery, variant: bytes) -> None:
        """Upload, and upload again after a pause when the picture certainly did not land.

        Every try goes through the request limiter, so a budget error ends it like any other.
        During the pause after a reported failure the stored ``upload_sent`` is False (the cloud
        said nothing landed, so a restart there sends again), and True again right before the
        next try. An answer that leaves it open keeps it True: a restart then only confirms.
        """
        left_open: ApiUnclearError | None = None
        self._uploaded_now, self._entry_of = delivery.id, None
        for pause in (*UPLOAD_RETRY_PAUSES, None):
            try:
                await self._openapi.upload(self.frame.device_id, variant)
            except ApiUploadFailedError as err:
                if pause is None:
                    raise
                _LOGGER.debug("Cloud upload failed (%s), trying again in %s s", err.message, pause)
                await self._set(delivery, ctx={"upload_sent": False})
                await _sleep(pause)
                await self._set(delivery, ctx={"upload_sent": True})
            except ApiUnclearError as err:
                left_open = err
                await self._set(delivery, ctx={"unclear": str(err)})
                await _sleep(pause or UPLOAD_RETRY_PAUSES[-1])
                if await self._may_have_landed(delivery, variant, err):
                    return  # the confirmation decides
                if pause is None:
                    raise
            except FrameFullError:
                # The try left open may have landed late and taken the last place itself.
                if left_open and await self._may_have_landed(delivery, variant, left_open):
                    return
                raise
            else:
                return

    async def _may_have_landed(
        self, delivery: Delivery, variant: bytes, err: ApiUnclearError
    ) -> bool:
        """Look for an upload the cloud left open; False only when the album proves it is not there.

        The error stays stored only while nothing can tell: when no look ever finds the picture,
        the delivery ends with it. A later try gets its own answer.
        """
        landed = await self._upload_landed(delivery, variant)
        _LOGGER.debug("Unclear upload (%s) for %s, landed: %s", err, delivery.id, landed)
        await self._set(delivery, ctx={"unclear": str(err) if landed is None else None})
        return landed is not False

    async def _confirm_and_finish(self, delivery: Delivery, variant: bytes) -> None:
        resumed = bool(self._ctx[delivery.id].get("confirm_started"))
        if await self._shown_over_bluetooth(delivery, variant):
            return
        t0 = dt_util.utcnow()
        ctx = self._ctx[delivery.id]
        # The deadline survives a restart: the persisted start counts, not the resume.
        started = ctx.get("confirm_started")
        started_at = datetime.fromisoformat(started) if started else t0
        # Time spent on Bluetooth just now takes nothing from the cloud's.
        deadline = (started_at if resumed else t0) + timedelta(seconds=CONFIRM_DEADLINE_SECONDS)
        delivery = await self._set(
            delivery,
            phase=DeliveryPhase.CONFIRMING,
            ctx={"confirming": True, "confirm_started": started_at.isoformat()},
        )
        self._coordinator.expect(variant)
        baseline = self._ctx[delivery.id].get("baseline_key")
        previous = 0
        others = 0
        for offset in CONFIRM_SCHEDULE:
            remaining = max((deadline - dt_util.utcnow()).total_seconds(), 0)
            wait = (offset - previous) * random.uniform(1 - CONFIRM_JITTER, 1 + CONFIRM_JITTER)
            previous = offset
            await _sleep(min(wait, remaining))
            outcome = await self._confirm_poll(variant, baseline)
            if outcome is True and await self._ended_selected(delivery, t0):
                return
            others = others + 1 if outcome is False else 0
            if offset in AGAIN_AFTER and await self._again_over_bluetooth(delivery, variant):
                return
            if dt_util.utcnow() >= deadline:
                break
        if again := await self._resend(delivery, variant, started_at):
            await self._confirm_and_finish(again, variant)
            return
        # The try notes itself on the stored delivery: keep that through the next _set.
        delivery = self._deliveries[delivery.id]
        if others < REPLACED_POLLS and await self._fail_if_lost(delivery, variant):
            return
        if self.frame.fetches_on_wake:
            shown, others = await self._park_until_wake(
                delivery, variant, baseline, started_at, others
            )
            # The park froze its end on the stored delivery: keep it through the next _set.
            delivery = self._deliveries[delivery.id]
            if shown:
                delivery = await self._set(delivery, timings=self._timing(delivery, "confirm", t0))
                await self._finish(delivery, DeliveryPhase.SHOWN)
                return
        delivery = await self._set(delivery, timings=self._timing(delivery, "confirm", t0))
        await self._finish_unseen(delivery, variant, others)

    async def _ended_selected(self, delivery: Delivery, t0: datetime) -> bool:
        """End a delivery whose picture the cloud reports; False while the frame may lack it."""
        shown = await self._arrived(delivery)
        if not shown and self._why_unproven(delivery) != CLOUD_ONLY:
            return False
        # Without the app account more looks would tell nothing more.
        delivery = await self._set(delivery, timings=self._timing(delivery, "confirm", t0))
        await self._finish(
            delivery,
            DeliveryPhase.SHOWN if shown else DeliveryPhase.UNCONFIRMED,
            None if shown else CLOUD_ONLY,
        )
        return True

    async def _finish_unseen(self, delivery: Delivery, variant: bytes, others: int) -> None:
        """End a delivery whose picture the frame was never seen to show."""
        if others >= REPLACED_POLLS:
            # Other content showed in the last polls: somebody else chose it.
            await self._finish(delivery, DeliveryPhase.REPLACED)
        elif self._cloud_selected(delivery):
            await self._finish(delivery, DeliveryPhase.UNCONFIRMED, self._why_unproven(delivery))
        else:
            # A Gen 1 upload joins the album without being shown: say so when it landed,
            # but never claim a display nobody saw.
            landed = await self._landed(variant)
            await self._finish(delivery, DeliveryPhase.UNCONFIRMED, "landed" if landed else None)

    async def _fail_if_lost(self, delivery: Delivery, variant: bytes) -> bool:
        """End a delivery whose upload the cloud left open and that shows up nowhere.

        Without this it would wait hours for a frame that has nothing to fetch.
        """
        failure = self._ctx[delivery.id].get("unclear")
        if not failure or self._cloud_selected(delivery):
            return False
        landed = await self._upload_landed(delivery, variant)
        if landed is None:
            landed = await self._landed(variant)
        if not landed:
            await self._finish(delivery, DeliveryPhase.FAILED, failure)
        return not landed

    async def _park_until_wake(
        self,
        delivery: Delivery,
        variant: bytes,
        baseline: str | None,
        started_at: datetime,
        others: int,
    ) -> tuple[bool, int]:
        """Keep a delivery to a sleeping frame confirming without polling the cloud.

        The frame fetches the picture at its next wake, which can be many minutes after the
        active window. Only the coordinator's regular refresh (its normal interval, already
        in the request budget) looks at the status; each one is compared here. Ends when the
        picture shows, when a newer delivery waits behind this one, or at ``wake_wait_end``,
        after one last poll then. The end is frozen on the delivery (``wait_until``) and
        reused after a restart. Returns whether it showed and how many of the latest polls in a
        row showed other content. A wake without a new report (a newer delivery, the album view)
        counts nothing: one report is one poll, also the one the last active poll already read.
        """
        counted = self._coordinator.data
        end = delivery.wait_until
        if end is None:
            end = wake_wait_end(started_at, self._coordinator.wake_rhythm())
            await self._set(delivery, wait_until=end)
        newer_waits = False
        unsub = self._coordinator.async_add_listener(self._woken.set)
        try:
            while (left := (end - dt_util.utcnow()).total_seconds()) > 0:
                if any(d.phase is DeliveryPhase.QUEUED for d in self._deliveries.values()):
                    newer_waits = True
                    break
                self._woken.clear()
                if not await _wait_refresh(self._woken, left):
                    break
                status = self._coordinator.data if self._coordinator.last_update_success else None
                if status is not None and status is counted:
                    continue
                counted = status if status is not None else counted
                outcome = await self._compare_reported(status, variant, baseline)
                if outcome is True and await self._settled(delivery):
                    return self._why_unproven(delivery) != CLOUD_ONLY, 0
                others = others + 1 if outcome is False else 0
        finally:
            unsub()
        if not newer_waits:
            # The regular refresh may not have fallen between the wake and the end: look once.
            outcome = await self._confirm_poll(variant, baseline)
            if outcome is True and await self._settled(delivery):
                return self._why_unproven(delivery) != CLOUD_ONLY, 0
            others = others + 1 if outcome is False else 0
        return False, others

    async def _settled(self, delivery: Delivery) -> bool:
        """Return True when the frame holds the picture, or when nothing can ever tell."""
        return await self._arrived(delivery) or self._why_unproven(delivery) == CLOUD_ONLY

    def _late_candidate(self) -> Delivery | None:
        """Return the newest delivery when it ended UNCONFIRMED recently and nothing runs."""
        if any(not d.phase.is_final for d in self._deliveries.values()):
            return None
        history = self.history()
        newest = history[-1] if history else None
        if newest is None or newest.phase is not DeliveryPhase.UNCONFIRMED:
            return None
        age = (dt_util.utcnow() - newest.updated_at).total_seconds()
        return newest if age <= WAKE_WAIT_CAP_SECONDS else None

    @callback
    def _on_refresh(self) -> None:
        """Look at a regular refresh once for a picture that arrived after its delivery gave up."""
        self._see_caught_up()
        if self._late_task is not None and not self._late_task.done():
            return
        if self._late_candidate() is None:
            return
        self._late_task = self._hass.async_create_background_task(
            self._reconcile_late(), f"{DOMAIN} late look {self.frame.device_id}"
        )

    async def _reconcile_late(self) -> None:
        """Mark the newest UNCONFIRMED delivery SHOWN when a regular refresh shows its picture.

        A Gen 2 frame can be offline past the confirm deadline and show the picture when it
        is back; a Gen 1 frame can fetch it at a later wake. The marker ``late`` keeps this wait
        out of the confirm statistics.
        """
        status = self._coordinator.data if self._coordinator.last_update_success else None
        delivery = self._late_candidate()
        if delivery is None or status is None or status.reported is None:
            return
        if self.frame.fetches_on_wake:
            if self._arrived_late(delivery):
                await self._finish_late(delivery)
            return
        look = (delivery.id, status.reported.object_key)
        if look == self._late_seen:
            return
        try:
            variant = await self._sent_bytes(delivery)
            baseline = self._ctx.get(delivery.id, {}).get("baseline_key")
            shown = await self._compare_reported(status, variant, baseline)
        except (LibraryError, InvalidImageError, OSError) as err:
            _LOGGER.debug("Late look at %s failed: %s", delivery.id, err)
            return
        if shown is None and self._coordinator.cached_key != look[1]:
            # The picture of this report is not cached yet: look at it again next time.
            return
        self._late_seen = look
        # A newer delivery may have been queued while the variant was read.
        if shown is not True or self._late_candidate() is not self._deliveries[delivery.id]:
            return
        await self._finish_late(delivery)

    async def _finish_late(self, delivery: Delivery) -> None:
        delivery = await self._set(delivery, timings={**delivery.timings, "late": 1})
        await self._finish(delivery, DeliveryPhase.SHOWN)
