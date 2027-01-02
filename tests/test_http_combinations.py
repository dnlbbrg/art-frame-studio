"""Combination matrix for the panel HTTP views, diagnostics and translations.

Every table loops inside one Home Assistant setup, collects (case, expected, actual) mismatches
and ends with ``assert mismatches == []`` so one run shows every broken row. Expected values
come from the small oracle functions below, never from the code under test. No request leaves
the process: vendor thumbnails go through ``aioclient_mock``, frames and workers are the fakes
of ``tests/panel_support.py``.
"""

from __future__ import annotations

import ast
from dataclasses import replace
from datetime import timedelta
import io
import json
from pathlib import Path
import re
from typing import Any
from urllib.parse import unquote
import zipfile

from aiohttp import MultipartWriter, hdrs
from freezegun.api import FrozenDateTimeFactory
from homeassistant.auth.models import User
from homeassistant.components.http.auth import async_sign_path
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from PIL import Image
import pytest
from pytest_homeassistant.test_util.aiohttp import AiohttpClientMocker
from pytest_homeassistant.typing import ClientSessionGenerator

from custom_components.artframe_studio.api.errors import (
    ApiAuthError,
    ApiBudgetError,
    ApiClockSkewError,
    ApiError,
    ApiTwoFactorError,
    ApiUnavailableError,
)
from custom_components.artframe_studio.config_flow import (
    REAUTH_APP_ERRORS,
    app_error_key,
    openapi_error_key,
)
from custom_components.artframe_studio.const import DOMAIN, MAX_UPLOAD_BYTES
from custom_components.artframe_studio.http_album import DATA_ALBUM_CACHE
from custom_components.artframe_studio.imaging import upright
from custom_components.artframe_studio.imaging_variant import variant_geometry
from custom_components.artframe_studio.models import MOUNTINGS, AlbumEntry
from custom_components.artframe_studio.wire import SIGN_FOR
from tests.allpairs import covering, missing
from tests.panel_support import FakeApp, FakeRuntime, png, setup_panel

BASE = "/api/artframe_studio"
ROOT = Path(__file__).parent.parent
PKG = ROOT / "custom_components" / DOMAIN
HOUR = 3600


@pytest.fixture
async def rt(hass: HomeAssistant, tmp_path: Path) -> FakeRuntime:
    """Return the real runtime with fake workers, http and views registered."""
    return await setup_panel(hass, tmp_path)


def _decode(data: bytes) -> Image.Image:
    return Image.open(io.BytesIO(data))


def _entry(rt: FakeRuntime, hass: HomeAssistant) -> Any:
    return next(e for e in hass.config_entries.async_entries(DOMAIN) if e.runtime_data is rt)


# --------------------------------------------------------------------------------------------
# Matrix A: ImageView kind x fit x frame, full cartesian (120 GETs)
# --------------------------------------------------------------------------------------------

KINDS = ["original", "thumb", "display", "variant", "proof", "raw"]
FITS: list[str | None] = [None, "cover", "contain", "fill"]
FRAME_CASES = ["absent", "gen1_at_90", "gen2_at_270", "unknown", "no_frames"]


def image_oracle(kind: str, fit: str | None, frame: str) -> tuple[int, str | None]:
    """Status and content type for Matrix A."""
    if kind not in ("original", "thumb", "display", "variant", "proof"):
        return 404, None
    if kind == "original":
        return 200, "image/png"  # the uploaded original is a PNG, served as it was stored
    if kind in ("thumb", "display"):
        return 200, "image/webp"  # fit and frame only matter for variant and proof (record)
    if fit not in (None, "cover", "contain"):
        return 400, None
    if frame in ("unknown", "no_frames"):
        return 404, None
    return 200, "image/jpeg" if kind == "variant" else "image/png"


async def test_matrix_a_image_kind_fit_frame(
    hass: HomeAssistant, rt: FakeRuntime, hass_client: ClientSessionGenerator
) -> None:
    gradient = Image.linear_gradient("L").resize((400, 300)).convert("RGB")
    raw = io.BytesIO()
    gradient.save(raw, "PNG")
    image = await rt.library.add(raw.getvalue(), title="gradient", source="test")
    base = rt.frames["F1"]
    gen1 = replace(base, device_id="G1", model="AI Art Frame", generation=1, mounting=90)
    gen2 = replace(base, device_id="G2", generation=2, mounting=270)
    frame_sets: dict[str, dict[str, Any]] = {"no_frames": {}}
    query_frame = {"absent": None, "gen1_at_90": "G1", "gen2_at_270": "G2", "unknown": "ghost"}
    used_frame = {"absent": gen1, "gen1_at_90": gen1, "gen2_at_270": gen2}
    cases = [(k, f, fr) for k in KINDS for f in FITS for fr in FRAME_CASES]
    assert len(cases) == 120
    client = await hass_client()
    mismatches: list[tuple[Any, ...]] = []
    variants: dict[tuple[str | None, str], bytes] = {}
    for kind, fit, frame in cases:
        rt.frames = frame_sets.get(frame, {"G1": gen1, "G2": gen2})
        params: dict[str, str] = {}
        if fit is not None:
            params["fit"] = fit
        if (device := query_frame.get(frame)) is not None:
            params["frame"] = device
        reply = await client.get(f"{BASE}/image/{image.id}/{kind}", params=params)
        body = await reply.read()
        status, ctype = image_oracle(kind, fit, frame)
        case = (kind, fit, frame)
        if reply.status != status:
            mismatches.append((case, status, reply.status))
            continue
        if status != 200:
            continue
        if reply.content_type != ctype:
            mismatches.append((case, ctype, reply.content_type))
        if "private" not in reply.headers.get(hdrs.CACHE_CONTROL, ""):
            mismatches.append(
                (case, "Cache-Control private", reply.headers.get(hdrs.CACHE_CONTROL))
            )
        if kind == "original" and body != raw.getvalue():
            mismatches.append((case, "original bytes", len(body)))
        if kind in ("variant", "proof"):
            mounting = used_frame[frame].mounting
            # Landscape mountings get 1600x1200 (variant_geometry(mounting)).
            want = variant_geometry(mounting)[0]
            got = _decode(body).size
            if got != want or want != (1600, 1200):
                mismatches.append((case, want, got))
            if kind == "variant":
                variants[(fit, frame)] = body
    # Without ?frame= the first frame is used: the same bytes as asking for G1.
    for fit in (None, "cover", "contain"):
        if variants.get((fit, "absent")) != variants.get((fit, "gen1_at_90")):
            mismatches.append((("variant", fit, "absent"), "same as G1", "differs"))
    # Gen 1 at 90 and Gen 2 at 270 hang the other way round, yet both get the upright picture:
    # the cloud turns it by the mounting (a half turn at 90 stood it on its head, 2026-12-12).
    if variants.get(("cover", "gen1_at_90")) != variants.get(("cover", "gen2_at_270")):
        mismatches.append((("variant", "cover", "90 vs 270"), "equal", "differ"))
    assert mismatches == []


