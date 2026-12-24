"""What the config and options flows share: the progress task plumbing and the form placeholders."""

from __future__ import annotations

import asyncio
from collections.abc import Callable, Coroutine
import logging
from typing import Any

from homeassistant.config_entries import ConfigEntry, ConfigFlow, ConfigFlowResult
from homeassistant.core import HomeAssistant

from .api.errors import ApiClockSkewError
from .help_links import TOKEN_HELP_URL, help_placeholders

_LOGGER = logging.getLogger(__name__)

LOGS_URL = "/config/logs"
LOGGER_NAME = "custom_components.artframe_studio"


def common_placeholders(language: str) -> dict[str, str]:
    """Placeholders every form offers, so any error message can use them."""
    return {
        **help_placeholders(language),
        "token_help_url": TOKEN_HELP_URL,
        "logs_url": LOGS_URL,
        "logger": LOGGER_NAME,
    }


def update_and_reload(flow: ConfigFlow, entry: ConfigEntry, **changes: Any) -> ConfigFlowResult:
    """Save the changes and reload the entry once, also when nothing changed (a renewed login).

    Home Assistant wants no `async_update_reload_and_abort` for an entry with an update
    listener, and ours reloads only for a changed app account.
    """
    result = flow.async_update_and_abort(entry, **changes)
    flow.hass.config_entries.async_schedule_reload(entry.entry_id)
    return result


class _ProgressSteps:
    """Shared plumbing: one background task at a time and the error it left behind."""

    hass: HomeAssistant
    _task: asyncio.Task[Any] | None = None
    _error: str | None = None
    _skew_minutes: int = 0

    def _start(self, make: Callable[[], Coroutine[Any, Any, Any]]) -> asyncio.Task[Any]:
        if self._task is None:
            self._task = self.hass.async_create_task(make(), eager_start=False)
        return self._task

    def _finish(self, to_key: Callable[[BaseException], str]) -> tuple[bool, Any]:
        """Take the finished task's result. On failure store the error key and return False."""
        task, self._task = self._task, None
        assert task is not None
        try:
            return True, task.result()
        except Exception as err:  # every failure becomes an error key
            key = to_key(err)
            if key == "unknown":
                _LOGGER.error("Unexpected error during setup", exc_info=err)
            if isinstance(err, ApiClockSkewError):
                self._skew_minutes = err.skew_minutes
            self._error = key
            return False, None

    def _take_errors(self) -> dict[str, str]:
        error, self._error = self._error, None
        return {"base": error} if error else {}

    def _placeholders(self, **extra: str) -> dict[str, str]:
        return {
            **common_placeholders(self.hass.config.language),
            "skew_minutes": str(self._skew_minutes),
            **extra,
        }

    def _cancel(self) -> None:
        if self._task is not None and not self._task.done():
            self._task.cancel()
