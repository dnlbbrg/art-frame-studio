"""Budget constants and pure load estimates of the request limiter."""

from __future__ import annotations

from datetime import date, timedelta
from zoneinfo import ZoneInfo

from homeassistant.util import dt as dt_util

from ..local_zone import local_zone
from ..models_schedule import Rotation
from ..time_rules_zone import busiest_day

ACCOUNT_DAILY_LIMIT = 10000
HISTORY_DAYS = 7
WARNING_PERCENT = 85
NOTIFY_INTERVAL = timedelta(seconds=1)
RATE_WINDOW = timedelta(hours=1)
COUNTED_KINDS = ("status", "command", "confirm")

ACTIVE_WINDOW = timedelta(minutes=10)
INTERVAL_ACTIVE = timedelta(minutes=5)
INTERVAL_CALM = timedelta(minutes=15)
INTERVAL_TIGHT = timedelta(minutes=30)
TIGHT_FRACTION = 0.7
HEAVY_FRACTION = 0.8
# A 401 counts as the account limit only for a token that worked this recently.
TRUSTED_FOR = timedelta(hours=24)
# The account limit resets at local midnight; a 401 that outlives it plus this buffer is real.
BLOCK_BUFFER = timedelta(minutes=30)
# Local waits after the 1st and 2nd refusal without Retry-After; the 3rd waits for midnight.
REFUSAL_STEPS = (timedelta(minutes=15), timedelta(hours=1))
# One rotation step: a status read, the upload, the confirmation polls and the delete of
# the image it replaces. The most a change usually costs, not a hard limit: a second upload
# after the cloud passed one over (delivery_resend) and upload retries come on top. They are
# rare, so the estimates leave them out.
CALLS_PER_ROTATION = 1 + 1 + 8 + 1
# One step on the frame's own pictures: the next command, the status poll right after it and
# the regular poll the shorter interval after a command adds (the upload path counts it too).
CALLS_PER_STEP = 1 + 1 + 1
SAVE_DELAY = 10
# Idle status polls of one frame a day at the calm interval.
IDLE_POLLS_PER_FRAME = 24 * 60 // int(INTERVAL_CALM.total_seconds() // 60)
# The private app API has no published limit; stay far below anything that looks abusive.
APP_DAILY_SOFT_CAP = 1000
# Four idle frames listed every quarter of an hour stay below this pace, so a day stays far from
# the cap; a busier one lists less often.
APP_CALLS_PER_HOUR = 20
# After the app API answers 429 or 5xx, leave it alone for this long.
APP_BLOCK = timedelta(minutes=15)


def calls_per_change(rotation: Rotation) -> int:
    """Return the requests one change costs: 3 for the frame source, else 11."""
    return CALLS_PER_STEP if rotation.source == "frame" else CALLS_PER_ROTATION


def changes_upper_bound(rotation: Rotation, today: date, zone: ZoneInfo) -> int:
    """Return the changes of the busiest day the interval and the rules allow, sleep ignored.

    Conditions count as always holding: an upper bound, never an underestimate.
    """
    return busiest_day(
        rotation.rules, max(rotation.interval_minutes, 1), rotation.outside, today, zone
    )[1]


def peak_day(rotation: Rotation, today: date, zone: ZoneInfo) -> date:
    """Return the local day `changes_upper_bound` counts."""
    return busiest_day(
        rotation.rules, max(rotation.interval_minutes, 1), rotation.outside, today, zone
    )[0]


class LoadEstimates:
    """Daily call estimates of idle polls and rotations, and the app calls left today."""

    _app_calls: int

    def app_calls_left(self) -> int:
        """Return the app API calls left today, the last known count right after midnight."""
        return max(0, APP_DAILY_SOFT_CAP - self._app_calls)

    def app_calls_ahead(self) -> bool:
        """Return True while today's app calls run ahead of an even pace over the day."""
        now = dt_util.now()
        return self._app_calls > APP_CALLS_PER_HOUR * (now.hour + now.minute / 60 + 1)

    @staticmethod
    def base_load(frames: int) -> int:
        """Estimate the idle status polls of ``frames`` frames in one day (calm interval)."""
        return frames * IDLE_POLLS_PER_FRAME

    @staticmethod
    def rotation_load(
        rotations: list[Rotation],
        frames: int,
        today: date | None = None,
        zone: ZoneInfo | None = None,
    ) -> int:
        """Estimate daily calls if every running rotation runs on ``frames`` frames.

        One change is a status read, the upload, the confirmation polls and the delete of
        the image it replaces (three calls for a step on the frame's own pictures). A rotation
        with rules counts its busiest day, plus the change at each opening; sleep, conditions
        and the battery dwell are ignored: the changes are an upper bound, the calls of one are the
        usual most (see CALLS_PER_ROTATION). A static rotation costs nothing.
        The day is Home Assistant's today and its zone unless the caller passes them.
        """
        today = today or dt_util.now().date()
        zone = zone or local_zone()
        return sum(
            changes_upper_bound(r, today, zone) * calls_per_change(r) * frames
            for r in rotations
            if r.runs
        )

    def projected(self, rotations: list[Rotation], frames: int) -> int:
        """Estimate the day's calls: idle polls of ``frames`` frames plus the rotations on them."""
        return self.base_load(frames) + self.rotation_load(rotations, frames)
