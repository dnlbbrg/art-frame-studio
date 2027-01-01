from __future__ import annotations

from typing import Any

from freezegun.api import FrozenDateTimeFactory
import pytest

from .delivery_bluetooth_support import bluetooth_no_waits, offline  # noqa: F401
from .delivery_support import delivery_fast_sleep  # noqa: F401
from .eviction_support import eviction_env  # noqa: F401
from .test_delivery_bluetooth_lag import comes_back, names, shown


@pytest.mark.parametrize("cut", [False, True])
async def test_a_choice_after_the_cloud_caught_up_lasts_over_a_restart(
    make: Any, freezer: FrozenDateTimeFactory, cut: bool
) -> None:
    env, link = await offline(make)
    await env.queue.resume_after_restart()
    old = env.coordinator.cached_key
    assert old is not None
    await shown(env, link, 1)
    _temporary, own = await shown(env, link, 2, temporary_seconds=3600)
    await names(env, own)  # the cloud caught up
    await names(env, old)  # chosen in the SwitchBot app
    if cut:
        # Home Assistant stops without unloading its entries: only what was saved is left.
        stopped = env.queue
        env.build_queue(app=True)
        env.queue.bluetooth = link  # type: ignore[assignment]
        await env.queue.resume_after_restart()
        stopped._closed = True
        stopped._clear_timer()
        assert stopped._late_unsub is not None
        stopped._late_unsub()
    assert await comes_back(env, freezer) is None
