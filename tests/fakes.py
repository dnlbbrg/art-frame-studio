"""Fake SwitchBot frame and clients shared by the delivery and coordinator tests."""

from __future__ import annotations

from datetime import datetime
import io
import random
from typing import TYPE_CHECKING, Any

from homeassistant.util import dt as dt_util
from PIL import Image

from custom_components.artframe_studio.api.app_frame import FrameStorage
from custom_components.artframe_studio.api.errors import (
    ApiUnavailableError,
    FrameFullError,
)
from custom_components.artframe_studio.models import (
    AlbumEntry,
    Capability,
    FrameInfo,
    FrameStatus,
    ReportedImage,
    Support,
)

if TYPE_CHECKING:
    from pytest_homeassistant.test_util.aiohttp import AiohttpClientMocker

HOST = "https://img-test.s3.amazonaws.com"
DEVICE = "AA0000000001"


def pattern(seed: int, size: tuple[int, int] = (600, 800)) -> bytes:
    """Return a JPEG of coarse random blocks; different seeds differ in dHash."""
    rng = random.Random(seed)
    small = Image.new("L", (9, 8))
    small.putdata([rng.randrange(256) for _ in range(72)])
    img = small.resize(size, Image.Resampling.NEAREST).convert("RGB")
    out = io.BytesIO()
    img.save(out, "JPEG", quality=90)
    return out.getvalue()


def cloud_copy(data: bytes, mounting: int) -> bytes:
    """Return what the cloud stores of an upload to a frame hung at ``mounting``.

    The cloud turns every upload counter-clockwise by the angle set for the frame in the
    SwitchBot app (measured on a Gen 1 frame at 90 and Gen 2 frames at 270, 2026-12-12).
    """
    if mounting % 360 == 0:
        return data
    img = Image.open(io.BytesIO(data)).convert("RGB").rotate(mounting, expand=True)
    out = io.BytesIO()
    img.save(out, "JPEG", quality=90)
    return out.getvalue()


def frame_info(**overrides: Any) -> FrameInfo:
    """Return a Gen 2 frame with every capability supported."""
    values: dict[str, Any] = {
        "device_id": "AA0000000001",
        "name": "Hallway",
        "model": "AI Art Frame 2",
        "generation": 2,
        "firmware": "1.0",
        "capabilities": dict.fromkeys(Capability, Support.SUPPORTED),
    }
    values.update(overrides)
    return FrameInfo(**values)


class FakeLimiter:
    """Just enough of RequestLimiter for the coordinator."""

    def __init__(self) -> None:
        """Start calm."""
        from datetime import timedelta  # noqa: PLC0415

        self.interval = timedelta(minutes=15)

    def idle_interval(self) -> Any:
        """Return the configured interval."""
        return self.interval

    def app_calls_ahead(self) -> bool:
        """Never in a hurry."""
        return False

    def record_success(self, account: str | None = None, sent_at: datetime | None = None) -> None:
        """Ignore."""


