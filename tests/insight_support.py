"""A fake AI Task and the waiting the reader tests share."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from dataclasses import dataclass, field
from types import SimpleNamespace
from typing import Any

from homeassistant.core import HomeAssistant

ENTITY = "ai_task.example"
OTHER = "ai_task.other"
ANSWER = {"seasons": ["winter"], "times": ["night"], "occasions": []}


@dataclass
class FakeAiTask:
    """Stands for the ai_task component: records each request and answers as told."""

    answer: Callable[[dict[str, Any]], Any] = lambda _call: ANSWER
    calls: list[dict[str, Any]] = field(default_factory=list)

    async def async_generate_data(self, hass: HomeAssistant, **call: Any) -> Any:
        self.calls.append(call)
        data = self.answer(call)
        if asyncio.iscoroutine(data):
            data = await data
        return SimpleNamespace(data=data)

    def sent(self) -> list[str]:
        """Return the picture ids in the order they were sent."""
        return [c["attachments"][0]["media_content_id"].split("/")[-2] for c in self.calls]


def add_ai_entity(hass: HomeAssistant, entity_id: str = ENTITY, features: int = 3) -> None:
    """Put an AI Task entity in the state machine."""
    hass.config.components.add("ai_task")
    hass.states.async_set(
        entity_id, "unknown", {"supported_features": features, "friendly_name": "Example AI"}
    )


async def until(condition: Callable[[], Any], seconds: float = 5.0) -> None:
    """Wait until the background task made the condition true."""
    async with asyncio.timeout(seconds):
        while not condition():  # noqa: ASYNC110 - a test polls state of another task
            await asyncio.sleep(0.01)


async def settle() -> None:
    """Give a task that should stay idle the chance to do something."""
    await asyncio.sleep(0.15)


async def raises(_call: dict[str, Any] | None = None) -> Any:
    raise RuntimeError("provider down")


async def ignores_the_cancel(release: asyncio.Event) -> Any:
    """Answer only when released, whatever cancels arrive before."""
    while not release.is_set():
        try:
            await release.wait()
        except asyncio.CancelledError:
            continue
    return ANSWER
