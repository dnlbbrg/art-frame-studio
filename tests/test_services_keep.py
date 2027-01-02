"""The keep_on_frame action: what it marks, what it allows again and what it refuses."""

from __future__ import annotations

from dataclasses import replace
from typing import Any
from unittest.mock import AsyncMock, patch

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
import pytest

from custom_components.artframe_studio.models import Capability, Support
from tests.album_app import AlbumApp, album_entry
from tests.services_support import GEN1, GEN2, _call, _device
from tests.test_services_delete import (
    config_dir,
    devices_mock,
    entry,
    fetched,
    mock_deps,
    platforms,
    real_sync,
    spy,
)

__all__ = [
    "config_dir",
    "devices_mock",
    "entry",
    "fetched",
    "mock_deps",
    "platforms",
    "real_sync",
    "spy",
]


async def _keep(hass: HomeAssistant, *frames: str, **data: Any) -> dict[str, Any]:
    return await _call(
        hass, "keep_on_frame", {"device_id": [_device(hass, f) for f in frames], **data}
    )


async def test_a_picture_is_kept_and_its_deletion_allowed_again(
    hass: HomeAssistant, entry, real_sync, fetched
) -> None:
    album = [album_entry(2), album_entry(1)]
    entry.runtime_data.app = AlbumApp({GEN2: album}, selected=42)
    await real_sync.import_entries(album, strict=True)
    image_id = real_sync.library_copy(1)[0]
    [kept] = (await _keep(hass, GEN2, image_id=image_id))["frames"]
    assert (kept["device_id"], real_sync.map.kept) == (GEN2, {1})
    await _keep(hass, GEN2, image_id=image_id, keep=True)
    assert real_sync.map.kept == {1}
    await _keep(hass, GEN2, image_id=image_id, keep=False)
    assert real_sync.map.kept == set()


async def test_a_frame_that_cannot_delete_is_refused_before_any_is_marked(
    hass: HomeAssistant, entry, spy
) -> None:
    runtime = entry.runtime_data
    runtime.app = AlbumApp({GEN1: [], GEN2: []})
    # Whichever is addressed last: the other one must not be marked before the refusal.
    for refused in (GEN1, GEN2):
        frame = runtime.frames[refused]
        caps = {**frame.capabilities, Capability.DELETE: Support.UNSUPPORTED}
        keep = AsyncMock(return_value={})
        with (
            patch.dict(runtime.frames, {refused: replace(frame, capabilities=caps)}),
            patch("custom_components.artframe_studio.services_keep.async_set_kept", keep),
            pytest.raises(ServiceValidationError) as err,
        ):
            await _keep(hass, GEN1, GEN2, image_id="x")
        assert err.value.translation_key == "unsupported_for_frame"
        keep.assert_not_awaited()