class FakeFrame:
    """One simulated frame with an album, shared by the fake OpenAPI and app clients."""

    def __init__(self, aioclient_mock: AiohttpClientMocker, device_id: str = "AA0000000001"):
        """Create an empty frame that shows nothing."""
        self.device_id = device_id
        self._mock = aioclient_mock
        self.album: list[dict[str, Any]] = []  # newest first
        self.displayed: str | None = None
        self.online: bool | None = True
        self.hears_offline = False  # the cloud calls it offline, but it only sleeps
        self.next_id = 1
        self.pending: list[list[Any]] = []  # [polls_left, key]
        self.upload_delay_polls = 0
        self.show_other_on_upload = False
        # Gen 1: an upload joins the album but is not put on display.
        self.display_on_upload = True
        self.upload_calls = 0
        # Pictures that left the album, by the public delete or by the app calls.
        self.delete_calls = 0
        self.public_deletes = 0
        # Gen 1: the frame's own memory. ``stranded`` are indexes of it that are in no album.
        self.generation = 2
        self.stranded: set[int] = set()
        self.asleep = False  # it takes no release
        self.takes = 10  # pictures its memory takes, whatever it reports
        self.deaf_wakes = 0  # this many wakes go unheard before one works
        self.selected: int | None = None  # overrides the index of the displayed picture
        self.released: list[int] = []
        self.wakes = 0
        self.forgotten: list[int] = []
        self.storage_calls = 0
        self.calls: list[str] = []  # what the app client was asked, in order
        self.storage_error: Exception | None = None
        self.release_error: Exception | None = None
        self.lose_release_reply = False
        self.status_calls = 0
        self.status_kinds: list[str] = []
        self.list_calls = 0
        self.lose_upload_reply = False
        self.lose_delete_reply = False
        self.upload_error: Exception | None = None
        self.upload_errors: list[Exception] = []  # one per upload, before upload_error
        self.landed_errors: list[Exception | None] = []  # one per upload that lands all the same
        self.before_delete: Any = None
        self.uploaded: list[bytes] = []
        # The angle set for the frame in the SwitchBot app: the cloud turns uploads by it.
        self.cloud_mounting = 0

    def _new_object(self, data: bytes) -> str:
        key = f"obj{self.next_id}.jpg"
        self._mock.get(f"{HOST}/{key}", content=data)
        return key

    def _index(self) -> int:
        """Return a random looking free index, as the cloud gives them out."""
        taken = {e["index"] for e in self.album} | self.stranded
        return next(i for n in range(255) if (i := (self.next_id * 83 + n) % 255 + 1) not in taken)

    def entry(self, index: int) -> dict[str, Any] | None:
        """Return the album entry with this index."""
        return next((e for e in self.album if e["index"] == index), None)

    def stored(self) -> set[int]:
        """Return the indexes a Gen 1 frame holds."""
        held = {e["index"] for e in self.album if not e.get("waiting") and not e.get("dropped")}
        return held | self.stranded

    def selected_index(self) -> int:
        """Return the index of the selected picture, 0 when nothing is."""
        if self.selected is not None:
            return self.selected
        return next((e["index"] for e in self.album if e["key"] == self.displayed), 0)

    def fetch_selected(self) -> None:
        """Take the selected picture, and no other one, when it waits and a slot is free."""
        entry = self.entry(self.selected_index())
        lost = self.online is False and not self.hears_offline
        if lost or self.asleep or entry is None or not entry.get("waiting"):
            return
        if len(self.stored()) < self.takes:
            entry["waiting"] = False

    def add(self, data: bytes, title: str | None = None) -> str:
        """Put an image in the album (not displayed). Return its object key."""
        key = self._new_object(data)
        self.album.insert(
            0, {"id": self.next_id, "key": key, "title": title, "index": self._index()}
        )
        self.next_id += 1
        return key

    def show(self, data: bytes) -> str:
        """Display an image that is also in the album."""
        key = self.add(data)
        self.displayed = key
        return key


