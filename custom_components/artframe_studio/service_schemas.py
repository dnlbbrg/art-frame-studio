"""Input schemas of the Art Frame Studio actions."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from homeassistant.helpers import config_validation as cv, selector
import probatio

from .const import MAX_TEMPORARY_SECONDS, ROTATION_MAX_MINUTES, ROTATION_MIN_MINUTES, TITLE_MAX
from .models_schedule import ORDERS

MAX_TEMPORARY = timedelta(seconds=MAX_TEMPORARY_SECONDS)

TARGET = {**cv.TARGET_FIELDS, probatio.Optional("place_id"): str}
IMAGE_KEYS = ("image_id", "media_content_id", "url")
FIT = probatio.In(["cover", "contain"])
TIME = probatio.All(cv.time, lambda value: value.strftime("%H:%M"))
# The action editor's media picker sends {media_content_id, media_content_type}, YAML a plain id.
MEDIA_ID = probatio.Any(
    str,
    probatio.All(
        selector.MediaSelector({"accept": ["image/*"]}), lambda value: value["media_content_id"]
    ),
)


def _whole_minutes(value: Any) -> int:
    """Accept 30, 30.0 and "30"; refuse 30.5 instead of cutting it to 30."""
    try:
        number = float(value)
    except (TypeError, ValueError) as err:
        raise probatio.Invalid("interval_minutes must be a number of minutes") from err
    if not number.is_integer():
        raise probatio.Invalid("interval_minutes must be whole minutes")
    return int(number)


def _image_source(extra: dict[Any, Any]) -> probatio.Schema:
    return probatio.Schema(
        probatio.All(
            {
                **TARGET,
                probatio.Optional("image_id"): str,
                probatio.Optional("media_content_id"): MEDIA_ID,
                probatio.Optional("url"): str,
                probatio.Optional("fit", default="cover"): FIT,
                **extra,
            },
            probatio.ExactlyOne(*IMAGE_KEYS),
        )
    )


SHOW_IMAGE_SCHEMA = _image_source({})
SHOW_TEMPORARILY_SCHEMA = _image_source(
    {
        probatio.Required("duration"): probatio.All(
            cv.positive_time_period, probatio.Range(min=timedelta(seconds=10), max=MAX_TEMPORARY)
        )
    }
)
SHOW_RANDOM_SCHEMA = probatio.Schema(
    {**TARGET, probatio.Required("album_id"): str, probatio.Optional("fit", default="cover"): FIT}
)
TARGET_ONLY_SCHEMA = probatio.Schema(TARGET)
IMPORT_SCHEMA = probatio.Schema(
    probatio.All(
        {
            probatio.Optional("media_content_id"): MEDIA_ID,
            probatio.Optional("url"): str,
            probatio.Optional("album_id"): str,
            probatio.Optional("title"): probatio.All(str, probatio.Length(max=TITLE_MAX)),
        },
        probatio.ExactlyOne("media_content_id", "url"),
    )
)
START_ROTATION_SCHEMA = probatio.Schema(
    {
        **TARGET,
        probatio.Required("album_id"): str,
        probatio.Optional("interval_minutes", default=60): probatio.All(
            _whole_minutes, probatio.Range(min=ROTATION_MIN_MINUTES, max=ROTATION_MAX_MINUTES)
        ),
        probatio.Optional("order", default="shuffle"): probatio.In(ORDERS),
        probatio.Inclusive("quiet_hours_start", "quiet_hours"): TIME,
        probatio.Inclusive("quiet_hours_end", "quiet_hours"): TIME,
    }
)
SLEEP_SCHEMA = probatio.Schema({**TARGET, probatio.Optional("until"): cv.datetime})
DELETE_SCHEMA = probatio.Schema(
    probatio.All(
        {
            **TARGET,
            probatio.Optional("which"): probatio.In(["oldest", "newest", "random"]),
            probatio.Optional("image_id"): cv.string,
        },
        probatio.ExactlyOne("which", "image_id"),
    )
)
