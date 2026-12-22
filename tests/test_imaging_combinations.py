"""Combination matrix for the imaging pipeline.

Variants are rendered the way library.py does it: `variant_geometry(mounting)` gives the target
and the turn, `prepare_variant` gets the turn. The wall view oracle `upright(cloud(variant),
mounting)` then checks mounting, geometry, cloud turn and `upright` in one go.
"""

from __future__ import annotations

from itertools import product
import os
import random
from typing import Any

from hypothesis import HealthCheck, Phase, example, given, settings, strategies as st
from PIL import Image
import pytest

from custom_components.artframe_studio import imaging, imaging_variant
from custom_components.artframe_studio.const import (
    MAX_UPLOAD_BYTES,
    MAX_UPLOAD_PIXELS,
    MAX_VARIANT_BYTES,
    PROCESSING_VERSION,
    VARIANT_LANDSCAPE,
    VARIANT_PORTRAIT,
)
from custom_components.artframe_studio.imaging import (
    InvalidImageError,
    fit_intake,
    proof_preview,
    thumbnail,
    upright,
)
from custom_components.artframe_studio.imaging_compare import dhash, same_image
from custom_components.artframe_studio.imaging_variant import (
    prepare_variant,
    variant_geometry,
    variant_key,
)
from custom_components.artframe_studio.models import MOUNTINGS, mounting_for, orientation_of

from .allpairs import covering, missing
from .imaging_combinations_support import (
    BLACK,
    BLUE,
    EXIF_STORE,
    GREEN,
    RED,
    SOLID_BACKGROUND,
    WHITE,
    YELLOW,
    band,
    band_samples,
    decode,
    encode,
    extent,
    near,
    picture_box,
    quadrant_mismatches,
    quadrants,
    render,
    wall_view,
)

FULL = bool(os.environ.get("ARTFRAME_MATRIX_FULL"))
PROPS = settings(
    max_examples=200,
    deadline=None,
    derandomize=True,
    database=None,
    suppress_health_check=[HealthCheck.too_slow],
)
BACKGROUNDS = ["blur", "black", "white", "#3366cc", "#zzzzzz"]
MATS = [0, 4, 30, 40]
SOURCE_A = (64, 48)


def _wall_size(mounting: int) -> tuple[int, int]:
    """0 and 180 portrait; 90 and 270 hang landscape."""
    return (1200, 1600) if mounting in (0, 180) else (1600, 1200)


def _check_variant(data: bytes, mounting: int) -> list[str]:
    """Format, size and byte bound shared by every table."""
    problems = []
    image = decode(data)
    if image.format != "JPEG":
        problems.append(f"format {image.format}")
    if image.size != variant_geometry(mounting)[0]:
        problems.append(f"size {image.size}")
    expected = VARIANT_PORTRAIT if mounting in (0, 180) else VARIANT_LANDSCAPE
    if image.size != expected:
        problems.append(f"size {image.size} != {expected}")
    if len(data) > MAX_VARIANT_BYTES:
        problems.append(f"{len(data)} bytes")
    return problems


# --- Mounting x fit x background x mat (full cartesian, 160) -------------------

MATRIX_A = list(product(MOUNTINGS, ["cover", "contain"], BACKGROUNDS, MATS))
SOURCE_A_BYTES = encode(quadrants(SOURCE_A), "PNG")


def test_render_product_of_mounting_fit_background_mat_has_160_rows() -> None:
    assert len(MATRIX_A) == 160


