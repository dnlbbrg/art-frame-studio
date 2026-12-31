"""Combination matrix for the delivery queue.

Expected values come from small oracles written independently, never from the
code under test. Tables loop inside one hass setup and collect every mismatch.
"""

from __future__ import annotations

import asyncio
from contextlib import ExitStack
from datetime import datetime, timedelta
import io
from itertools import product
import random
from typing import Any
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import issue_registry as ir
from homeassistant.util import dt as dt_util
from PIL import Image
import pytest
from pytest_homeassistant.test_util.aiohttp import AiohttpClientMocker

from custom_components.artframe_studio.api.limiter import RequestLimiter
from custom_components.artframe_studio.const import DOMAIN
from custom_components.artframe_studio.coordinator import fetch_bytes
from custom_components.artframe_studio.imaging_variant import variant_key
from custom_components.artframe_studio.library import Library
from custom_components.artframe_studio.models import (
    Capability,
    Delivery,
    DeliveryPhase,
    LibraryImage,
    Support,
)

from .allpairs import covering, missing
from .delivery_combinations_fixtures import (
    PKG,
    add_images,
    matrix_fast_sleep,  # noqa: F401
    matrix_library,  # noqa: F401
    matrix_limiter,  # noqa: F401
    only_the_queue_counts,
    settle,
)
from .delivery_combinations_support import (
    UPLOAD_OUTCOMES,
    Rig,
    expected_geometry,
    sha,
    wait_until,
)
from .fakes import pattern

P = DeliveryPhase
pytestmark = pytest.mark.usefixtures("memoised_cloud_hash")


# ------------------------------------------------------------ queue policy by generation

A_PRIORITIES = (0, 5, 10)
A_SOURCES = ("schedule", "service", "restore", "panel")
A_FITS = ("cover", "contain")
A_TEMPORARY = (None, 10, 600)
A_GENERATIONS = {
    "gen1": {"mounting": 90, "mat": 5.0, "background": "black"},
    "gen2": {"mounting": 270, "mat": 0.0, "background": "blur"},
    "unknown": {"mounting": 180, "mat": 8.0, "background": "white"},
}
A_ENDS = {"gen1": (P.UNCONFIRMED, "cloud_only")}  # no app account here, so nothing proves it
A_UPLOAD_SUPPORT = {"gen1": Support.SUPPORTED, "gen2": Support.SUPPORTED, "unknown": None}


def a_cancels(priority: int, source: str, old: tuple[int, str]) -> bool:
    """Manual (priority >= 10) beats queued schedules; a tick replaces only a tick's one."""
    return old[1] == "schedule" and priority >= (0 if source == "schedule" and old[0] < 10 else 10)


class TokenModel:
    """The timer starts at confirmation, one token, a newer picture for good invalidates."""

    def __init__(self) -> None:
        self.image: str | None = None
        self.due: datetime | None = None
        self.armed_by: str | None = None
        self.previous: str | None = None
        self.last_shown: str | None = None

    def shown(self, d: Delivery, manual_pending: bool) -> None:
        if d.temporary_seconds and manual_pending:
            # A manual choice still on its way already replaced this temporary show.
            self.image = self.due = self.armed_by = None
        elif d.temporary_seconds:
            if self.image is None and self.previous and self.previous != d.image_id:
                self.image = self.previous
            if self.image is not None:
                self.due = d.updated_at + timedelta(seconds=d.temporary_seconds)
                self.armed_by = d.id
        elif d.priority >= 10 or d.source != "schedule":
            self.image = self.due = self.armed_by = None
        self.previous = d.image_id
        self.last_shown = d.id

    def expected(self) -> tuple[datetime, str] | None:
        if self.image is None or self.due is None:
            return None
        return self.due, self.image


