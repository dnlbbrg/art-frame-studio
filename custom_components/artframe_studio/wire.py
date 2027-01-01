"""Wire records sent to the panel (frontend/src/api/contract.ts).

Models go out as ``to_dict()`` plus signed URLs and display hints. Every function takes
a ``sign`` callable so the URLs are signed for the connection that receives them.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import timedelta
import hashlib
import json
import re
import statistics
from typing import TYPE_CHECKING, Any

from homeassistant.components.http.auth import async_sign_path
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util

from . import frame_specs
from .battery_model import Status
from .battery_what_if import sleep_gain
from .capabilities import reported_may_lag
from .const import DOMAIN, WAKE_WAIT_CAP_SECONDS
from .frame_keep import kept_entry
from .library_errors import LibraryError
from .library_hints import FALLBACK_COLOR
from .models import Delivery, DeliveryPhase, FrameInfo, FrameStatus, LibraryImage
from .runtime import battery_generation

if TYPE_CHECKING:
    from .frame_sync import FrameSync
    from .runtime import ArtFrameRuntime

BASE = f"/api/{DOMAIN}"
# Signed URLs live one hour. The panel fetches its records again after half of that (on
# reconnect, on visibility change and on a timer), so a long-open panel keeps working links.
SIGN_FOR = timedelta(hours=1)
# Confirmation statistics need a few samples before the panel shows them.
MIN_CONFIRM_SAMPLES = 3
# What the panel assumes without history (data/delivery.ts DEFAULT_STATS).
DEFAULT_CONFIRM_STATS = {"median_s": 30, "p90_s": 52}
USAGE_KINDS = ("status", "confirm", "command")

type Signer = Callable[[str], str]


_SIGNATURE = re.compile(r"authSig=[^&\"]*")


def unsigned_fingerprint(entry: dict[str, Any]) -> str:
    """Hash of a wire entry with its URL signatures left out.

    A signature changes with every signing; the panel only needs the entry again when
    something else changed.
    """
    text = json.dumps(entry, sort_keys=True, default=str)
    return hashlib.sha256(_SIGNATURE.sub("authSig=", text).encode()).hexdigest()


def signer(hass: HomeAssistant, refresh_token_id: str | None) -> Signer:
    """Return a function that signs a path for the given login."""

    def sign(path: str) -> str:
        return async_sign_path(hass, path, SIGN_FOR, refresh_token_id=refresh_token_id)

    return sign


def public_key(object_key: str | None) -> str | None:
    """Return the short hash the panel sees for a vendor object key.

    The key carries the SwitchBot account id and the frame's serial and the signed link next to
    it opens the picture without a login, so neither leaves Home Assistant. The panel only
    compares keys for equality (did the picture change), which the hash keeps.
    """
    return hashlib.sha256(object_key.encode()).hexdigest()[:12] if object_key else None


def _public_status(status: FrameStatus) -> dict[str, Any]:
    """Return the status as the panel gets it: no vendor link, the object key hashed."""
    data = status.to_dict()
    if status.reported is not None:
        data["reported"].pop("url", None)
        data["reported"]["object_key"] = public_key(status.reported.object_key)
    return data


# Library bookkeeping of the intake and the tidy: not part of an ImageEntry.
_LIBRARY_ONLY = (
    "render_version",
    "received_sha256",
    "look",
    "taken_at",
    "taken_subsec",
    "place",
    "title_auto",
    "tidy",
    "merged_into",
)


def image_entry(image: LibraryImage, sign: Signer) -> dict[str, Any]:
    """Return an ImageEntry."""
    data = image.to_dict()
    data.pop("edit", None)  # the editor reads the recipe with library/get_edit
    data.pop("original_name", None)  # read by the library search only
    for key in _LIBRARY_ONLY:
        data.pop(key, None)
    data["origins"] = [
        {**origin, "object_key": public_key(origin["object_key"])} for origin in data["origins"]
    ]
    data["avg_color"] = image.avg_color or FALLBACK_COLOR
    data["thumb_url"] = sign(f"{BASE}/image/{image.id}/thumb")
    data["image_url"] = sign(f"{BASE}/image/{image.id}/display")
    return data


def _image(runtime: ArtFrameRuntime, image_id: str | None) -> LibraryImage | None:
    if image_id is None:
        return None
    try:
        return runtime.library.image(image_id)
    except LibraryError:
        return None


def delivery_entry(runtime: ArtFrameRuntime, delivery: Delivery, sign: Signer) -> dict[str, Any]:
    """Return a DeliveryEntry: the delivery plus what its ticket shows."""
    image = _image(runtime, delivery.image_id)
    return {
        **delivery.to_dict(),
        "image_title": image.title if image else None,
        "image_thumb_url": sign(f"{BASE}/image/{image.id}/thumb") if image else None,
        "image_avg_color": (image.avg_color or FALLBACK_COLOR) if image else None,
    }


def _confirm_stats(
    history: list[Delivery], wake: dict[str, Any] | None = None
) -> dict[str, Any] | None:
    """Return the confirm timings and, for a frame that sleeps, when it last woke and how often.

    ``wake`` is set for every frame that fetches on wake (its last change and rhythm are null
    while unknown), so the panel waits for the next wake instead of calling a sleeping frame
    late. A frame without enough history but with a wake gets the panel's default timings.
    """
    # Only a real comparison teaches the range: not a replaced or unconfirmed wait, not the skip
    # path, not a picture that was found showing late (marker "late", set by the queue).
    samples = sorted(
        d.timings["confirm"]
        for d in history
        if d.phase is DeliveryPhase.SHOWN
        and "confirm" in d.timings
        and "skipped" not in d.timings
        and "late" not in d.timings
    )
    if len(samples) < MIN_CONFIRM_SAMPLES:
        return {**DEFAULT_CONFIRM_STATS, "wake": wake} if wake is not None else None
    p90 = samples[min(len(samples) - 1, round(0.9 * (len(samples) - 1)))]
    stats: dict[str, Any] = {
        "median_s": round(statistics.median(samples), 1),
        "p90_s": round(p90, 1),
    }
    return {**stats, "wake": wake} if wake is not None else stats


def _wake(runtime: ArtFrameRuntime, frame: FrameInfo) -> dict[str, Any] | None:
    """Return the wake figures of a frame that fetches on wake, None for one that does not."""
    if not frame.fetches_on_wake:
        return None
    coordinator = runtime.coordinators.get(frame.device_id)
    rhythm = coordinator.wake_rhythm() if coordinator is not None else None
    return {
        "last_at": rhythm[0].isoformat() if rhythm else None,
        "every_s": rhythm[1] if rhythm else None,
        "cap_s": WAKE_WAIT_CAP_SECONDS,
    }


def current_image(runtime: ArtFrameRuntime, device_id: str) -> LibraryImage | None:
    """Return the library image a frame shows, from local state only (no cloud request).

    The library copy of what the frame reports wins; else the last delivery shown.
    """
    coordinator = runtime.coordinators.get(device_id)
    queue = runtime.queues.get(device_id)
    history = queue.history() if queue is not None else []
    shown = next((d for d in reversed(history) if d.phase == "shown"), None)
    sync = runtime.syncs.get(device_id)
    copy = _image(
        runtime, sync.image_for_key(coordinator.cached_key) if sync and coordinator else None
    )
    return copy or _image(runtime, shown.image_id if shown else None)


def frame_entry(runtime: ArtFrameRuntime, device_id: str, sign: Signer) -> dict[str, Any]:
    """Return a FrameEntry: facts, status, current image and what comes next."""
    frame = runtime.frames[device_id]
    coordinator = runtime.coordinators.get(device_id)
    queue = runtime.queues.get(device_id)
    status = coordinator.data if coordinator is not None else None
    history = queue.history() if queue is not None else []
    current = current_image(runtime, device_id)
    current_url = None
    if coordinator is not None and coordinator.cached:
        # The cache key and the mounting in the query make the browser fetch a changed or
        # turned image.
        version = f"{public_key(coordinator.cached_key) or ''}-{frame.mounting}"
        current_url = sign(f"{BASE}/frame/{device_id}/current?v={version}")
    next_change = None
    planned = runtime.scheduler.next_run_for_frame(device_id)
    if planned is not None:
        at, rotation = planned
        next_change = {"at": at.isoformat(), "title": rotation.name, "rotation_id": rotation.id}
    paused_until = runtime.scheduler.paused_until(device_id)
    temporary = None
    running = queue.temporary() if queue is not None else None
    if running is not None:
        until, restores = running
        restored = _image(runtime, restores)
        temporary = {
            "until": until.isoformat(),
            "restores_title": restored.title if restored else None,
        }
    interval = coordinator.update_interval if coordinator is not None else None
    return {
        "info": {**frame.to_dict(), **frame_specs.resolved(frame)},
        "status": _public_status(status) if status is not None else None,
        "current_url": current_url,
        "avg_color": (current.avg_color or FALLBACK_COLOR) if current else None,
        "current_title": current.title if current else None,
        "current_image_id": current.id if current else None,
        "confirm_stats": _confirm_stats(history, _wake(runtime, frame)),
        "next_change": next_change,
        "temporary": temporary,
        "shown_reason": runtime.scheduler.reason(device_id, current.id if current else None),
        "schedule_paused": {"until": paused_until.isoformat()} if paused_until else None,
        "poll_interval_s": int(interval.total_seconds()) if interval else 0,
        "reported_may_lag": reported_may_lag(
            frame.generation, status.display_mode if status is not None else None
        ),
        "kept": kept_entry(runtime, device_id),
    }


def _sleep_battery(
    runtime: ArtFrameRuntime, device_id: str, planned: int, without: int
) -> dict[str, Any] | None:
    """Return the battery side of a frame's sleep figures: the forecast and the gain sleep adds."""
    est = runtime.battery_estimate(device_id)
    if est is None:
        return None
    gain = sleep_gain(est, planned / 7, without / 7, battery_generation(runtime.frames[device_id]))
    bound = est.date_at(est.days_low) if est.status is Status.LOWER_BOUND else None
    with_sleep = est.status is Status.ESTIMATE and est.days is not None and est.days_low is not None
    return {
        "status": est.status.value,
        "gain": {"low_days": gain.days_low, "high_days": gain.days_high} if gain else None,
        "forecast_with": (
            {"days": est.days, "low_days": est.days_low, "high_days": est.days_high}
            if with_sleep
            else None
        ),
        "missing_days": est.missing_days,
        "missing_points": est.missing_points,
        "lower_bound_date": bound.isoformat() if bound else None,
    }


