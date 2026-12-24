"""Config, options, reauth and reconfigure flows.

Every network wait runs as a progress task so the dialog never freezes, every error
key has copy that names what happened and what to do, and setup ends on a summary of
the frames that were found.
"""

from __future__ import annotations

from collections.abc import Mapping
import hashlib
import logging
from typing import Any

from homeassistant.config_entries import (
    SOURCE_REAUTH,
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
)
from homeassistant.core import callback
from homeassistant.helpers import device_registry as dr

from .app_tokens import (
    async_app_login,
    async_read_albums,
    async_save_app_tokens,
)
from .config_flow_errors import (
    REAUTH_APP_ERRORS,
    app_error_key,
    openapi_error_key,
)
from .config_flow_options import ArtFrameOptionsFlow
from .config_flow_progress import _ProgressSteps, update_and_reload
from .config_flow_schemas import (
    APP_PASSWORD_SCHEMA,
    APP_SCHEMA_OPTIONAL,
    CREDENTIALS_SCHEMA,
    EMPTY_SCHEMA,
    SECTION_ADVANCED,
    USER_SCHEMA,
    _share_in_range,
)
from .config_flow_text import (  # noqa: F401
    Text,
    _markdown,
    format_count,
    frame_list,
    other_devices,
    setup_texts,
)
from .const import (
    CONF_APP_EMAIL,
    CONF_APP_PASSWORD,
    CONF_DAILY_SHARE,
    CONF_SECRET,
    CONF_TOKEN,
    DEFAULT_DAILY_SHARE,
    DOMAIN,
    PANEL_URL_PATH,
)
from .discovery import Discovery, async_discover

_LOGGER = logging.getLogger(__name__)

ENTRY_TITLE = "SwitchBot Art Frames"
PANEL_URL = f"/{PANEL_URL_PATH}"


def unique_id_for(token: str) -> str:
    """Return the stable id of an account: the start of the token's hash."""
    return hashlib.sha256(token.encode()).hexdigest()[:16]


def _credentials(user_input: Mapping[str, Any]) -> dict[str, str]:
    """Token and secret without the whitespace a copy from the app tends to carry."""
    return {
        CONF_TOKEN: str(user_input[CONF_TOKEN]).strip(),
        CONF_SECRET: str(user_input[CONF_SECRET]).strip(),
    }


