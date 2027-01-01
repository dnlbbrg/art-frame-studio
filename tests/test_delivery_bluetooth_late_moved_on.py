from __future__ import annotations

from typing import Any

from freezegun.api import FrozenDateTimeFactory
import pytest

from .delivery_bluetooth_support import bluetooth_no_waits, offline  # noqa: F401
from .delivery_support import delivery_fast_sleep  # noqa: F401
from .eviction_support import eviction_env  # noqa: F401
from .test_delivery_bluetooth_lag import comes_back, names, shown


@pytest.mark.parametrize("moved_on", [False, True])
async def test_an_older_picture_chosen_after_the_cloud_moved_on_stays(
    make: Any, freezer: FrozenDateTimeFactory, moved_on: bool
) -> None:
    env, link = await offline(make)
    await env.queue.resume_after_restart()
    old = env.coordinator.cached_key
    assert old is not None
    first, first_key = await shown(env, link, 1)
    await shown(env, link, 2, temporary_seconds=3600)
    if moved_on:
        await names(env, first_key)  # the cloud is one picture behind now
        await names(env, old)  # chosen in the SwitchBot app
        link.frame.shown = env.frame.album[-1]["index"]
    back = await comes_back(env, freezer)
    assert back == (None if moved_on else first.image_id)
