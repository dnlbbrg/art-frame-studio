"""Per-frame delivery queue: one image at a time, honest about what really happened.

Every phase change is persisted before the side effect it announces, so a restart
reconciles through status and album instead of replaying a command blindly.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from dataclasses import replace
from datetime import datetime
import logging
import re
from typing import TYPE_CHECKING, Any, Literal
import uuid

from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .api.errors import (
    ApiAuthError,
    ApiBudgetError,
    ApiError,
    ApiNotSentError,
    ApiPayloadTooLargeError,
    ApiUnavailableError,
    FrameFullError,
)
from .const import (
    CONFIRM_STEP_TIMEOUT_SECONDS,
    DOMAIN,
    EVENT_DELIVERY_FINISHED,
    EVENT_IMAGE_SHOWN,
    HISTORY_LENGTH,
    PRIORITY_MANUAL,
)
from .delivery_cancel import Cancelled, CancelMixin
from .delivery_confirm import ConfirmMixin
from .delivery_expiry import ExpiryMixin
from .delivery_restore import SOURCE_RESTORE, SOURCE_SCHEDULE, SOURCE_TURN, RestoreMixin
from .delivery_room import DiskFullBackupError, RoomMixin
from .delivery_turn import TurnMixin
from .frame_sync import FrameSync
from .imaging import InvalidImageError
from .imaging_variant import VariantTooLargeError
from .library_errors import LibraryError
from .models import Capability, Delivery, DeliveryPhase, FrameInfo
from .repairs import async_clear_frame_full, async_raise_frame_full
from .storage import VersionedStore
from .store_data import stored_dict

if TYPE_CHECKING:
    from homeassistant.config_entries import ConfigEntry

    from .api.app import AppClient
    from .api.openapi import OpenApiClient
    from .coordinator import FrameCoordinator
    from .library import Library

_LOGGER = logging.getLogger(__name__)


class DeliveryQueue(CancelMixin, ExpiryMixin, RoomMixin, ConfirmMixin, RestoreMixin, TurnMixin):
    """Serial queue that brings library images to one frame and confirms them."""

    # PLR0917: built in one place (setup) with named collaborators.
    def __init__(  # noqa: PLR0917
        self,
        hass: HomeAssistant,
        entry: ConfigEntry | None,
        frame: FrameInfo,
        coordinator: FrameCoordinator,
        openapi: OpenApiClient,
        app: AppClient | None,
        library: Library,
        sync: FrameSync | None = None,
    ) -> None:
        """Create the queue; call ``resume_after_restart`` once to load and reconcile.

        ``sync`` keeps the map of album entries already copied into the library; without
        one the queue makes its own (tests, a frame without a sync).
        """
        self._hass = hass
        self._entry = entry
        self.frame = frame
        self._coordinator = coordinator
        self._openapi = openapi
        self._app = app
        self._library = library
        slug = re.sub(r"[^a-z0-9]+", "_", frame.device_id.lower())
        self._store: Store[dict[str, Any]] = VersionedStore(
            hass, f"deliveries_{slug}", atomic_writes=True
        )
        self._deliveries: dict[str, Delivery] = {}
        self._ctx: dict[str, dict[str, Any]] = {}
        self._loaded = False  # unload keeps the stored file while it was never read
        # Owns the album entry -> library image map, so a repeated backup downloads nothing twice.
        self.sync = sync or FrameSync(hass, coordinator, library, app)
        self.sync.queue = self
        self._shown_image_id: str | None = None
        self._shown_fit = "cover"
        self._shown_mounting: int | None = None
        self._turn_from: int | None = None
        self._turn_unsub: CALLBACK_TYPE | None = None
        self._turn_waiting = False
        self._closed = False
        self._restore_token: dict[str, Any] | None = None
        self._restore_unsub: CALLBACK_TYPE | None = None
        self._current_id: str | None = None
        self._worker: asyncio.Task[None] | None = None
        self._listeners: list[Callable[[Delivery], None]] = []
        self._loaded_listeners: list[CALLBACK_TYPE] = []
        self._album_listed_at: datetime | None = None
        # Set by a regular status refresh and by a newer delivery, so a parked wait looks again.
        self._woken = asyncio.Event()
        # Late reconciliation (a frame that joins rotation): the listener and the last look.
        self._late_unsub: CALLBACK_TYPE | None = None
        self._late_seen: tuple[str, str] | None = None
        self._late_task: asyncio.Task[None] | None = None
        self._turn_warned: datetime | None = None

    # ------------------------------------------------------------------ public

    def current(self) -> Delivery | None:
        """Return the delivery being worked on right now."""
        return self._deliveries.get(self._current_id) if self._current_id else None

    def history(self) -> list[Delivery]:
        """Return the last deliveries, oldest first."""
        return sorted(self._deliveries.values(), key=lambda d: d.created_at)[-HISTORY_LENGTH:]

    @callback
    def async_add_listener(self, listener: Callable[[Delivery], None]) -> CALLBACK_TYPE:
        """Call ``listener`` with the new state on every delivery change."""
        self._listeners.append(listener)

        @callback
        def remove() -> None:
            if listener in self._listeners:
                self._listeners.remove(listener)

        return remove

    @callback
    def async_add_loaded_listener(self, listener: CALLBACK_TYPE) -> CALLBACK_TYPE:
        """Call ``listener`` once the stored deliveries are loaded, without a delivery change."""
        self._loaded_listeners.append(listener)

        @callback
        def remove() -> None:
            if listener in self._loaded_listeners:
                self._loaded_listeners.remove(listener)

        return remove

    async def submit(
        self,
        image_id: str,
        *,
        fit: Literal["cover", "contain"] = "cover",
        priority: int,
        source: str,
        temporary_seconds: int | None = None,
    ) -> Delivery:
        """Queue an image for this frame."""
        self._ensure_open()
        if not self.frame.offers(Capability.UPLOAD):
            raise ServiceValidationError(
                translation_domain=DOMAIN,
                translation_key="cannot_receive",
                translation_placeholders={"frame": self.frame.name},
            )
        image = await self._library.get(image_id)
        if image.trashed_at is not None:
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="image_in_trash"
            )
        await self._expire_stale()
        for other in list(self._deliveries.values()):
            if other.phase is not DeliveryPhase.QUEUED:
                continue
            # A newer schedule tick replaces a pending one; a manual choice replaces all of them;
            # a picture sent again after a turn gives way to anything newer.
            if other.source == SOURCE_TURN or (
                other.source == SOURCE_SCHEDULE
                and (source == SOURCE_SCHEDULE or priority >= PRIORITY_MANUAL)
            ):
                await self._finish(other, DeliveryPhase.CANCELLED, "superseded")
        self._ensure_open()
        if priority >= PRIORITY_MANUAL and not temporary_seconds and source != SOURCE_RESTORE:
            # The choice is made at submit: a newer manual choice invalidates the restore
            # token now, so a restore that comes due while it is pending cannot override it.
            self._clear_restore()
        now = dt_util.utcnow()
        delivery = Delivery(
            id=uuid.uuid4().hex,
            device_id=self.frame.device_id,
            image_id=image_id,
            variant_key="",
            priority=priority,
            phase=DeliveryPhase.QUEUED,
            created_at=now,
            updated_at=now,
            source=source,
            fit=fit,
            temporary_seconds=temporary_seconds,
        )
        self._deliveries[delivery.id] = delivery
        self._ctx[delivery.id] = {}
        self._library.pin(image_id, delivery.id)
        await self._save()
        self._notify(delivery)
        self._ensure_worker()
        self._woken.set()
        return delivery

    async def resume_after_restart(self) -> None:
        """Load the persisted state and reconcile unfinished deliveries."""
        data = stored_dict(await self._store.async_load(), self._store.key)
        self._deliveries = {
            d["delivery"]["id"]: Delivery.from_dict(d["delivery"])
            for d in data.get("deliveries", [])
        }
        self._ctx = {d["delivery"]["id"]: d.get("ctx", {}) for d in data.get("deliveries", [])}
        # The album map moved into the frame sync; an older store hands it over once.
        await self.sync.async_load()
        await self.sync.adopt(data.get("imported", {}))
        self._shown_image_id = data.get("shown_image_id")
        self._shown_fit = data.get("shown_fit", "cover")
        self._shown_mounting = data.get("shown_mounting")
        if token := data.get("restore"):
            self._load_restore(token)
        self._loaded = True
        await self._expire_stale()
        await self._finish_cancelled()
        for delivery in self._deliveries.values():
            if not delivery.phase.is_final:
                self._library.pin(delivery.image_id, delivery.id)
        await self._save()
        # The entities were added before this load: the state sensor reads unknown after a
        # restart until it looks again. Not a delivery change, so the event entity stays quiet.
        for loaded in list(self._loaded_listeners):
            loaded()
        if any(not d.phase.is_final for d in self._deliveries.values()):
            self._ensure_worker()
        if self._late_unsub is None:
            # Costs no request: it only looks at the regular refreshes that happen anyway.
            self._late_unsub = self._coordinator.async_add_listener(self._on_refresh)

    async def async_unload(self) -> None:
        """Cancel the worker and timers and flush state, keeping the restore for the next queue."""
        self._closed = True
        self._clear_timer()
        self._clear_turn_timer()
        if self._late_unsub is not None:
            self._late_unsub()
            self._late_unsub = None
        tasks = [t for t in (self._late_task, self._worker) if t is not None]
        self._late_task = self._worker = None
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        if self._loaded:
            await self._save()

    # ------------------------------------------------------------- persistence

    def _data(self) -> dict[str, Any]:
        keep = sorted(self._deliveries.values(), key=lambda d: d.created_at)
        finals = [d for d in keep if d.phase.is_final][-HISTORY_LENGTH:]
        live = [d for d in keep if not d.phase.is_final]
        return {
            "deliveries": [
                {"delivery": d.to_dict(), "ctx": self._ctx.get(d.id, {})} for d in finals + live
            ],
            "shown_image_id": self._shown_image_id,
            "shown_fit": self._shown_fit,
            "shown_mounting": self._shown_mounting,
            "restore": self._restore_token,
        }

    async def _save(self) -> None:
        data = self._data()
        keep = {d["delivery"]["id"] for d in data["deliveries"]}
        for delivery_id in list(self._deliveries):
            if delivery_id not in keep:
                self._deliveries.pop(delivery_id)
                self._ctx.pop(delivery_id, None)
        await self._store.async_save(data)

    def _notify(self, delivery: Delivery) -> None:
        for listener in list(self._listeners):
            try:
                listener(delivery)
            except Exception:
                _LOGGER.exception("Delivery listener failed")

    async def _set(self, delivery: Delivery, **changes: Any) -> Delivery:
        """Persist a phase change (before its side effect) and tell listeners."""
        ctx_changes = changes.pop("ctx", None)
        if ctx_changes:
            self._ctx[delivery.id].update(ctx_changes)
        updated = replace(delivery, updated_at=dt_util.utcnow(), **changes)
        self._deliveries[delivery.id] = updated
        await self._save()
        self._notify(updated)
        return updated

    def _timing(self, delivery: Delivery, name: str, since: datetime) -> dict[str, float]:
        seconds = (dt_util.utcnow() - since).total_seconds()
        return {**self._deliveries[delivery.id].timings, name: round(seconds, 3)}

    # ------------------------------------------------------------------ worker

    async def _pick(self) -> Delivery | None:
        await self._expire_stale()
        pending = [d for d in self._deliveries.values() if not d.phase.is_final]
        if not pending and await self._resend_turned():
            pending = [d for d in self._deliveries.values() if not d.phase.is_final]
        if not pending:
            return None
        # Interrupted deliveries (resumed after a restart) go first, then priority, then age.
        return min(
            pending,
            key=lambda d: (d.phase is DeliveryPhase.QUEUED, -d.priority, d.created_at),
        )

    def _ensure_worker(self) -> None:
        if not self._closed and (self._worker is None or self._worker.done()):
            self._worker = self._hass.async_create_background_task(
                self._run_worker(), f"{DOMAIN} delivery {self.frame.device_id}"
            )

    async def _run_worker(self) -> None:
        while (delivery := await self._pick()) is not None:
            self._current_id = delivery.id
            try:
                await self._process(delivery)
            finally:
                self._current_id = None
        self._worker = None

    async def _process(self, delivery: Delivery) -> None:
        try:
            await self._process_once(delivery)
        finally:
            # Whatever ended the delivery, the coordinator no longer waits for its picture.
            self._coordinator.expect(None)

    async def _process_once(self, delivery: Delivery) -> None:
        try:
            await self._deliver(delivery)
        except Cancelled:
            await self._finish(
                self._deliveries[delivery.id],
                DeliveryPhase.CANCELLED,
                self._cancel_reason(delivery),
            )
        except FrameFullError:
            async_raise_frame_full(self._hass, self.frame.device_id, self.frame.name)
            await self._finish(self._deliveries[delivery.id], DeliveryPhase.FAILED, "frame_full")
        except ApiBudgetError as err:
            self._note_retry_after(delivery, err)
            await self._finish(
                self._deliveries[delivery.id], DeliveryPhase.FAILED, f"budget: {err}"
            )
        except ApiAuthError as err:
            await self._finish(self._deliveries[delivery.id], DeliveryPhase.FAILED, f"auth: {err}")
        except ApiNotSentError:
            # Offline before the first byte: say so, the picture can be sent again right away.
            await self._finish(self._deliveries[delivery.id], DeliveryPhase.FAILED, "unreachable")
        except ApiPayloadTooLargeError:
            # The imaging code guarantees MAX_VARIANT_BYTES, so a 413 means that guarantee broke.
            _LOGGER.error(
                "The cloud refused the upload of %s as too large although the variant fits "
                "the budget",
                delivery.id,
            )
            await self._finish(
                self._deliveries[delivery.id], DeliveryPhase.FAILED, "variant_too_large"
            )
        except VariantTooLargeError:
            # Raised while preparing, before any cloud request: a local reason, not a vendor answer.
            await self._finish(
                self._deliveries[delivery.id], DeliveryPhase.FAILED, "variant_too_large"
            )
        except DiskFullBackupError:
            await self._finish(self._deliveries[delivery.id], DeliveryPhase.FAILED, "disk_full")
        except (ApiError, LibraryError, InvalidImageError, OSError) as err:
            await self._finish(self._deliveries[delivery.id], DeliveryPhase.FAILED, str(err))
        except asyncio.CancelledError:
            raise
        except Exception as err:
            _LOGGER.exception("Delivery %s crashed", delivery.id)
            await self._finish(self._deliveries[delivery.id], DeliveryPhase.FAILED, repr(err))

    # ---------------------------------------------------------------- pipeline

    async def _deliver(self, delivery: Delivery) -> None:
        ctx = self._ctx[delivery.id]
        resumed_confirm = bool(ctx.get("upload_sent") or ctx.get("confirming"))
        if resumed_confirm:
            # Upload was (possibly) sent before a restart: never send it again, and never show
            # PREPARING again. Only the bytes to compare are needed, bounded so a hung read
            # cannot keep the delivery alive for good.
            try:
                async with asyncio.timeout(CONFIRM_STEP_TIMEOUT_SECONDS):
                    variant = await self._sent_bytes(delivery)
            except TimeoutError:
                _LOGGER.warning("Resuming %s timed out reading its picture", delivery.id)
                await self._finish(delivery, DeliveryPhase.UNCONFIRMED)
                return
            await self._confirm_and_finish(delivery, variant)
            return
        image = await self._library.get(delivery.image_id)
        await self._remember_previous(delivery)
        # The stored phase stays queued until now: a newer choice may have replaced it meanwhile.
        if self._deliveries[delivery.id].phase.is_final:
            return
        self._checkpoint(delivery)
        t0 = dt_util.utcnow()
        delivery = await self._set(delivery, phase=DeliveryPhase.PREPARING, work_started_at=t0)
        frame = self.frame
        key, variant = await self._library.variant(image, frame, delivery.fit)
        delivery = await self._set(
            delivery,
            variant_key=key,
            timings=self._timing(delivery, "prepare", t0),
            ctx={"mounting": frame.mounting},
        )
        if await self._frame_shows(variant, delivery):
            delivery = await self._set(delivery, timings={**delivery.timings, "skipped": 1})
            await self._finish(delivery, DeliveryPhase.SHOWN)
            return
        self._checkpoint(delivery)
        # A chosen delete and the sweep wait meanwhile, and this waits for them.
        async with self.sync.frame_lock:
            self._checkpoint(delivery)
            delivery, variant = await self._make_room_and_upload(delivery, image, variant)
        await self._confirm_and_finish(delivery, variant)

    def _can_evict(self) -> bool:
        """Return True when the app exists and the frame may list and delete."""
        return (
            self._app is not None
            and self.frame.supports(Capability.DELETE)
            and self.frame.supports(Capability.ALBUM_LIST)
        )

    async def _upload(self, delivery: Delivery, variant: bytes) -> Delivery:
        t0 = dt_util.utcnow()
        reported = self._coordinator.data.reported if self._coordinator.data else None
        delivery = await self._set(
            delivery,
            phase=DeliveryPhase.UPLOADING,
            ctx={"upload_sent": True, "baseline_key": reported.object_key if reported else None},
        )
        self._coordinator.expect(variant)
        try:
            await self._upload_with_retries(delivery, variant)
        except FrameFullError, ApiNotSentError:
            # Nothing reached the cloud (or it said no room): confirming could never succeed.
            self._ctx[delivery.id]["upload_sent"] = False
            raise
        except ApiUnavailableError:
            # The reply was lost; the frame may have the image. Reconcile by confirming.
            _LOGGER.debug("Upload reply lost for %s, confirming instead", delivery.id)
        except ApiError:
            self._ctx[delivery.id]["upload_sent"] = False
            raise
        return await self._set(delivery, timings=self._timing(delivery, "upload", t0))

    # ------------------------------------------------------------------ finish

    def _fire_finished(self, delivery: Delivery) -> None:
        self._hass.bus.async_fire(
            EVENT_DELIVERY_FINISHED,
            {
                "device_id": delivery.device_id,
                "delivery_id": delivery.id,
                "image_id": delivery.image_id,
                "phase": delivery.phase.value,
                "source": delivery.source,
                "error": delivery.error,
            },
        )

    async def _finish(
        self, delivery: Delivery, phase: DeliveryPhase, error: str | None = None
    ) -> None:
        delivery = replace(delivery, phase=phase, error=error, updated_at=dt_util.utcnow())
        self._deliveries[delivery.id] = delivery
        self._library.unpin(delivery.image_id, delivery.id)
        if self._counts_as_reached(delivery):
            self._after_shown(delivery)
            self._shown_image_id, self._shown_fit = delivery.image_id, delivery.fit
            self._shown_mounting = self._ctx.get(delivery.id, {}).get("mounting")
            async_clear_frame_full(self._hass, self.frame.device_id)
        elif phase is DeliveryPhase.REPLACED:
            # Somebody else chose newer content: never restore over it.
            self._shown_image_id = None
            self._clear_restore()
        else:
            self._after_ended(delivery)
        await self._save()
        self._notify(delivery)
        if phase is DeliveryPhase.SHOWN:
            self._hass.bus.async_fire(
                EVENT_IMAGE_SHOWN,
                {
                    "device_id": delivery.device_id,
                    "delivery_id": delivery.id,
                    "image_id": delivery.image_id,
                    "source": delivery.source,
                },
            )
        self._fire_finished(delivery)