class ArtFrameConfigFlow(_ProgressSteps, ConfigFlow, domain=DOMAIN):
    """Token, check and discovery, found frames, optional app account, finish."""

    # 1.2: the daily share is stored in whole hundreds within MIN..MAX (async_migrate_entry).
    VERSION = 1
    MINOR_VERSION = 2

    def __init__(self) -> None:
        """Start with nothing known."""
        self._input: dict[str, str] = {}
        self._options: dict[str, Any] = {CONF_DAILY_SHARE: DEFAULT_DAILY_SHARE}
        self._discovery: Discovery | None = None
        self._albums: dict[str, int | None] = {}
        self._app_tokens: dict[str, Any] = {}
        self._form_step = "user"

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> ArtFrameOptionsFlow:
        """Return the options flow."""
        return ArtFrameOptionsFlow()

    @callback
    def async_remove(self) -> None:
        """Stop a running check when the dialog is closed."""
        self._cancel()

    # ------------------------------------------------------------ setup

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Welcome: what the integration does, where token and secret are, advanced share.

        The library and places are stored once per installation, so a second account
        would mix its images with the first one. The manifest's single_config_entry makes
        core refuse a second entry before this step runs and hide "Add" in the frontend.
        """
        if user_input is not None:
            self._input = _credentials(user_input)
            advanced = user_input.get(SECTION_ADVANCED) or {}
            share = advanced.get(CONF_DAILY_SHARE, DEFAULT_DAILY_SHARE)
            self._options = {CONF_DAILY_SHARE: int(share)}
            if not _share_in_range(share):
                self._error = "share_out_of_range"
            elif not all(self._input.values()):
                self._error = "missing_credentials"
            else:
                await self.async_set_unique_id(unique_id_for(self._input[CONF_TOKEN]))
                self._abort_if_unique_id_configured()
                self._form_step = "user"
                return await self.async_step_connect()
        suggested = {**self._input, SECTION_ADVANCED: dict(self._options)}
        return self.async_show_form(
            step_id="user",
            data_schema=self.add_suggested_values_to_schema(USER_SCHEMA, suggested),
            errors=self._take_errors(),
            description_placeholders=self._placeholders(),
        )

    async def async_step_connect(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Progress: signature check, device list, status of each frame."""
        task = self._start(
            lambda: async_discover(
                self.hass,
                self._input[CONF_TOKEN],
                self._input[CONF_SECRET],
                on_progress=self.async_update_progress,
            )
        )
        if not task.done():
            return self.async_show_progress(
                step_id="connect", progress_action="connecting", progress_task=task
            )
        ok, discovery = self._finish(openapi_error_key)
        if not ok:
            return self.async_show_progress_done(next_step_id=self._form_step)
        self._discovery = discovery
        return self.async_show_progress_done(
            next_step_id="frames" if discovery.frames else "no_frames"
        )

    async def async_step_frames(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Found: every frame with model, online state and battery."""
        if user_input is not None:
            return await self.async_step_app_account()
        assert self._discovery is not None
        text = await setup_texts(self.hass)
        return self.async_show_form(
            step_id="frames",
            data_schema=EMPTY_SCHEMA,
            description_placeholders=self._placeholders(
                frame_list=frame_list(self._discovery, text),
                other_devices=other_devices(self._discovery, text),
            ),
        )

    async def async_step_no_frames(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """No frame in the account: likely causes and a new search."""
        assert self._discovery is not None
        text = await setup_texts(self.hass)
        return self.async_show_menu(
            step_id="no_frames",
            menu_options=["rescan", "finish"],
            description_placeholders=self._placeholders(
                other_devices=other_devices(self._discovery, text)
            ),
        )

    async def async_step_rescan(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Search the account again, for example after adding the frame in the app."""
        self._discovery = None
        return await self.async_step_connect()

    async def async_step_app_account(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Offer the optional app account: recommended or later."""
        return self.async_show_menu(
            step_id="app_account",
            menu_options=["app_login", "finish"],
            description_placeholders=self._placeholders(),
        )

    async def async_step_app_login(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """App account email and password; both empty finishes without it."""
        if user_input is not None:
            email = str(user_input.get(CONF_APP_EMAIL) or "").strip()
            password = str(user_input.get(CONF_APP_PASSWORD) or "")
            if not email and not password:
                self._options.pop(CONF_APP_EMAIL, None)
                self._options.pop(CONF_APP_PASSWORD, None)
                return await self.async_step_finish()
            self._options[CONF_APP_EMAIL] = email
            self._options[CONF_APP_PASSWORD] = password
            if email and password:
                return await self.async_step_app_connect()
            self._error = "app_incomplete"
        return self.async_show_form(
            step_id="app_login",
            data_schema=self.add_suggested_values_to_schema(
                APP_SCHEMA_OPTIONAL, {CONF_APP_EMAIL: self._options.get(CONF_APP_EMAIL, "")}
            ),
            errors=self._take_errors(),
            description_placeholders=self._placeholders(),
        )

    async def async_step_app_connect(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Progress: app login, then the album of each frame."""
        frames = self._discovery.frames if self._discovery else ()
        task = self._start(
            lambda: async_read_albums(
                self.hass,
                self._options[CONF_APP_EMAIL],
                self._options[CONF_APP_PASSWORD],
                [f.device_id for f in frames],
            )
        )
        if not task.done():
            return self.async_show_progress(
                step_id="app_connect", progress_action="app_connecting", progress_task=task
            )
        ok, result = self._finish(app_error_key)
        # Logged in or not, the password is not kept: the tokens are in the token store.
        self._options.pop(CONF_APP_PASSWORD, None)
        if not ok:
            self._app_tokens = {}
            return self.async_show_progress_done(next_step_id="app_login")
        self._albums, self._app_tokens = result
        return self.async_show_progress_done(next_step_id="app_done")

    async def async_step_app_done(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """App account connected: the images on each frame."""
        if user_input is not None:
            return await self.async_step_finish()
        assert self._discovery is not None
        text = await setup_texts(self.hass)
        return self.async_show_form(
            step_id="app_done",
            data_schema=EMPTY_SCHEMA,
            description_placeholders=self._placeholders(
                app_email=self._options[CONF_APP_EMAIL],
                album_list=frame_list(self._discovery, text, self._albums),
            ),
        )

    async def async_step_finish(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Create the entry; its description links to the panel."""
        if self._app_tokens and self._options.get(CONF_APP_EMAIL):
            # Stored only now, so an abandoned setup leaves nothing of the account behind.
            await async_save_app_tokens(self.hass, self._options[CONF_APP_EMAIL], self._app_tokens)
        return self.async_create_entry(
            title=ENTRY_TITLE,
            data=self._input,
            options=self._options,
            description_placeholders={"panel_url": PANEL_URL},
        )

    # ------------------------------------------------------------ reauth and reconfigure

    def _target_entry(self) -> ConfigEntry:
        if self.source == SOURCE_REAUTH:
            return self._get_reauth_entry()
        return self._get_reconfigure_entry()

    async def _credentials_form(
        self, step_id: str, user_input: dict[str, Any] | None
    ) -> ConfigFlowResult:
        """Shared form of reauth and reconfigure."""
        entry = self._target_entry()
        if user_input is not None:
            self._input = _credentials(user_input)
            if all(self._input.values()):
                self._form_step = step_id
                return await self.async_step_check()
            self._error = "missing_credentials"
        # Reconfigure shows what is saved; reauth starts empty because the saved token failed.
        known = self._input or (dict(entry.data) if step_id == "reconfigure" else {})
        return self.async_show_form(
            step_id=step_id,
            data_schema=self.add_suggested_values_to_schema(
                CREDENTIALS_SCHEMA,
                {k: known[k] for k in (CONF_TOKEN, CONF_SECRET) if k in known},
            ),
            errors=self._take_errors(),
            description_placeholders=self._placeholders(account=entry.title),
        )

    async def async_step_reauth(self, entry_data: Mapping[str, Any]) -> ConfigFlowResult:
        """Start reauthentication after SwitchBot rejected the token."""
        if entry_data.get("app_login"):
            return await self.async_step_reauth_app()
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_app(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Ask for the app password once; only the new tokens are kept."""
        entry = self._get_reauth_entry()
        email = str(entry.options.get(CONF_APP_EMAIL, ""))
        errors: dict[str, str] = {}
        if user_input is not None:
            try:
                tokens = await async_app_login(self.hass, email, str(user_input[CONF_APP_PASSWORD]))
            except Exception as err:  # every failure becomes an error key, as in the other steps
                key = app_error_key(err)
                errors["base"] = REAUTH_APP_ERRORS.get(key, key)
                if key == "unknown":
                    _LOGGER.error("Unexpected error while renewing the app login", exc_info=err)
            else:
                await async_save_app_tokens(self.hass, email, tokens)
                return update_and_reload(self, entry, reason="reauth_app_successful")
        return self.async_show_form(
            step_id="reauth_app",
            data_schema=APP_PASSWORD_SCHEMA,
            errors=errors,
            description_placeholders=self._placeholders(app_email=email),
        )

    async def async_step_reauth_confirm(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Ask for the new token and secret."""
        return await self._credentials_form("reauth_confirm", user_input)

    async def async_step_reconfigure(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Let the user swap token and secret."""
        return await self._credentials_form("reconfigure", user_input)

    async def async_step_check(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Progress: test the new token and secret with the device list."""
        task = self._start(
            lambda: async_discover(
                self.hass, self._input[CONF_TOKEN], self._input[CONF_SECRET], read_status=False
            )
        )
        if not task.done():
            return self.async_show_progress(
                step_id="check", progress_action="checking", progress_task=task
            )
        ok, discovery = self._finish(openapi_error_key)
        if not ok:
            return self.async_show_progress_done(next_step_id=self._form_step)
        entry = self._target_entry()
        known = self._known_frames(entry)
        found = {frame.device_id for frame in discovery.frames}
        # shortcut: an entry without any frame yet cannot be told apart and saves without asking,
        # fine while it has nothing to lose; ask too if SwitchBot ever exposes an account id.
        new_token = unique_id_for(self._input[CONF_TOKEN]) != entry.unique_id
        other = new_token and bool(known) and not known.keys() & found
        return self.async_show_progress_done(next_step_id="other_account" if other else "save")

    def _known_frames(self, entry: ConfigEntry) -> dict[str, str]:
        """Frames the entry has set up (device id to name), read from the device registry.

        The token hash changes with every sign in, so the frames tell the account: a new token
        of the same account still lists at least one of them.
        """
        return {
            identifier: device.name_by_user or device.name or identifier
            for device in dr.async_entries_for_config_entry(dr.async_get(self.hass), entry.entry_id)
            for domain, identifier in device.identifiers
            if domain == DOMAIN and identifier != entry.entry_id
        }

    async def async_step_other_account(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Ask before switching: the token works but sees none of the known frames."""
        names = sorted(self._known_frames(self._target_entry()).values(), key=str.casefold)
        return self.async_show_menu(
            step_id="other_account",
            menu_options=["save", "retry"],
            description_placeholders=self._placeholders(
                known_frames="\n".join(f"- **{_markdown(name)}**" for name in names)
            ),
        )

    async def async_step_retry(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Back to the token form; the other account's token is not kept."""
        self._input = {}
        return await self._credentials_form(self._form_step, None)

    async def async_step_save(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Store the tested credentials and reload the entry."""
        entry = self._target_entry()
        unique_id = unique_id_for(self._input[CONF_TOKEN])
        if unique_id != entry.unique_id:
            for other in self._async_current_entries(include_ignore=False):
                if other.entry_id != entry.entry_id and other.unique_id == unique_id:
                    return self.async_abort(reason="already_configured")
        return update_and_reload(self, entry, unique_id=unique_id, data_updates=self._input)
