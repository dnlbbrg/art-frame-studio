"""Repair issues and the one fix flow (renewing the app login)."""

from __future__ import annotations

import logging
from typing import Any

from homeassistant.components.repairs import RepairsFlow, RepairsFlowResult
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import issue_registry as ir

from .app_tokens import async_app_login, async_save_app_tokens
from .config_flow_errors import app_error_key
from .config_flow_schemas import APP_SCHEMA
from .const import CONF_APP_EMAIL, CONF_APP_PASSWORD, DOMAIN
from .help_links import MANUAL_URL, help_placeholders

_LOGGER = logging.getLogger(__name__)

ISSUE_LIBRARY_RETAINED = "library_retained_after_removal"
ISSUE_BUDGET = "budget_exhausted"
ISSUE_CLOCK_SKEW = "clock_skew"
ISSUE_STORAGE_LOW = "storage_low"
ISSUE_LIBRARY_LARGE = "library_large_for_backup"
ISSUE_QUIET_WIDENED = "quiet_hours_widened"
ISSUE_QUIET_DEPRECATED = "deprecated_quiet_hours_fields"
ISSUE_NEVER_RUNS = "rotation_never_runs"
ISSUE_CONDITION_MISSING = "condition_missing"
ISSUE_STORE_TOO_NEW = "store_too_new"


def _create_issue(
    hass: HomeAssistant,
    issue_id: str,
    translation_placeholders: dict[str, str] | None = None,
    **kwargs: Any,
) -> None:
    """Create one issue of this integration; its text may link into the guide.

    The issue belongs to the account's entry (there is one), so Home Assistant removes it
    with the entry and hides it while the entry is disabled. The note that the library stays
    after a removal passes ``config_entry_id=None``: it is raised while the entry goes away.
    """
    entry = next(iter(hass.config_entries.async_entries(DOMAIN)), None)
    kwargs.setdefault("config_entry_id", entry.entry_id if entry else None)
    ir.async_create_issue(
        hass,
        DOMAIN,
        issue_id,
        translation_placeholders={
            **help_placeholders(hass.config.language),
            **(translation_placeholders or {}),
        },
        **kwargs,
    )


def learn_more_url(translation_key: str) -> str:
    """Link of the manual section that explains one repair: ``#repair-<translation_key>``.

    The anchor uses the translation key, not the issue id: issue ids can carry a device
    or entry id, the key names the kind of repair.
    """
    return f"{MANUAL_URL}#repair-{translation_key}"


def frame_full_issue_id(device_id: str) -> str:
    """Issue id of the "album is full" repair of one frame."""
    return f"frame_full_{device_id}"


def app_auth_issue_id(entry_id: str) -> str:
    """Issue id of the "app login failed" repair of one entry."""
    return f"app_auth_failed_{entry_id}"


@callback
def async_raise_frame_full(hass: HomeAssistant, device_id: str, frame_name: str) -> None:
    """Report a frame that refused an upload because its album is full."""
    _create_issue(
        hass,
        frame_full_issue_id(device_id),
        is_fixable=False,
        severity=ir.IssueSeverity.WARNING,
        translation_key="frame_full",
        learn_more_url=learn_more_url("frame_full"),
        translation_placeholders={"frame": frame_name},
    )


@callback
def async_clear_frame_full(hass: HomeAssistant, device_id: str) -> None:
    """Remove the "album is full" repair."""
    ir.async_delete_issue(hass, DOMAIN, frame_full_issue_id(device_id))


def never_runs_issue_id(rotation_id: str) -> str:
    """Issue id of the "sleep covers every window" repair of one rotation."""
    return f"{ISSUE_NEVER_RUNS}_{rotation_id}"


@callback
def async_raise_never_runs(
    hass: HomeAssistant, rotation_id: str, rotation_name: str, frames: str
) -> None:
    """Report an enabled rotation that no awake minute of the next 8 days lets run."""
    _create_issue(
        hass,
        never_runs_issue_id(rotation_id),
        is_fixable=False,
        severity=ir.IssueSeverity.WARNING,
        translation_key=ISSUE_NEVER_RUNS,
        learn_more_url=learn_more_url(ISSUE_NEVER_RUNS),
        translation_placeholders={"rotation": rotation_name, "frames": frames},
    )


@callback
def async_clear_never_runs(hass: HomeAssistant, rotation_id: str) -> None:
    """Remove the "never runs" repair of a rotation."""
    ir.async_delete_issue(hass, DOMAIN, never_runs_issue_id(rotation_id))


@callback
def async_raise_condition_missing(
    hass: HomeAssistant, rotation_id: str, index: int, rotation_name: str, entity_id: str
) -> None:
    """Report a slideshow that waits because the entity of one of its conditions is missing."""
    _create_issue(
        hass,
        f"{ISSUE_CONDITION_MISSING}_{rotation_id}_{index}",
        is_fixable=False,
        severity=ir.IssueSeverity.WARNING,
        translation_key=ISSUE_CONDITION_MISSING,
        learn_more_url=learn_more_url(ISSUE_CONDITION_MISSING),
        translation_placeholders={"rotation": rotation_name, "entity": entity_id},
    )


