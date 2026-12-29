"""HTTP views of the panel: upload, image bytes, frame snapshot, zip, backgrounds."""

from __future__ import annotations

import hashlib
from urllib.parse import unquote

from aiohttp import BodyPartReader, ClientTimeout, web
from homeassistant.components.http import (
    KEY_HASS,
    KEY_HASS_REFRESH_TOKEN_ID,
    HomeAssistantView,
    require_admin,
)
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.util.hass_dict import HassKey

from .api.errors import ApiError
from .api.openapi import vendor_url
from .const import BACKGROUND_NAME_MAX, DOMAIN, MAX_UPLOAD_BYTES
from .http_album import async_album_entries
from .http_support import (
    BASE,
    CACHE_HEADERS,
    _error,
    _image_response,
    _runtime,
    _store_background,
    sniff_mime,
    unsplash_credit,
)
from .http_zip import AlbumZipView
from .imaging import InvalidImageError, cached_upright, proof_preview, upright
from .library_errors import DiskFullError, LibraryError
from .library_upload import UploadResult, upload_flags
from .models import FrameInfo
from .runtime import ArtFrameRuntime, async_notify_changed, async_notify_library
from .wire import background_entries, image_entry, signer

CHUNK = 64 * 1024
# Multipart framing around one file of at most MAX_UPLOAD_BYTES.
BODY_OVERHEAD = 64 * 1024
FETCH_TIMEOUT = 20
LIMIT_MB = MAX_UPLOAD_BYTES // 1_000_000
# Stored originals by suffix; MPO is a JPEG (older libraries stored it as original.mpo).
_ORIGINAL_MIME = {
    ".jpg": "image/jpeg",
    ".mpo": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".bmp": "image/bmp",
}

DATA_VIEWS: HassKey[bool] = HassKey(f"{DOMAIN}_panel_views")


def _frame(rt: ArtFrameRuntime, device_id: str | None) -> FrameInfo:
    if device_id is None:
        if not rt.frames:
            raise web.HTTPNotFound(text="No frames")
        return next(iter(rt.frames.values()))
    try:
        return rt.frames[device_id]
    except KeyError:
        raise web.HTTPNotFound(text="Unknown frame") from None


async def _album_known(rt: ArtFrameRuntime, album: str | None) -> bool:
    return not album or any(a.id == album for a in await rt.library.albums())


async def _read_file(part: BodyPartReader) -> bytearray | None:
    """Read one file part; None when it is over the size cap.

    shortcut: the file is buffered in memory (40 MB cap), upgrade to a temp file when the
    cap grows.
    """
    data = bytearray()
    while chunk := await part.read_chunk(CHUNK):
        data += chunk
        if len(data) > MAX_UPLOAD_BYTES:
            return None
    return data


# PLR0917: private helper with one caller that passes everything positionally in order.
async def _add_file(  # noqa: PLR0917
    hass: HomeAssistant,
    rt: ArtFrameRuntime,
    part: BodyPartReader,
    title: str | None,
    album: str | None,
    images: list[tuple[UploadResult, str | None]],
    errors: list[dict[str, int | str]],
) -> web.Response | None:
    """Check and store one file part; return a response only when the whole request stops."""
    data = await _read_file(part)
    if data is None:
        return _error("too_large", 413, limit_mb=LIMIT_MB)
    payload = bytes(data)
    del data  # one copy of up to 40 MB, not two
    try:
        result = await rt.library.add_upload(
            payload,
            title=title,
            source="upload",
            albums=[album] if album else [],
            original_name=unquote(str(part.filename)),
            credit=unsplash_credit(str(part.filename)),
        )
    except DiskFullError:
        return _error("disk_full", 507)
    except InvalidImageError as err:
        errors.append({"filename": str(part.filename), "error": err.code, **err.details})
    except LibraryError:
        errors.append({"filename": str(part.filename), "error": "invalid_image"})
    else:
        images.append((result, album))
    return None


