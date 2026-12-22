"""Known gaps of the picture comparison, each a strict expected failure."""

from __future__ import annotations

from PIL import Image
import pytest

from custom_components.artframe_studio.imaging_compare import same_image
from tests.test_imaging_combinations import encode


@pytest.mark.xfail(strict=True, reason="dHash bits of a pale, smooth picture flip with JPEG noise")
def test_p4_same_image_misses_a_pale_smooth_picture() -> None:
    """Known gap: a picture without contours is not recognised after a strong recompression."""
    small = Image.new("RGB", (3, 3))
    small.putdata(
        [
            (164, 210, 171),
            (183, 203, 159),
            (165, 191, 197),
            (196, 198, 170),
            (211, 183, 160),
            (179, 202, 160),
            (198, 178, 191),
            (183, 191, 189),
            (193, 204, 203),
        ]
    )
    photo = small.resize((480, 640), Image.Resampling.BICUBIC)
    assert same_image(encode(photo, "PNG"), encode(photo, "JPEG", quality=60))