@pytest.mark.parametrize(
    ("mounting", "fit", "background", "mat"),
    MATRIX_A,
    ids=[f"m{m}-{f}-{b}-mat{t}" for m, f, b, t in MATRIX_A],
)
def test_render_every_mounting_fit_background_and_mat(
    mounting: int, fit: str, background: str, mat: int
) -> None:
    data = render(SOURCE_A_BYTES, mounting, fit, background, mat)
    problems = _check_variant(data, mounting)
    wall = wall_view(data, mounting)
    if wall.size != _wall_size(mounting):
        problems.append(f"wall {wall.size}")
    box = picture_box(wall.size, fit, mat, SOURCE_A)
    problems += [f"quadrant {q}" for q in quadrant_mismatches(wall, box)]

    samples = band_samples(wall, mat) if mat else []
    problems += [f"mat {p} != white" for p in samples if not near(p, WHITE)]
    if mat == 0 and fit == "cover" and not near(wall.getpixel((3, 3)), RED):
        problems.append(f"band at mat 0: {wall.getpixel((3, 3))}")

    if fit == "contain" and background != "blur":
        bg = SOLID_BACKGROUND[background]
        left, top, w, h = box
        edge = band(wall.size, mat)
        inside = wall.crop((edge, edge, wall.width - edge, wall.height - edge))
        mw = extent(inside, bg, "x", int(top + h / 4) - edge)
        mh = extent(inside, bg, "y", int(left + w / 4) - edge)
        if abs(mh - mw * SOURCE_A[1] / SOURCE_A[0]) > 1:
            problems.append(f"aspect {mw}x{mh}")
    assert problems == []


# --- Mounting x EXIF orientation x aspect (full cartesian, 160) ----------------

ASPECTS = [(64, 48), (48, 64), (50, 50), (400, 40), (1, 1)]
MATRIX_B = list(product(MOUNTINGS, range(1, 9), ASPECTS))


def _exif_source(size: tuple[int, int], orientation: int) -> bytes:
    """A JPEG whose pixels are stored transposed so EXIF `orientation` shows them upright."""
    image = quadrants(size)
    op = EXIF_STORE[orientation]
    stored = image.transpose(op) if op is not None else image
    exif = Image.Exif()
    exif[0x0112] = orientation
    return encode(stored, "JPEG", quality=95, subsampling=0, exif=exif)


def test_render_product_of_mounting_orientation_aspect_has_160_rows() -> None:
    assert len(MATRIX_B) == 160


@pytest.mark.parametrize(
    ("mounting", "orientation", "size"),
    MATRIX_B,
    ids=[f"m{m}-exif{o}-{s[0]}x{s[1]}" for m, o, s in MATRIX_B],
)
def test_render_every_mounting_orientation_and_aspect(
    mounting: int, orientation: int, size: tuple[int, int]
) -> None:
    data = render(_exif_source(size, orientation), mounting, "cover", "black", 0)
    problems = _check_variant(data, mounting)
    wall = wall_view(data, mounting)
    if wall.size != _wall_size(mounting):
        problems.append(f"wall {wall.size}")
    if size != (1, 1):
        problems += quadrant_mismatches(wall, (0, 0, *wall.size))  # type: ignore[arg-type]
    assert problems == []


# --- All eight factors, pairwise and 3-wise ------------------------------------

UNKNOWN = {"unknown": 3.0}
FACTORS_C: dict[str, list[Any]] = {
    "mounting": list(MOUNTINGS),
    "fit": ["cover", "contain"],
    "background": BACKGROUNDS,
    "mat": [0, 4, 30, 40, 50, -5, 12.5],
    "mode": ["RGB", "L", "LA", "P", "PA", "RGBA", "CMYK", "I;16", "1"],
    "adjustments": [
        {},
        {"brightness": 1.5},
        {"contrast": 0.0},
        {"saturation": 2.0, "brightness": 0.5},
        UNKNOWN,
    ],
    "focal": [(0.5, 0.5), (0.0, 0.0), (1.0, 1.0), (-1.0, 2.0)],
    "format": ["JPEG", "PNG", "WEBP", "GIF", "BMP", "MPO"],
}
# A mode the format cannot store is written in the mode's own format instead (reported).
FALLBACK_FORMAT = {"PA": "WEBP", "CMYK": "JPEG", "I;16": "PNG"}
PAIRWISE_C = covering(FACTORS_C, 2)
THREEWISE_C = covering(FACTORS_C, 3)
_SOURCES: dict[tuple[str, str, bool], tuple[str, bytes]] = {}
_RENDERS: dict[str, bytes] = {}


