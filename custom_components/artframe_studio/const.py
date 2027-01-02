"""Constants for Art Frame Studio."""

from __future__ import annotations

from datetime import timedelta
from typing import Final

DOMAIN: Final = "artframe_studio"
NAME: Final = "Art Frame Studio"

CONF_TOKEN: Final = "token"
CONF_SECRET: Final = "secret"
CONF_APP_EMAIL: Final = "app_email"
CONF_APP_PASSWORD: Final = "app_password"
CONF_DAILY_SHARE: Final = "daily_share"

DEFAULT_DAILY_SHARE: Final = 5000
MIN_DAILY_SHARE: Final = 1000
MAX_DAILY_SHARE: Final = 9500
# The share moves in whole hundreds: the options flow and the panel's set_share refuse the rest.
SHARE_STEP: Final = 100
BUDGET_RESERVE: Final = 500

STORAGE_DIR: Final = "artframe_studio"
STORAGE_VERSION: Final = 1

VARIANT_PORTRAIT: Final = (1200, 1600)
VARIANT_LANDSCAPE: Final = (1600, 1200)
# The SwitchBot cloud refuses an uploadImage body above 1 MiB with HTTP 413 (measured 2026-12-11 on
# Gen 1 and Gen 2); 650,000 bytes is a body of 866,777.
MAX_VARIANT_BYTES: Final = 650_000
MAX_UPLOAD_BYTES: Final = 40_000_000
MAX_UPLOAD_PIXELS: Final = 80_000_000
# Pixels the server decodes at the same time (fit_intake and prepare_variant cost about 8 bytes
# per source pixel, so 48 MP is about 400 MB above the interpreter; the thumbnail and the large
# view shrink before they copy, and wait for the same budget). The browser keeps its three
# parallel transfers.
DECODE_BUDGET_PIXELS: Final = 48_000_000
# shortcut: policy values, not measured on a Pi; raise them if owners with large disks get warned
# too early.
DISK_RESERVE_BYTES: Final = 1_000_000_000
STORAGE_WARN_FREE_BYTES: Final = 5_000_000_000
BACKUP_WARN_BYTES: Final = 10_000_000_000
# 3: the white mat became true white (255, 255, 255; it was the warm 250, 250, 247),
# so variants cached before re-render under new keys. 4: uploads go out upright at every
# mounting (the cloud turns them), the half turn at 90 and 180 degrees is gone. 5: colour
# profiles are converted to sRGB, transparency is flattened onto white, 16-bit grey is scaled,
# and a blurred border no longer carries the picture's JPEG comment (imaging_color); the mat is
# an equal border and white whatever the fit background is, a zoomed crop keeps its zoom inside a
# mat, straightened or keystoned crops are reduced before the transform.
PROCESSING_VERSION: Final = 5
# Version of the library tidy a picture was processed at (models.LibraryImage.tidy); a picture at
# this version is never re-encoded again.
TIDY_VERSION: Final = 1

CONFIRM_SCHEDULE: Final = (10, 20, 30, 45, 60, 90, 120, 180)
CONFIRM_JITTER: Final = 0.15
# A confirming delivery ends at the latest this long after confirming began, counted on the
# wall clock and persisted, so a restart or a hung poll can never extend the wait.
CONFIRM_DEADLINE_SECONDS: Final = 300
# A frame that fetches an uploaded picture only when it wakes (capabilities.fetches_on_wake) keeps
# its delivery confirming, without any poll of its own, past CONFIRM_DEADLINE_SECONDS. The wait
# ends at the latest this long after confirming began (a wake rhythm may end it earlier). 2 h is
# the longest gap between two wakes the battery model accepts as a rhythm (battery_store).
WAKE_WAIT_CAP_SECONDS: Final = 2 * 60 * 60
# The cloud reported an upload as failed (its own storage was down), or gave no clear answer and
# the album does not hold the picture after the pause: the same upload is tried again after each
# of these pauses in seconds, then the delivery fails.
UPLOAD_RETRY_PAUSES: Final = (15, 45)
# One confirmation poll never waits longer than this.
CONFIRM_POLL_TIMEOUT_SECONDS: Final = 45
# One library read, variant render or album listing while confirming never waits longer than this.
CONFIRM_STEP_TIMEOUT_SECONDS: Final = 60
DHASH_MAX_DISTANCE: Final = 6
# A pixel this close to the bar colour (0 to 255 per channel) counts as bar when comparing pictures.
BAR_TOLERANCE: Final = 24
# Pixels the content box of a picture is stepped in, away from the ringing at its edge.
BAR_INSET: Final = 8
# A delivery that waits this long behind another one for the same frame expires. A frame being
# offline or asleep never holds or expires one: the cloud takes the upload and the frame shows it
# at its next wake.
DELIVERY_EXPIRY_MINUTES: Final = 30
# REPLACED, or a restore dropped as overtaken, needs this many polls in a row of other content.
REPLACED_POLLS: Final = 2
# A restore that failed is tried again this many times, this many seconds apart (longer when the
# cloud named a wait); a stray status report at the end of a temporary show is looked at again after
# RESTORE_RECHECK_SECONDS.
RESTORE_RETRIES: Final = 3
RESTORE_RETRY_SECONDS: Final = 300
RESTORE_RECHECK_SECONDS: Final = 30
# A frame turned between portrait and landscape gets its picture again once no further turn came
# for this long (the wall view turns a frame step by step).
TURN_SETTLE_SECONDS: Final = 10
HISTORY_LENGTH: Final = 50
TRASH_RETENTION_DAYS: Final = 30