class UploadView(HomeAssistantView):
    """Multipart upload of one or more images into the library (admin only)."""

    url = f"{BASE}/upload"
    name = f"api:{DOMAIN}:upload"
    max_body_size = MAX_UPLOAD_BYTES + BODY_OVERHEAD

    @require_admin
    async def post(self, request: web.Request) -> web.Response:
        """Add every ``file`` part; an ``album_id`` field (or ``?album=``) files them.

        The album field must come before the files it applies to (the panel sends it first).
        """
        hass = request.app[KEY_HASS]
        rt = _runtime(request)
        if not request.content_type.startswith("multipart/"):
            return _error("no_file", 400)
        album = request.query.get("album")
        if not await _album_known(rt, album):
            return _error("unknown_album", 404)
        images: list[tuple[UploadResult, str | None]] = []
        errors: list[dict[str, int | str]] = []
        reader = await request.multipart()
        while part := await reader.next():
            if not isinstance(part, BodyPartReader):
                continue
            # The panel sends the album as a form field before the files.
            if part.name == "album_id" and not part.filename:
                album = (await part.text()).strip() or None
                if not await _album_known(rt, album):
                    return _error("unknown_album", 404)
                continue
            if part.name != "file" or not part.filename:
                continue
            # An Unsplash download name is no title: the credit names the author instead.
            title = (
                None
                if unsplash_credit(part.filename)
                else unquote(part.filename).rsplit(".", 1)[0] or None
            )
            stop = await _add_file(hass, rt, part, title, album, images, errors)
            if stop is not None:
                return stop
        if images:
            async_notify_library(hass, "upsert", [r.image.id for r, _ in images])
            if album:
                async_notify_changed(hass, "albums")
        elif errors:
            return self.json({"images": [], "errors": errors}, status_code=415)
        else:
            return _error("no_file", 400)
        sign = signer(hass, request.get(KEY_HASS_REFRESH_TOKEN_ID))
        entries = [{**image_entry(r.image, sign), **upload_flags(r, a, sign)} for r, a in images]
        return self.json({"images": entries, "errors": errors})


class ImageView(HomeAssistantView):
    """Bytes of a library image: original, thumb, display (1200 px), variant or proof."""

    url = f"{BASE}/image/{{image_id}}/{{kind}}"
    name = f"api:{DOMAIN}:image"

    async def get(self, request: web.Request, image_id: str, kind: str) -> web.StreamResponse:
        """Serve the image; variant and proof take ``?frame=<device_id>&fit=cover|contain``."""
        hass = request.app[KEY_HASS]
        rt = _runtime(request)
        try:
            image = await rt.library.get(image_id)
            match kind:
                case "original":
                    path = await rt.library.original_path(image_id)
                    mime = _ORIGINAL_MIME.get(path.suffix.lower(), "application/octet-stream")
                    return web.FileResponse(path, headers={**CACHE_HEADERS, "Content-Type": mime})
                case "thumb":
                    return _image_response(await rt.library.thumb_bytes(image_id), "image/webp")
                case "display":
                    return _image_response(await rt.library.display_bytes(image_id), "image/webp")
                case "variant" | "proof":
                    fit = request.query.get("fit", "cover")
                    if fit not in ("cover", "contain"):
                        raise web.HTTPBadRequest(text="Unknown fit")
                    frame = _frame(rt, request.query.get("frame"))
                    _, variant = await rt.library.variant(image, frame, fit)  # type: ignore[arg-type]
                    if kind == "variant":
                        return _image_response(variant, "image/jpeg")
                    proof = await hass.async_add_executor_job(proof_preview, variant)
                    return _image_response(proof, "image/png")
        except LibraryError as err:
            raise web.HTTPNotFound(text=str(err)) from err
        raise web.HTTPNotFound(text="Unknown kind")


CURRENT_CACHE_CONTROL = "private, max-age=3600"


