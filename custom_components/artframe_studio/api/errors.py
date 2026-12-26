"""Errors raised by the API clients."""

from __future__ import annotations


class ApiError(Exception):
    """Base class for all API errors."""


class ApiAuthError(ApiError):
    """Credentials were rejected."""


class ApiClockSkewError(ApiAuthError):
    """The signature was rejected and the server clock differs a lot from ours."""

    def __init__(self, skew_seconds: float) -> None:
        """Store how far our clock is off (positive: ours runs ahead)."""
        super().__init__(f"Signature rejected, local clock is off by {skew_seconds:.0f} s")
        self.skew_seconds = skew_seconds

    @property
    def skew_minutes(self) -> int:
        """The skew in whole minutes as shown to the user, at least 1."""
        return max(1, round(abs(self.skew_seconds) / 60))


class ApiTwoFactorError(ApiAuthError):
    """The app account asks for a verification code, which this integration cannot give."""


class ApiBudgetError(ApiError):
    """Our daily request share is used up, or SwitchBot reports the account limit."""


class ApiLimitError(ApiBudgetError):
    """SwitchBot refused the account for now (a 401 at the account limit, or a 429).

    ``retry_after`` is how many seconds no request should be sent; the limiter refuses
    locally until then. ``cause`` is "401", "429" or "blocked" (refused locally).
    """

    def __init__(
        self,
        retry_after: float,
        message: str = "SwitchBot blocked the account",
        cause: str = "401",
    ) -> None:
        """Store the wait in seconds and what caused it."""
        super().__init__(f"{message}, retry in {retry_after:.0f} s")
        self.retry_after = retry_after
        self.cause = cause


class ApiUnavailableError(ApiError):
    """Network trouble, timeout or a 5xx answer. Safe to retry later."""


class ApiNotSentError(ApiUnavailableError):
    """The request never left the house: no connection was made, so the cloud saw nothing."""


class FrameFullError(ApiError):
    """The frame's album is full (statusCode 402, or 190 with "7301" in the message)."""


class ApiPayloadTooLargeError(ApiError):
    """The cloud refused the request body as too large (HTTP 413). Never retried."""


class ApiCommandError(ApiError):
    """SwitchBot answered a command with an unexpected status code."""

    def __init__(self, code: int, message: str) -> None:
        """Store the vendor status code and message."""
        super().__init__(f"{code}: {message}")
        self.code = code
        self.message = message


class ApiUploadFailedError(ApiCommandError):
    """The cloud reported the upload itself as failed (190 with code 7304).

    Nothing landed on the frame, so the same upload is safe to try again.
    """


class ApiUnclearError(ApiCommandError):
    """The cloud failed on its own side without saying at what (190 "internal server error").

    Measured on 2026-12-25: of two uploads answered like this within half a minute, one had
    landed in the album and been selected, the other had not. Only the album can tell.
    """