def _source_c(mode: str, fmt: str, *, first_frame_only: bool = False) -> tuple[str, bytes]:
    """Return (format actually written, bytes) of the quadrant pattern in `mode`."""
    key = (mode, fmt, first_frame_only)
    if key not in _SOURCES:
        image = quadrants(SOURCE_A).convert(mode)
        kw: dict[str, Any] = {}
        if fmt in ("GIF", "MPO") and not first_frame_only:
            second = Image.new("RGB", SOURCE_A, (255, 0, 255)).convert(image.mode)
            kw = {"save_all": True, "append_images": [second]}
        try:
            _SOURCES[key] = (fmt, encode(image, fmt, **kw))
        except OSError, ValueError:
            used = FALLBACK_FORMAT.get(mode, "PNG")
            _SOURCES[key] = (used, encode(image, used))
    return _SOURCES[key]


def _render_c(row: dict[str, Any], source: bytes) -> bytes:
    key = repr((sorted(row.items(), key=repr), len(source), hash(source)))
    if key not in _RENDERS:
        _RENDERS[key] = render(
            source,
            row["mounting"],
            row["fit"],
            row["background"],
            row["mat"],
            row["focal"],
            row["adjustments"],
        )
    return _RENDERS[key]


def _canonical(row: dict[str, Any]) -> dict[str, Any]:
    """The row a clamped or ignored value must render like (eight-factor rows)."""
    out = dict(row)
    out["mat"] = min(max(row["mat"], 0), 40)
    out["focal"] = tuple(min(max(v, 0.0), 1.0) for v in row["focal"])
    out["adjustments"] = {k: v for k, v in row["adjustments"].items() if k != "unknown"}
    return out


def _check_row_c(row: dict[str, Any]) -> list[str]:
    used, source = _source_c(row["mode"], row["format"])
    data = _render_c(row, source)
    problems = _check_variant(data, row["mounting"])
    canonical = _canonical(row)
    if canonical != row and _render_c(canonical, source) != data:
        problems.append(f"differs from clamped row {canonical}")
    if used == row["format"] and used in ("GIF", "MPO"):
        _, single = _source_c(row["mode"], row["format"], first_frame_only=True)
        if _render_c(row, single) != data:
            problems.append("multi-frame source does not render its first frame")
    return problems


def _row_id(row: dict[str, Any]) -> str:
    return "-".join(str(v).replace(" ", "") for v in row.values())


def test_eight_factor_rows_cover_every_pair_and_triple() -> None:
    assert missing(FACTORS_C, PAIRWISE_C, 2) == []
    assert missing(FACTORS_C, THREEWISE_C, 3) == []
    assert covering(FACTORS_C, 2) == PAIRWISE_C


@pytest.mark.parametrize("row", PAIRWISE_C, ids=[_row_id(r) for r in PAIRWISE_C])
def test_eight_factor_pairwise_rows_render(row: dict[str, Any]) -> None:
    assert _check_row_c(row) == []


@pytest.mark.parametrize("row", THREEWISE_C, ids=[_row_id(r) for r in THREEWISE_C])
def test_eight_factor_threewise_rows_render(row: dict[str, Any]) -> None:
    assert _check_row_c(row) == []


def test_eight_factor_substituted_pairs_render_like_their_row() -> None:
    """Record which mode x format pairs Pillow cannot write (they use the fallback format)."""
    substituted = sorted(
        (mode, fmt)
        for mode, fmt in product(FACTORS_C["mode"], FACTORS_C["format"])
        if _source_c(mode, fmt)[0] != fmt
    )
    assert substituted == [
        ("CMYK", "BMP"),
        ("CMYK", "GIF"),
        ("CMYK", "PNG"),
        ("I;16", "BMP"),
        ("I;16", "JPEG"),
        ("I;16", "MPO"),
        ("LA", "BMP"),
        ("LA", "JPEG"),
        ("LA", "MPO"),
        ("P", "JPEG"),
        ("P", "MPO"),
        ("PA", "BMP"),
        ("PA", "GIF"),
        ("PA", "JPEG"),
        ("PA", "MPO"),
        ("PA", "PNG"),
        ("RGBA", "JPEG"),
        ("RGBA", "MPO"),
    ]


