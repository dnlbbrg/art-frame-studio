"""The repair that names a frame without a connection for more than a day.

A sleeping frame still counts as online in the cloud, so a day offline means an empty battery or no
Wi-Fi. Pictures keep going to the cloud meanwhile, so without this notice a slideshow looks healthy
while the frame shows the same picture for days.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import issue_registry as ir
from homeassistant.util import dt as dt_util

from .const import DOMAIN
from .repairs import _create_issue, learn_more_url
from .runtime import ArtFrameConfigEntry, ArtFrameRuntime

ISSUE_FRAME_OFFLINE = "frame_offline"
OFFLINE_NOTICE_AFTER = timedelta(days=1)


def frame_offline_issue_id(device_id: str) -> str:
    """Issue id of the "frame is offline" repair of one frame."""
    return f"{ISSUE_FRAME_OFFLINE}_{device_id}"


def _day(hass: HomeAssistant, when: datetime) -> str:
    """Write a day the way the system language does."""
    day = dt_util.as_local(when)
    if hass.config.language.startswith("de"):
        return f"{day:%d.%m.%Y}"
    return f"{day.day} {day:%B %Y}"


@callback
def async_start_offline_repairs(
    hass: HomeAssistant, entry: ArtFrameConfigEntry, runtime: ArtFrameRuntime
) -> None:
    """Keep one repair per frame that is offline for a day; it goes once the frame is back."""
    # A frame that left the account while it was offline would keep its notice for good.
    known = {frame_offline_issue_id(device_id) for device_id in runtime.frames}
    for domain, issue_id in list(ir.async_get(hass).issues):
        ours = domain == DOMAIN and issue_id.startswith(f"{ISSUE_FRAME_OFFLINE}_")
        if ours and issue_id not in known:
            ir.async_delete_issue(hass, DOMAIN, issue_id)

    def follow(device_id: str) -> None:
        coordinator = runtime.coordinators[device_id]

        @callback
        def sync() -> None:
            status = coordinator.data
            if status is None or not coordinator.last_update_success:
                return  # the cloud did not answer, which says nothing about the frame
            since = status.offline_since
            if since is None or status.observed_at - since < OFFLINE_NOTICE_AFTER:
                ir.async_delete_issue(hass, DOMAIN, frame_offline_issue_id(device_id))
                return
            _create_issue(
                hass,
                frame_offline_issue_id(device_id),
                is_fixable=False,
                severity=ir.IssueSeverity.WARNING,
                translation_key=ISSUE_FRAME_OFFLINE,
                learn_more_url=learn_more_url(ISSUE_FRAME_OFFLINE),
                translation_placeholders={
                    "frame": runtime.frames[device_id].name,
                    "since": _day(hass, since),
                },
            )

        entry.async_on_unload(coordinator.async_add_listener(sync))
        sync()

    for device_id in runtime.frames:
        follow(device_id)
