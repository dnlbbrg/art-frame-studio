"""Who may call each action: every action has a role and the admin ones refuse a plain user."""

from __future__ import annotations

from typing import Any

from homeassistant.core import Context, HomeAssistant
from homeassistant.exceptions import Unauthorized
import pytest
from pytest_homeassistant.common import MockUser

from custom_components.artframe_studio.const import DOMAIN
from tests.services_support import (
    _call,
    config_dir,
    devices_mock,
    entry,
    mock_deps,
    platforms,
    spy,
)

__all__ = ["config_dir", "devices_mock", "entry", "mock_deps", "platforms", "spy"]


# Data each admin action's schema accepts, with ids that exist nowhere.
ADMIN_SAMPLES: dict[str, dict[str, Any]] = {
    "start_rotation": {"place_id": "missing", "album_id": "missing"},
    "stop_rotation": {"place_id": "missing"},
    "delete_from_frame": {"device_id": "missing", "which": "oldest"},
    "keep_on_frame": {"device_id": "missing", "image_id": "missing"},
    "import_media": {"url": "https://example.com/a.png"},
    "tidy_library": {"action": "check"},
}


async def test_every_action_has_a_role_and_admin_ones_refuse_users(
    hass: HomeAssistant, entry, hass_read_only_user: MockUser
) -> None:
    from custom_components.artframe_studio.services import SERVICE_ROLES  # noqa: PLC0415

    registered = set(hass.services.async_services_for_domain(DOMAIN))
    assert registered == set(SERVICE_ROLES), "an action without a role in SERVICE_ROLES"
    admin = {name for name, role in SERVICE_ROLES.items() if role == "admin"}
    assert admin == set(ADMIN_SAMPLES)
    for name in sorted(admin):
        with pytest.raises(Unauthorized):
            await _call(
                hass, name, ADMIN_SAMPLES[name], context=Context(user_id=hass_read_only_user.id)
            )
