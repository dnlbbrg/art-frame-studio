"""Media source: browse library albums and images, import from other sources."""

from __future__ import annotations

from datetime import timedelta
import sys
from typing import TYPE_CHECKING

from aiohttp import ClientError, ClientTimeout
from homeassistant.components.http.auth import async_sign_path
from homeassistant.components.media_player import (
    BrowseError,
    MediaClass,
    async_process_play_media_url,
)
from homeassistant.components.media_source import (
    BrowseMediaSource,
    MediaSource,
    MediaSourceItem,
    PlayMedia,
    Unresolvable,
)
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.util import dt as dt_util

from .const import DOMAIN, MAX_UPLOAD_BYTES, NAME
from .imaging import InvalidImageError
from .importing import (
    async_media_still,
    async_read_local_file,
    async_resolve_image,
    intake_error,
    too_large_error,
)
from .library import Library
from .library_errors import AlbumNotFoundError, LibraryError
from .library_upload import UploadResult
from .runtime import async_get_runtime
from .texts import async_load_texts, server_text
from .wire import current_image

if TYPE_CHECKING:
    from .models import Album, FrameInfo, LibraryImage
    from .runtime import ArtFrameRuntime

SIGN_FOR = timedelta(hours=1)
FETCH_TIMEOUT = 30
CHUNK = 64 * 1024
# shortcut: Home Assistant's media browser has no paging, so a folder lists the newest
# BROWSE_LIMIT images and ends with a note on how many more the panel shows; upgrade when
# Home Assistant gains paging for media sources.
BROWSE_LIMIT = 500
# Sources of the "Quellen" rows in the panel's library rail (lib-rail.ts).
SOURCES = ("upload", "media_source")
# Last segment of the note that closes a folder cut at BROWSE_LIMIT.
MORE = "more"
# Folder titles mirror the panel's library rail; the words are in the translation files
# (exceptions.media_<key>), see texts.py.


async def async_get_media_source(hass: HomeAssistant) -> MediaSource:
    """Return the media source of this integration."""
    return ArtFrameSource(hass)


class _Snapshot:
    """The live library as one browse request sees it, sorted the way the tree shows it."""

    def __init__(self, rt: ArtFrameRuntime, every: list[LibraryImage], albums: list[Album]):
        self.rt = rt
        # Newest first with the trash left out (Library.list), local state only.
        self.every = every
        self.albums = sorted(albums, key=lambda a: (a.name.casefold(), a.id))
        self.frames = sorted(rt.frames.values(), key=lambda f: (f.name.casefold(), f.device_id))

    def by_source(self, source: str) -> list[LibraryImage]:
        return [i for i in self.every if i.source == source]

    async def by_album(self, album: Album) -> list[LibraryImage]:
        return (await self.rt.library.list(None, sys.maxsize, album=album.id))[0]

    async def by_frame(self, device_id: str) -> list[LibraryImage]:
        """Return the images found on this frame, the panel's "Von Rahmen" row of that frame."""
        return (await self.rt.library.list(None, sys.maxsize, view="imports", frame=device_id))[0]

    @staticmethod
    def cover(album: Album, images: list[LibraryImage]) -> LibraryImage | None:
        """Return the album's cover while it is live, else its newest image."""
        chosen = next((i for i in images if i.id == album.cover_image_id), None)
        return chosen or (images[0] if images else None)

    async def albums_cover(self) -> LibraryImage | None:
        """Return the cover of the first album (by name) that has one."""
        for album in self.albums:
            if cover := self.cover(album, await self.by_album(album)):
                return cover
        return None

    def showing(self) -> list[tuple[FrameInfo, LibraryImage]]:
        """Return what each frame shows now, when that is a live library image."""
        pairs = ((f, current_image(self.rt, f.device_id)) for f in self.frames)
        return [(f, i) for f, i in pairs if i is not None and i.trashed_at is None]