def frame_sleep(runtime: ArtFrameRuntime, device_id: str) -> dict[str, Any]:
    """Return a FrameSleep: does the frame sleep, and what sleep saves it."""
    scheduler = runtime.scheduler
    now = dt_util.now()
    reason = scheduler.sleep.reason(device_id, now)
    planned = scheduler.planned_changes(device_id, now, 7)
    without = scheduler.planned_changes(device_id, now, 7, ignore_sleep=True)
    return {
        "device_id": device_id,
        "asleep": reason is not None,
        "reasons": list(reason.kinds) if reason else [],
        "plan_ids": list(reason.plan_ids) if reason else [],
        "until": reason.until.isoformat() if reason and reason.until else None,
        "skipped_7d": scheduler.sleep.skipped(device_id, 7, now.date()),
        "planned_7d": planned,
        "planned_7d_without_sleep": without,
        "dead_rotation_ids": [
            r.id
            for r in scheduler.rotations()
            if r.runs
            and device_id in scheduler.targets_of(r)
            and scheduler.never_runs(r, device_id)
        ],
        "battery": _sleep_battery(runtime, device_id, planned, without),
    }


def never_runs(runtime: ArtFrameRuntime) -> list[dict[str, Any]]:
    """Return every enabled rotation that sleep plans leave no minute to run, with its frames."""
    scheduler = runtime.scheduler
    rows = []
    for rotation in scheduler.rotations():
        if not rotation.runs:
            continue
        frames = [d for d in scheduler.targets_of(rotation) if scheduler.never_runs(rotation, d)]
        if frames:
            rows.append({"rotation_id": rotation.id, "device_ids": frames})
    return rows


