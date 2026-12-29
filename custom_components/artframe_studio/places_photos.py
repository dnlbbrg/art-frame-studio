"""Wall photos on disk: validate an upload, crop it and write it (blocking, run in an executor)."""

from __future__ import annotations

from contextlib import suppress
import errno
import io
from pathlib import Path
import shutil

from homeassistant.exceptions import ServiceValidationError
from PIL import Image, ImageOps, UnidentifiedImageError

from .const import DISK_RESERVE_BYTES, DOMAIN
from .imaging import InvalidImageError, fit_intake
from .imaging_color import normalise
from .library_errors import DiskFullError
from .library_io import write_atomic
from .places_geometry import PHOTO_ASPECT, _round4

CUSTOM_MAX_WIDTH = 2400


def _prepare_background(data: bytes) -> bytes:
    """Validate an uploaded image and return it upright as a downscaled JPEG (blocking).

    The EXIF orientation is applied and no metadata is kept, so a phone photo stands upright and
    carries no location. The intake limits are imaging.fit_intake's; its error is the cause of
    the raised ServiceValidationError, so the upload view can answer with the same codes as uploads.
    """
    try:
        data, _ = fit_intake(data)
        with Image.open(io.BytesIO(data)) as img:
            img.load()
            rgb = normalise(ImageOps.exif_transpose(img))
    except InvalidImageError as err:
        raise ServiceValidationError(
            translation_domain=DOMAIN, translation_key="invalid_image"
        ) from err
    except (UnidentifiedImageError, OSError, SyntaxError, Image.DecompressionBombError) as err:
        raise ServiceValidationError(
            translation_domain=DOMAIN, translation_key="invalid_image"
        ) from err
    if rgb.width > CUSTOM_MAX_WIDTH:
        rgb = rgb.resize((CUSTOM_MAX_WIDTH, round(rgb.height * CUSTOM_MAX_WIDTH / rgb.width)))
    out = io.BytesIO()
    rgb.save(out, "JPEG", quality=88)
    return out.getvalue()


def _default_crop(width: int, height: int) -> dict[str, float]:
    """Return the largest centred 3 : 2 part of a photo in fractions (what the stage shows)."""
    if width / height > PHOTO_ASPECT:
        w = height * PHOTO_ASPECT / width
        return {"x": _round4((1 - w) / 2), "y": 0.0, "w": _round4(w), "h": 1.0}
    h = width / PHOTO_ASPECT / height
    return {"x": 0.0, "y": _round4((1 - h) / 2), "w": 1.0, "h": _round4(h)}


def _crop_jpeg(source: Path | io.BytesIO, crop: dict[str, float]) -> bytes:
    """Return the cropped part of an image as the JPEG the stage shows (blocking)."""
    with Image.open(source) as img:
        w, h = img.size
        box = (
            round(crop["x"] * w),
            round(crop["y"] * h),
            round((crop["x"] + crop["w"]) * w),
            round((crop["y"] + crop["h"]) * h),
        )
        part = img.convert("RGB").crop(box)
    out = io.BytesIO()
    part.save(out, "JPEG", quality=88)
    return out.getvalue()


def _recut(folder: Path, background_id: str, crop: dict[str, float]) -> None:
    """Cut the background the stage shows out of its original again (blocking).

    An own photo stored before originals were kept has none: its file becomes the original.
    """
    shown = folder / f"{background_id}.jpg"
    original = folder / f"{background_id}.orig.jpg"
    if not original.is_file():
        _write(original, shown.read_bytes())
    _write(shown, _crop_jpeg(original, crop))


def _store_files(folder: Path, background_id: str, jpeg: bytes) -> dict[str, float]:
    """Write a prepared photo and its default crop; return the crop (blocking).

    Both JPEGs are made in memory first and written by rename, so a full disk or a crash never
    leaves a cut file. When the crop cannot be written, the previous original comes back (or the
    new one goes), so the original and the crop never belong to two photos.
    """
    with Image.open(io.BytesIO(jpeg)) as img:
        crop = _default_crop(*img.size)
    shown = _crop_jpeg(io.BytesIO(jpeg), crop)
    folder.mkdir(parents=True, exist_ok=True)
    free = shutil.disk_usage(folder).free
    if free - len(jpeg) - len(shown) < DISK_RESERVE_BYTES:
        raise DiskFullError(f"Only {free} bytes free, wall photos keep a reserve")
    original = folder / f"{background_id}.orig.jpg"
    previous = original.read_bytes() if original.is_file() else None
    _write(original, jpeg)
    try:
        _write(folder / f"{background_id}.jpg", shown)
    except BaseException:
        if previous is None:
            original.unlink(missing_ok=True)
        else:
            with suppress(OSError):
                _write(original, previous)
        raise
    return crop


def _write(path: Path, data: bytes) -> None:
    """Write a wall photo file whole or not at all; a full disk raises DiskFullError."""
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        write_atomic(path, data)
    except OSError as err:
        if err.errno == errno.ENOSPC:
            raise DiskFullError(f"No room to write {path.name}") from err
        raise


def _unlink(path: Path) -> None:
    path.unlink(missing_ok=True)