class ArtFrameSource(MediaSource):
    """The library as a media source, organised like the panel's library rail.

    Identifiers: ``""`` (root), ``all``, ``albums``, ``album/<id>``, ``source/<source>``,
    ``frames``, ``frame/<device_id>``, ``now`` and ``image/<id>[/<device_id>]``;
    ``image/<id>/preview`` resolves to the local thumbnail for AI Task attachments.
    """

    name = NAME

    def __init__(self, hass: HomeAssistant) -> None:
        """Remember hass."""
        super().__init__(DOMAIN)
        self.hass = hass

    @property
    def _german(self) -> bool:
        return (self.hass.config.language or "").startswith("de")

    def _text(self, key: str, **values: object) -> str:
        return server_text(self.hass, f"media_{key}", **values)

    def _thumb(self, image: LibraryImage | None) -> str | None:
        if image is None:
            return None
        return async_sign_path(
            self.hass, f"/api/{DOMAIN}/image/{image.id}/thumb", SIGN_FOR, use_content_user=True
        )

    def _folder(
        self,
        identifier: str | None,
        title: str,
        cover: LibraryImage | None,
        children_class: MediaClass = MediaClass.IMAGE,
    ) -> BrowseMediaSource:
        return BrowseMediaSource(
            domain=DOMAIN,
            identifier=identifier,
            title=title,
            media_class=MediaClass.DIRECTORY,
            media_content_type="",
            can_play=False,
            can_expand=True,
            thumbnail=self._thumb(cover),
            children_media_class=children_class,
        )

    def _title(self, image: LibraryImage) -> str:
        if image.title and image.title.strip():
            return image.title.strip()
        day = dt_util.as_local(image.created_at).date()
        date = f"{day.day}.{day.month}.{day.year}" if self._german else day.isoformat()
        return self._text("untitled", date=date)

    def _image_node(
        self, image: LibraryImage, *, frame: str | None = None, title: str | None = None
    ) -> BrowseMediaSource:
        return BrowseMediaSource(
            domain=DOMAIN,
            identifier=f"image/{image.id}/{frame}" if frame else f"image/{image.id}",
            title=title or self._title(image),
            media_class=MediaClass.IMAGE,
            media_content_type="image/jpeg",
            can_play=True,
            can_expand=False,
            thumbnail=self._thumb(image),
        )

    def _image_folder(
        self,
        identifier: str,
        title: str,
        images: list[LibraryImage],
        cover: LibraryImage | None = None,
    ) -> BrowseMediaSource:
        """Return a folder of images, newest first, honest about what it leaves out."""
        node = self._folder(identifier, title, cover or (images[0] if images else None))
        node.children = [self._image_node(i) for i in images[:BROWSE_LIMIT]]
        if (rest := len(images) - BROWSE_LIMIT) > 0:
            count = f"{rest:,}".replace(",", "." if self._german else ",")
            node.children.append(
                BrowseMediaSource(
                    domain=DOMAIN,
                    identifier=f"{identifier}/{MORE}",
                    title=self._text("more", count=count),
                    media_class=MediaClass.DIRECTORY,
                    media_content_type="",
                    can_play=False,
                    can_expand=False,
                )
            )
        return node

    async def async_browse_media(self, item: MediaSourceItem) -> BrowseMediaSource:
        """Browse the root or one folder; trashed images never show."""
        await async_load_texts(self.hass)
        try:
            rt = async_get_runtime(self.hass)
        except ServiceValidationError as err:
            raise BrowseError(str(err)) from err
        every, _ = await rt.library.list(None, sys.maxsize)
        snap = _Snapshot(rt, every, await rt.library.albums())
        # the source root arrives with identifier None, not ""
        identifier = item.identifier or ""
        kind, _, rest = identifier.partition("/")
        if not identifier:
            return await self._root(snap)
        if identifier in ("all", "album/all"):
            # album/all is the id of this folder before the tree mirrored the panel
            return self._image_folder("all", self._text("all"), snap.every)
        if identifier == "albums":
            node = self._folder("albums", self._text("albums"), None, MediaClass.DIRECTORY)
            node.children = [
                self._folder(f"album/{a.id}", a.name, snap.cover(a, await snap.by_album(a)))
                for a in snap.albums
            ]
            node.thumbnail = next((c.thumbnail for c in node.children if c.thumbnail), None)
            return node
        if kind == "album" and rest and not rest.endswith(f"/{MORE}"):
            album = next((a for a in snap.albums if a.id == rest), None)
            if album is None:
                raise BrowseError(f"Album {rest} no longer exists")
            images = await snap.by_album(album)
            return self._image_folder(identifier, album.name, images, snap.cover(album, images))
        if kind == "source" and rest in SOURCES:
            return self._image_folder(identifier, self._text(rest), snap.by_source(rest))
        if identifier == "frames":
            node = self._folder("frames", self._text("frames"), None, MediaClass.DIRECTORY)
            node.children = [
                self._folder(f"frame/{f.device_id}", f.name, found[0])
                for f in snap.frames
                if (found := await snap.by_frame(f.device_id))
            ]
            node.thumbnail = next((c.thumbnail for c in node.children if c.thumbnail), None)
            return node
        if kind == "frame" and rest and not rest.endswith(f"/{MORE}"):
            if (frame := rt.frames.get(rest)) is None:
                raise BrowseError(f"Frame {rest} is no longer set up")
            return self._image_folder(identifier, frame.name, await snap.by_frame(rest))
        if identifier == "now":
            return self._now(snap)
        if identifier.endswith(f"/{MORE}"):
            raise BrowseError("The Art Frame Studio panel shows every image")
        raise BrowseError(f"Unknown folder {identifier}")

    async def _root(self, snap: _Snapshot) -> BrowseMediaSource:
        """Return the root: "Alle Bilder" always, every other folder only when it holds images.

        "Alle Bilder" always shows so an empty library still opens somewhere; the others are
        filters of it, and an empty filter is noise in Home Assistant's browser.
        """
        every = snap.every
        children = [self._folder("all", self._text("all"), every[0] if every else None)]
        if snap.albums:
            cover = await snap.albums_cover()
            children.append(
                self._folder("albums", self._text("albums"), cover, MediaClass.DIRECTORY)
            )
        for source in SOURCES:
            if found := snap.by_source(source):
                children.append(self._folder(f"source/{source}", self._text(source), found[0]))
        newest = [found[0] for f in snap.frames if (found := await snap.by_frame(f.device_id))]
        if newest:
            newest.sort(key=lambda i: (i.created_at, i.id), reverse=True)
            children.append(
                self._folder("frames", self._text("frames"), newest[0], MediaClass.DIRECTORY)
            )
        if now := snap.showing():
            children.append(self._folder("now", self._text("now"), now[0][1]))
        root = self._folder(None, NAME, None, MediaClass.DIRECTORY)
        root.children = children
        return root

    def _now(self, snap: _Snapshot) -> BrowseMediaSource:
        """Return what each frame shows, as the frame's own variant (cut to its panel)."""
        now = snap.showing()
        node = self._folder("now", self._text("now"), now[0][1] if now else None)
        node.children = [
            self._image_node(i, frame=f.device_id, title=f"{f.name}: {self._title(i)}")
            for f, i in now
        ]
        return node

    async def async_resolve_media(self, item: MediaSourceItem) -> PlayMedia:
        """Resolve ``image/<id>[/<device_id>]`` to a signed variant URL."""
        kind, _, rest = (item.identifier or "").partition("/")
        if kind != "image" or not rest:
            raise Unresolvable(f"Cannot play {item.identifier}")
        image_id, _, device_id = rest.partition("/")
        try:
            rt = async_get_runtime(self.hass)
            await rt.library.get(image_id)
        except (ServiceValidationError, LibraryError) as err:
            raise Unresolvable(str(err)) from err
        if device_id == "preview":
            # AI Task reads the path. The URL is the thumbnail that browsing already shows.
            path = await rt.library.thumb_path(image_id)
            return PlayMedia(f"/api/{DOMAIN}/image/{image_id}/thumb", "image/webp", path=path)
        if device_id and device_id not in rt.frames:
            raise Unresolvable(f"Unknown frame {device_id}")
        if not rt.frames:
            raise Unresolvable("No frames to prepare the image for")
        query = f"?frame={device_id}" if device_id else ""
        url = async_sign_path(
            self.hass,
            f"/api/{DOMAIN}/image/{image_id}/variant{query}",
            SIGN_FOR,
            use_content_user=True,
        )
        return PlayMedia(url, "image/jpeg")


