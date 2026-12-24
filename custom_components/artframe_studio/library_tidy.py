"""The one-time tidy of the library: smaller photos, place and date titles, merged duplicates.

A run goes through four phases over the live pictures: ``looking`` (capture time, place, look),
``duplicates``, ``pixels`` and ``titles``. ``check`` does all of it in memory and keeps the
plan, ``apply`` writes it. Every picture is one atomic step, the store is saved after each, so a
run can be stopped, paused and resumed after a restart. It makes no request to any frame.
"""

from __future__ import annotations

import asyncio
from collections import deque
from collections.abc import Awaitable, Callable, Sequence
import copy
from datetime import UTC, datetime
import logging
import time
from typing import TYPE_CHECKING, Any

from homeassistant.core import callback
from homeassistant.helpers.start import async_at_started

from .library_errors import DiskFullError
from .library_merge import complete_pending_merges
from .library_tidy_status import (
    Data,
    fresh_data,
    fresh_plan,
    fresh_progress,
    item_of,
    live_groups,
    status_of,
    summary,
)
from .library_tidy_steps import Facts, TidySteps, TidyStop
from .library_titles import title_language
from .runtime import async_notify_changed
from .storage import VersionedStore
from .store_data import stored_dict

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

    from .runtime import ArtFrameConfigEntry, ArtFrameRuntime
    from .wire import Signer

_LOGGER = logging.getLogger(__name__)

TIDY_WORKERS = 3  # pictures looked at or re-encoded at once; the decode gate caps the pixels
RESUME_DELAY = 60  # seconds after Home Assistant started before a cut short run goes on
EVENT_INTERVAL = 0.5  # seconds between two progress events, a phase or state change is sent at once


def _clock() -> float:
    return time.monotonic()