async def _run_a_generation(
    hass: HomeAssistant,
    mock: AiohttpClientMocker,
    library: Library,
    limiter: RequestLimiter,
    freezer: FrozenDateTimeFactory,
    generation: str,
    images: list[LibraryImage],
) -> tuple[int, list[Any]]:
    look = A_GENERATIONS[generation]
    rig = Rig(
        hass,
        mock,
        library,
        limiter,
        f"MA{generation.upper()}",
        generation=generation,
        mounting=int(look["mounting"]),  # type: ignore[call-overload]
        mat=float(look["mat"]),  # type: ignore[arg-type]
        background=str(look["background"]),
    )
    bad: list[Any] = []
    reached, why = A_ENDS.get(generation, (P.SHOWN, None))
    support = rig.info.capabilities[Capability.UPLOAD]
    want = A_UPLOAD_SUPPORT[generation] or Support.UNVERIFIED
    if support is not want or not rig.info.offers(Capability.UPLOAD):
        bad.append(("upload capability", generation, want, support))
    only_the_queue_counts(rig.frame)
    await rig.coordinator.async_refresh()
    timeline: list[tuple[str, DeliveryPhase, tuple[datetime, str] | None]] = []
    latest: dict[str, Delivery] = {}

    def track(d: Delivery) -> None:
        latest[d.id] = d
        timeline.append((d.id, d.phase, rig.queue.temporary()))

    rig.queue.async_add_listener(track)
    # The restore timer is recorded instead of scheduled: confirmation waits move the frozen
    # clock, and the order oracle must not see restores fired halfway through the run.
    timers: list[dict[str, Any]] = []

    def record_timer(_hass: HomeAssistant, delay: float, action: Any) -> Any:
        timer = {"delay": delay, "action": action, "live": True, "at": len(timeline)}
        timers.append(timer)
        return lambda: timer.update(live=False)

    timer_patch = patch(f"{PKG}.delivery_restore.async_call_later", record_timer)
    timer_patch.start()

    rig.frame.hold_before_send = asyncio.Event()
    blocker = await rig.queue.submit(images[0].id, priority=10, source="service")
    await wait_until(hass, lambda: rig.frame.at_gate, "blocker at the upload gate")

    combos = list(product(A_PRIORITIES, A_SOURCES, A_FITS, A_TEMPORARY))
    random.Random(generation).shuffle(combos)
    queued: dict[str, tuple[int, str]] = {}
    by_id: dict[str, tuple[int, str, str, int | None]] = {
        blocker.id: (10, "service", "cover", None)
    }
    for i, (priority, source, fit, temporary) in enumerate(combos):
        freezer.tick(timedelta(seconds=1))
        doomed = {k for k, q in queued.items() if a_cancels(priority, source, q)}
        d = await rig.queue.submit(
            images[i + 1].id,
            priority=priority,
            source=source,
            fit=fit,  # type: ignore[arg-type]
            temporary_seconds=temporary,
        )
        got = (d.phase, d.priority, d.source, d.fit, d.temporary_seconds)
        if got != (P.QUEUED, priority, source, fit, temporary):
            bad.append(("submit stored", generation, combos[i], got))
        for other in queued:
            phase = latest[other].phase
            want_phase = P.CANCELLED if other in doomed else P.QUEUED
            if phase is not want_phase:
                bad.append(("queue policy", generation, combos[i], by_id[other], phase))
        for other in doomed:
            queued.pop(other, None)
        queued[d.id] = (priority, source)
        by_id[d.id] = (priority, source, fit, temporary)

    order = [blocker.id, *sorted(queued, key=lambda k: (-queued[k][0], latest[k].created_at))]
    rig.frame.hold_before_send.set()
    rig.frame.hold_before_send = None
    await settle(hass)

    uploading = [k for k, phase, _ in timeline if phase is P.UPLOADING]
    if list(dict.fromkeys(uploading)) != order:
        bad.append(("pick order", generation, len(order), len(uploading)))
    model = TokenModel()
    manual = {k for k, (p, s, _, t) in by_id.items() if p >= 10 and not t and s != "restore"}
    restoring = {k for k, (_, s, _, t) in by_id.items() if s == "restore" and not t}
    final: set[str] = set()
    for k, phase, armed in timeline:
        if phase.is_final:
            final.add(k)
        if phase is reached:
            model.shown(latest[k], manual_pending=bool(manual - final))
        if armed != (None if restoring - final else model.expected()):
            bad.append(("temporary armed", generation, by_id.get(k), phase, armed))
    for timer in timers:
        k, phase, _ = timeline[timer["at"]]
        if phase is not reached or timer["delay"] != latest[k].temporary_seconds:
            bad.append(("timer armed outside confirmation", generation, by_id.get(k), phase))
    target = expected_geometry(rig.info.mounting)
    images_by_id = {i.id: i for i in images}
    if len(rig.queue.history()) > 50:
        bad.append(("history longer than 50", generation))
    for k in order:
        done = latest.get(k)
        if done is None or (done.phase, done.error) != (reached, why):
            bad.append(("not shown", generation, by_id[k], done.phase if done else None))
            continue
        image = images_by_id[done.image_id]
        key = variant_key(
            image.sha256,
            target,
            rig.info.mounting,
            image.focal,
            done.fit,
            rig.info.contain_background,
            rig.info.mat_percent,
            image.adjustments,
            rig.info.model,
        )
        if done.variant_key != key:
            bad.append(("variant key", generation, by_id[k]))
    sizes = {Image.open(io.BytesIO(b)).size for b in rig.frame.uploaded}
    if sizes != {target}:
        bad.append(("variant size", generation, target, sizes))
    if any(d.source == "restore" and d.id not in by_id for d in latest.values()):
        bad.append(("restore before the timer was due", generation))

    # The single token restores once, and only when the frame still shows the temporary image.
    before = set(latest)
    timer_patch.stop()
    live = [t for t in timers if t["live"]]
    if len(live) != (1 if model.expected() else 0):
        bad.append(("live restore timers", generation, len(live)))
    freezer.tick(timedelta(seconds=700))
    for timer in live:
        await timer["action"](dt_util.utcnow())
    await settle(hass)
    restores = [d for k, d in latest.items() if k not in before]
    still_shown = model.image is not None and model.armed_by == model.last_shown
    want_restore = [(model.image, reached, "restore")] if still_shown else []
    got_restore = [(d.image_id, d.phase, d.source) for d in restores]
    if got_restore != want_restore:
        bad.append(("restore at due", generation, want_restore, got_restore))
    if rig.queue.temporary() is not None:
        bad.append(("token left after due", generation))
    if rig.booked() != rig.frame.counted() or rig.frame.violations:
        bad.append(("limiter or fake log", generation, rig.booked(), rig.frame.counted()))
    await rig.queue.async_unload()
    return len(combos), bad