def nobody_home_record(runtime: ArtFrameRuntime, *, admin: bool) -> dict[str, Any]:
    """Return the NobodyHome record: who pauses, who counts, and what it saved in 30 days.

    A reader sees which frames pause and whether everyone is away, but not which persons count.
    """
    scheduler = runtime.scheduler
    device_ids, persons, away = scheduler.sleep.nobody_home()
    since = scheduler.conditions.away_since(persons) if scheduler.conditions else None
    today = dt_util.now().date()
    saved = {d: scheduler.sleep.skipped_nobody_home(d, 30, today) for d in runtime.frames}
    return {
        "device_ids": device_ids,
        "persons": persons if admin else [],
        "away": away,
        "away_since": since.isoformat() if since else None,
        "skipped_30d": {d: n for d, n in saved.items() if n > 0},
    }


def sleep_state(runtime: ArtFrameRuntime, *, admin: bool = False) -> dict[str, Any]:
    """Return the `sleep` record of the bootstrap and of the live event."""
    sleep = runtime.scheduler.sleep
    return {
        "plans": [p.to_dict() for p in sleep.plans()],
        "holds": [h.to_dict() for h in sleep.holds()],
        "frames": [frame_sleep(runtime, device_id) for device_id in runtime.frames],
        "nobody_home": nobody_home_record(runtime, admin=admin),
    }