@callback
def async_clear_condition_missing(hass: HomeAssistant, rotation_id: str, index: int) -> None:
    """Remove the "condition missing" repair of one condition."""
    ir.async_delete_issue(hass, DOMAIN, f"{ISSUE_CONDITION_MISSING}_{rotation_id}_{index}")


@callback
def async_raise_quiet_hours_widened(hass: HomeAssistant, plans: str, rotations: str) -> None:
    """Tell the owner that migrated quiet hours now also silence other schedules."""
    _create_issue(
        hass,
        ISSUE_QUIET_WIDENED,
        is_fixable=False,
        is_persistent=False,
        severity=ir.IssueSeverity.WARNING,
        translation_key=ISSUE_QUIET_WIDENED,
        learn_more_url=learn_more_url(ISSUE_QUIET_WIDENED),
        translation_placeholders={"plans": plans, "rotations": rotations},
    )


@callback
def async_raise_deprecated_quiet_hours(hass: HomeAssistant) -> None:
    """Report an automation that still passes quiet_hours_start or quiet_hours_end."""
    _create_issue(
        hass,
        ISSUE_QUIET_DEPRECATED,
        is_fixable=False,
        severity=ir.IssueSeverity.WARNING,
        translation_key=ISSUE_QUIET_DEPRECATED,
        learn_more_url=learn_more_url(ISSUE_QUIET_DEPRECATED),
    )