def test_gif_first_frame_colour() -> None:
    """An animated GIF renders its first frame: red top-left, never the magenta frame 2."""
    _, gif = _source_c("RGB", "GIF")
    wall = wall_view(render(gif, 0, "cover", "black", 0), 0)
    assert quadrant_mismatches(wall, (0, 0, *wall.size)) == []


# --- Properties ----------------------------------------------------------------------------

KEY_ARGS = [
    "image_sha",
    "target",
    "mounting",
    "focal",
    "fit",
    "background",
    "mat",
    "adjustments",
    "model",
]
_floats = st.floats(-1e6, 1e6, allow_nan=False)
KEY_STRATEGIES: dict[str, st.SearchStrategy[Any]] = {
    "image_sha": st.text(max_size=64),
    "target": st.tuples(st.integers(1, 5000), st.integers(1, 5000)),
    "mounting": st.sampled_from(MOUNTINGS) | st.integers(),
    "focal": st.tuples(_floats, _floats),
    "fit": st.sampled_from(["cover", "contain"]) | st.text(max_size=10),
    "background": st.sampled_from(BACKGROUNDS) | st.text(max_size=10),
    "mat": _floats,
    "adjustments": st.dictionaries(
        st.sampled_from(["brightness", "contrast", "saturation", "unknown"]), _floats
    ),
    "model": st.text(max_size=20),
}


@PROPS
@given(st.fixed_dictionaries(KEY_STRATEGIES), st.data())
def test_p1_variant_key_changes_with_every_argument(base: dict[str, Any], data: Any) -> None:
    name = data.draw(st.sampled_from(KEY_ARGS))
    other = data.draw(KEY_STRATEGIES[name].filter(lambda v: v != base[name]))
    changed = {**base, name: other}
    assert variant_key(**base) != variant_key(**changed)


@PROPS
@given(st.fixed_dictionaries(KEY_STRATEGIES))
def test_p1_variant_key_ignores_adjustment_order(args: dict[str, Any]) -> None:
    reordered = dict(reversed(list(args["adjustments"].items())))
    assert variant_key(**args) == variant_key(**{**args, "adjustments": reordered})


def _key(**over: Any) -> str:
    args: dict[str, Any] = {
        "image_sha": "abc",
        "target": VARIANT_PORTRAIT,
        "mounting": 90,
        "focal": (0.5, 0.5),
        "fit": "cover",
        "background": "blur",
        "mat": 0.0,
        "adjustments": {},
        "model": "gen2",
    }
    return variant_key(**{**args, **over})


def test_p1_variant_key_changes_with_processing_version(monkeypatch: pytest.MonkeyPatch) -> None:
    """The processing version is part of the key (keyed on behaviour, not on the number)."""
    before = _key()
    monkeypatch.setattr(imaging_variant, "PROCESSING_VERSION", PROCESSING_VERSION + 1)
    assert _key() != before


def test_p1_variant_key_float_mounting_record() -> None:
    """Record: mounting 90.0 (accepted over WS) gives another key than 90."""
    assert _key(mounting=90.0) != _key(mounting=90)


@PROPS
@given(st.integers())
def test_p2_orientation_of(mounting: int) -> None:
    assert (orientation_of(mounting) == "portrait") == (mounting % 180 == 0)


@pytest.mark.parametrize(
    ("orientation", "mounting"), list(product(["portrait", "landscape"], MOUNTINGS))
)
def test_p2_mounting_for(orientation: Any, mounting: int) -> None:
    """270 is the landscape default, "Umdrehen" adds 180, so families stay."""
    result = mounting_for(orientation, mounting)
    assert result in MOUNTINGS
    assert orientation_of(result) == orientation
    if orientation_of(mounting) == orientation:
        assert result == mounting
    family = {0, 270} if mounting in (0, 270) else {180, 90}
    assert result in family


_small_jpeg = st.builds(
    lambda w, h, seed: encode(
        Image.frombytes("RGB", (w, h), random.Random(seed).randbytes(w * h * 3)), "JPEG"
    ),
    st.integers(1, 40),
    st.integers(1, 40),
    st.integers(0, 2**32),
)


