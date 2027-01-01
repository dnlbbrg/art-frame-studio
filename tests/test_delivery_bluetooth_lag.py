"""The cloud goes on naming an older picture after the frame got a newer one over Bluetooth."""

from __future__ import annotations

from datetime import timedelta
from typing import Any
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
from homeassistant.util import dt as dt_util
import pytest

from custom_components.artframe_studio.api.bluetooth import Outcome
from custom_components.artframe_studio.models import Delivery, DeliveryPhase

from .delivery_bluetooth_support import Link, bluetooth_no_waits, offline  # noqa: F401
from .delivery_support import Env, delivery_fast_sleep  # noqa: F401
from .eviction_support import eviction_env  # noqa: F401


async def shown(env: Env, link: Link, seed: int, **kwargs: Any) -> tuple[Delivery, str]:
    """Send a picture that arrives over Bluetooth; return it and its key in the cloud."""
    link.frame.script = [1, 1, 2]
    delivery = await env.send(seed, **kwargs)
    await env.settle()
    done = env.get(delivery)
    assert done.phase is DeliveryPhase.SHOWN
    return done, env.frame.album[0]["key"]


async def names(env: Env, key: str) -> None:
    env.frame.displayed = key
    await env.coordinator.async_refresh()
    await env.settle()


async def restart(env: Env, link: Link) -> None:
    await env.queue.async_unload()
    env.build_queue(app=True)
    env.queue.bluetooth = link  # type: ignore[assignment]
    await env.queue.resume_after_restart()


async def comes_back(env: Env, freezer: FrozenDateTimeFactory) -> str | None:
    """Return the picture that takes over when the temporary one is due, over all looks."""
    queue = env.queue
    freezer.tick(timedelta(hours=1, seconds=1))
    for _ in range(3):
        queue._clear_timer()
        with patch.object(queue, "restore") as restore:
            await queue._restore_due(dt_util.utcnow())
        if restore.called:
            queue._clear_timer()
            assert queue._restore_token is not None
            return str(queue._restore_token["image_id"])
    queue._clear_timer()
    return None


@pytest.mark.parametrize("cut", [False, True])
@pytest.mark.parametrize("named", ["old", "previous", "own", "other"])
async def test_the_picture_from_before_a_temporary_one_comes_back(
    make: Any, freezer: FrozenDateTimeFactory, named: str, cut: bool
) -> None:
    env, link = await offline(make)
    other = env.frame.album[-1]["key"]
    first, first_key = await shown(env, link, 1)
    if cut:
        await restart(env, link)
    _temporary, own = await shown(env, link, 2, temporary_seconds=3600)
    if cut:
        await restart(env, link)
    if named != "old":
        await names(env, {"previous": first_key, "own": own, "other": other}[named])
    back = await comes_back(env, freezer)
    assert back == (None if named == "other" else first.image_id)


async def test_a_cloud_that_caught_up_is_news_again(
    make: Any, freezer: FrozenDateTimeFactory
) -> None:
    env, link = await offline(make)
    old = env.coordinator.cached_key
    assert old is not None
    await env.queue.resume_after_restart()
    await shown(env, link, 1)
    _temporary, own = await shown(env, link, 2, temporary_seconds=3600)
    await names(env, own)
    await names(env, old)  # chosen in the app
    assert await comes_back(env, freezer) is None


async def test_the_list_follows_the_cloud(make: Any) -> None:
    env, link = await offline(make)
    await env.queue.resume_after_restart()
    old, other = env.coordinator.cached_key, env.frame.album[-1]["key"]
    assert old is not None
    _first, first_key = await shown(env, link, 1)
    _second, own = await shown(env, link, 2)

    def listed() -> Any:
        return env.queue._last_shown()["bluetooth_late"]

    assert listed() == [old, first_key, own]
    await names(env, other)
    env.coordinator.async_update_listeners()  # the same report once more: still one
    assert listed() == [old, first_key, own]
    await names(env, first_key)
    assert listed() == [first_key, own]
    await names(env, own)
    await names(env, other)
    assert listed() == [own]
    await names(env, other)
    assert listed() == []


