"""Errors of the library."""

from __future__ import annotations

from homeassistant.exceptions import HomeAssistantError

from .const import DOMAIN


class LibraryError(HomeAssistantError):
    """A library operation was refused or the image does not exist.

    The message is for the log. ``key`` names the sentence a person reads (an exception key of
    strings.json); without it the panel can only say that something unexpected went wrong.
    """

    default_key: str | None = None

    def __init__(self, message: str, key: str | None = None, **placeholders: str) -> None:
        """Keep the English message and attach the translation key."""
        key = key or self.default_key
        super().__init__(
            message,
            translation_domain=DOMAIN if key else None,
            translation_key=key,
            translation_placeholders=placeholders or None,
        )


class AlbumNotFoundError(LibraryError):
    """An album does not exist (any more)."""

    default_key = "unknown_album"


class DiskFullError(LibraryError):
    """Storing the image would leave less than DISK_RESERVE_BYTES free on the server."""

    default_key = "disk_full"


class EditConflictError(LibraryError):
    """Someone saved the image's recipe since the editor loaded it."""