@PROPS
@given(_small_jpeg, st.integers(-1000, 1000))
def test_p3_upright_full_turn_is_identity(data: bytes, turns: int) -> None:
    assert upright(data, turns * 360) == data


@PROPS
@given(_small_jpeg, st.integers(-10_000, 10_000))
def test_p3_upright_periodic(data: bytes, mounting: int) -> None:
    pixels = decode(upright(data, mounting)).tobytes()
    assert decode(upright(data, mounting + 360)).tobytes() == pixels
    assert decode(upright(data, mounting - 360)).tobytes() == pixels


def _photo(grid: list[tuple[int, int, int]], size: tuple[int, int]) -> Image.Image:
    small = Image.new("RGB", (3, 3))
    small.putdata(grid)
    return small.resize(size, Image.Resampling.BICUBIC)


# Sampled, not st.integers: that one mixes in number constants of all loaded modules, so any new
# code in the integration would draw other pictures here. Some smooth ones are missed, see
# test_imaging_gaps.py.
_channels = st.sampled_from(range(256))
_photos = st.builds(
    _photo,
    st.lists(st.tuples(_channels, _channels, _channels), min_size=9, max_size=9),
    st.tuples(st.integers(32, 160), st.integers(32, 160)),
)


@PROPS
@given(_photos, st.integers(60, 95))
# Pinned: this picture was missed at dHash distance 7 (limit 6) before both pictures were hashed
# inside the same content box.
@example(
    _photo(
        [
            (0, 136, 11),
            (17, 22, 125),
            (0, 0, 0),
            (3, 0, 23),
            (40, 4, 187),
            (0, 0, 10),
            (0, 4, 6),
            (21, 66, 112),
            (5, 5, 126),
        ],
        (51, 33),
    ),
    70,
)
def test_p4_same_image_survives_recompression(photo: Image.Image, quality: int) -> None:
    """DHash with Hamming distance <= 6 plus the dimensions."""
    original = encode(photo, "PNG")
    assert same_image(original, encode(photo, "JPEG", quality=quality))


# dHash missed this picture's recompressed copy while it compared raw sizes; the cloud frame
# normalisation finds it.
SMOOTH_FORMER_MISS = [
    (60, 250, 168),
    (9, 224, 125),
    (142, 3, 34),
    (39, 179, 57),
    (152, 131, 37),
    (211, 64, 118),
    (241, 95, 245),
    (154, 148, 194),
    (138, 186, 9),
]


def test_p4_same_image_finds_recompressed_smooth_picture() -> None:
    """A 37x36 colourful picture and its quality 95 JPEG are the same picture."""
    photo = _photo(SMOOTH_FORMER_MISS, (37, 36))
    assert same_image(encode(photo, "PNG"), encode(photo, "JPEG", quality=95))


@pytest.mark.parametrize("quality", range(60, 96, 5))
@pytest.mark.parametrize("size", [(64, 48), (48, 64), (50, 50)])
def test_p4_same_image_recompressed_quadrants(quality: int, size: tuple[int, int]) -> None:
    image = quadrants(size)
    assert same_image(encode(image, "PNG"), encode(image, "JPEG", quality=quality))