@pytest.mark.exhaustive
@pytest.mark.parametrize("generation", list(A_GENERATIONS))
async def test_submit_parameters_follow_the_queue_policy_per_generation(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    library: Library,
    limiter: RequestLimiter,
    freezer: FrozenDateTimeFactory,
    generation: str,
) -> None:
    """72 submits: priority x source x fit x temporary, one setup per frame generation."""
    images = await add_images(library, 73, 1000)
    count, mismatches = await _run_a_generation(
        hass, aioclient_mock, library, limiter, freezer, generation, images
    )
    assert count == 72
    assert mismatches == []


@pytest.mark.parametrize("generation", list(A_GENERATIONS))
async def test_submit_refuses_trash_and_missing_upload(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    library: Library,
    limiter: RequestLimiter,
    generation: str,
) -> None:
    rig = Rig(hass, aioclient_mock, library, limiter, f"TR{generation}", generation=generation)
    image = (await add_images(library, 1, 3000 + len(generation)))[0]
    await library.trash(image.id)
    with pytest.raises(ServiceValidationError):
        await rig.queue.submit(image.id, priority=10, source="service")
    assert rig.queue.history() == []
    fresh = (await add_images(library, 1, 3100 + len(generation)))[0]
    rig.info.capabilities[Capability.UPLOAD] = Support.UNSUPPORTED
    with pytest.raises(ServiceValidationError):
        await rig.queue.submit(fresh.id, priority=10, source="service")
    assert rig.queue.history() == []


# ------------------------------------------------------------ upload, app, album, backup, confirm

B_FACTORS: dict[str, list[Any]] = {
    "upload": list(UPLOAD_OUTCOMES),
    "app": ["none", "connected"],
    "count": [0, 9, 10],
    "age": [5, 61],
    "backup": ["ok", "checksum", "download_fails"],
    "confirm": ["match", "other", "never", "after_restart"],
}
B_ROWS = covering(B_FACTORS, 3)
B_INDEXED = list(enumerate(B_ROWS))
_B_RESULTS: list[tuple[dict[str, Any], dict[str, Any], dict[str, Any]]] = []


