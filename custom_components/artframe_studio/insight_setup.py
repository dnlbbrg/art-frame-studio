"""Wire the fitting slideshow's facts and its reader into a loaded entry."""

from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect

from .insight_reader import InsightReader, async_wanted
from .insights import Insights
from .runtime import (
    SIGNAL_CHANGED,
    ArtFrameConfigEntry,
    ArtFrameRuntime,
    async_notify_changed,
)


async def async_load_insights(hass: HomeAssistant) -> Insights:
    """Return the loaded facts."""
    insights = Insights(hass)
    await insights.load()
    return insights


@callback
def start_reader(hass: HomeAssistant, entry: ArtFrameConfigEntry, runtime: ArtFrameRuntime) -> None:
    """Start the reader and keep it and the panel current."""
    reader = InsightReader(
        hass, runtime.insights, runtime.library, lambda: async_wanted(runtime.scheduler)
    )
    runtime.reader = reader

    @callback
    def changed(kind: str, detail: dict[str, Any] | None = None) -> None:
        if kind in ("images", "albums"):
            reader.wake()

    @callback
    def push() -> None:
        async_notify_changed(hass, "insights")

    entry.async_on_unload(async_dispatcher_connect(hass, SIGNAL_CHANGED, changed))
    entry.async_on_unload(runtime.scheduler.async_add_listener(reader.wake))
    entry.async_on_unload(runtime.insights.add_listener(push))
    reader.start()
