"""Tests for the zip and background HTTP views."""

from __future__ import annotations

import io
from pathlib import Path
import threading
from unittest.mock import patch
import zipfile

from aiohttp import FormData
from homeassistant.core import HomeAssistant
from PIL import Image
import pytest

from custom_components.artframe_studio import http as http_mod
from tests.panel_support import (
    FakeRuntime,
    form,
    panel_rt,  # noqa: F401
    png,
)
from tests.sizes_support import _free

BASE = "/api/artframe_studio"


async def test_zip_streams_album(
    hass: HomeAssistant, rt: FakeRuntime, hass_client, hass_admin_user, hass_read_only_access_token
) -> None:
    a = await rt.library.add(png((1, 1, 1)), title="Sunset", source="test")
    b = await rt.library.add(png((2, 2, 2)), title="Sea/Shore", source="test")
    album = await rt.library.create_album("My Album!")
    await rt.library.set_album_images(album.id, [a.id, b.id])
    client = await hass_client()
    reply = await client.get(f"{BASE}/album/{album.id}.zip")
    assert reply.status == 200
    assert reply.content_type == "application/zip"
    assert 'filename="My_Album_.zip"' in reply.headers["Content-Disposition"]
    assert reply.headers["Cache-Control"] == "private, no-store"
    archive = zipfile.ZipFile(io.BytesIO(await reply.read()))
    assert archive.namelist() == ["001-Sunset.png", "002-Sea_Shore.png"]
    assert archive.read("001-Sunset.png") == png((1, 1, 1))
    assert (await client.get(f"{BASE}/album/ghost.zip")).status == 404

    reader = await hass_client(hass_read_only_access_token)
    assert (await reader.get(f"{BASE}/album/{album.id}.zip")).status == 401


async def test_zip_leaves_out_pictures_in_the_trash(
    hass: HomeAssistant, rt: FakeRuntime, hass_client
) -> None:
    a = await rt.library.add(png((1, 1, 1)), title="A", source="test")
    b = await rt.library.add(png((2, 2, 2)), title="B", source="test")
    c = await rt.library.add(png((3, 3, 3)), title="C", source="test")
    album = await rt.library.create_album("Holiday")
    await rt.library.set_album_images(album.id, [a.id, b.id, c.id])
    await rt.library.trash(b.id)
    client = await hass_client()
    reply = await client.get(f"{BASE}/album/{album.id}.zip")
    assert zipfile.ZipFile(io.BytesIO(await reply.read())).namelist() == ["001-A.png", "002-C.png"]

    await rt.library.restore(b.id)  # the stored membership kept it
    reply = await client.get(f"{BASE}/album/{album.id}.zip")
    names = zipfile.ZipFile(io.BytesIO(await reply.read())).namelist()
    assert names == ["001-A.png", "002-B.png", "003-C.png"]


async def test_zip_names_a_bmp_member_bmp(
    hass: HomeAssistant, rt: FakeRuntime, hass_client
) -> None:
    raw = io.BytesIO()
    Image.new("RGB", (8, 8), "red").save(raw, "BMP")
    image = await rt.library.add(raw.getvalue(), title="Flat", source="test")
    album = await rt.library.create_album("Bitmaps")
    await rt.library.set_album_images(album.id, [image.id])
    client = await hass_client()
    reply = await client.get(f"{BASE}/album/{album.id}.zip")
    assert zipfile.ZipFile(io.BytesIO(await reply.read())).namelist() == ["001-Flat.bmp"]


async def test_background_view(hass: HomeAssistant, rt: FakeRuntime, hass_client) -> None:
    client = await hass_client()
    reply = await client.get(f"{BASE}/background/wand-akustik")
    assert reply.status == 200
    assert reply.content_type == "image/jpeg"
    assert (await client.get(f"{BASE}/background/../manifest")).status == 404
    assert (await client.get(f"{BASE}/background/nope")).status == 404


async def test_background_upload(
    hass: HomeAssistant, rt: FakeRuntime, hass_client, hass_read_only_access_token
) -> None:
    client = await hass_client()
    body = FormData()
    body.add_field("name", "Wohnzimmer")
    body.add_field("file", png(), filename="IMG_0001.png", content_type="image/png")
    reply = await client.post(f"{BASE}/background", data=body)
    assert reply.status == 200
    entry = (await reply.json())["background"]
    assert entry["shipped"] is False
    assert entry["name"]["de"] == "Wohnzimmer"
    assert entry["default_slots"] == []
    assert (await client.get(entry["url"])).status == 200
    assert entry["id"] in [b["id"] for b in rt.places.backgrounds()]

    bad = await client.post(f"{BASE}/background", data=form(b"hello", "x.png"))
    assert bad.status == 415
    assert (await bad.json())["code"] == "unreadable"
    with patch.object(http_mod, "MAX_UPLOAD_BYTES", 500):
        big = await client.post(f"{BASE}/background", data=form(png(size=(300, 300))))
    assert big.status == 413
    assert (await big.json())["code"] == "too_large"
    empty = FormData()
    empty.add_field("name", "Flur")
    assert (await client.post(f"{BASE}/background", data=empty)).status == 400

    reader = await hass_client(hass_read_only_access_token)
    assert (await reader.post(f"{BASE}/background", data=form(png()))).status == 401