# --------------------------------------------------------------------------------------------
# Matrix B: view x credential (pairwise over two factors is the full product) plus 503
# --------------------------------------------------------------------------------------------

VIEWS = ["image", "frame_current", "album_thumb", "zip", "background", "upload"]
CREDENTIALS = [
    "admin_bearer",
    "user_bearer",
    "signed_valid",
    "signed_other_path",
    "signed_expired",
    "signed_revoked_login",
    "none",
]


def auth_oracle(view: str, credential: str) -> set[int]:
    """Allowed statuses."""
    if credential in ("none", "signed_other_path", "signed_expired", "signed_revoked_login"):
        return {401}
    if credential == "signed_valid" and view == "upload":
        # Signed paths are for <img> sources and downloads; an upload needs a login.
        return {401}
    if credential == "user_bearer" and view in ("zip", "upload"):
        return {401, 403}  # zip links and uploads are admin only
    return {200}


async def _auth_fixture(
    hass: HomeAssistant, rt: FakeRuntime, aioclient_mock: AiohttpClientMocker
) -> dict[str, str]:
    image = await rt.library.add(png((1, 2, 3)), title="a", source="test")
    album = await rt.library.create_album("Trip")
    await rt.library.set_album_images(album.id, [image.id])
    rt.coordinators["F1"].cached = png((9, 9, 9))
    thumb = "https://frames.s3.amazonaws.com/auth.png?X-Amz-Signature=sig-auth"
    rt.app = FakeApp([AlbumEntry(1, 7, 0, True, thumb, "https://m", None, None, True)])  # type: ignore[assignment]
    aioclient_mock.get(thumb, content=png((4, 4, 4)))
    return {
        "image": f"{BASE}/image/{image.id}/thumb",
        "frame_current": f"{BASE}/frame/F1/current",
        "album_thumb": f"{BASE}/frame/F1/album/7/thumb",
        "zip": f"{BASE}/album/{album.id}.zip",
        "background": f"{BASE}/background/wand-akustik",
        "upload": f"{BASE}/upload",
    }


