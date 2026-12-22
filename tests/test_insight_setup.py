"""The integration runs the same whatever the AI does, and the preview attachment resolves."""

from __future__ import annotations

import asyncio
from collections.abc import Iterator
from datetime import timedelta
from pathlib import Path
import sys
from typing import Any
from unittest.mock import AsyncMock, patch

from homeassistant.components import media_source
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component
import pytest

from custom_components.artframe_studio import insight_reader, insights as insights_module
from custom_components.artframe_studio.const import DOMAIN
from custom_components.artframe_studio.library import Library
from custom_components.artframe_studio.models import LibraryImage
from tests.insight_support import (
    ANSWER,
    ENTITY,
    FakeAiTask,
    add_ai_entity,
    ignores_the_cancel,
    raises,
    settle,
    until,
)
from tests.module_fakes import (
    PKG,
    FakeScheduler,
    Spy,
    config_dir,
    devices_mock,
    make_entry,
    mock_deps,
    platforms,
    setup_integration,
    spy,
)
from tests.panel_support import FakeRuntime, install_runtime, png

__all__ = ["config_dir", "devices_mock", "mock_deps", "platforms", "spy"]

STORE = "artframe_studio.insights"


class FittingScheduler(FakeScheduler):
    """A scheduler whose fitting slideshows show the whole library."""

    library: Any

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self.library = args[3]

    async def fitting_images(self) -> list[LibraryImage]:
        return (await self.library.list(None, 100))[0]  # type: ignore[no-any-return]


@pytest.fixture
async def image(hass: HomeAssistant, config_dir: Path, spy: Spy) -> LibraryImage:
    """One picture in the library before the entry is set up, and a fitting scheduler."""
    library = Library(hass, config_dir / "artframe_studio" / "library")
    await library.load()
    stored = await library.add(png(), title=None, source="upload")
    sys.modules[f"{PKG}.scheduler"].RotationScheduler = FittingScheduler  # type: ignore[attr-defined]
    return stored


@pytest.fixture(autouse=True)
def no_gap() -> Iterator[None]:
    with patch.object(insight_reader, "GAP", 0):
        yield


def configured(hass_storage: dict[str, Any]) -> None:
    hass_storage[STORE] = {
        "version": 1,
        "minor_version": 1,
        "key": STORE,
        "data": {"entity_id": ENTITY},
    }


@pytest.mark.parametrize("ai_does", ["absent", "no entity", "throws", "hangs", "nonsense"])
async def test_setup_and_unload_are_the_same_whatever_the_ai_does(
    hass: HomeAssistant,
    hass_storage: dict[str, Any],
    image: LibraryImage,
    spy: Spy,
    devices_mock: Any,
    ai_does: str,
) -> None:
    release = asyncio.Event()
    fake = FakeAiTask()
    if ai_does == "throws":
        fake.answer = raises
    elif ai_does == "hangs":
        fake.answer = lambda _call: ignores_the_cancel(release)
    elif ai_does == "nonsense":
        fake.answer = lambda _call: "a lovely picture"
    if ai_does not in ("absent", "no entity"):
        add_ai_entity(hass)
    elif ai_does == "no entity":
        hass.config.components.add("ai_task")
    configured(hass_storage)

    with patch.object(insight_reader, "async_import_module", AsyncMock(return_value=fake)):
        async with asyncio.timeout(10):
            entry = await setup_integration(hass)
        assert entry.state is ConfigEntryState.LOADED
        runtime = entry.runtime_data
        assert runtime.scheduler.insights is runtime.insights
        await until(lambda: fake.calls or runtime.insights.waiting)
        await settle()
        assert runtime.insights.reading(image.sha256) is None
        assert bool(fake.calls) == (ai_does not in ("absent", "no entity"))

        async with asyncio.timeout(5):
            assert await hass.config_entries.async_unload(entry.entry_id)
        release.set()
        await hass.async_block_till_done()