def _current_etag(key: str | None, mounting: int, cached: bytes) -> str:
    """Strong ETag of a frame's current picture: its object key and the mounting.

    Without an object key the bytes themselves are hashed.
    """
    seed = f"{key}:{mounting}".encode() if key else cached + str(mounting).encode()
    return f'"{hashlib.sha256(seed).hexdigest()[:20]}"'


def _etags(header: str | None) -> set[str]:
    """Return the entity tags of an If-None-Match header (weak ones compare like strong ones)."""
    if not header:
        return set()
    return {tag.strip().removeprefix("W/") for tag in header.split(",")}


class FrameCurrentView(HomeAssistantView):
    """Last downloaded picture of a frame, turned upright for its mounting."""

    url = f"{BASE}/frame/{{device_id}}/current"
    name = f"api:{DOMAIN}:frame_current"

    async def get(self, request: web.Request, device_id: str) -> web.Response:
        """Serve the cached bytes turned upright; a matching If-None-Match gets a 304.

        The panel's URL carries the object key and the mounting (wire.frame_entry), so the
        browser may keep a reply for an hour: a new picture comes under a new URL.
        """
        rt = _runtime(request)
        frame = _frame(rt, device_id)
        coordinator = rt.coordinators.get(device_id)
        if coordinator is None or not coordinator.cached:
            raise web.HTTPNotFound(text="No picture cached")
        etag = _current_etag(coordinator.cached_key, frame.mounting, coordinator.cached)
        headers = {"Cache-Control": CURRENT_CACHE_CONTROL, "ETag": etag}
        if etag in _etags(request.headers.get("If-None-Match")):
            return web.Response(status=304, headers=headers)
        body = await cached_upright(request.app[KEY_HASS], coordinator, frame.mounting)
        if body is None:
            raise web.HTTPNotFound(text="No picture cached")
        return web.Response(body=body, content_type=sniff_mime(body), headers=headers)


class FrameAlbumThumbView(HomeAssistantView):
    """Proxy for the vendor's thumbnail of an image in a frame's own album."""

    url = f"{BASE}/frame/{{device_id}}/album/{{image_index}}/thumb"
    name = f"api:{DOMAIN}:frame_album_thumb"

    async def get(self, request: web.Request, device_id: str, image_index: str) -> web.Response:
        """Fetch the thumbnail from the vendor and pass it on."""
        hass = request.app[KEY_HASS]
        rt = _runtime(request)
        frame = _frame(rt, device_id)
        try:
            entries = await async_album_entries(hass, rt, device_id)
        except ServiceValidationError as err:
            raise web.HTTPNotFound(text=str(err)) from err
        except ApiError as err:
            raise web.HTTPBadGateway(text="Thumbnail unavailable") from err
        entry = next((e for e in entries if str(e.image_index) == image_index), None)
        if entry is None or not vendor_url(entry.thumb_url):
            raise web.HTTPNotFound(text="Unknown album image")
        try:
            async with async_get_clientsession(hass).get(
                entry.thumb_url, allow_redirects=False, timeout=ClientTimeout(FETCH_TIMEOUT)
            ) as reply:
                # allow_redirects=False hands a 3xx back as the reply, which raise_for_status
                # lets through, so anything but 200 is a failure (D:269, no redirects).
                if reply.status != 200:
                    raise web.HTTPBadGateway(text="Thumbnail unavailable")
                data = bytearray()
                async for chunk in reply.content.iter_chunked(CHUNK):
                    data += chunk
                    if len(data) > MAX_UPLOAD_BYTES:
                        raise web.HTTPBadGateway(text="Thumbnail too large")
        except Exception as err:
            raise web.HTTPBadGateway(text="Thumbnail unavailable") from err
        # The vendor keeps the thumbnail as the frame stores the picture, turned against the
        # mounting; turn it like the current picture so the album reads as it hangs on the wall.
        try:
            body = await hass.async_add_executor_job(upright, bytes(data), frame.mounting)
        except InvalidImageError as err:
            raise web.HTTPBadGateway(text="Thumbnail unavailable") from err
        return _image_response(body)