def _upload_body(seed: int) -> MultipartWriter:
    writer = MultipartWriter("form-data")
    part = writer.append(png((seed % 256, seed // 256, 200)), {hdrs.CONTENT_TYPE: "image/png"})
    part.set_content_disposition("form-data", name="file", filename=f"auth {seed}.png")
    return writer


async def test_matrix_b_view_by_credential(
    hass: HomeAssistant,
    rt: FakeRuntime,
    hass_client: ClientSessionGenerator,
    hass_client_no_auth: ClientSessionGenerator,
    hass_access_token: str,
    hass_read_only_access_token: str,
    hass_admin_user: User,
    aioclient_mock: AiohttpClientMocker,
    freezer: FrozenDateTimeFactory,
) -> None:
    paths = await _auth_fixture(hass, rt, aioclient_mock)
    factors = {"view": VIEWS, "credential": CREDENTIALS}
    rows = covering(factors, 2)
    assert missing(factors, rows, 2) == []
    assert len(rows) == 42
    admin_refresh = hass.auth.async_validate_access_token(hass_access_token)
    assert admin_refresh is not None
    revoked = await hass.auth.async_create_refresh_token(hass_admin_user, "https://client.example/")
    admin = await hass_client()
    user = await hass_client(hass_read_only_access_token)
    anonymous = await hass_client_no_auth()

    def sign(path: str, refresh_id: str) -> str:
        return async_sign_path(hass, path, SIGN_FOR, refresh_token_id=refresh_id)

    # Signed for the other image path, then sent to this path.
    other = sign(f"{BASE}/image/someone-else/thumb", admin_refresh.id).split("?", 1)[1]
    revoked_paths = {view: sign(path, revoked.id) for view, path in paths.items()}
    hass.auth.async_remove_refresh_token(revoked)
    expired_paths = {view: sign(path, admin_refresh.id) for view, path in paths.items()}

    seed = 0

    async def request(view: str, credential: str) -> int:
        nonlocal seed
        path = paths[view]
        client = anonymous
        if credential == "admin_bearer":
            client = admin
        elif credential == "user_bearer":
            client = user
        elif credential == "signed_valid":
            path = sign(path, admin_refresh.id)
        elif credential == "signed_other_path":
            path = f"{path}?{other}"
        elif credential == "signed_expired":
            path = expired_paths[view]
        elif credential == "signed_revoked_login":
            path = revoked_paths[view]
        if view == "upload":
            seed += 1
            reply = await client.post(path, data=_upload_body(seed))
        else:
            reply = await client.get(path)
        await reply.read()
        status: int = reply.status
        return status

    mismatches: list[tuple[Any, ...]] = []
    # Expired rows run last: the clock jumps past the 1 h lifetime and bearer tokens
    # of the fixtures would expire with it.
    ordered = sorted(rows, key=lambda r: r["credential"] == "signed_expired")
    jumped = False
    for row in ordered:
        if row["credential"] == "signed_expired" and not jumped:
            freezer.tick(timedelta(seconds=HOUR + 1))
            jumped = True
        status = await request(row["view"], row["credential"])
        if status not in auth_oracle(row["view"], row["credential"]):
            mismatches.append((row, auth_oracle(row["view"], row["credential"]), status))
    assert mismatches == []


async def test_signed_link_lives_one_hour(
    hass: HomeAssistant,
    rt: FakeRuntime,
    hass_client_no_auth: ClientSessionGenerator,
    hass_access_token: str,
    aioclient_mock: AiohttpClientMocker,
    freezer: FrozenDateTimeFactory,
) -> None:
    """Links are signed for 1 h; just before the hour they still work."""
    paths = await _auth_fixture(hass, rt, aioclient_mock)
    refresh = hass.auth.async_validate_access_token(hass_access_token)
    assert refresh is not None
    signed = {
        v: async_sign_path(hass, p, SIGN_FOR, refresh_token_id=refresh.id)
        for v, p in paths.items()
        if v != "upload"
    }
    anonymous = await hass_client_no_auth()
    freezer.tick(timedelta(seconds=HOUR - 30))
    before = {v: (await anonymous.get(p)).status for v, p in signed.items()}
    freezer.tick(timedelta(seconds=60))
    after = {v: (await anonymous.get(p)).status for v, p in signed.items()}
    assert before == dict.fromkeys(signed, 200)
    assert after == dict.fromkeys(signed, 401)


async def test_every_view_answers_503_when_not_set_up(
    hass: HomeAssistant,
    rt: FakeRuntime,
    hass_client: ClientSessionGenerator,
    aioclient_mock: AiohttpClientMocker,
) -> None:
    paths = await _auth_fixture(hass, rt, aioclient_mock)
    _entry(rt, hass).mock_state(hass, ConfigEntryState.NOT_LOADED)
    client = await hass_client()
    statuses = {}
    for view, path in paths.items():
        if view == "upload":
            reply = await client.post(path, data=_upload_body(1))
        else:
            reply = await client.get(path)
        statuses[view] = reply.status
    assert statuses == dict.fromkeys(VIEWS, 503)


# --------------------------------------------------------------------------------------------
# Matrix C: upload content type x album x files
# --------------------------------------------------------------------------------------------

CONTENT_TYPES = ["multipart", "json", "none"]
ALBUM_CASES = ["none", "query_known", "query_unknown", "field_before", "field_after", "field_empty"]
FILE_CASES = ["none", "valid", "invalid", "valid_invalid", "over_40mb", "field_only", "identical3"]


def upload_oracle(ctype: str, album: str, files: str) -> dict[str, Any]:
    """Expected upload result for Matrix C."""
    if ctype != "multipart":
        return {"status": 400, "code": "no_file", "added": 0}
    if album == "query_unknown":
        return {"status": 404, "code": "unknown_album", "added": 0}
    if files in ("none", "field_only"):
        return {"status": 400, "code": "no_file", "added": 0}
    if files == "over_40mb":
        return {"status": 413, "code": "too_large", "added": 0}
    if files == "invalid":
        return {"status": 415, "code": None, "added": 0, "errors": 1}
    # The album field applies to the files after it; a field after the files files
    # nothing, an empty field means no album.
    return {
        "status": 200,
        "code": None,
        "added": 1,
        "errors": 1 if files == "valid_invalid" else 0,
        "in_album": album in ("query_known", "field_before"),
    }


def _upload_parts(album: str, files: str, n: int, album_id: str) -> list[tuple[str, str, Any]]:
    data = png((n % 256, n // 256, 77))
    tables: dict[str, list[tuple[str, str, Any]]] = {
        "none": [],
        "valid": [("file", f"Row {n} valid.png", data)],
        "invalid": [("file", f"bad {n}.png", f"not an image {n}".encode())],
        "valid_invalid": [
            ("file", f"Row {n} valid.png", data),
            ("file", f"bad {n}.png", f"not an image {n}".encode()),
        ],
        "over_40mb": [("file", f"big {n}.png", b"\0" * (MAX_UPLOAD_BYTES + 1))],
        "field_only": [("note", "", "hello")],
        "identical3": [
            ("file", f"Row {n} valid.png", data),
            ("file", f"copy b {n}.png", data),
            ("file", f"copy c {n}.png", data),
        ],
    }
    file_parts = tables[files]
    field = ("album_id", "", album_id if album != "field_empty" else "")
    if album in ("field_before", "field_empty"):
        return [field, *file_parts]
    if album == "field_after":
        return [*file_parts, field]
    return file_parts


def _multipart(parts: list[tuple[str, str, Any]]) -> MultipartWriter:
    writer = MultipartWriter("form-data")
    for name, filename, value in parts:
        if filename:
            part = writer.append(value, {hdrs.CONTENT_TYPE: "image/png"})
            part.set_content_disposition("form-data", name=name, filename=filename)
        else:
            part = writer.append(value)
            part.set_content_disposition("form-data", name=name)
    return writer


def upload_rows() -> list[dict[str, str]]:
    """Pairwise over all three factors plus album x files in full for multipart."""
    factors = {"ctype": CONTENT_TYPES, "album": ALBUM_CASES, "files": FILE_CASES}
    pairwise = covering(factors, 2)
    assert missing(factors, pairwise, 2) == []
    full = [{"ctype": "multipart", "album": a, "files": f} for a in ALBUM_CASES for f in FILE_CASES]
    rows = list(full)
    rows += [r for r in pairwise if r not in full]
    return rows


async def test_matrix_c_upload(
    hass: HomeAssistant, rt: FakeRuntime, hass_client: ClientSessionGenerator
) -> None:
    album = await rt.library.create_album("Trip")
    rows = upload_rows()
    assert sum(r["ctype"] == "multipart" for r in rows) == 42
    assert len(rows) == len({tuple(r.values()) for r in rows})
    client = await hass_client()
    mismatches: list[tuple[Any, ...]] = []
    for n, row in enumerate(rows, 1):
        ctype, album_case, files = row["ctype"], row["album"], row["files"]
        want = upload_oracle(ctype, album_case, files)
        query = {"query_known": album.id, "query_unknown": "nope"}.get(album_case)
        url = f"{BASE}/upload" + (f"?album={query}" if query else "")
        parts = _upload_parts(album_case, files, n, album.id)
        before = {i.id for i in (await rt.library.list(None, limit=10_000))[0]}
        if ctype == "multipart":
            reply = await client.post(url, data=_multipart(parts))
        elif ctype == "json":
            reply = await client.post(url, json={"files": [p[1] for p in parts]})
        else:
            reply = await client.post(url)
        body = await reply.json()
        after = {i.id for i in (await rt.library.list(None, limit=10_000))[0]}
        added = after - before
        got = {"status": reply.status, "code": body.get("code"), "added": len(added)}
        if got != {k: want[k] for k in got}:
            mismatches.append((row, want, got))
            continue
        if want["status"] not in (200, 415):
            continue
        errors = body.get("errors", [])
        if len(errors) != want["errors"] or any(e.get("error") != "invalid_image" for e in errors):
            mismatches.append((row, "errors", errors))
        if want["status"] == 415:
            if body.get("images") != []:
                mismatches.append((row, "no images", body.get("images")))
            continue
        ids = {i["id"] for i in body["images"]}
        if ids != added:
            mismatches.append((row, "returned ids == added ids", (ids, added)))
            continue
        (image_id,) = ids
        title = rt.library.image(image_id).title
        if title != f"Row {n} valid":
            mismatches.append((row, "title is the filename without extension", title))
        members = next(a for a in await rt.library.albums() if a.id == album.id).image_ids
        if (image_id in members) != want["in_album"]:
            mismatches.append((row, f"in album {want['in_album']}", members))
    assert mismatches == []


async def test_upload_title_is_unquoted_and_keeps_inner_dots(
    hass: HomeAssistant, rt: FakeRuntime, hass_client: ClientSessionGenerator
) -> None:
    client = await hass_client()
    reply = await client.post(
        f"{BASE}/upload", data=_multipart([("file", "Café.v2.final.png", png((3, 3, 3)))])
    )
    assert reply.status == 200
    assert (await reply.json())["images"][0]["title"] == "Café.v2.final"


# --------------------------------------------------------------------------------------------
# Matrix D: frame current mounting x cache (12)
# --------------------------------------------------------------------------------------------


def _portrait_jpeg() -> bytes:
    image = Image.new("RGB", (30, 40), (255, 255, 255))
    image.paste((255, 0, 0), (0, 0, 30, 5))
    out = io.BytesIO()
    image.save(out, "JPEG", quality=95)
    return out.getvalue()


async def test_matrix_d_frame_current(
    hass: HomeAssistant, rt: FakeRuntime, hass_client: ClientSessionGenerator
) -> None:
    caches: dict[str, bytes | None] = {
        "none": None,
        "jpeg_portrait": _portrait_jpeg(),
        "png": png((10, 200, 10), (30, 40)),
    }
    cases = [(m, c) for m in (0, 90, 180, 270) for c in caches]
    assert len(cases) == 12
    client = await hass_client()
    mismatches: list[tuple[Any, ...]] = []
    for mounting, cache in cases:
        rt.frames["F1"] = replace(rt.frames["F1"], mounting=mounting)
        buffer = caches[cache]
        rt.coordinators["F1"].cached = buffer
        reply = await client.get(f"{BASE}/frame/F1/current")
        body = await reply.read()
        case = (mounting, cache)
        if buffer is None:
            if reply.status != 404:
                mismatches.append((case, 404, reply.status))
            continue
        if reply.status != 200:
            mismatches.append((case, 200, reply.status))
            continue
        if mounting == 0 and body != buffer:
            mismatches.append((case, "unchanged bytes", len(body)))
        if body != upright(buffer, mounting):
            mismatches.append((case, "upright(buffer, mounting)", len(body)))
        size = _decode(body).size
        want = (30, 40) if mounting in (0, 180) else (40, 30)
        if size != want:
            mismatches.append((case, want, size))
        if reply.headers.get(hdrs.CACHE_CONTROL) != "private, max-age=3600":
            mismatches.append(
                (case, "private, max-age=3600", reply.headers.get(hdrs.CACHE_CONTROL))
            )
    assert mismatches == []


def test_g_http_1_upright_accepts_any_int() -> None:
    """Documentation only: upright takes 45, the WS schema never lets 45 through."""
    assert 45 not in MOUNTINGS
    turned = _decode(upright(_portrait_jpeg(), 45))
    assert turned.size not in ((30, 40), (40, 30))


# --------------------------------------------------------------------------------------------
# Matrix E: album zip name x members (16)
# --------------------------------------------------------------------------------------------

ZIP_NAMES = ["Urlaub", "a/b\\c", "", "Ä ö"]
ZIP_MEMBERS = ["0", "2", "1_missing_original", "title_80"]


def _disposition_filename(header: str) -> str:
    star = re.search(r"filename\*=UTF-8''([^;]+)", header, re.IGNORECASE)
    if star:
        return unquote(star.group(1))
    plain = re.search(r'filename="([^"]*)"', header)
    assert plain, header
    return plain.group(1)


async def test_matrix_e_album_zip(
    hass: HomeAssistant, rt: FakeRuntime, hass_client: ClientSessionGenerator
) -> None:
    cases = [(name, members) for name in ZIP_NAMES for members in ZIP_MEMBERS]
    assert len(cases) == 16
    client = await hass_client()
    mismatches: list[tuple[Any, ...]] = []
    for n, (name, members) in enumerate(cases):
        # new albums need a unique, non-blank name; an older index may hold any name,
        # so the zip still meets them
        album = await rt.library.create_album(f"Case {n}")
        rt.library._albums[album.id] = album = replace(album, name=name)
        ids: list[str] = []
        originals: list[bytes] = []
        titles = {"0": [], "2": ["Sunset", "Sea Shore"], "1_missing_original": ["Gone", "Kept"]}
        for k, title in enumerate(titles.get(members, ["x" * 80])):
            data = png((n, k, 50))
            ids.append((await rt.library.add(data, title=title, source="test")).id)
            originals.append(data)
        await rt.library.set_album_images(album.id, ids)
        if members == "1_missing_original":
            for path in (rt.library.root / ids[0][:2] / ids[0]).glob("original.*"):
                path.unlink()
        reply = await client.get(f"{BASE}/album/{album.id}.zip")
        case = (name, members)
        if reply.status != 200 or reply.content_type != "application/zip":
            mismatches.append((case, 200, reply.status))
            continue
        filename = _disposition_filename(reply.headers[hdrs.CONTENT_DISPOSITION])
        stem = filename.removesuffix(".zip")
        if (
            not filename.endswith(".zip")
            or not stem
            or any(c in stem for c in '/\\"')
            or (name == "Urlaub" and filename != "Urlaub.zip")
            or any(ch not in stem for ch in name if ch.isalnum())
        ):
            mismatches.append((case, "sanitized filename", filename))
        archive = zipfile.ZipFile(io.BytesIO(await reply.read()))
        names = archive.namelist()
        expected_count = {"0": 0, "2": 2, "1_missing_original": 1, "title_80": 1}[members]
        if len(names) != expected_count:
            mismatches.append((case, expected_count, names))
            continue
        for member in names:
            if not re.fullmatch(r"\d{3}-[^/\\]+\.png", member):
                mismatches.append((case, "NNN-title.ext", member))
        if members == "2" and names[0] != "001-Sunset.png":
            mismatches.append((case, "001-Sunset.png", names[0]))
        if members == "1_missing_original" and archive.read(names[0]) != originals[1]:
            mismatches.append((case, "the kept original", names))
        if members == "title_80" and names[0] != f"001-{'x' * 60}.png":
            mismatches.append((case, "title cut at 60", names[0]))
    assert mismatches == []


async def test_zip_header_is_ascii_or_rfc6266(
    hass: HomeAssistant, rt: FakeRuntime, hass_client: ClientSessionGenerator
) -> None:
    """A non-ASCII album name must survive the Content-Disposition header (RFC 6266)."""
    album = await rt.library.create_album("Ä ö")
    client = await hass_client()
    reply = await client.get(f"{BASE}/album/{album.id}.zip")
    header = reply.headers[hdrs.CONTENT_DISPOSITION]
    assert header.isascii() or "filename*=" in header
    assert _disposition_filename(header).startswith("Ä")


# --------------------------------------------------------------------------------------------
# Matrix F: album thumb proxy, full cartesian (96)
# --------------------------------------------------------------------------------------------

THUMB_DEVICES = ["known", "unknown"]
THUMB_INDEXES = ["existing", "missing", "abc"]
THUMB_URLS = ["https", "http", "foreign", "file", "missing"]
THUMB_FETCHES = ["ok", "404", "timeout", "redirect"]


def thumb_oracle(device: str, index: str, url: str, fetch: str) -> int:
    """Https on a vendor host only, no redirects, a timeout; failures answer 502 (4.9 F).

    Plain http and https on any other host are never fetched.
    """
    if device == "unknown" or index != "existing" or url != "https":
        return 404
    return 200 if fetch == "ok" else 502


async def test_matrix_f_album_thumb_proxy(
    hass: HomeAssistant,
    rt: FakeRuntime,
    hass_client: ClientSessionGenerator,
    aioclient_mock: AiohttpClientMocker,
) -> None:
    cases = [
        (d, i, u, f)
        for d in THUMB_DEVICES
        for i in THUMB_INDEXES
        for u in THUMB_URLS
        for f in THUMB_FETCHES
    ]
    assert len(cases) == 120
    client = await hass_client()
    mismatches: list[tuple[Any, ...]] = []
    for n, (device, index, url_case, fetch) in enumerate(cases):
        signature = f"sig-row-{n}"
        url = {
            "https": f"https://frames.s3.amazonaws.com/r{n}.png?X-Amz-Signature={signature}",
            "http": f"http://frames.s3.amazonaws.com/r{n}.png?X-Amz-Signature={signature}",
            "foreign": f"https://cdn.example/r{n}.png?X-Amz-Signature={signature}",
            "file": f"file:///etc/r{n}.png",
            "missing": "",
        }[url_case]
        content = png((n, 1, 1))
        if url.startswith("http"):
            if fetch == "ok":
                aioclient_mock.get(url, content=content)
            elif fetch == "404":
                aioclient_mock.get(url, status=404, text=f"not found {url}")
            elif fetch == "timeout":
                aioclient_mock.get(url, exc=TimeoutError())
            else:
                aioclient_mock.get(
                    url, status=302, headers={"Location": "http://10.0.0.1/x"}, text=url
                )
        rt.app = FakeApp([AlbumEntry(1, 7, 0, True, url, "https://m", None, None, True)])  # type: ignore[assignment]
        hass.data.pop(DATA_ALBUM_CACHE, None)
        device_id = "F1" if device == "known" else "ghost"
        image_index = {"existing": "7", "missing": "8", "abc": "abc"}[index]
        reply = await client.get(f"{BASE}/frame/{device_id}/album/{image_index}/thumb")
        body = await reply.read()
        want = thumb_oracle(device, index, url_case, fetch)
        case = (device, index, url_case, fetch)
        if reply.status != want:
            mismatches.append((case, want, reply.status))
        if signature.encode() in body or b"amazonaws" in body or b"example" in body:
            mismatches.append((case, "vendor URL not in body", body[:80]))
        if want == 200 and body != content:
            mismatches.append((case, "thumbnail bytes", len(body)))
    assert mismatches == []


async def test_album_thumb_redirect_is_a_bad_gateway(
    hass: HomeAssistant,
    rt: FakeRuntime,
    hass_client: ClientSessionGenerator,
    aioclient_mock: AiohttpClientMocker,
) -> None:
    url = "https://frames.s3.amazonaws.com/moved.png?X-Amz-Signature=sig-moved"
    aioclient_mock.get(url, status=302, headers={"Location": "http://10.0.0.1/x"}, text="moved")
    rt.app = FakeApp([AlbumEntry(1, 7, 0, True, url, "https://m", None, None, True)])  # type: ignore[assignment]
    client = await hass_client()
    reply = await client.get(f"{BASE}/frame/F1/album/7/thumb")
    assert reply.status == 502


# --------------------------------------------------------------------------------------------
# i18n: every translation_key the package raises has copy with the same placeholders
# --------------------------------------------------------------------------------------------


def _load(name: str) -> dict[str, Any]:
    path = PKG / name if name == "strings.json" else PKG / "translations" / name
    data: dict[str, Any] = json.loads(path.read_text())
    return data


LANGUAGES = {name: _load(name) for name in ("strings.json", "en.json", "de.json")}


def _module_constants(tree: ast.Module) -> dict[str, str]:
    return {
        target.id: node.value.value
        for node in tree.body
        if isinstance(node, ast.Assign)
        and isinstance(node.value, ast.Constant)
        and isinstance(node.value.value, str)
        for target in node.targets
        if isinstance(target, ast.Name)
    }


def _call_name(call: ast.Call) -> str:
    func = call.func
    return func.attr if isinstance(func, ast.Attribute) else getattr(func, "id", "")


def translation_uses() -> list[tuple[str, str, str, frozenset[str]]]:
    """Return (where, section, key, placeholders) for every translation_key in the package.

    Literal keys and module constants are read directly; helpers that pass a parameter on as
    ``translation_key`` (``services._error``, ``importing._error``) are followed to their calls.
    """
    uses: list[tuple[str, str, str, frozenset[str]]] = []
    for path in sorted(PKG.rglob("*.py")):
        tree = ast.parse(path.read_text())
        consts = _module_constants(tree)
        helpers = set()
        for fn in ast.walk(tree):
            if not isinstance(fn, ast.FunctionDef):
                continue
            params = {a.arg for a in fn.args.args}
            for node in ast.walk(fn):
                if isinstance(node, ast.Call) and any(
                    k.arg == "translation_key"
                    and isinstance(k.value, ast.Name)
                    and k.value.id in params
                    for k in node.keywords
                ):
                    helpers.add(fn.name)
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            where = f"{path.relative_to(PKG)}:{node.lineno}"
            kws = {k.arg: k.value for k in node.keywords if k.arg}
            if "translation_key" in kws:
                value = kws["translation_key"]
                key = (
                    value.value
                    if isinstance(value, ast.Constant)
                    else consts.get(value.id)
                    if isinstance(value, ast.Name)
                    else None
                )
                if key is None:
                    continue
                ph = kws.get("translation_placeholders")
                names = frozenset(
                    str(k.value) for k in getattr(ph, "keys", []) if isinstance(k, ast.Constant)
                )
                section = (
                    "issues"
                    if _call_name(node) in {"async_create_issue", "_create_issue"}
                    else "exceptions"
                )
                uses.append((where, section, str(key), names))
            elif (
                _call_name(node) in helpers and node.args and isinstance(node.args[0], ast.Constant)
            ):
                helper_names = frozenset(k.arg for k in node.keywords if k.arg)
                uses.append((where, "exceptions", str(node.args[0].value), helper_names))
    return sorted(uses, key=lambda u: (u[0].split(":")[0], int(u[0].split(":")[1])))


TRANSLATION_GAPS: dict[tuple[str, str, frozenset[str]], str] = {}


def _uses_params() -> list[Any]:
    params = []
    for where, section, key, names in translation_uses():
        marks = []
        gap = TRANSLATION_GAPS.get((section, key, names))
        if gap:
            marks.append(pytest.mark.xfail(strict=True, reason=gap))
        params.append(pytest.param(section, key, names, id=f"{where}:{key}", marks=marks))
    return params


USES = _uses_params()


def _copy(data: dict[str, Any], section: str, key: str) -> list[str]:
    entry = data.get(section, {}).get(key)
    if not isinstance(entry, dict):
        return []
    return [text for text in entry.values() if isinstance(text, str)]


def _placeholders(text: str) -> set[str]:
    """Top level ICU arguments: `{path}`, and `count` of `{count, plural, one {it} ...}`."""
    names: set[str] = set()
    depth = 0
    for i, char in enumerate(text):
        if char == "{":
            if depth == 0:
                match = re.match(r"\{(\w+)\s*[,}]", text[i:])
                if match:
                    names.add(match.group(1))
            depth += 1
        elif char == "}":
            depth -= 1
    return names


def test_placeholders_read_icu_plurals_by_their_argument() -> None:
    text = "{count, plural, one {it} other {them}} in {path}"
    assert _placeholders(text) == {"count", "path"}


def test_translation_use_table_size() -> None:
    # 41 since the delivery runner raises frame_full through repairs.py instead of its own copy;
    # 51 with the three sleep repairs and the two sleep_until errors; 91 with the panel errors
    # moved to translation keys (delivery, media import, websocket, places) and the
    # store_too_new repair; 103: the websocket rotation, sleep plan and time errors, the four
    # source errors, rotation mode and source; 104 frame album; 113 import, tidy, wall order;
    # 128 time rules, nobody home; 131 setup retry; 126 one delete raise; 131 AI; 132 offline;
    # 133 trashed picture in a send; 140 the sleep, rotation, room and album refusals; 145 keep
    assert len(USES) == 145
    assert {p.values[0] for p in USES} == {"exceptions", "issues"}


@pytest.mark.parametrize(("section", "key", "names"), USES)
def test_every_translation_key_has_copy_with_its_placeholders(
    section: str, key: str, names: frozenset[str]
) -> None:
    for language, data in LANGUAGES.items():
        texts = _copy(data, section, key)
        assert texts, f"{language}: {section}.{key} has no copy"
        # help_* links are added to every issue and flow by help_links.help_placeholders
        used = {p for text in texts for p in _placeholders(text) if not p.startswith("help_")}
        assert used == names, (language, key, used, names)


def setup_text_uses() -> list[tuple[str, frozenset[str], bool]]:
    """Return (key, placeholders, shared) of every ``text(...)`` call of the config flow.

    ``text`` reads ``exceptions.setup_<key>.message`` and formats it with the keyword values.
    """
    trees = [
        ast.parse((PKG / name).read_text()) for name in ("config_flow.py", "config_flow_text.py")
    ]
    found: set[tuple[str, frozenset[str], bool]] = set()
    for node in (n for tree in trees for n in ast.walk(tree)):
        if not (isinstance(node, ast.Call) and _call_name(node) == "text" and node.args):
            continue
        names = frozenset(k.arg for k in node.keywords if k.arg)
        first = node.args[0]
        shared = isinstance(first, ast.IfExp)
        options = [first.body, first.orelse] if isinstance(first, ast.IfExp) else [first]
        for option in options:
            if isinstance(option, ast.Constant):
                found.add((str(option.value), names, shared))
            elif isinstance(option, ast.JoinedStr):
                # f"model_gen{generation}": the generations the flow knows.
                found.update({("model_gen1", names, shared), ("model_gen2", names, shared)})
    return sorted(found)


def test_every_setup_text_has_copy_with_its_placeholders() -> None:
    uses = setup_text_uses()
    assert len(uses) == 12
    mismatches = []
    for key, names, shared in uses:
        for language, data in LANGUAGES.items():
            texts = _copy(data, "exceptions", f"setup_{key}")
            used = {p for text in texts for p in _placeholders(text)}
            # A shared call (``"one" if n == 1 else "other"``) may pass more than one copy
            # uses; a placeholder the copy needs but the call lacks would raise KeyError.
            if not texts or not (used <= names if shared else used == names):
                mismatches.append((language, key, used, names))
    assert mismatches == []


def _flow_error_keys(mapper: Any) -> set[str]:
    errors = [
        ApiClockSkewError(600),
        ApiTwoFactorError(),
        ApiAuthError(),
        ApiBudgetError(),
        ApiUnavailableError(),
        ApiError(),
        RuntimeError(),
    ]
    return {mapper(err) for err in errors}


def _flow_abort_reasons() -> set[str]:
    tree = ast.parse((PKG / "config_flow.py").read_text())
    reasons = {
        str(k.value.value)
        for node in ast.walk(tree)
        if isinstance(node, ast.Call) and _call_name(node) in {"async_abort", "update_and_reload"}
        for k in node.keywords
        if k.arg == "reason" and isinstance(k.value, ast.Constant)
    }
    calls = {_call_name(n) for n in ast.walk(tree) if isinstance(n, ast.Call)}
    if "_abort_if_unique_id_configured" in calls:
        reasons.add("already_configured")
    if "update_and_reload" in calls:
        reasons |= {"reauth_successful", "reconfigure_successful"}
    return reasons


def test_every_flow_error_and_abort_has_en_and_de_copy() -> None:
    config_errors = _flow_error_keys(openapi_error_key) | _flow_error_keys(app_error_key)
    config_errors |= {"app_incomplete", "missing_credentials"}
    config_errors |= set(REAUTH_APP_ERRORS.values())
    options_errors = _flow_error_keys(app_error_key)
    aborts = _flow_abort_reasons()
    # Core's single_config_entry refuses a second entry, the flow has no own abort.
    assert len(config_errors) == 12 and len(options_errors) == 4 and len(aborts) == 4
    missing_copy = []
    for language, data in LANGUAGES.items():
        for section, keys in (
            (data["config"]["error"], config_errors),
            (data["options"]["error"], options_errors),
            (data["config"]["abort"], aborts),
        ):
            missing_copy += [(language, k) for k in keys if not section.get(k, "").strip()]
    assert missing_copy == []


# The upload view answers with these codes (http.py, file size limits); the
# panel turns each into copy through problemText (frontend/src/data/upload-errors.ts).
HTTP_CODES = [
    "too_large",
    "no_file",
    "unknown_album",
    "invalid_image",
    "too_many_pixels",
    "unsupported_format",
    "disk_full",
]


def _panel_copy(code: str) -> dict[str, str]:
    source = (ROOT / "frontend/src/data/upload-errors.ts").read_text()
    match = re.search(rf'case "{code}":\s*return[^;]*?t\("([\w.]+)"', source)
    if not match:
        return {}
    found = {}
    for language in ("de", "en"):
        table = json.loads((ROOT / f"frontend/src/i18n/{language}.json").read_text())
        if match.group(1) in table:
            found[language] = table[match.group(1)]
    return found


@pytest.mark.parametrize("code", HTTP_CODES)
def test_every_http_error_code_has_en_and_de_copy(code: str) -> None:
    copy = _panel_copy(code)
    assert set(copy) == {"de", "en"}, copy
    assert copy["de"] != copy["en"]


async def test_http_error_bodies_carry_the_code(
    hass: HomeAssistant, rt: FakeRuntime, hass_client: ClientSessionGenerator
) -> None:
    """Each error answer names its code, so the panel can pick the copy."""
    client = await hass_client()
    no_file = await client.post(f"{BASE}/upload", data=_multipart([("note", "", "x")]))
    unknown = await client.post(f"{BASE}/upload?album=nope", data=_multipart([]))
    bodies = {
        "no_file": await no_file.json(),
        "unknown_album": await unknown.json(),
    }
    assert {k: v["code"] for k, v in bodies.items()} == {
        "no_file": "no_file",
        "unknown_album": "unknown_album",
    }


def _final_problems() -> set[str]:
    """The codes the panel treats as final (FINAL_PROBLEMS in the panel's uploads.ts)."""
    source = (ROOT / "frontend/src/views/library/uploads.ts").read_text()
    match = re.search(r"FINAL_PROBLEMS[^=]*=\s*new Set\(\[([^\]]*)\]", source)
    assert match, "FINAL_PROBLEMS not found"
    return set(re.findall(r'"(\w+)"', match.group(1)))


# Every HTTP error code depends only on the request (its file, its size, its album), so the same
# request fails the same way again: the panel must not offer a retry for any of them.
@pytest.mark.parametrize("code", HTTP_CODES)
def test_every_http_error_code_is_final_in_the_panel(code: str) -> None:
    assert code in _final_problems()


async def test_final_http_codes_answer_the_same_twice(
    hass: HomeAssistant, rt: FakeRuntime, hass_client: ClientSessionGenerator
) -> None:
    """A retry of a no_file or unknown_album request gets the same answer, so it is final."""
    client = await hass_client()
    answers = []
    for _ in range(2):
        no_file = await client.post(f"{BASE}/upload", data=_multipart([("note", "", "x")]))
        unknown = await client.post(f"{BASE}/upload?album=nope", data=_multipart([]))
        no_file_code = (await no_file.json())["code"]
        unknown_code = (await unknown.json())["code"]
        answers.append((no_file.status, no_file_code, unknown.status, unknown_code))
    assert answers == [(400, "no_file", 404, "unknown_album")] * 2