def _diagonal(size: tuple[int, int]) -> Image.Image:
    """A grey gradient from the top left to the bottom right corner."""
    w, h = size
    gradient = Image.new("L", size)
    gradient.putdata([(255 * (x + y)) // (w + h) for y in range(h) for x in range(w)])
    return gradient


def _asymmetric_quadrants(size: tuple[int, int]) -> Image.Image:
    """Quadrants over a diagonal gradient.

    The plain four colours hash equal after a landscape half turn.
    """
    return Image.blend(quadrants(size), _diagonal(size).convert("RGB"), 0.5)


@pytest.mark.parametrize("size", ASPECTS[:3])
def test_p4_same_image_rejects_turned_quadrants(size: tuple[int, int]) -> None:
    image = _asymmetric_quadrants(size)
    assert not same_image(encode(image, "PNG"), encode(image.rotate(180), "PNG"))
    assert dhash(encode(image, "PNG")) != dhash(encode(image.rotate(180), "PNG"))


@pytest.mark.parametrize("size", ASPECTS[:4])
def test_p4_same_image_rejects_half_turn_of_gradient(size: tuple[int, int]) -> None:
    """A diagonal gradient has no luminance symmetry: a half turn is another picture."""
    image = _diagonal(size)
    assert not same_image(encode(image, "PNG"), encode(image.rotate(180), "PNG"))


@PROPS
@given(_photos)
def test_p4_same_image_ignores_doubled_pixel_size(photo: Image.Image) -> None:
    """Every pixel repeated twice is the same picture: the pixel size never decides."""
    doubled = photo.resize((photo.width * 2, photo.height * 2), Image.Resampling.NEAREST)
    assert same_image(encode(photo, "PNG"), encode(doubled, "PNG"))


@pytest.mark.xfail(
    strict=True,
    reason="dHash misses a rescaled copy of some smooth pictures",
)
# A known failure: skip the shrink phase, it replays the failing case a thousand times for a
# smaller picture nobody reads.
@settings(PROPS, phases=[Phase.explicit, Phase.generate])
@given(_photos, st.sampled_from([(1, 0), (0, 1), (-1, 0), (0, -1)]))
def test_p4_same_image_ignores_pixel_size(photo: Image.Image, delta: tuple[int, int]) -> None:
    """The cloud rescales every upload, so the pixel size alone never makes two pictures differ."""
    other = photo.resize((photo.width + delta[0], photo.height + delta[1]))
    assert same_image(encode(photo, "PNG"), encode(other, "PNG"))


@PROPS
@given(st.integers(1, 700), st.integers(1, 700), st.integers(1, 600))
def test_p5_thumbnail_bound(width: int, height: int, edge: int) -> None:
    source = encode(Image.new("RGB", (width, height), (90, 120, 30)), "PNG")
    result = decode(thumbnail(source, edge))
    assert max(result.size) <= edge
    assert result.width <= width
    assert result.height <= height


NOMINAL_SPECTRA = {
    "black": BLACK,
    "white": WHITE,
    "red": RED,
    "yellow": YELLOW,
    "blue": BLUE,
    "green": GREEN,
}


def _proof_colours(data: bytes) -> set[tuple[int, int, int]]:
    image = decode(proof_preview(data)).convert("RGB")
    return set(image.getdata())


def _palette() -> set[tuple[int, int, int]]:
    noise = Image.frombytes("RGB", (64, 64), random.Random(7).randbytes(64 * 64 * 3))
    return _proof_colours(encode(noise, "PNG"))


PALETTE = _palette()


def test_p6_palette_is_spectra6() -> None:
    """Six colours, one per Spectra 6 ink, told apart by hue (the inks are not pure RGB)."""
    assert len(PALETTE) == 6

    def ink(c: tuple[int, int, int]) -> str:
        r, g, b = c
        if max(c) < 64:
            return "black"
        if min(c) > 192:
            return "white"
        if r > b and g > b and abs(r - g) < 64:
            return "yellow"
        return max(("red", r), ("green", g), ("blue", b), key=lambda t: t[1])[0]

    assert {ink(c) for c in PALETTE} == set(NOMINAL_SPECTRA)


@PROPS
@given(_small_jpeg)
def test_p6_proof_uses_only_spectra6(data: bytes) -> None:
    assert _proof_colours(data) <= PALETTE


# --- Validation table ----------------------------------------------------------------------


def _formats() -> dict[str, bytes]:
    image = quadrants(SOURCE_A)
    mpo = encode(
        image, "MPO", save_all=True, append_images=[Image.new("RGB", SOURCE_A, (255, 0, 255))]
    )
    return {
        "JPEG": encode(image, "JPEG"),
        "PNG": encode(image, "PNG"),
        "WEBP": encode(image, "WEBP"),
        "GIF": encode(image, "GIF"),
        "BMP": encode(image, "BMP"),
        "MPO": mpo,
        "TIFF": encode(image, "TIFF"),
        "ICO": encode(image, "ICO"),
        "PPM": encode(image, "PPM"),
        "PDF": encode(image, "PDF"),
        "empty": b"",
        "random": random.Random(1).randbytes(4096),
    }


FORMATS = _formats()
ALLOWED = {"JPEG", "PNG", "WEBP", "GIF", "BMP", "MPO"}
VALIDATION = list(product(FORMATS, ["intact", "truncated"]))


def test_validation_table_size() -> None:
    assert len(VALIDATION) == 24


@pytest.mark.parametrize(("fmt", "state"), VALIDATION, ids=[f"{f}-{s}" for f, s in VALIDATION])
def test_fit_intake_table(fmt: str, state: str) -> None:
    data = FORMATS[fmt] if state == "intact" else FORMATS[fmt][: len(FORMATS[fmt]) // 2]
    if fmt in ALLOWED and state == "intact":
        assert fit_intake(data) == (data, None)
    else:
        with pytest.raises(InvalidImageError):
            fit_intake(data)


@pytest.mark.parametrize("what", ["bytes", "pixels"])
def test_fit_intake_patched_limits(monkeypatch: pytest.MonkeyPatch, what: str) -> None:
    data = FORMATS["PNG"]
    limit = len(data) if what == "bytes" else SOURCE_A[0] * SOURCE_A[1]
    name = "MAX_UPLOAD_BYTES" if what == "bytes" else "MAX_UPLOAD_PIXELS"
    monkeypatch.setattr(imaging, name, limit)
    assert fit_intake(data) == (data, None)
    monkeypatch.setattr(imaging, name, limit - 1)
    with pytest.raises(InvalidImageError):
        fit_intake(data)


def test_fit_intake_real_byte_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    """40 MB per file. The limit itself passes, one byte more is refused undecoded."""
    jpeg = FORMATS["JPEG"]
    at_limit = jpeg + bytes(MAX_UPLOAD_BYTES - len(jpeg))
    assert fit_intake(at_limit) == (at_limit, None)

    def refuse(*_: object, **__: object) -> None:
        raise AssertionError("decoded an oversized payload")

    monkeypatch.setattr(Image, "open", refuse)
    with pytest.raises(InvalidImageError, match="too large"):
        fit_intake(at_limit + b"\0")


def _png_header(width: int, height: int) -> bytes:
    import struct  # noqa: PLC0415
    import zlib  # noqa: PLC0415

    def chunk(kind: bytes, body: bytes) -> bytes:
        crc = zlib.crc32(kind + body) & 0xFFFFFFFF
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", b"") + chunk(b"IEND", b"")


def test_fit_intake_real_pixel_limit() -> None:
    """80 megapixels. 8000x10001 is refused by size; 8000x10000 passes that check."""
    assert MAX_UPLOAD_PIXELS == 8000 * 10000
    with pytest.raises(InvalidImageError, match="too many pixels"):
        fit_intake(_png_header(8000, 10001))
    with pytest.raises(InvalidImageError, match="cannot be decoded"):
        fit_intake(_png_header(8000, 10000))


# --- Invalid geometry, fit, background -------------------------------------------------------


@pytest.mark.parametrize("mounting", [45, 360, -90, 1])
def test_invalid_mounting_raises(mounting: int) -> None:
    with pytest.raises(ValueError):
        variant_geometry(mounting)
    with pytest.raises(ValueError):
        prepare_variant(
            SOURCE_A_BYTES, VARIANT_PORTRAIT, mounting, (0.5, 0.5), "cover", "black", 0, {}
        )


def test_upright_accepts_any_angle_record() -> None:
    """Documentation only: upright takes 45 without complaint."""
    assert decode(upright(SOURCE_A_BYTES, 45)).format == "JPEG"


@pytest.mark.parametrize("fit", ["stretch", ""])
def test_unknown_fit_renders_contain_record(fit: str) -> None:
    """Record: an unknown fit silently renders exactly the contain output."""
    assert render(SOURCE_A_BYTES, 0, fit, "black", 4) == render(
        SOURCE_A_BYTES, 0, "contain", "black", 4
    )


@pytest.mark.xfail(strict=True, reason="fit outside cover|contain renders contain")
@pytest.mark.parametrize("fit", ["stretch", ""])
def test_unknown_fit_refused(fit: str) -> None:
    """`fit` (cover|contain): anything else is refused."""
    with pytest.raises(ValueError):
        render(SOURCE_A_BYTES, 0, fit, "black", 4)


@pytest.mark.xfail(strict=True, reason="invalid colour silently becomes black")
@pytest.mark.parametrize("background", ["#zzzzzz", "#fff", "red", ""])
def test_invalid_background_refused(background: str) -> None:
    """'the contain background (blurred, black, white or a colour)'."""
    with pytest.raises(ValueError):
        render(SOURCE_A_BYTES, 0, "contain", background, 4)


def test_cover_blur_mat_is_white() -> None:
    """The mat is white, as the panel draws it, whatever the background."""
    wall = wall_view(render(SOURCE_A_BYTES, 0, "cover", "blur", 30), 0)
    assert all(near(p, WHITE) for p in band_samples(wall, 30))


# --- Thumbnail edge and quality floor --------------------------------------------------------


def test_thumbnail_negative_edge_raises_value_error() -> None:
    """Record: -1 raises ValueError (from Pillow, 'scale must be > 0')."""
    with pytest.raises(ValueError):
        thumbnail(SOURCE_A_BYTES, -1)


@pytest.mark.xfail(strict=True, reason="thumbnail edge 0 raises ZeroDivisionError")
def test_thumbnail_zero_edge_raises_value_error() -> None:
    with pytest.raises(ValueError):
        thumbnail(SOURCE_A_BYTES, 0)


def _noise(mode: str, binary: bool) -> bytes:
    rnd = random.Random(0)
    count = 1600 * 1200 * len(mode)
    raw = bytes(rnd.choice((0, 255)) for _ in range(count)) if binary else rnd.randbytes(count)
    return encode(Image.frombytes(mode, (1600, 1200), raw), "PNG")


def test_uniform_noise_fits_the_budget() -> None:
    """Quality floor input: uniform RGB noise stays within 650 KB."""
    data = render(_noise("RGB", binary=False), 270, "cover", "black", 0)
    assert decode(data).size == VARIANT_LANDSCAPE
    assert len(data) <= MAX_VARIANT_BYTES


def test_binary_grey_noise_fits_the_budget() -> None:
    """'encode <= 650 KB'. Black and white pixel noise returns 669 265 bytes at q20."""
    data = render(_noise("L", binary=True), 270, "cover", "black", 0)
    assert len(data) <= MAX_VARIANT_BYTES


def test_binary_colour_noise_renders() -> None:
    """'encode <= 650 KB': the quality loop must reach a size, not crash at q92."""
    data = render(_noise("RGB", binary=True), 270, "cover", "black", 0)
    assert len(data) <= MAX_VARIANT_BYTES


@pytest.mark.skipif(not FULL, reason="exhaustive product, set ARTFRAME_MATRIX_FULL=1")
def test_eight_factor_full_cartesian_sample() -> None:
    """Every mounting x fit x background x mat x mode x format, default focal and adjustments."""
    keys = ["mounting", "fit", "background", "mat", "mode", "format"]
    rows = [
        {**dict(zip(keys, combo, strict=True)), "adjustments": {}, "focal": (0.5, 0.5)}
        for combo in product(*(FACTORS_C[k] for k in keys))
    ]
    assert len(rows) == 4 * 2 * 5 * 7 * 9 * 6
    failures = [(r, p) for r in rows if (p := _check_row_c(r))]
    assert failures == []


def test_band_helper_matches_plan() -> None:
    """Guard the oracle itself: band = round(shorter side * mat / 100), on every side."""
    assert band((1200, 1600), 4) == 48
    assert band((1200, 1600), 20) == 240
    assert band((1600, 1200), 40) == 480
    assert band((1600, 1200), 50) == 480
    assert band((1200, 1600), -5) == 0