def b_expected(row: dict[str, Any]) -> dict[str, Any]:
    """Oracle for the upload, app, album, backup, confirm product."""
    app = row["app"] == "connected"
    full = row["count"] >= 10
    outcome = row["upload"]
    if full and app and row["backup"] != "ok":
        # No verified copy, no delete; the delivery fails.
        return {"phase": P.FAILED, "deletes": 0, "uploads": 0, "issue": False, "sent": False}
    deletes = 1 if full and app else 0
    if outcome == "budget":
        return {
            "phase": P.FAILED,
            "deletes": deletes,
            "uploads": 0,
            "issue": False,
            "sent": False,
            "error": "budget",
        }
    if outcome in ("401", "generic", "refused"):
        # "refused": no connection was made, so no reply was lost and nothing is confirmed.
        exp = {"phase": P.FAILED, "deletes": deletes, "uploads": 1, "issue": False, "sent": False}
        if outcome != "generic":
            exp["error"] = {"401": "auth", "refused": "unreachable"}[outcome]
        return exp
    if outcome == "402" or (full and not app):
        # Without room (and without a permitted eviction, or with a listing that is not full
        # after a 402) the delivery fails as "frame full" with a repair issue; it never
        # deletes beyond the one permitted eviction.
        return {
            "phase": P.FAILED,
            "deletes": deletes,
            "uploads": 1,
            "issue": True,
            "sent": False,
            "error": "frame_full",
        }
    phase = {
        "match": P.SHOWN,
        "other": P.REPLACED,
        "never": P.UNCONFIRMED,
        "after_restart": P.SHOWN,
    }[row["confirm"]]
    exp = {"phase": phase, "deletes": deletes, "uploads": 1, "issue": False, "sent": True}
    if row["confirm"] == "never":
        exp["confirm_polls"] = 8
    return exp


async def _run_b_row(
    hass: HomeAssistant,
    mock: AiohttpClientMocker,
    library: Library,
    limiter: RequestLimiter,
    freezer: FrozenDateTimeFactory,
    image: LibraryImage,
    index: int,
    row: dict[str, Any],
) -> dict[str, Any]:
    # every row is its own day of app API use: 1008 rows share one limiter, and the soft cap of
    # 1000 app calls a day must not decide the outcome of a late row
    limiter._app_calls = 0
    rig = Rig(hass, mock, library, limiter, f"MB{index:04d}", app=row["app"] == "connected")
    rig.frame.fail_downloads = row["backup"] == "download_fails"
    rig.frame.fill(row["count"], 20_000 + 100 * index, displayed_newest=True)
    rig.frame.fail_downloads = False
    await rig.coordinator.async_refresh()
    before = [e["key"] for e in rig.frame.album if e["key"] != rig.frame.displayed]
    if row["upload"] != "ok":
        rig.frame.outcomes = [row["upload"]]
    if row["confirm"] == "other":
        rig.frame.show_other_on_upload = True
    elif row["confirm"] == "never":
        rig.frame.upload_delay_polls = 99
    elif row["confirm"] == "after_restart":
        rig.confirm_gate = asyncio.Event()

    original_fetch = fetch_bytes
    aged = False

    async def aging_fetch(hass_: HomeAssistant, url: str) -> bytes:
        nonlocal aged
        if not aged:
            aged = True
            freezer.tick(timedelta(seconds=row["age"]))
        return await original_fetch(hass_, url)

    restarted = False
    with ExitStack() as stack:
        stack.enter_context(patch(f"{PKG}.frame_sync.fetch_bytes", aging_fetch))
        if row["backup"] == "checksum":
            stack.enter_context(patch(f"{PKG}.frame_sync_copy._sha256", lambda data: "0" * 64))
        d = await rig.queue.submit(image.id, priority=10, source="matrix")
        if rig.confirm_gate is not None:
            await wait_until(
                hass,
                lambda: rig.frame.at_gate or rig.queue._worker is None or rig.queue._worker.done(),
                f"confirm gate or idle worker in {row}",
            )
            if rig.frame.at_gate:
                rig.confirm_gate = None
                rig.frame.at_gate = False
                await rig.restart()
                restarted = True
        await settle(hass)
    done = rig.find(d.id)
    issue = ir.async_get(hass).async_get_issue(DOMAIN, f"frame_full_{rig.info.device_id}")
    actual = {
        "phase": done.phase if done else None,
        "error": (done.error or "") if done else "",
        "deletes": rig.frame.delete_calls,
        "uploads": rig.frame.upload_calls,
        "issue": issue is not None,
        "sent": bool(rig.queue._ctx.get(d.id, {}).get("upload_sent")),
        "confirm_polls": rig.confirm_polls,
        "violations": list(rig.frame.violations),
        "booked": (rig.booked(), rig.frame.counted()),
        "restarted": restarted,
        "imports": [],
    }
    if actual["deletes"]:
        # Every non-displayed image of the full album has a protected Frame
        # import copy whose sha256 equals the bytes on the frame.
        imported, _ = await library.list(None, limit=100_000, view="imports")
        shas = {i.sha256 for i in imported if i.protected}
        actual["imports"] = [k for k in before if sha(rig.frame.blobs[k]) not in shas]
    await rig.queue.async_unload()
    return actual


