"""A check that failed part way is checked again, never applied without a preview."""

from __future__ import annotations

from typing import Any
from unittest.mock import patch

from homeassistant.core import HomeAssistant

from custom_components.artframe_studio.library import Library
from custom_components.artframe_studio.library_tidy import LibraryTidy

from .merge_support import merge_library  # noqa: F401
from .tidy_support import fat, legacy, run, snapshot, status_of, tidy_of


async def test_a_failed_check_leaves_no_plan_to_apply(
    hass: HomeAssistant, lib: Library, hass_storage: dict[str, Any]
) -> None:
    await legacy(lib, fat(1))
    await legacy(lib, fat(1, quality=90))
    before = await snapshot(lib)
    tidy = tidy_of(hass, lib)
    with patch.object(LibraryTidy, "_make_groups", side_effect=RuntimeError("boom")):
        await run(tidy, "check")
    status = status_of(tidy)
    assert (status["state"], status["error"]) == ("failed", "internal")
    # The panel sends "apply" for a failed run with a plan or done pictures, "check" without.
    assert (status["plan"], status["done"], status["total"]) == (None, 0, 0)
    assert await snapshot(lib) == before