class FakeOpenApi:
    """OpenApiClient stand-in driven by a FakeFrame."""

    def __init__(self, frame: FakeFrame) -> None:
        """Bind to the frame."""
        self.f = frame

    async def status(self, device_id: str, kind: str = "status") -> FrameStatus:
        """Report the displayed image, applying delayed uploads."""
        f = self.f
        f.status_calls += 1
        f.status_kinds.append(kind)
        for item in list(f.pending):
            item[0] -= 1
            if item[0] <= 0:
                f.displayed, f.selected = item[1], None  # the cloud selects an upload
                f.pending.remove(item)
        now = dt_util.utcnow()
        reported = ReportedImage(f.displayed, f"{HOST}/{f.displayed}", now) if f.displayed else None
        return FrameStatus(device_id, f.online, 80, 0, "1.0", reported, now)

    async def upload(self, device_id: str, jpeg: bytes) -> None:
        """Store the image on the frame unless an error is scripted."""
        f = self.f
        f.upload_calls += 1
        if f.upload_errors:
            raise f.upload_errors.pop(0)
        if f.upload_error is not None:
            raise f.upload_error
        if len(f.album) >= 10:
            raise FrameFullError("album full")
        f.uploaded.append(jpeg)
        # Measured on two Gen 1 frames, 2026-12-22: a frame that takes the older selected picture
        # around an upload makes the cloud forget to select the upload; it only joins the album.
        older = f.entry(f.selected_index()) if f.generation == 1 else None
        took_older = False
        if older is not None and older.get("waiting") and not f.deaf_wakes:
            f.fetch_selected()
            took_older = not older["waiting"]
        data = pattern(999) if f.show_other_on_upload else cloud_copy(jpeg, f.cloud_mounting)
        key = f.add(data)
        # Measured on two Gen 1 frames, 2026-12-22: the cloud selects and reports an upload within
        # a minute, but the frame holds it only after a wake that comes later than the upload.
        f.album[0]["waiting"] = f.generation == 1
        if f.display_on_upload and not took_older:
            f.pending.append([f.upload_delay_polls, key])
        if f.landed_errors and (error := f.landed_errors.pop(0)) is not None:
            raise error
        if f.lose_upload_reply:
            raise ApiUnavailableError("reply lost")

    async def delete(self, device_id: str, which: str) -> tuple[int, int]:
        """Delete the oldest album entry; a Gen 1 frame keeps its own copy."""
        f = self.f
        f.delete_calls += 1
        f.public_deletes += 1
        if f.before_delete is not None:
            await f.before_delete()
        removed = f.album.pop()
        if f.generation == 1 and not (removed.get("waiting") or removed.get("dropped")):
            f.stranded.add(removed["index"])
        if f.displayed == removed["key"]:
            f.displayed = None
        if f.lose_delete_reply:
            raise ApiUnavailableError("reply lost")
        return removed["id"], len(f.album)


class FakeApp:
    """AppClient stand-in."""

    calls_to_spare = True

    def __init__(self, frame: FakeFrame) -> None:
        """Bind to the frame."""
        self.f = frame

    async def list_album(self, device_id: str) -> list[AlbumEntry]:
        """Return the album newest first."""
        self.f.list_calls += 1
        self.f.calls.append("list")
        return [
            AlbumEntry(
                album_id=e["id"],
                image_index=e["index"],
                angle=0,
                on_frame=not e.get("waiting"),
                thumb_url=f"{HOST}/{e['key']}",
                main_url=f"{HOST}/{e['key']}",
                title=e["title"],
                description=None,
                created_by_api=True,
            )
            for e in self.f.album
        ]

    async def frame_storage(self, device_id: str) -> FrameStorage:
        """Return the selected index and, on Gen 1, the taken slots."""
        f = self.f
        f.storage_calls += 1
        f.calls.append("storage")
        if f.storage_error is not None:
            raise f.storage_error
        stored = frozenset(f.stored()) if f.generation == 1 else None
        return FrameStorage(f.selected_index(), stored)

    async def wake_frame(self, device_id: str) -> None:
        """Wake a Gen 1 frame."""
        assert self.f.generation == 1
        self.f.calls.append("wake")
        self.f.wakes += 1
        if self.f.deaf_wakes:
            self.f.deaf_wakes -= 1
            return
        self.f.fetch_selected()

    async def release_image(self, device_id: str, generation: int | None, index: int) -> None:
        """Let the frame drop one picture, unless it sleeps."""
        f = self.f
        f.calls.append("release")
        assert generation == f.generation
        assert index > 0
        assert index != f.selected_index(), "the picture on display must never be released"
        if f.before_delete is not None:
            await f.before_delete()
        if f.release_error is not None:
            raise f.release_error
        f.released.append(index)
        if not f.asleep:
            f.stranded.discard(index)
            if (entry := f.entry(index)) is not None and not entry.get("waiting"):
                entry["dropped"] = True
        if f.lose_release_reply:
            raise ApiUnavailableError("reply lost")

    async def forget_image(self, device_id: str, index: int) -> None:
        """Drop one picture from the album."""
        f = self.f
        f.calls.append("forget")
        assert index > 0
        entry = f.entry(index)
        assert entry is not None
        assert entry["key"] != f.displayed, "the picture on display must never be deleted"
        if f.generation == 1 and index in f.stored():
            f.stranded.add(index)
        f.album.remove(entry)
        f.forgotten.append(index)
        f.delete_calls += 1
        if f.lose_delete_reply:
            raise ApiUnavailableError("reply lost")