async def test_a_cloud_that_stands_still_does_not_make_the_list_grow(make: Any) -> None:
    env, _link = await offline(make)
    old = env.coordinator.cached_key
    many = {"bluetooth_key": "key 39", "bluetooth_late": [old, *(f"key {n}" for n in range(40))]}
    with patch.object(env.queue, "_last_shown", return_value=many):
        late = env.queue._late_after("new")["bluetooth_late"]
    assert late == [old, *(f"key {n}" for n in range(30, 40)), "new"]


@pytest.mark.parametrize("cut", [False, True])
async def test_a_late_report_of_the_last_picture_does_not_end_the_next(
    make: Any, cut: bool
) -> None:
    env, link = await offline(make)
    _first, first_key = await shown(env, link, 1)
    if cut:
        await restart(env, link)
    link.frame.present = False
    polls = 0
    confirm_poll = env.queue._confirm_poll

    async def poll(*args: Any) -> Any:
        nonlocal polls
        polls += 1
        env.frame.displayed = first_key
        link.frame.present = polls >= 2
        return await confirm_poll(*args)

    with patch.object(env.queue, "_confirm_poll", poll):
        second, _key = await shown(env, link, 2)
    assert (polls, link.frame.shown) == (3, env.frame.album[0]["index"])
    assert second.error is None


async def test_a_late_report_is_no_replacement_when_bluetooth_stays_away(make: Any) -> None:
    env, link = await offline(make)
    _first, first_key = await shown(env, link, 1)
    link.frame.present = False
    delivery = await env.send(2)
    env.frame.displayed = first_key
    await env.settle()
    assert env.get(delivery).phase is DeliveryPhase.UNCONFIRMED


@pytest.mark.parametrize(("hours", "arrives"), [(0, True), (3, False)])
async def test_a_restart_during_the_upload_checks_the_age(
    make: Any, freezer: FrozenDateTimeFactory, hours: int, arrives: bool
) -> None:
    env, link = await offline(make)
    before = link.frame.shown
    with patch.object(env.queue, "_shown_over_bluetooth", side_effect=TimeoutError):
        delivery = await env.send(1)
        await env.settle()
    queue = env.queue
    # As saved when the restart came: the upload went out, the confirmation had not begun.
    queue._deliveries[delivery.id] = env.get(delivery).__class__.from_dict(
        env.get(delivery).to_dict() | {"phase": "uploading", "error": None}
    )
    for note in ("confirming", "confirm_started", "bluetooth_missed"):
        queue._ctx[delivery.id].pop(note, None)
    await queue._save()
    freezer.tick(timedelta(hours=hours))
    await env.coordinator.async_refresh()
    await restart(env, link)
    await env.settle()
    assert (link.frame.shown != before) is arrives


async def test_what_bluetooth_was_asked_for_is_not_uploaded_twice(make: Any) -> None:
    env, link = await offline(make)
    link.frame.script = [1, 3]
    delivery = await env.send(1)
    await env.settle()
    assert env.get(delivery).phase is DeliveryPhase.UNCONFIRMED
    assert env.frame.upload_calls == 1


async def test_new_tries_list_the_album_once(make: Any) -> None:
    env, link = await offline(make)
    listed: list[int] = []

    async def missed(_index: int, **_kwargs: Any) -> Outcome:
        listed.append(env.frame.list_calls)
        return Outcome.UNREACHED

    env.queue._may_resend = lambda *_: False  # type: ignore[method-assign]
    link.fetch_and_show = missed  # type: ignore[method-assign]
    await env.send(1)
    await env.settle()
    assert len(listed) == 3
    assert len(set(listed)) == 1


async def test_a_rotation_leaves_the_last_app_calls_to_people(make: Any) -> None:
    env, link = await offline(make)
    assert env.queue._app is not None
    with patch.object(type(env.queue._app), "calls_to_spare", False):
        await env.send(1, priority=0, source="schedule")
        await env.settle()
        assert link.frame.commands == []
        await shown(env, link, 2)
