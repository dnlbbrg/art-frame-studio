"""Tests for the OpenAPI client."""

from __future__ import annotations

import base64
from datetime import datetime
import hashlib
import hmac
import json
from typing import Any
from unittest.mock import MagicMock

import aiohttp
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
import pytest
from pytest_homeassistant.test_util.aiohttp import AiohttpClientMocker

from custom_components.artframe_studio.api.errors import (
    ApiAuthError,
    ApiClockSkewError,
    ApiCommandError,
    ApiNotSentError,
    ApiPayloadTooLargeError,
    ApiUnavailableError,
    ApiUnclearError,
    ApiUploadFailedError,
    FrameFullError,
)
from custom_components.artframe_studio.api.openapi import (
    BASE_URL,
    OpenApiClient,
    clock_skew,
    object_key,
)
from custom_components.artframe_studio.const import MAX_VARIANT_BYTES
from tests.conftest import load_fixture

OK = {"statusCode": 100, "body": {}, "message": "success"}
UPLOAD_FAILED = (
    "rpc error: code = Unknown desc = code=7304 message=S3 upload failed: dithering: "
    "s3 status=503 body="
)


class FakeLimiter:
    """Records acquire calls and 401 reports."""

    def __init__(self) -> None:
        self.kinds: list[str] = []
        self.devices: list[str | None] = []
        self.r401 = 0
        self.successes = 0
        self.refusals: list[tuple[str, float | None]] = []

    async def acquire(self, kind: str, device_id: str | None = None) -> None:
        self.kinds.append(kind)
        self.devices.append(device_id)

    async def async_record_401(self, account: str | None = None) -> Exception:
        self.r401 += 1
        return ApiAuthError("rejected")

    def record_success(self, account: str | None = None, sent_at: datetime | None = None) -> None:
        self.successes += 1

    def note_upstream_refusal(self, kind: str, retry_after: float | None) -> float:
        self.refusals.append((kind, retry_after))
        return retry_after or 900.0


@pytest.fixture
def limiter() -> FakeLimiter:
    return FakeLimiter()


@pytest.fixture
async def client(
    hass: HomeAssistant, limiter: FakeLimiter, aioclient_mock: AiohttpClientMocker
) -> OpenApiClient:
    session = async_get_clientsession(hass)
    return OpenApiClient(session, "tok", "sec", limiter)  # type: ignore[arg-type]


def _body(m: AiohttpClientMocker, index: int = 0) -> Any:
    return m.mock_calls[index][2]


