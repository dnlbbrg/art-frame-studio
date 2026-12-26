"""The conditions of the rotation scheduler: who may run, the woken tick and the rule albums."""

from __future__ import annotations

import asyncio
from dataclasses import replace
from datetime import datetime
from typing import TYPE_CHECKING, Any

from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect

from .models import DeliveryPhase
from .models_schedule import Rotation
from .runtime import SIGNAL_CHANGED
from .scheduler_windows import AlbumSource, DeliveryQueueLike

if TYPE_CHECKING:
    from .conditions import ConditionEngine
    from .sleep import SleepManager


def without_deleted_rule_albums(rotation: Rotation, albums: set[str]) -> Rotation:
    """Clear the album of every rule whose album is gone, so the rule runs the rotation's own.

    A rotation that ran with the own source outside its rules only because a rule had an album
    goes back to holding, else the stored rotation would fail its own validation.
    """
    if all(not r.album_id or r.album_id in albums for r in rotation.rules):
        return rotation
    rules = [
        r if not r.album_id or r.album_id in albums else replace(r, album_id="")
        for r in rotation.rules
    ]
    outside = rotation.outside if any(r.album_id for r in rules) else "hold"
    return replace(rotation, rules=rules, outside=outside)


class ConditionsMixin:
    """Condition methods of RotationScheduler; they read and write its rotations and run state."""

    _hass: HomeAssistant
    _library: AlbumSource
    _conditions: ConditionEngine | None
    _sleep: SleepManager
    _rotations: dict[str, Rotation]
    _queues: dict[str, DeliveryQueueLike]
    _last_run: dict[str, datetime]
    _pending: dict[str, tuple[str, datetime | None]]
    _tick_waiting: bool
    _woken_tasks: set[asyncio.Task[None]]
    _unsub: CALLBACK_TYPE | None
    _unsub_albums: CALLBACK_TYPE | None

    if TYPE_CHECKING:

        async def _save(self) -> None: ...

        def _changed(self) -> None: ...

        def _targets(self, rotation: Rotation) -> list[str]: ...

        async def tick(self, now: datetime | None = None) -> None:
            """Submit the next image to every frame whose rotation is due."""

    @property
    def conditions(self) -> ConditionEngine | None:
        """Return the condition engine (None in a scheduler built without one)."""
        return self._conditions

    def _condition_met(self, rotation: Rotation) -> bool:
        """Return True while every condition of the rotation holds.

        Without an engine a rotation holds only when it has no conditions.
        """
        if self._conditions is None:
            return not rotation.conditions
        return self._conditions.holds(rotation)

    def _watch_conditions(self) -> None:
        if self._conditions is not None:
            self._conditions.watch(self._rotations.values())

    @callback
    def _on_conditions_change(self, _rotation_ids: set[str]) -> None:
        """Run a tick now: a rotation that began to hold changes once, dwell allowing."""
        self._request_tick()

    @callback
    def _on_presence_change(self) -> None:
        """Nobody home began or ended: tell the panel and tick now, so a frame wakes at once."""
        self._sleep.changed()
        self._request_tick()

    def _request_tick(self) -> None:
        """Run a tick soon, beside the minute tick; wakes that come while one waits join it.

        Nothing runs before `start`: the delivery queues are still loading what they stored, and
        a submit into them would be replaced by that load. The minute tick catches up after it.
        """
        if self._unsub is None or self._tick_waiting:
            return
        self._tick_waiting = True
        task = self._hass.async_create_task(self._woken_tick(), eager_start=False)
        self._woken_tasks.add(task)
        task.add_done_callback(self._woken_tasks.discard)

    async def _woken_tick(self) -> None:
        # Cleared first: a wake that comes during the tick runs one more, after this one.
        self._tick_waiting = False
        await self.tick()

    def _driving(self, rotation_id: str, device_id: str) -> Rotation | None:
        """Return the rotation as it is now when it runs and drives the frame, else None."""
        rotation = self._rotations.get(rotation_id)
        if rotation is None or not rotation.runs or device_id not in self._targets(rotation):
            return None
        return rotation

    async def _cancel_pending(self, rotation: Rotation, device_id: str) -> None:
        """Undo this rotation's change on the frame when it still waits in the queue.

        The rotation is not active (no rule now, or a condition does not hold): the delivery that
        is queued and not yet uploading is cancelled, its dwell given back and it is no skipped
        change. Other rotations' deliveries and an upload in progress stay.
        """
        await self._cancel_pending_key(f"{rotation.id}:{device_id}", "not_active")

    async def _cancel_undriven(self) -> None:
        """Undo the queued changes of rotations that no longer drive their frame.

        A rotation was deleted, switched off or moved to other frames: what it still has waiting
        in a queue must not reach the frame after that.
        """
        for key in list(self._pending):
            rotation_id, device_id = key.rsplit(":", 1)
            if self._driving(rotation_id, device_id) is None:
                await self._cancel_pending_key(key, "not_active")

    async def _cancel_frame_pending(self, device_id: str) -> None:
        """Undo every queued change of a frame: a person sent a picture, which comes first."""
        for key in list(self._pending):
            if key.rsplit(":", 1)[-1] == device_id:
                await self._cancel_pending_key(key, "superseded")

    async def _cancel_pending_key(self, key: str, error: str) -> None:
        if (pending := self._pending.get(key)) is None or (
            queue := self._queues.get(key.rsplit(":", 1)[-1])
        ) is None:
            return
        delivery_id, previous = pending
        if not any(
            d.id == delivery_id and d.phase is DeliveryPhase.QUEUED for d in queue.history()
        ):
            return
        if await queue.cancel(delivery_id, error=error):
            del self._pending[key]
            if previous is None:
                self._last_run.pop(key, None)
            else:
                self._last_run[key] = previous
            await self._save()

    async def _prune_rule_albums(self) -> None:
        """Clear the deleted rule albums of every stored rotation."""
        albums = {a.id for a in await self._library.albums()}
        changed = False
        for rotation in list(self._rotations.values()):
            if (pruned := without_deleted_rule_albums(rotation, albums)) is not rotation:
                self._rotations[rotation.id] = pruned
                changed = True
        if changed:
            await self._save()
            self._changed()

    @callback
    def _on_signal(self, kind: str, _detail: dict[str, Any] | None = None) -> None:
        if kind == "albums":
            self._hass.async_create_task(self._prune_rule_albums())

    async def _start_conditions(self) -> None:
        """Load the engine, drop the rule albums that are gone and listen for album changes."""
        if self._conditions is not None:
            self._conditions.on_change = self._on_conditions_change
            self._conditions.on_presence = self._on_presence_change
            await self._conditions.async_load()
        await self._prune_rule_albums()
        self._watch_conditions()
        self._unsub_albums = async_dispatcher_connect(self._hass, SIGNAL_CHANGED, self._on_signal)

    def _stop_conditions(self) -> None:
        """Stop the album listener, the woken tick and the engine."""
        if self._unsub_albums is not None:
            self._unsub_albums()
            self._unsub_albums = None
        for task in self._woken_tasks:
            task.cancel()
        if self._conditions is not None:
            self._conditions.unload()