# Longest text the panel and the actions accept. Longer input is refused, never cut.
TITLE_MAX: Final = 120
DESCRIPTION_MAX: Final = 2000
TAG_MAX: Final = 40
TAGS_MAX: Final = 50
ALBUM_NAME_MAX: Final = 60
PLACE_NAME_MAX: Final = 60
BACKGROUND_NAME_MAX: Final = 80
QUERY_MAX: Final = 200
# Albums one image can be in.
ALBUMS_MAX: Final = 100
# The picture adjustments the imaging pipeline knows.
ADJUSTMENT_KEYS: Final = ("brightness", "contrast", "saturation")
LIMITS: Final = {
    "title": TITLE_MAX,
    "description": DESCRIPTION_MAX,
    "tag": TAG_MAX,
    "tags": TAGS_MAX,
    "album_name": ALBUM_NAME_MAX,
    "place_name": PLACE_NAME_MAX,
    "background_name": BACKGROUND_NAME_MAX,
    "query": QUERY_MAX,
    "albums": ALBUMS_MAX,
}
ALBUM_FRESHNESS_SECONDS: Final = 60
FRAME_ALBUM_LIMIT: Final = 10

# Longest temporary show on every path (service and panel): the panel offers up to midnight.
MAX_TEMPORARY_SECONDS: Final = 24 * 3600
# The minutes between two slideshow changes the entity and the action accept: the dwell floor
# and a week, the longest the panel plans for.
ROTATION_MIN_MINUTES: Final = 15
ROTATION_MAX_MINUTES: Final = 7 * 24 * 60
# Repeating time rules one slideshow may hold; the other limits of a rule live in time_rules.py.
RULES_MAX: Final = 10
# A "nobody home" test holds once every counted person has been away this long without a break.
AWAY_AFTER: Final = timedelta(minutes=15)
# The kinds of entity the condition picker offers; validation accepts any other domain but person.
CONDITION_DOMAINS: Final = ("input_boolean", "binary_sensor", "switch", "schedule")

PRIORITY_MANUAL: Final = 10
PRIORITY_AUTOMATION: Final = 5
PRIORITY_SCHEDULE: Final = 0

EVENT_IMAGE_SHOWN: Final = f"{DOMAIN}_image_shown"
EVENT_DELIVERY_FINISHED: Final = f"{DOMAIN}_delivery_finished"
EVENT_SLEEP_STARTED: Final = f"{DOMAIN}_sleep_started"
EVENT_SLEEP_ENDED: Final = f"{DOMAIN}_sleep_ended"
EVENT_SEND_HELD: Final = f"{DOMAIN}_send_held"

PANEL_URL_PATH: Final = "artframe-studio"
PANEL_COMPONENT: Final = "artframe-studio-panel"
STATIC_URL: Final = "/artframe_studio_static"

# Source key of images backed up from a frame's own album (library view "imports").
FRAME_IMPORT_SOURCE = "frame_import"

# Source key of the pictures shipped with the integration and added on first setup (starter.py).
STARTER_SOURCE = "starter"

# Copying frame pictures into the library (frame_sync.py): pause between background
# downloads, the daily download cap across all frames and the retry after a failure.
FRAME_SYNC_PAUSE_SECONDS: Final = 3
FRAME_SYNC_DAILY_DOWNLOADS: Final = 200
FRAME_SYNC_RETRY_SECONDS: Final = 900

# Refusals a step of a multi-frame action can raise after an earlier frame is done. Each has an
# exceptions text `<key>_some_done` that names the frames done and not done (services.py).
SOME_DONE_REFUSALS: Final = frozenset(
    {
        "backup_failed",
        "disk_full",
        "image_in_trash",
        "image_not_found",
        "cannot_receive",
        "not_loaded",
        "picture_kept",
        "only_kept",
        "keep_limit",
        "keep_too_late",
    }
)