async def test_signature_headers(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.get(f"{BASE_URL}/devices", json=load_fixture("openapi_devices.json"))
    await client.list_frames()
    h = aioclient_mock.mock_calls[0][3]
    assert h["Authorization"] == "tok"
    expected = base64.b64encode(
        hmac.new(b"sec", f"tok{h['t']}{h['nonce']}".encode(), hashlib.sha256).digest()
    ).decode()
    assert h["sign"] == expected


async def test_list_frames_filters_art_frames(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker, limiter: FakeLimiter
) -> None:
    payload = load_fixture("openapi_devices.json")
    payload["body"]["deviceList"].append({"deviceId": "X", "deviceType": "Bot"})
    aioclient_mock.get(f"{BASE_URL}/devices", json=payload)
    assert len(await client.list_frames()) == 4
    assert limiter.kinds == ["status"]


async def test_status_parses_gen1_and_gen2(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker
) -> None:
    gen2 = {
        "statusCode": 100,
        "body": {"battery": 80, "onlineStatus": "offline", "displayMode": 1},
        "message": "success",
    }
    aioclient_mock.get(
        f"{BASE_URL}/devices/AA0000000001/status",
        json=load_fixture("openapi_status_AA0000000001.json"),
    )
    aioclient_mock.get(f"{BASE_URL}/devices/AA0000000003/status", json=gen2)
    one = await client.status("AA0000000001")
    two = await client.status("AA0000000003")
    assert (one.online, one.battery, one.firmware) == (True, 52, "V0.7-1.4")
    assert one.reported is not None
    assert one.reported.object_key.endswith("/AA0000000001/main/main_1778868739692.jpg")
    assert "?" not in one.reported.object_key
    assert two.online is False
    assert two.display_mode == 1
    assert two.firmware is None
    assert two.reported is None


def test_object_key_strips_query() -> None:
    url = "https://b.s3.amazonaws.com/u/AA/main/main_1.jpg?X-Amz-Signature=abc&x-id=x"
    assert object_key(url) == "u/AA/main/main_1.jpg"


async def test_upload_sends_data_uri(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker, limiter: FakeLimiter
) -> None:
    aioclient_mock.post(f"{BASE_URL}/devices/AA1/commands", json=OK)
    await client.upload("AA1", b"jpegbytes")
    sent = _body(aioclient_mock)
    assert sent["command"] == "uploadImage"
    assert sent["commandType"] == "command"
    expected = "data:image/jpeg;base64," + base64.b64encode(b"jpegbytes").decode()
    assert sent["parameter"] == {"imageBase64": expected}
    assert limiter.kinds == ["command"]
    assert limiter.devices == ["AA1"]


# Live measurement 2026-12-11 on a Gen 1 frame (firmware V0.7-1.4) and a Gen 2 frame
# (firmware V1.3-2.2):
# a request body of 1,048,573 bytes (786,348 byte JPEG) was accepted, 1,048,577 bytes answered
# HTTP 413 "Request body is too large" on both. Raising the budget needs 25 percent margin on a size
# proven on both generations; 786,348 / 1.25 is below 650,000, so the budget stays.
LARGEST_ACCEPTED_BODY = 1_048_573


async def test_variant_budget_fits_the_measured_upload_body_limit(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker
) -> None:
    assert MAX_VARIANT_BYTES == 650_000
    aioclient_mock.post(f"{BASE_URL}/devices/AA1/commands", json=OK)
    await client.upload("AA1", b"\xff" * MAX_VARIANT_BYTES)
    # aiohttp serialises json= with json.dumps defaults, as the frames received it.
    body = len(json.dumps(_body(aioclient_mock)).encode())
    assert body == 866_777
    assert body <= LARGEST_ACCEPTED_BODY


async def test_402_raises_frame_full(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.post(
        f"{BASE_URL}/devices/AA1/commands",
        json={"statusCode": 402, "message": "limit"},
    )
    with pytest.raises(FrameFullError):
        await client.upload("AA1", b"x")


async def test_upload_190_7301_is_frame_full(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker
) -> None:
    """A full Gen 1 album answers HTTP 200 with statusCode 190 and 7301 in the message."""
    aioclient_mock.post(
        f"{BASE_URL}/devices/AA1/commands",
        json={
            "statusCode": 190,
            "message": "rpc error: code = Unknown desc = code=7301 message=image count limit "
            "reached: 10 (max=10 for W1130000)",
        },
    )
    with pytest.raises(FrameFullError):
        await client.upload("AA1", b"x")


async def test_upload_190_7304_is_a_failed_upload(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker
) -> None:
    """The cloud's own storage failing (S3 503) is reported as 190 with 7304."""
    aioclient_mock.post(
        f"{BASE_URL}/devices/AA1/commands",
        json={"statusCode": 190, "message": UPLOAD_FAILED},
    )
    with pytest.raises(ApiUploadFailedError) as err:
        await client.upload("AA1", b"x")
    assert isinstance(err.value, ApiCommandError)
    assert err.value.code == 190


async def test_a_7304_inside_another_token_is_no_failed_upload(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.post(
        f"{BASE_URL}/devices/AA1/commands",
        json={"statusCode": 190, "message": "request a8f7304b failed"},
    )
    with pytest.raises(ApiCommandError) as err:
        await client.upload("AA1", b"x")
    assert not isinstance(err.value, ApiUploadFailedError)


@pytest.mark.parametrize("message", ["xcode=7304 failed", "code=73040 failed"])
async def test_a_code_7304_glued_to_other_text_is_no_failed_upload(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker, message: str
) -> None:
    aioclient_mock.post(
        f"{BASE_URL}/devices/AA1/commands",
        json={"statusCode": 190, "message": message},
    )
    with pytest.raises(ApiCommandError) as err:
        await client.upload("AA1", b"x")
    assert not isinstance(err.value, ApiUploadFailedError)


@pytest.mark.parametrize("message", ["internal server error", " Internal Server Error "])
async def test_upload_190_without_a_reason_is_unclear(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker, message: str
) -> None:
    """The picture may have landed all the same, so nobody may take it for a refusal."""
    aioclient_mock.post(
        f"{BASE_URL}/devices/AA1/commands", json={"statusCode": 190, "message": message}
    )
    with pytest.raises(ApiUnclearError) as err:
        await client.upload("AA1", b"x")
    assert err.value.code == 190


async def test_other_190_stays_a_command_error(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.post(
        f"{BASE_URL}/devices/AA1/commands",
        json={"statusCode": 190, "message": "device offline"},
    )
    with pytest.raises(ApiCommandError) as err:
        await client.upload("AA1", b"x")
    assert not isinstance(err.value, ApiUploadFailedError | ApiUnclearError)


async def test_upload_413_raises_payload_too_large(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.post(
        f"{BASE_URL}/devices/AA1/commands",
        status=413,
        json={"statusCode": 413, "message": "Request body is too large"},
    )
    with pytest.raises(ApiPayloadTooLargeError):
        await client.upload("AA1", b"x")


async def test_delete_returns_index_and_count(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.post(
        f"{BASE_URL}/devices/AA1/commands",
        json={
            "statusCode": 100,
            "body": {"deletedImageIndex": 3, "remainingCount": 9},
        },
    )
    assert await client.delete("AA1", "oldest") == (3, 9)
    assert _body(aioclient_mock)["command"] == "deleteImage"
    assert _body(aioclient_mock)["parameter"] == "oldest"


async def test_next_previous_use_default_parameter(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker
) -> None:
    aioclient_mock.post(f"{BASE_URL}/devices/AA1/commands", json=OK)
    await client.next("AA1")
    await client.previous("AA1")
    assert [_body(aioclient_mock, i)["command"] for i in (0, 1)] == ["next", "previous"]
    assert all(_body(aioclient_mock, i)["parameter"] == "default" for i in (0, 1))


@pytest.mark.parametrize(
    "kwargs",
    [
        {"exc": aiohttp.ClientConnectionError("down")},
        {"exc": TimeoutError()},
        {"status": 503},
    ],
)
async def test_network_error_raises_unavailable(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker, kwargs: dict[str, Any]
) -> None:
    aioclient_mock.get(f"{BASE_URL}/devices", **kwargs)
    with pytest.raises(ApiUnavailableError):
        await client.list_frames()


@pytest.mark.parametrize(
    ("exc", "never_sent"),
    [
        (aiohttp.ClientConnectorError(MagicMock(), OSError("refused")), True),
        (aiohttp.ConnectionTimeoutError(), True),
        (aiohttp.ServerDisconnectedError(), False),
        (aiohttp.SocketTimeoutError(), False),
        (TimeoutError(), False),
    ],
)
async def test_only_a_failure_before_the_connection_is_marked_as_not_sent(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker, exc: Exception, never_sent: bool
) -> None:
    aioclient_mock.post(f"{BASE_URL}/devices/AA1/commands", exc=exc)
    with pytest.raises(ApiUnavailableError) as raised:
        await client.upload("AA1", b"jpeg")
    assert isinstance(raised.value, ApiNotSentError) is never_sent


async def test_401_reports_to_limiter_and_raises_auth(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker, limiter: FakeLimiter
) -> None:
    aioclient_mock.get(f"{BASE_URL}/devices", status=401)
    with pytest.raises(ApiAuthError):
        await client.list_frames()
    assert limiter.r401 == 1


async def test_confirm_status_poll_passes_kind_and_device(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker, limiter: FakeLimiter
) -> None:
    aioclient_mock.get(f"{BASE_URL}/devices/AA1/status", json=OK)
    await client.status("AA1", kind="confirm")
    assert limiter.kinds == ["confirm"]
    assert limiter.devices == ["AA1"]


async def test_401_with_far_off_server_date_raises_clock_skew(
    client: OpenApiClient, aioclient_mock: AiohttpClientMocker, limiter: FakeLimiter
) -> None:
    aioclient_mock.get(
        f"{BASE_URL}/devices", status=401, headers={"Date": "Mon, 01 Jan 2024 00:00:00 GMT"}
    )
    with pytest.raises(ApiClockSkewError) as err:
        await client.list_frames()
    assert err.value.skew_seconds > 0
    assert limiter.r401 == 0


@pytest.mark.parametrize(
    ("header", "now", "expected"),
    [
        (None, 0.0, None),
        ("not a date", 0.0, None),
        ("Thu, 10 Dec 2026 10:00:00 GMT", 1796896800.0 + 299, None),
        ("Thu, 10 Dec 2026 10:00:00 GMT", 1796896800.0 + 600, 600.0),
        ("Thu, 10 Dec 2026 10:00:00 GMT", 1796896800.0 - 600, -600.0),
    ],
)
def test_clock_skew_threshold(header: str | None, now: float, expected: float | None) -> None:
    assert clock_skew(header, now) == expected
