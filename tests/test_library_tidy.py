"""The one-time tidy: what a check reports, what an apply changes and how a run is controlled."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
import hashlib
from pathlib import Path
from typing import Any
from unittest.mock import patch

from homeassistant.core import HomeAssistant, is_callback
import pytest

from custom_components.artframe_studio import library_rewrite, library_tidy, library_tidy_steps
from custom_components.artframe_studio.const import (
    STARTER_SOURCE,
    TIDY_VERSION,
)
from custom_components.artframe_studio.library import Library
from custom_components.artframe_studio.library_tidy import LibraryTidy

from .merge_support import frame_copy, merge_library, set_fields  # noqa: F401
from .tidy_support import fat, legacy, run, sizes, snapshot, tidy_of

PKG = "custom_components.artframe_studio"


def _status(tidy: LibraryTidy) -> dict[str, Any]:
    return tidy.status(lambda path: path)


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


async def _gated(tidy: LibraryTidy, name: str) -> tuple[asyncio.Event, asyncio.Event]:
    """Make a step wait: returns (a step is in hand, release the steps)."""
    started, release = asyncio.Event(), asyncio.Event()
    real = getattr(tidy, name)

    async def step(image_id: Any) -> None:
        started.set()
        await release.wait()
        await real(image_id)

    setattr(tidy, name, step)
    return started, release


async def test_check_writes_nothing_and_reports_bytes_titles_and_groups(
    hass: HomeAssistant, lib: Library, hass_storage: dict[str, Any]
) -> None:
    await legacy(lib, fat(1))
    await legacy(lib, fat(1, quality=90))
    await legacy(lib, fat(5, taken="2024:05:01 11:30:00"))
    tidy = tidy_of(hass, lib)
    before = await snapshot(lib)
    await run(tidy, "check")
    assert await snapshot(lib) == before
    status = _status(tidy)
    assert (status["state"], status["pending"]) == ("checked", 3)
    plan = status["plan"]
    assert plan["summary"]["bytes_after"] < plan["summary"]["bytes_before"]
    assert (plan["summary"]["smaller"], plan["summary"]["titled"]) == (2, 2)
    assert (plan["summary"]["groups"], plan["summary"]["merged"]) == (1, 1)
    assert sorted(t["after"] for t in plan["titles"]) == [
        "1 May 2024 · 10:00",
        "1 May 2024 · 11:30",
    ]
    (group,) = plan["groups"]
    assert len(group["others"]) == 1 and group["distance"] <= 10


async def test_apply_reencodes_uploads_only(hass: HomeAssistant, lib: Library) -> None:
    upload = await legacy(lib, fat(1))
    imported = await legacy(lib, fat(2), source="import")
    tidy = tidy_of(hass, lib)
    await run(tidy, "apply")
    after = sizes(lib)
    assert after[upload.id] < len(fat(1)) and after[imported.id] < len(fat(2))
    stored = lib.image(upload.id)
    assert (stored.tidy, stored.received_sha256) == (TIDY_VERSION, [upload.sha256])
    assert lib.image(upload.id).sha256 != upload.sha256
    result = _status(tidy)["result"]
    assert (_status(tidy)["state"], result["smaller"], result["failed"]) == ("done", 2, 0)


async def test_frame_copies_and_starters_keep_their_bytes(
    hass: HomeAssistant, lib: Library
) -> None:
    copy = await frame_copy(lib, 3)
    starter = await lib.add(fat(4), title="Starter", source=STARTER_SOURCE)
    upload = await legacy(lib, fat(5))
    before = await snapshot(lib)
    tidy = tidy_of(hass, lib)
    await run(tidy, "apply")
    after = await snapshot(lib)
    for kept in (copy.id, starter.id):
        assert (
            after[kept][1] == before[kept][1] and lib.image(kept).sha256 == before[kept][0].sha256
        )
    assert after[upload.id][1] != before[upload.id][1]
    assert lib.image(starter.id).tidy == 0 and lib.image(starter.id).title == "Starter"
    assert lib.image(copy.id).tidy == TIDY_VERSION and lib.image(copy.id).protected
    assert _status(tidy)["result"]["failed"] == 0  # they were never offered for re-encoding


async def test_losers_are_merged_before_any_reencode(hass: HomeAssistant, lib: Library) -> None:
    keeper = await legacy(lib, fat(1))
    loser = await legacy(lib, fat(1, quality=90))
    seen: list[tuple[str, bool]] = []
    real = lib.optimise_stored

    async def spy(image_id: str, *, write: bool) -> Any:
        seen.append((image_id, lib.image(loser.id).trashed_at is not None))
        return await real(image_id, write=write)

    with patch.object(lib, "optimise_stored", spy):
        await run(tidy_of(hass, lib), "apply")
    trashed = [i for i in (keeper, loser) if lib.image(i.id).trashed_at]
    (gone,) = trashed
    survivor = lib.image(keeper.id if gone.id == loser.id else loser.id)
    assert [i for i, _ in seen] == [survivor.id] and all(merged for _, merged in seen)
    assert gone.sha256 in survivor.received_sha256 and lib.image(gone.id).merged_into == survivor.id


async def test_apply_twice_changes_nothing(hass: HomeAssistant, lib: Library) -> None:
    await legacy(lib, fat(1))
    await legacy(lib, fat(1, quality=90))
    await legacy(lib, fat(7, taken="2024:05:01 11:30:00"))
    tidy = tidy_of(hass, lib)
    await run(tidy, "apply")
    settled = await snapshot(lib)
    with patch.object(lib, "optimise_stored") as touched:
        await run(tidy, "apply")
    touched.assert_not_called()
    assert await snapshot(lib) == settled
    result = _status(tidy)
    assert (result["state"], result["pending"]) == ("done", 0)
    assert (result["result"]["smaller"], result["result"]["merged"]) == (0, 0)


async def test_stop_while_checking_returns_to_idle(hass: HomeAssistant, lib: Library) -> None:
    for seed in range(1, 5):
        await legacy(lib, fat(seed))
    tidy = tidy_of(hass, lib)
    started, release = await _gated(tidy, "_look_check")
    await tidy.check()
    await started.wait()
    assert _status(tidy)["state"] == "checking"
    stopping = asyncio.create_task(tidy.stop())
    await asyncio.sleep(0)
    release.set()
    await stopping
    status = _status(tidy)
    assert (status["state"], status["plan"], status["phase"]) == ("idle", None, None)
    assert not tidy.running


async def test_stop_while_running_pauses_and_apply_continues(
    hass: HomeAssistant, lib: Library
) -> None:
    for seed in range(1, 8):
        await legacy(lib, fat(seed))
    tidy = tidy_of(hass, lib)
    started, release = await _gated(tidy, "_shrink_apply")
    await tidy.apply()
    await started.wait()
    stopping = asyncio.create_task(tidy.stop())
    await asyncio.sleep(0)
    release.set()
    await stopping
    paused = _status(tidy)
    assert (paused["state"], paused["phase"]) == ("paused", "pixels")
    assert 0 < paused["done"] < paused["total"] == 7
    assert 0 < paused["pending"] <= 7 and paused["plan"] is not None
    await run(tidy, "apply")
    finished = _status(tidy)
    assert (finished["state"], finished["pending"]) == ("done", 0)
    assert finished["result"]["smaller"] == 7


async def test_running_tidy_resumes_after_a_restart(hass: HomeAssistant, lib: Library) -> None:
    for seed in range(1, 4):
        await legacy(lib, fat(seed))
    first = tidy_of(hass, lib)
    started, release = await _gated(first, "_shrink_apply")
    await first.apply()
    await started.wait()
    await first.async_shutdown()
    assert _status(first)["state"] == "running"
    second = tidy_of(hass, lib)
    await second.load()
    assert _status(second)["state"] == "running" and not second.running
    assert second.cut_short and not tidy_of(hass, lib).cut_short
    with patch.object(library_tidy, "RESUME_DELAY", 0):
        await second.resume_if_needed()
    assert second._task is not None
    await asyncio.wait({second._task})
    assert (_status(second)["state"], _status(second)["pending"]) == ("done", 0)
    release.set()


async def test_the_start_is_noticed_inside_the_event_loop(
    hass: HomeAssistant, lib: Library
) -> None:
    """Set from a worker thread, the event may never wake the loop and the run never goes on."""
    seen: list[bool] = []
    with (
        patch.object(library_tidy, "RESUME_DELAY", 0),
        patch.object(
            library_tidy,
            "async_at_started",
            lambda _h, job: seen.append(is_callback(job)) or job(hass),
        ),
    ):
        await tidy_of(hass, lib).resume_if_needed()
    assert seen == [True]


async def test_an_unfinished_merge_counts_as_cut_short(hass: HomeAssistant, lib: Library) -> None:
    tidy = tidy_of(hass, lib)
    assert not tidy.cut_short
    await lib.begin_merge("loser", "keeper", auto=True)
    assert tidy.cut_short
    await lib.end_merge("loser")
    assert not tidy.cut_short


async def test_an_interrupted_write_is_adopted(hass: HomeAssistant, lib: Library) -> None:
    image = await legacy(lib, fat(1))
    new = library_rewrite.optimise_original(fat(1))[0]
    path = await lib.original_path(image.id)
    path.write_bytes(new)  # the crash came after the file was written, before the record was
    done = await lib.optimise_stored(image.id, write=True)
    adopted = lib.image(image.id)
    assert done is not None and done.kept
    assert (adopted.sha256, adopted.tidy) == (_sha(new), TIDY_VERSION)
    assert image.sha256 in adopted.received_sha256 and (adopted.width, adopted.height) == (
        1200,
        900,
    )
    assert [p.name for p in lib._dir(image.id).glob("original.*")] == ["original.jpg"]
    assert lib._by_sha[_sha(new)] == image.id


async def test_two_originals_after_a_crash_are_settled(hass: HomeAssistant, lib: Library) -> None:
    image = await legacy(lib, fat(1))
    stray = lib._dir(image.id) / "original.png"
    stray.write_bytes(b"half written")
    await lib.optimise_stored(image.id, write=True)
    assert not stray.exists() and lib.image(image.id).tidy == TIDY_VERSION
    other = await legacy(lib, fat(2))
    folder = lib._dir(other.id)
    (folder / "original.jpg").write_bytes(b"neither")
    (folder / "original.png").write_bytes(b"matches the record")
    with pytest.raises(Exception, match="do not match"):
        await lib.optimise_stored(other.id, write=True)
    assert len(list(folder.glob("original.*"))) == 2


async def test_held_picture_is_retried_then_left_pending(hass: HomeAssistant, lib: Library) -> None:
    held = await legacy(lib, fat(1))
    free = await legacy(lib, fat(2))
    lib.pin(held.id, "delivery")
    calls: list[str] = []
    real = lib.optimise_stored

    async def spy(image_id: str, *, write: bool) -> Any:
        calls.append(image_id)
        return await real(image_id, write=write)

    tidy = tidy_of(hass, lib)
    with patch.object(lib, "optimise_stored", spy):
        await run(tidy, "apply")
    assert calls.count(held.id) == 2 and calls.count(free.id) == 1
    status = _status(tidy)
    assert (status["state"], status["pending"], status["result"]["held"]) == ("done", 1, 1)
    assert lib.image(held.id).tidy == 0 and lib.image(held.id).sha256 == held.sha256
    lib.unpin(held.id, "delivery")
    await run(tidy, "apply")
    assert (_status(tidy)["pending"], lib.image(held.id).sha256 != held.sha256) == (0, True)


async def test_unreadable_original_is_counted_and_the_run_goes_on(
    hass: HomeAssistant, lib: Library
) -> None:
    broken = await legacy(lib, fat(1))
    good = await legacy(lib, fat(2))
    (await lib.original_path(broken.id)).write_bytes(b"not a picture")
    tidy = tidy_of(hass, lib)
    await run(tidy, "apply")
    status = _status(tidy)
    assert (status["state"], status["result"]["failed"], status["result"]["smaller"]) == (
        "done",
        1,
        1,
    )
    assert lib.image(good.id).sha256 != good.sha256


async def test_disk_full_fails_with_its_reason(hass: HomeAssistant, lib: Library) -> None:
    image = await legacy(lib, fat(1))
    tidy = tidy_of(hass, lib)
    with patch.object(lib, "free_bytes", return_value=0):
        await run(tidy, "apply")
    failed = _status(tidy)
    assert (failed["state"], failed["error"]) == ("failed", "disk_full")
    assert lib.image(image.id).sha256 == image.sha256
    await run(tidy, "apply")
    assert (_status(tidy)["state"], lib.image(image.id).sha256 != image.sha256) == ("done", True)


async def _events(tidy: LibraryTidy, clock: Callable[[], float]) -> list[tuple[str, Any]]:
    seen: list[tuple[str, Any]] = []

    def record(*_: Any) -> None:
        seen.append((tidy._data["state"], tidy._data["phase"]))

    with (
        patch.object(library_tidy, "async_notify_changed", record),
        patch.object(library_tidy, "_clock", clock),
    ):
        await run(tidy, "apply")
    return seen


async def test_events_are_throttled_and_phase_changes_always_sent(
    hass: HomeAssistant, lib: Library
) -> None:
    for seed in range(1, 7):
        await legacy(lib, fat(seed))
    still = await _events(tidy_of(hass, lib), lambda: 100.0)
    assert {p for _, p in still} >= {"looking", "duplicates", "pixels", "titles"}
    assert still[-1] == ("done", None) and still[0][0] == "running"
    other = Library(hass, Path(lib.root).parent / "second")
    await other.load()
    for seed in range(1, 7):
        await legacy(other, fat(seed))
    ticks = iter(range(10_000))
    moving = await _events(tidy_of(hass, other), lambda: float(next(ticks)))
    assert len(still) == 6 < len(moving)


async def test_at_most_three_decodes_and_all_through_the_gate(
    hass: HomeAssistant, lib: Library
) -> None:
    for seed in range(1, 9):
        await legacy(lib, fat(seed))
    active = peak = 0
    outside: list[str] = []
    real_gate = library_rewrite.run_gated

    async def gate(hass_: HomeAssistant, pixels: int, func: Callable[..., Any], *args: Any) -> Any:
        nonlocal active, peak
        active += 1
        peak = max(peak, active)
        await asyncio.sleep(0.01)  # let the other workers reach the gate
        try:
            return await real_gate(hass_, pixels, func, *args)
        finally:
            active -= 1

    def watched(real: Callable[..., Any]) -> Callable[..., Any]:
        def call(*args: Any) -> Any:
            if not active:
                outside.append(real.__name__)
            return real(*args)

        call.__name__ = real.__name__
        return call

    with (
        patch.object(library_rewrite, "run_gated", gate),
        patch.object(library_tidy_steps, "run_gated", gate),
        patch.object(
            library_rewrite, "optimise_original", watched(library_rewrite.optimise_original)
        ),
        patch.object(
            library_tidy_steps, "look_of_bytes", watched(library_tidy_steps.look_of_bytes)
        ),
    ):
        await run(tidy_of(hass, lib), "apply")
    assert 1 < peak <= 3 and outside == []
    assert all(i.tidy == TIDY_VERSION for i in lib._images.values())