class LibraryTidy(TidySteps):
    """The tidy of one entry's library: its state, its plan and the run in the background."""

    def __init__(self, hass: HomeAssistant, runtime: ArtFrameRuntime) -> None:
        """Create the tidy; ``load`` reads what an earlier run left behind."""
        self._hass = hass
        self._rt = runtime
        self._library = runtime.library
        self._store = VersionedStore(hass, "library_tidy", atomic_writes=True)
        self._data: Data = fresh_data()
        self._task: asyncio.Task[None] | None = None
        self._stopping = False
        self._facts: dict[str, Facts] = {}
        self._last_event = 0.0

    async def load(self) -> None:
        """Read the saved state; a run that was cut short stays ``running`` or ``checking``."""
        saved = stored_dict(await self._store.async_load(), self._store.key)
        self._data = {**fresh_data(), **saved}

    # ------------------------------------------------------------------ reading

    def status(self, sign: Signer) -> dict[str, Any]:
        """Return the TidyStatus; the stored plan is filtered through the pairs kept apart."""
        return status_of(self._data, self._library, sign)

    @property
    def running(self) -> bool:
        """Return True while a check or an apply is in the background."""
        return self._task is not None and not self._task.done()

    # ------------------------------------------------------------------ commands

    async def check(self) -> None:
        """Make the plan in memory and write nothing; a run in progress is left alone."""
        if self.running:
            return
        self._facts = {}
        now = datetime.now(UTC).isoformat()
        self._data.update(
            state="checking",
            plan=fresh_plan(now, title_language(self._hass)),
            progress=fresh_progress(),
            started_at=now,
            finished_at=None,
            result=None,
            error=None,
        )
        await self._begin(self._check())

    async def apply(self) -> None:
        """Tidy the library now, or continue what a stop, a failure or a restart cut short."""
        if self.running:
            return
        data = self._data
        now = datetime.now(UTC).isoformat()
        if data["state"] == "checked":
            # The check's sizes are an estimate: the result counts only what the run really did.
            for item in data["plan"]["items"].values():
                item.update(action="keep", bytes_before=0, bytes_after=0)
            data.update(progress=fresh_progress(), started_at=now)
        elif data["state"] not in ("paused", "running", "failed") or data["plan"] is None:
            plan = fresh_plan(now, title_language(self._hass))
            data.update(plan=plan, progress=fresh_progress(), started_at=now)
        data.update(state="running", finished_at=None, result=None, error=None)
        await self._begin(self._apply())

    async def stop(self) -> None:
        """Ask the run to end after the pictures in hand and wait for it to do so."""
        if (task := self._task) is None or task.done():
            return
        self._stopping = True
        await asyncio.wait({task})

    @property
    def cut_short(self) -> bool:
        """Return True when a restart left a run or a merge unfinished."""
        return self._data["state"] in ("running", "checking") or bool(
            self._library.pending_merges()
        )

    async def resume_if_needed(self) -> None:
        """Finish merges a restart cut short, then continue a run that was in progress.

        Waits for Home Assistant to have started plus ``RESUME_DELAY``, so a restart does not
        compete with the start of the frames.
        """
        started = asyncio.Event()

        @callback
        def ready(_hass: HomeAssistant) -> None:
            # Without @callback this runs in a worker thread, where set() does not wake the loop.
            started.set()

        async_at_started(self._hass, ready)
        await started.wait()
        await asyncio.sleep(RESUME_DELAY)
        await complete_pending_merges(self._hass, self._rt)
        if self._data["state"] == "running":
            await self.apply()
        elif self._data["state"] == "checking":
            await self.check()

    async def async_shutdown(self) -> None:
        """Cancel the run on unload; its state stays saved, so it goes on at the next start."""
        if (task := self._task) is not None and not task.done():
            task.cancel()
            await asyncio.wait({task})

    # ------------------------------------------------------------------ run control

    async def _begin(self, run: Awaitable[None]) -> None:
        self._stopping = False
        self._task = self._hass.async_create_background_task(
            self._guard(run), "artframe_studio library tidy"
        )
        await self._save()
        self._notify(force=True)

    async def _guard(self, run: Awaitable[None]) -> None:
        try:
            await run
        except TidyStop:
            await self._stopped()
        except DiskFullError:
            await self._fail("disk_full")
        except Exception:
            _LOGGER.exception("The library tidy stopped on an unexpected error")
            await self._fail("internal")
        finally:
            # A stop that landed after the last picture must not end the next run at once.
            self._stopping = False

    async def _stopped(self) -> None:
        self._stopping = False
        data = self._data
        if data["state"] == "checking":
            data.update(
                state="idle",
                phase=None,
                done=0,
                total=0,
                plan=None,
                progress=fresh_progress(),
                started_at=None,
            )
        else:
            data["state"] = "paused"
        await self._save()
        self._notify(force=True)

    async def _fail(self, error: str) -> None:
        if self._data["state"] == "checking":
            # A check that stopped part way leaves no plan: kept, a retry would apply it
            # without the preview and the confirmation.
            self._data.update(plan=None, progress=fresh_progress(), done=0, total=0)
        self._data.update(
            state="failed", phase=None, error=error, finished_at=datetime.now(UTC).isoformat()
        )
        await self._save()
        self._notify(force=True)

    async def _save(self) -> None:
        # A copy: the store serialises in another thread while the workers go on changing it.
        await self._store.async_save(copy.deepcopy(self._data))

    def _notify(self, *, force: bool = False) -> None:
        """Tell the panel: progress every ``EVENT_INTERVAL``, a state or phase change at once."""
        if force or _clock() - self._last_event >= EVENT_INTERVAL:
            self._last_event = _clock()
            async_notify_changed(self._hass, "tidy", None)

    async def _announce(self, name: str, count: int) -> None:
        """Enter a phase the check answers at once (its work is done): save it, tell the panel."""
        self._data.update(phase=name, done=count, total=count)
        await self._save()
        self._notify(force=True)

    async def _phase[T](
        self, name: str, work: Sequence[T], step: Callable[[T], Awaitable[None]], workers: int
    ) -> None:
        """Run ``step`` over ``work``, ``workers`` at a time; a stop or failure ends it cleanly."""
        data = self._data
        data.update(phase=name, done=0, total=len(work))
        await self._save()
        self._notify(force=True)
        queue = deque(work)

        full: list[DiskFullError] = []

        async def worker() -> None:
            while queue and not self._stopping and not full:
                try:
                    await step(queue.popleft())
                except DiskFullError as err:
                    full.append(err)
                    return
                data["done"] += 1
                await self._save()
                self._notify()

        async with asyncio.TaskGroup() as group:
            for _ in range(workers):
                group.create_task(worker())
        if full:
            raise full[0]
        if self._stopping:
            raise TidyStop

    # ------------------------------------------------------------------ the phases

    async def _check(self) -> None:
        data, library = self._data, self._library
        plan = data["plan"]
        await self._phase(
            "looking", [i.id for i in await self._live()], self._look_check, TIDY_WORKERS
        )
        plan["groups"] = await self._make_groups()
        await self._announce("duplicates", len(plan["groups"]))
        await self._phase("pixels", await self._pixel_ids(), self._shrink_check, TIDY_WORKERS)
        losers = {i for g in live_groups(plan, library) for i in g["others"]}
        changes = await self._title_changes(losers=losers)
        for image_id, title in changes.items():
            item = item_of(plan, image_id, library.image(image_id).sha256)
            item.update(title_before=library.image(image_id).title, title_after=title)
        await self._announce("titles", len(changes))
        plan["summary"] = summary(data, library, applied=False)
        data.update(state="checked", phase=None)
        await self._save()
        self._notify(force=True)

    async def _look_check(self, image_id: str) -> None:
        await self._look(image_id, write=False)

    async def _shrink_check(self, image_id: str) -> None:
        await self._shrink(image_id, write=False)

    # ------------------------------------------------------------------ apply

    async def _apply(self) -> None:
        data, library = self._data, self._library
        plan = data["plan"]
        await self._phase(
            "looking", [i.id for i in await self._live()], self._look_apply, TIDY_WORKERS
        )
        if plan["groups"] is None:
            plan["groups"] = await self._make_groups()
        await self._phase("duplicates", live_groups(plan, library), self._merge_group, 1)
        await self._phase("pixels", await self._pixel_ids(), self._shrink_apply, TIDY_WORKERS)
        await self._retry_held()
        changes = await self._title_changes(losers=set())
        await self._phase("titles", list(changes.items()), self._set_title, 1)
        # A held picture waits for the next run; a failed one stays unmarked, so a later run
        # tries it again and a record left half written is settled then.
        left = {*data["progress"]["held"], *data["progress"]["failed"]}
        await library.mark_tidied([i.id for i in await self._live() if i.id not in left])
        result = summary(data, library, applied=True)
        data.update(
            state="done",
            phase=None,
            plan=None,
            result=result,
            finished_at=datetime.now(UTC).isoformat(),
        )
        await self._save()
        self._notify(force=True)

    async def _look_apply(self, image_id: str) -> None:
        await self._look(image_id, write=True)

    async def _shrink_apply(self, image_id: str) -> None:
        await self._shrink(image_id, write=True)


async def async_start(
    hass: HomeAssistant, entry: ArtFrameConfigEntry, runtime: ArtFrameRuntime
) -> None:
    """Create the tidy, stop it with the entry and let a cut short run go on after the start."""
    tidy = LibraryTidy(hass, runtime)
    await tidy.load()
    runtime.tidy = tidy
    entry.async_on_unload(tidy.async_shutdown)
    if tidy.cut_short:
        entry.async_create_background_task(
            hass, tidy.resume_if_needed(), "artframe_studio library tidy resume"
        )