async def _fetch(hass: HomeAssistant, play: PlayMedia) -> bytes:
    """Read the bytes of a resolved media item, capped at the upload limit."""
    if play.path is not None:
        return await async_read_local_file(hass, play.path)
    url = async_process_play_media_url(hass, play.url)
    if not url.startswith(("http://", "https://")):
        raise ServiceValidationError(translation_domain=DOMAIN, translation_key="invalid_url")
    data = bytearray()
    try:
        # Redirects are refused so a source cannot bounce us into a private network.
        async with async_get_clientsession(hass).get(
            url, allow_redirects=False, timeout=ClientTimeout(total=FETCH_TIMEOUT)
        ) as reply:
            if reply.status != 200:
                # A redirect is refused above, so its empty body must not read as a picture.
                raise ServiceValidationError(
                    translation_domain=DOMAIN, translation_key="download_failed"
                )
            async for chunk in reply.content.iter_chunked(CHUNK):
                data += chunk
                if len(data) > MAX_UPLOAD_BYTES:
                    raise too_large_error(None)
    except (ClientError, TimeoutError) as err:
        raise ServiceValidationError(
            translation_domain=DOMAIN, translation_key="download_failed"
        ) from err
    return bytes(data)


async def async_import_media(
    hass: HomeAssistant,
    library: Library,
    media_content_id: str,
    *,
    title: str | None = None,
    albums: list[str] | None = None,
) -> UploadResult:
    """Copy an image from any media source into the library after the intake check.

    Returns the upload result: the stored image and what the answer says about it.
    """
    unknown_album = ServiceValidationError(
        translation_domain=DOMAIN, translation_key="unknown_album"
    )
    if albums and not set(albums) <= {a.id for a in await library.albums()}:
        raise unknown_album
    if (data := await async_media_still(hass, media_content_id)) is None:
        data = await _fetch(hass, await async_resolve_image(hass, media_content_id))
    try:
        return await library.add_upload(
            data,
            title=title,
            source="media_source",
            albums=albums,
            # "media-source://media_source/local/Urlaub/a.jpg" is kept as "local/Urlaub/a.jpg"
            original_name=media_content_id.removeprefix("media-source://").partition("/")[2],
        )
    except AlbumNotFoundError as err:
        # The album was deleted while the picture was loading.
        raise unknown_album from err
    except (InvalidImageError, LibraryError) as err:
        raise intake_error(err) or ServiceValidationError(
            translation_domain=DOMAIN, translation_key="invalid_image"
        ) from err