@callback
def async_raise_app_auth_failed(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Report a failing app login. OpenAPI features keep running."""
    _create_issue(
        hass,
        app_auth_issue_id(entry.entry_id),
        is_fixable=True,
        severity=ir.IssueSeverity.WARNING,
        translation_key="app_auth_failed",
        learn_more_url=learn_more_url("app_auth_failed"),
        data={"entry_id": entry.entry_id},
    )


@callback
def async_clear_app_auth_failed(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Remove the "app login failed" repair."""
    ir.async_delete_issue(hass, DOMAIN, app_auth_issue_id(entry.entry_id))


@callback
def async_raise_budget_exhausted(hass: HomeAssistant, used: int, share: int) -> None:
    """Our share of the daily request budget is used up."""
    _create_issue(
        hass,
        ISSUE_BUDGET,
        is_fixable=False,
        severity=ir.IssueSeverity.WARNING,
        translation_key=ISSUE_BUDGET,
        learn_more_url=learn_more_url(ISSUE_BUDGET),
        translation_placeholders={"used": str(used), "share": str(share)},
    )


@callback
def async_clear_budget_exhausted(hass: HomeAssistant) -> None:
    """Remove the budget repair, e.g. after local midnight."""
    ir.async_delete_issue(hass, DOMAIN, ISSUE_BUDGET)


@callback
def async_raise_storage_low(hass: HomeAssistant) -> None:
    """Less than STORAGE_WARN_FREE_BYTES are free on the server."""
    _create_issue(
        hass,
        ISSUE_STORAGE_LOW,
        is_fixable=False,
        severity=ir.IssueSeverity.WARNING,
        translation_key=ISSUE_STORAGE_LOW,
        learn_more_url=learn_more_url(ISSUE_STORAGE_LOW),
    )


@callback
def async_clear_storage_low(hass: HomeAssistant) -> None:
    """Remove the low storage repair once enough space is free again."""
    ir.async_delete_issue(hass, DOMAIN, ISSUE_STORAGE_LOW)


@callback
def async_raise_library_large_for_backup(hass: HomeAssistant, size_gb: int) -> None:
    """Warn that the library folder, which every backup holds in full, passed BACKUP_WARN_BYTES."""
    _create_issue(
        hass,
        ISSUE_LIBRARY_LARGE,
        is_fixable=False,
        severity=ir.IssueSeverity.WARNING,
        translation_key=ISSUE_LIBRARY_LARGE,
        learn_more_url=learn_more_url(ISSUE_LIBRARY_LARGE),
        translation_placeholders={"size": str(size_gb)},
    )


@callback
def async_clear_library_large_for_backup(hass: HomeAssistant) -> None:
    """Remove the backup size repair."""
    ir.async_delete_issue(hass, DOMAIN, ISSUE_LIBRARY_LARGE)


@callback
def async_raise_clock_skew(hass: HomeAssistant, skew_minutes: int) -> None:
    """SwitchBot rejects our signatures because the host clock is off."""
    _create_issue(
        hass,
        ISSUE_CLOCK_SKEW,
        is_fixable=False,
        severity=ir.IssueSeverity.ERROR,
        translation_key=ISSUE_CLOCK_SKEW,
        learn_more_url=learn_more_url(ISSUE_CLOCK_SKEW),
        translation_placeholders={"skew_minutes": str(skew_minutes)},
    )


@callback
def async_clear_clock_skew(hass: HomeAssistant) -> None:
    """Remove the clock repair once a signed request went through again."""
    ir.async_delete_issue(hass, DOMAIN, ISSUE_CLOCK_SKEW)


@callback
def async_raise_library_retained(hass: HomeAssistant, path: str, count: int) -> None:
    """Tell the user where the library stays after the integration is removed."""
    _create_issue(
        hass,
        ISSUE_LIBRARY_RETAINED,
        config_entry_id=None,
        is_fixable=False,
        is_persistent=True,
        severity=ir.IssueSeverity.WARNING,
        translation_key=ISSUE_LIBRARY_RETAINED,
        learn_more_url=learn_more_url(ISSUE_LIBRARY_RETAINED),
        translation_placeholders={"path": path, "count": str(count)},
    )


@callback
def async_clear_library_retained(hass: HomeAssistant) -> None:
    """Remove the hint once the integration is set up again."""
    ir.async_delete_issue(hass, DOMAIN, ISSUE_LIBRARY_RETAINED)


@callback
def async_raise_store_too_new(hass: HomeAssistant, store: str) -> None:
    """Report a saved file written by a newer major version (a downgrade): nothing starts."""
    _create_issue(
        hass,
        ISSUE_STORE_TOO_NEW,
        is_fixable=False,
        severity=ir.IssueSeverity.ERROR,
        translation_key=ISSUE_STORE_TOO_NEW,
        learn_more_url=learn_more_url(ISSUE_STORE_TOO_NEW),
        translation_placeholders={"store": store},
    )


@callback
def async_clear_store_too_new(hass: HomeAssistant) -> None:
    """Remove the downgrade repair once every store could be read again."""
    ir.async_delete_issue(hass, DOMAIN, ISSUE_STORE_TOO_NEW)


class AppLoginRepairFlow(RepairsFlow):
    """Ask for the app account again, test it, keep its tokens and reload."""

    def __init__(self, entry_id: str) -> None:
        """Remember which entry the new login belongs to."""
        self._entry_id = entry_id

    async def async_step_init(self, user_input: dict[str, str] | None = None) -> RepairsFlowResult:
        """Start the flow. The manager passes the issue data here, not form input."""
        return await self.async_step_login()

    async def async_step_login(self, user_input: dict[str, str] | None = None) -> RepairsFlowResult:
        """Show the login form and save it once the login works."""
        errors: dict[str, str] = {}
        if user_input is not None:
            if self.hass.config_entries.async_get_entry(self._entry_id) is None:
                # The integration was removed while this dialog stood open: save no tokens.
                return self.async_abort(reason="entry_removed")
            try:
                tokens = await async_app_login(
                    self.hass, user_input[CONF_APP_EMAIL], user_input[CONF_APP_PASSWORD]
                )
            except Exception as err:  # every failure becomes an error key, as in the config flow
                errors["base"] = app_error_key(err)
                if errors["base"] == "unknown":
                    _LOGGER.error("Unexpected error while renewing the app login", exc_info=err)
            else:
                if self.hass.config_entries.async_get_entry(self._entry_id) is None:
                    # Removed while the login ran: its token file is gone, so write none.
                    return self.async_abort(reason="entry_removed")
                await async_save_app_tokens(self.hass, user_input[CONF_APP_EMAIL], tokens)
                entry = self.hass.config_entries.async_get_known_entry(self._entry_id)
                # Only the email goes into the options; the tokens are in the token store.
                options = {**entry.options, CONF_APP_EMAIL: user_input[CONF_APP_EMAIL]}
                options.pop(CONF_APP_PASSWORD, None)
                self.hass.config_entries.async_update_entry(entry, options=options)
                self.hass.config_entries.async_schedule_reload(entry.entry_id)
                return self.async_create_entry(data={})
        # The account is known: only the password is missing, so the email is filled in.
        known = self.hass.config_entries.async_get_entry(self._entry_id)
        email = (user_input or {}).get(CONF_APP_EMAIL) or (
            known.options.get(CONF_APP_EMAIL) if known else None
        )
        return self.async_show_form(
            step_id="login",
            data_schema=self.add_suggested_values_to_schema(
                APP_SCHEMA, {CONF_APP_EMAIL: email} if email else {}
            ),
            errors=errors,
            description_placeholders=help_placeholders(self.hass.config.language),
        )


async def async_create_fix_flow(
    hass: HomeAssistant, issue_id: str, data: dict[str, str | int | float | None] | None
) -> RepairsFlow:
    """Create the fix flow of a fixable issue (only the app login is fixable)."""
    assert data is not None and isinstance(data.get("entry_id"), str)
    return AppLoginRepairFlow(str(data["entry_id"]))


__all__ = [
    "AppLoginRepairFlow",
    "async_clear_app_auth_failed",
    "async_clear_budget_exhausted",
    "async_clear_frame_full",
    "async_clear_library_retained",
    "async_clear_never_runs",
    "async_create_fix_flow",
    "async_raise_app_auth_failed",
    "async_raise_budget_exhausted",
    "async_raise_deprecated_quiet_hours",
    "async_raise_frame_full",
    "async_raise_library_retained",
    "async_raise_never_runs",
    "async_raise_quiet_hours_widened",
    "never_runs_issue_id",
]