def frame_sync_entry(sync: FrameSync) -> dict[str, Any]:
    """Return a FrameSyncStatus."""
    return sync.status().to_dict()


def frame_syncs(runtime: ArtFrameRuntime) -> dict[str, dict[str, Any]]:
    """Return every frame's FrameSyncStatus by device id."""
    return {device_id: frame_sync_entry(sync) for device_id, sync in runtime.syncs.items()}


def usage(runtime: ArtFrameRuntime, snapshot: dict[str, Any] | None = None) -> dict[str, Any]:
    """Return the Usage record from the limiter's snapshot."""
    snap = snapshot if snapshot is not None else runtime.limiter.usage_snapshot()
    by_kind = snap.get("by_kind") or {}
    result: dict[str, Any] = {
        "used_today": snap["used"],
        "share": snap["share"],
        "reserve": snap["reserve"],
        "projected": snap.get("projected_until_midnight"),
        "by_kind": {kind: int(by_kind.get(kind, 0)) for kind in USAGE_KINDS},
        "hourly": list(snap.get("hourly") or []),
        "by_device": dict(snap.get("by_device") or {}),
        "history": [
            {"day": h["day"], "used": h["used"], "share": h.get("share", snap["share"])}
            for h in snap.get("history") or []
        ],
    }
    # App calls have their own limit; the instrument shows them only while connected.
    if runtime.app is not None:
        result["app_calls"] = int(snap.get("app_calls") or 0)
    return result


def background_entries(runtime: ArtFrameRuntime, sign: Signer) -> list[dict[str, Any]]:
    """Return the backgrounds with signed URLs."""
    return [
        {
            **b,
            "url": sign(b["url"]),
            **({"original_url": sign(b["original_url"])} if "original_url" in b else {}),
        }
        for b in runtime.places.backgrounds()
    ]


def deliveries(runtime: ArtFrameRuntime, sign: Signer, limit: int = 50) -> list[dict[str, Any]]:
    """Return recent deliveries of all frames, live and finished, newest first."""
    rows: list[Delivery] = []
    for queue in runtime.queues.values():
        current = queue.current()
        if current is not None:
            rows.append(current)
        rows.extend(queue.history())
    unique = {d.id: d for d in rows}
    newest = sorted(unique.values(), key=lambda d: d.updated_at, reverse=True)[:limit]
    return [delivery_entry(runtime, d, sign) for d in newest]