class BackgroundView(HomeAssistantView):
    """A shipped or custom place background."""

    url = f"{BASE}/background/{{background_id}}"
    name = f"api:{DOMAIN}:background"

    async def get(self, request: web.Request, background_id: str) -> web.StreamResponse:
        """Serve the background file; ``original=1`` serves an own photo before its crop."""
        hass, rt = request.app[KEY_HASS], _runtime(request)
        try:
            if request.query.get("original"):
                path = await hass.async_add_executor_job(rt.places.original_path, background_id)
            else:
                path = rt.places.background_path(background_id)
        except ServiceValidationError as err:
            raise web.HTTPNotFound(text=str(err)) from err
        if not await hass.async_add_executor_job(path.is_file):
            raise web.HTTPNotFound(text="Background file missing")
        return web.FileResponse(path, headers=CACHE_HEADERS)


def _is_own(rt: ArtFrameRuntime, background_id: str) -> bool:
    return any(b["id"] == background_id and not b["shipped"] for b in rt.places.backgrounds())


class BackgroundUploadView(HomeAssistantView):
    """Upload of an own wall photo as a place background (admin only)."""

    url = f"{BASE}/background"
    name = f"api:{DOMAIN}:background_upload"
    max_body_size = MAX_UPLOAD_BYTES + BODY_OVERHEAD

    @require_admin
    async def post(self, request: web.Request) -> web.Response:
        """Store the ``file`` part; a ``name`` field before it names the background.

        A ``background_id`` field before it puts the photo under that own background instead.
        Answers ``{"background": entry}``; errors: ``too_large``, ``too_many_pixels``,
        ``unreadable``, ``no_file``, ``not_found``.
        """
        hass = request.app[KEY_HASS]
        rt = _runtime(request)
        if not request.content_type.startswith("multipart/"):
            return _error("no_file", 400)
        name = ""
        replace_id = ""
        reader = await request.multipart()
        while part := await reader.next():
            if not isinstance(part, BodyPartReader):
                continue
            if part.name == "name" and not part.filename:
                name = (await part.text()).strip()
                if len(name) > BACKGROUND_NAME_MAX:
                    return _error("too_long", 400, limit=BACKGROUND_NAME_MAX)
                continue
            if part.name == "background_id" and not part.filename:
                replace_id = (await part.text()).strip()
                if not _is_own(rt, replace_id):
                    return _error("not_found", 404)
                continue
            if part.name != "file" or not part.filename:
                continue
            data = await _read_file(part)
            if data is None:
                return _error("too_large", 413, limit_mb=LIMIT_MB)
            payload = bytes(data)
            del data
            title = name or unquote(part.filename).rsplit(".", 1)[0] or part.filename
            background_id = await _store_background(rt, payload, title, replace_id)
            if isinstance(background_id, web.Response):
                return background_id
            # the other open panels list the photo before a wall on it reaches them
            async_notify_changed(hass, "backgrounds")
            if replace_id:
                # the places on it start over on the new photo
                await rt.places.refit(rt.frames.values())
                async_notify_changed(hass, "places")
            sign = signer(hass, request.get(KEY_HASS_REFRESH_TOKEN_ID))
            entry = next(b for b in background_entries(rt, sign) if b["id"] == background_id)
            return self.json({"background": entry})
        return _error("no_file", 400)


def async_register_views(hass: HomeAssistant) -> None:
    """Register the views once per Home Assistant run."""
    if hass.data.get(DATA_VIEWS):
        return
    hass.data[DATA_VIEWS] = True
    for view in (
        UploadView,
        ImageView,
        FrameCurrentView,
        FrameAlbumThumbView,
        AlbumZipView,
        BackgroundView,
        BackgroundUploadView,
    ):
        hass.http.register_view(view())