async def test_the_entry_reads_the_pictures_of_the_fitting_slideshows(
    hass: HomeAssistant,
    hass_storage: dict[str, Any],
    image: LibraryImage,
    spy: Spy,
    devices_mock: Any,
) -> None:
    add_ai_entity(hass)
    configured(hass_storage)
    fake = FakeAiTask()
    with patch.object(insight_reader, "async_import_module", AsyncMock(return_value=fake)):
        entry = await setup_integration(hass)
        runtime = entry.runtime_data
        await until(lambda: runtime.insights.reading(image.sha256))
        assert hass_storage[STORE]["data"]["readings"] == {image.sha256: ANSWER}
        # A new picture announces itself, the reader follows without a restart.
        other = await runtime.library.add(png((1, 2, 3)), title=None, source="upload")
        hass.bus.async_fire("unrelated")
        from custom_components.artframe_studio.runtime import async_notify_library  # noqa: PLC0415

        async_notify_library(hass, "upsert", [other.id])
        await until(lambda: runtime.insights.reading(other.sha256))
        assert await hass.config_entries.async_unload(entry.entry_id)


async def test_without_a_fitting_slideshow_nothing_is_sent(
    hass: HomeAssistant,
    hass_storage: dict[str, Any],
    image: LibraryImage,
    spy: Spy,
    devices_mock: Any,
) -> None:
    add_ai_entity(hass)
    configured(hass_storage)
    sys.modules[f"{PKG}.scheduler"].RotationScheduler = FakeScheduler  # type: ignore[attr-defined]
    entry = make_entry()
    entry.add_to_hass(hass)
    fake = FakeAiTask()
    with patch.object(insight_reader, "async_import_module", AsyncMock(return_value=fake)):
        assert await hass.config_entries.async_setup(entry.entry_id)
        runtime = entry.runtime_data
        assert (await runtime.library.list(None, 100))[0] == [image]
        await settle()
        assert fake.calls == []
        assert await hass.config_entries.async_unload(entry.entry_id)


@pytest.fixture
async def rt(hass: HomeAssistant, tmp_path: Path) -> FakeRuntime:
    assert await async_setup_component(hass, "http", {})
    hass.config.components.add(DOMAIN)
    assert await async_setup_component(hass, "media_source", {})
    return await install_runtime(hass, tmp_path)


async def test_the_preview_resolves_to_the_local_thumbnail(
    hass: HomeAssistant, rt: FakeRuntime
) -> None:
    stored = await rt.library.add(png(), title=None, source="upload")
    media_id = f"media-source://{DOMAIN}/image/{stored.id}/preview"

    # AI Task first asks for bytes, then resolves and reads the path.
    assert await media_source.async_get_media_image(hass, media_id) is None
    media = await media_source.async_resolve_media(hass, media_id, None)

    assert media.mime_type == "image/webp"
    assert media.path is not None and media.path.name == "thumb.webp"
    assert media.path.read_bytes() == await rt.library.thumb_bytes(stored.id)
    # The URL is the thumbnail any user already sees in the browser, never a variant.
    assert media.url == f"/api/{DOMAIN}/image/{stored.id}/thumb"


async def test_other_identifiers_resolve_as_before(hass: HomeAssistant, rt: FakeRuntime) -> None:
    stored = await rt.library.add(png(), title=None, source="upload")
    play = await media_source.async_resolve_media(
        hass, f"media-source://{DOMAIN}/image/{stored.id}", None
    )
    assert play.path is None and "/variant" in play.url
    with pytest.raises(media_source.Unresolvable):
        await media_source.async_resolve_media(
            hass, f"media-source://{DOMAIN}/image/{stored.id}/previews", None
        )
    with pytest.raises(media_source.Unresolvable):
        await media_source.async_resolve_media(
            hass, f"media-source://{DOMAIN}/image/missing/preview", None
        )


async def test_unload_stops_the_reader(
    hass: HomeAssistant,
    hass_storage: dict[str, Any],
    image: LibraryImage,
    spy: Spy,
    devices_mock: Any,
) -> None:
    add_ai_entity(hass)
    configured(hass_storage)
    fake = FakeAiTask()
    fake.answer = lambda _call: asyncio.Event().wait()
    with (
        patch.object(insight_reader, "async_import_module", AsyncMock(return_value=fake)),
        patch.object(insight_reader, "TIMEOUT", 0.3),
        patch.object(insights_module, "RETRY_AFTER", (timedelta(0),) * 4),
    ):
        entry = await setup_integration(hass)
        await until(lambda: fake.calls)
        assert await hass.config_entries.async_unload(entry.entry_id)
        # A reader that kept running would give the request up and send the picture again.
        await asyncio.sleep(0.6)
        assert len(fake.calls) == 1
