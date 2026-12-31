"""The app API calls about what a frame itself holds: read its storage, remove one chosen picture.

These are the only calls of the app client that change anything. Each one names exactly one picture
by the index the album or the frame listed for it; nothing here can clear a whole frame.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
import logging
from typing import TYPE_CHECKING, Any
import uuid

from .errors import ApiError, ApiUnavailableError

if TYPE_CHECKING:
    from .bluetooth import FrameKey
    from .limiter import RequestLimiter

_LOGGER = logging.getLogger(__name__)

INVOKE_PATH = "command/cmd/api/v1/func/invoke"
STATE_PATH = "device/device/v1/shadow/getByIDs"
IMAGES_DELETE_PATH = "device/artframe/api/v1/images/delete"
SYNC_DELETED_PATH = "productbiz/v1/slideshow/syncDeletedImages"
KEY_PATH = "wonder/keys/v1/communicate"
# Trouble with one of these calls says nothing about the listings, so a 5xx of them pauses nothing.
FRAME_PATHS = (INVOKE_PATH, STATE_PATH, IMAGES_DELETE_PATH, SYNC_DELETED_PATH, KEY_PATH)

# Device functions: wake a Gen 1 frame, release one picture on Gen 1, release pictures on Gen 2.
FUNC_WAKE = 9609
FUNC_RELEASE_GEN1 = 9601
FUNC_RELEASE_GEN2 = 9625
# State properties: the selected picture and the slots of a Gen 1 frame (0 is an empty slot).
PROP_SELECTED = 9601
PROP_STORED = 9606
STORAGE_SLOTS = 10
# A woken Gen 1 frame takes the release after this many seconds.
WAKE_SECONDS = 5
# App calls of a day kept for listings and people: below it, background work leaves them alone.
APP_CALLS_KEPT = 200


async def _pause(seconds: float) -> None:
    """Wait for the frame (a module level hook so tests can skip it)."""
    await asyncio.sleep(seconds)


@dataclass(frozen=True, slots=True)
class FrameStorage:
    """What a frame says about its own memory.

    ``selected`` is the index of the selected picture (0: none). ``stored`` holds the indexes of a
    Gen 1 frame's taken slots; None on a frame that reports no list (Gen 2). ``twice`` are those in
    more than one slot: such a number stands for more than one picture. ``slots`` is how many
    pictures the frame takes, which can be fewer than it reports.
    """

    selected: int
    stored: frozenset[int] | None
    twice: frozenset[int] = frozenset()
    slots: int = STORAGE_SLOTS

    @property
    def taken(self) -> int:
        """Return how many slots are taken."""
        return len(self.stored or ()) + len(self.twice)

    @property
    def full(self) -> bool:
        """Return True when the frame reports its slots and takes no further picture."""
        return self.stored is not None and self.taken >= self.slots

    @property
    def open_selection(self) -> bool:
        """Return True when a Gen 1 frame has yet to fetch the selected picture."""
        return self.stored is not None and self.selected not in {0, *self.stored}


def _index(value: Any, *, least: int = 0) -> int:
    if not isinstance(value, int) or isinstance(value, bool) or value < least:
        raise ValueError("not a picture index")
    return value


def parse_storage(data: Any) -> FrameStorage:
    """Read the state reply; anything but the known shape raises, so a delete never guesses."""
    try:
        selected = _index(data[str(PROP_SELECTED)]["value"])
        raw = (data.get(str(PROP_STORED)) or {}).get("value")
        if raw is None:
            return FrameStorage(selected, None)
        if not isinstance(raw, list) or len(raw) != STORAGE_SLOTS:
            raise ValueError("not a full list of slots")
        taken = [i for i in map(_index, raw) if i]
        twice = frozenset(i for i in taken if taken.count(i) > 1)
        return FrameStorage(selected, frozenset(taken), twice)
    except (KeyError, TypeError, AttributeError, ValueError) as err:
        raise ApiError(f"{STATE_PATH}: unexpected reply") from err


def parse_key(data: Any) -> FrameKey:
    """Read the key reply. The error names no part of it."""
    from .bluetooth import FrameKey  # noqa: PLC0415  # only a frame reached over Bluetooth needs it

    try:
        sent = data["communicationKey"]
        found = FrameKey(bytes.fromhex(sent["keyId"]), bytes.fromhex(sent["key"]))
    except KeyError, TypeError, ValueError:
        raise ApiError(f"{KEY_PATH}: unexpected reply") from None
    if len(found.key_id) != 1 or len(found.key) != 16:
        raise ApiError(f"{KEY_PATH}: unexpected reply")
    return found


class AppFrameMixin:
    """Reads a frame's storage and removes one picture from it."""

    region: str | None
    _limiter: RequestLimiter

    if TYPE_CHECKING:

        async def _post(
            self,
            host: str,
            path: str,
            data: dict[str, Any],
            headers: dict[str, str] | None = None,
        ) -> Any: ...

        async def _frame_ids(self, device_id: str) -> dict[str, str]: ...

    @property
    def calls_to_spare(self) -> bool:
        """Return True while the day's app calls leave room for background removals."""
        return self._limiter.app_calls_left() > APP_CALLS_KEPT

    async def frame_storage(self, device_id: str) -> FrameStorage:
        """Return the selected picture and the taken slots; does not wake the frame."""
        ids = await self._frame_ids(device_id)
        return parse_storage(
            await self._post(
                f"wonderlabs.{self.region}",
                STATE_PATH,
                {"deviceID": ids["deviceID"], "propertyIDs": [PROP_SELECTED, PROP_STORED]},
            )
        )

    async def bluetooth_key(self, device_id: str) -> FrameKey:
        """Read the key a frame's Bluetooth commands are encrypted with. Changes nothing."""
        ids = await self._frame_ids(device_id)
        body = {"device_mac": ids["deviceID"], "keyType": "user"}
        reply = await self._post(f"wonderlabs.{self.region}", KEY_PATH, body)
        return parse_key(reply)

    async def _invoke(self, device_id: str, function: int, params: dict[str, Any] | None) -> None:
        ids = await self._frame_ids(device_id)
        request_id = str(uuid.uuid4()).upper()
        body: dict[str, Any] = {
            "optSrc": "app",
            "timeout": 20000,
            "deviceID": ids["deviceID"],
            "functionID": function,
            "requestID": request_id,
        }
        if params is not None:
            body["params"] = params
        await self._post(
            f"wonderlabs.{self.region}", INVOKE_PATH, body, headers={"requestid": request_id}
        )

    async def wake_frame(self, device_id: str) -> None:
        """Wake a Gen 1 frame: it takes one release and fetches the selected picture, no other."""
        try:
            await self._invoke(device_id, FUNC_WAKE, None)
        except ApiUnavailableError as err:
            # Waking removes nothing, so its lost reply does not matter.
            _LOGGER.debug("No reply to the wake: %s", err)
        await _pause(WAKE_SECONDS)

    async def release_image(self, device_id: str, generation: int | None, index: int) -> None:
        """Tell the frame to drop one picture. Accepted is not done: read the storage after it.

        A Gen 1 frame takes it only after ``wake_frame``; the caller reads once more in between
        what is on display.
        """
        _index(index, least=1)
        if generation == 1:
            await self._invoke(device_id, FUNC_RELEASE_GEN1, {"0": 2, "1": index})
        elif generation == 2:
            await self._invoke(device_id, FUNC_RELEASE_GEN2, {"0": 1, "1": [index]})
        else:
            raise ApiError("removing a picture is not known for this model")

    async def forget_image(self, device_id: str, index: int) -> None:
        """Drop one picture from the frame's album in the cloud, then tell the slideshow."""
        _index(index, least=1)
        ids = await self._frame_ids(device_id)
        host = f"wonderlabs.{self.region}"
        await self._post(
            host, IMAGES_DELETE_PATH, {**ids, "imageIndexList": [index], "deleteAll": False}
        )
        try:
            await self._post(
                host, SYNC_DELETED_PATH, {**ids, "imageIndexes": [index], "deleteAll": False}
            )
        except ApiError as err:
            _LOGGER.debug("The slideshow was not told about the removed picture: %s", err)