def b_compare(row: dict[str, Any], exp: dict[str, Any], act: dict[str, Any]) -> list[str]:
    bad = [
        f"{key}: want {want!r} got {act[key]!r}"
        for key, want in exp.items()
        if key != "error" and act[key] != want
    ]
    if "error" in exp and not act["error"].startswith(exp["error"]):
        bad.append(f"error: want {exp['error']}* got {act['error']!r}")
    if act["violations"]:
        bad.append(f"V1/listing age: {act['violations']}")
    if act["booked"][0] != act["booked"][1]:
        bad.append(f"V8 limiter {act['booked']}")
    if row["confirm"] == "after_restart" and exp.get("phase") is P.SHOWN and not act["restarted"]:
        bad.append("restart point never reached")
    if act["imports"]:
        bad.append(f"deleted without a verified copy of {act['imports']}")
    return bad


async def _run_rows(
    hass: HomeAssistant,
    mock: AiohttpClientMocker,
    library: Library,
    limiter: RequestLimiter,
    freezer: FrozenDateTimeFactory,
    rows: list[tuple[int, dict[str, Any]]] = B_INDEXED,
    results: list[tuple[dict[str, Any], dict[str, Any], dict[str, Any]]] = _B_RESULTS,
) -> list[tuple[dict[str, Any], dict[str, Any], dict[str, Any]]]:
    """Run every row once per process; the gap test reuses the rows the main test ran.

    A row keeps its own index (its frame serial and picture numbers) in whichever chunk runs it.
    """
    if not results:
        image = (await add_images(library, 1, 9000))[0]
        for index, row in rows:
            actual = await _run_b_row(hass, mock, library, limiter, freezer, image, index, row)
            results.append((row, b_expected(row), actual))
    return results


def test_upload_app_album_backup_confirm_cover_every_triple() -> None:
    assert missing(B_FACTORS, B_ROWS, 3) == []
    assert len(B_ROWS) == 96


async def test_upload_app_album_backup_confirm_by_triples(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    library: Library,
    limiter: RequestLimiter,
    freezer: FrozenDateTimeFactory,
) -> None:
    """3-wise: upload outcome x app x album count x listing age x backup x confirm."""
    results = await _run_rows(hass, aioclient_mock, library, limiter, freezer)
    assert len(results) == len(B_ROWS)
    mismatches = [(row, bad) for row, exp, act in results if (bad := b_compare(row, exp, act))]
    assert mismatches == []


FULL_CHUNKS = 12


@pytest.mark.exhaustive
@pytest.mark.parametrize("chunk", range(FULL_CHUNKS))
async def test_delivery_full_product_of_upload_app_album_backup_confirm(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    library: Library,
    limiter: RequestLimiter,
    freezer: FrozenDateTimeFactory,
    chunk: int,
) -> None:
    """All 1008 rows of the product, one twelfth per case so workers share them."""
    rows = covering(B_FACTORS, len(B_FACTORS))
    assert len(rows) == 1008
    mine = [(i, row) for i, row in enumerate(rows) if i % FULL_CHUNKS == chunk]
    results = await _run_rows(hass, aioclient_mock, library, limiter, freezer, mine, [])
    assert len(results) == len(mine)
    mismatches = [(row, bad) for row, exp, act in results if (bad := b_compare(row, exp, act))]
    assert mismatches == []


# ------------------------------------------------------------------- restart table

R_PHASES = (
    "queued",
    "preparing",
    "backing_up",
    "evicting",
    "uploading_before_send",
    "uploading_after_send",
    "confirming",
)
R_REPORTED = ("unchanged", "ours", "other")
R_CONFIRM = {"unchanged": P.UNCONFIRMED, "ours": P.SHOWN, "other": P.REPLACED}


def r_expected(phase: str, reported: str) -> dict[str, Any]:
    """Persist before each side effect, reconcile after restart, never replay blindly.

    Before the upload was sent the pipeline simply continues (an identical image is skipped,
    ). From the moment the upload may have been sent, status decides: our image is
    shown, other content is replaced, no change is unconfirmed; no second upload.
    """
    if phase in ("queued", "preparing", "backing_up", "evicting"):
        deletes = {"backing_up": 0 if reported == "ours" else 1, "evicting": 1}.get(phase, 0)
        return {
            "phase": P.SHOWN,
            "uploads": 0 if reported == "ours" else 1,
            "deletes": deletes,
        }
    return {
        "phase": R_CONFIRM[reported],
        "uploads": 0 if phase == "uploading_before_send" else 1,
        "deletes": 0,
    }