async def test_background_replace_and_original(
    hass: HomeAssistant, rt: FakeRuntime, hass_client
) -> None:
    client = await hass_client()
    background_id = await rt.places.add_background(png(size=(300, 100)), "Flur")
    original = await client.get(f"{BASE}/background/{background_id}?original=1")
    assert original.status == 200
    assert Image.open(io.BytesIO(await original.read())).size == (300, 100)
    cropped = await client.get(f"{BASE}/background/{background_id}")
    assert Image.open(io.BytesIO(await cropped.read())).size == (150, 100)
    assert (await client.get(f"{BASE}/background/wand-regal?original=1")).status == 404

    body = FormData()
    body.add_field("background_id", background_id)
    body.add_field("file", png(size=(200, 200)), filename="b.png", content_type="image/png")
    reply = await client.post(f"{BASE}/background", data=body)
    assert reply.status == 200
    entry = (await reply.json())["background"]
    assert (entry["id"], entry["name"]["de"]) == (background_id, "Flur")
    assert entry["url"].split("authSig")[0].endswith("?v=2&")
    assert [b["id"] for b in rt.places.backgrounds() if not b["shipped"]] == [background_id]
    original = await client.get(f"{BASE}/background/{background_id}?original=1")
    assert Image.open(io.BytesIO(await original.read())).size == (200, 200)

    shipped = FormData()
    shipped.add_field("background_id", "wand-regal")
    shipped.add_field("file", png(), filename="b.png", content_type="image/png")
    reply = await client.post(f"{BASE}/background", data=shipped)
    assert (reply.status, (await reply.json())["code"]) == (404, "not_found")


async def test_the_original_is_looked_up_off_the_event_loop(
    hass: HomeAssistant, rt: FakeRuntime, hass_client, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A slow disk must not hold up Home Assistant: serving and cropping check files in a thread."""
    client = await hass_client()
    background_id = await rt.places.add_background(png(size=(300, 100)), "Flur")
    loop_thread = threading.get_ident()
    checks: list[bool] = []
    real = Path.is_file

    def is_file(path: Path, **kwargs: bool) -> bool:
        if path.name == f"{background_id}.orig.jpg":
            checks.append(threading.get_ident() == loop_thread)
        return real(path, **kwargs)

    monkeypatch.setattr(Path, "is_file", is_file)
    reply = await client.get(f"{BASE}/background/{background_id}?original=1")
    assert reply.status == 200
    assert checks
    assert not any(checks)

    checks.clear()
    crop = {"x": 0.0, "y": 0.0, "w": 0.5, "h": 0.5}
    await rt.places.update_background(background_id, crop=crop)
    assert checks
    assert not any(checks)


@pytest.mark.parametrize(("length", "ok"), [(80, True), (81, False)])
async def test_background_name_over_the_limit_is_refused(
    hass: HomeAssistant, rt: FakeRuntime, hass_client, length: int, ok: bool
) -> None:
    client = await hass_client()
    body = FormData()
    body.add_field("name", "n" * length)
    body.add_field("file", png(size=(300, 100)), filename="a.png", content_type="image/png")
    reply = await client.post(f"{BASE}/background", data=body)
    if ok:
        assert reply.status == 200
        background = (await reply.json())["background"]
        # Never cut: what was sent is what is stored.
        assert background["name"]["en"] == "n" * length
    else:
        assert reply.status == 400
        assert (await reply.json())["code"] == "too_long"
        assert all(b["shipped"] for b in rt.places.backgrounds())


async def test_background_upload_on_a_full_disk_answers_507(
    hass: HomeAssistant, rt: FakeRuntime, hass_client, monkeypatch: pytest.MonkeyPatch
) -> None:
    client = await hass_client()
    background_id = await rt.places.add_background(png(size=(300, 100)), "Flur")
    before = rt.places.backgrounds()
    _free(monkeypatch, 0)
    for fields in ({}, {"background_id": background_id}):
        body = FormData()
        for key, value in fields.items():
            body.add_field(key, value)
        body.add_field("file", png(size=(200, 200)), filename="b.png", content_type="image/png")
        reply = await client.post(f"{BASE}/background", data=body)
        assert (reply.status, (await reply.json())["code"]) == (507, "disk_full")
    assert rt.places.backgrounds() == before