async def _restart_cell(
    hass: HomeAssistant,
    mock: AiohttpClientMocker,
    library: Library,
    limiter: RequestLimiter,
    image: LibraryImage,
    blocker: LibraryImage,
    index: int,
    phase: str,
    reported: str,
) -> tuple[Any, ...] | None:
    """Hold one delivery in `phase`, stop, set what the cloud reports, resume, compare."""
    album = phase in ("backing_up", "evicting")
    rig = Rig(hass, mock, library, limiter, f"RS{index:04d}", app=album)
    if album:
        rig.frame.fill(10, 30_000 + 100 * index, displayed_newest=True)
    await rig.coordinator.async_refresh()
    gate = asyncio.Event()
    with ExitStack() as stack:
        if phase == "preparing":
            original = library.variant

            async def hang(*args: Any, _o: Any = original) -> Any:
                await gate.wait()
                return await _o(*args)

            stack.enter_context(patch.object(library, "variant", hang))
        elif phase == "backing_up":

            async def hang_fetch(*_args: Any) -> bytes:
                await gate.wait()
                return b""

            stack.enter_context(patch(f"{PKG}.frame_sync.fetch_bytes", hang_fetch))
        elif phase == "evicting":
            rig.frame.hold_after_delete = gate
        elif phase == "uploading_before_send":
            rig.frame.hold_before_send = gate
        elif phase == "uploading_after_send":
            rig.frame.hold_after_send = gate
        elif phase == "confirming":
            rig.confirm_gate = gate
        if phase == "queued":
            # The worker starts eagerly, so park it on another delivery first.
            rig.frame.hold_before_send = gate
            await rig.queue.submit(blocker.id, priority=10, source="service")
            await wait_until(hass, lambda: rig.frame.at_gate, "blocker parked")
        d = await rig.queue.submit(image.id, priority=10, source="service")
        if phase == "queued":
            await rig.queue.async_unload()
        else:
            want = {
                "preparing": P.PREPARING,
                "backing_up": P.BACKING_UP,
                "evicting": P.EVICTING,
                "uploading_before_send": P.UPLOADING,
                "uploading_after_send": P.UPLOADING,
                "confirming": P.CONFIRMING,
            }[phase]
            await wait_until(
                hass,
                lambda: (
                    rig.phase(d.id) is want
                    and (rig.frame.at_gate or phase in ("preparing", "backing_up"))
                ),
                f"{phase} reached",
            )
            await rig.queue.async_unload()
    held = rig.phase(d.id)
    rig.frame.hold_after_delete = rig.frame.hold_before_send = None
    rig.frame.hold_after_send = None
    rig.confirm_gate = None
    rig.frame.at_gate = False
    sent_before = phase in ("uploading_after_send", "confirming")
    if sent_before:
        if reported != "ours":
            rig.frame.pending.clear()
        if reported == "other":
            rig.frame.show(pattern(777))
    elif reported == "ours":
        _, variant = await library.variant(image, rig.info, "cover")
        rig.frame.show(variant)
    elif reported == "other":
        if album:
            rig.frame.displayed = rig.frame.album[1]["key"]
        else:
            rig.frame.show(pattern(778))
    await rig.coordinator.async_refresh()
    await rig.restart()
    await settle(hass)
    done = rig.find(d.id)
    exp = r_expected(phase, reported)
    act = {
        "phase": done.phase if done else None,
        "uploads": rig.frame.upload_calls,
        "deletes": rig.frame.delete_calls,
    }
    await rig.queue.async_unload()
    if act != exp or rig.frame.violations or rig.booked() != rig.frame.counted():
        return (phase, reported, held, exp, act, rig.frame.violations)
    return None


async def test_restart_after_every_phase(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    library: Library,
    limiter: RequestLimiter,
) -> None:
    """Release gate a restart after every delivery phase, full table."""
    cells = list(product(R_PHASES, R_REPORTED))
    assert len(cells) == 21
    image, blocker = await add_images(library, 2, 9500)
    mismatches: list[Any] = []
    for index, (phase, reported) in enumerate(cells):
        bad = await _restart_cell(
            hass, aioclient_mock, library, limiter, image, blocker, index, phase, reported
        )
        if bad is not None:
            mismatches.append(bad)
    assert mismatches == []
