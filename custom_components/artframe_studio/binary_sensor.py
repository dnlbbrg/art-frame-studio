"""Binary sensor platform: is the frame online, is it asleep.

The service device has the cloud connection and, with an app account, its login problem.
"""

from __future__ import annotations

from homeassistant.components.binary_sensor import BinarySensorDeviceClass, BinarySensorEntity
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.util import dt as dt_util

from .api.errors import ApiBudgetError
from .entity import (
    ArtFrameConfigEntry,
    ArtFrameEntity,
    ArtFrameHubEntity,
    FrameRuntime,
    async_setup_frame_entities,
)
from .models import Capability
from .runtime import SIGNAL_CHANGED


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ArtFrameConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    """Set up the online and asleep sensors of every frame and those of the service device."""
    async_setup_frame_entities(
        entry, async_add_entities, lambda e, rt: [Online(e, rt), Asleep(e, rt)]
    )
    hub: list[BinarySensorEntity] = [CloudConnection(entry)]
    if entry.runtime_data.app_connection != "none":
        hub.append(AppLogin(entry))
    async_add_entities(hub)


class Online(ArtFrameEntity, BinarySensorEntity):
    """Whether a picture can reach the frame: the cloud calls it online or Bluetooth reaches it."""

    _attr_device_class = BinarySensorDeviceClass.CONNECTIVITY

    def __init__(self, entry: ArtFrameConfigEntry, frame_rt: FrameRuntime) -> None:
        """Initialize the sensor."""
        super().__init__(entry, frame_rt, "online", Capability.ONLINE_STATUS)

    @property
    def is_on(self) -> bool | None:
        """Return True when online, None when the status does not say."""
        return self.status.online


class Asleep(ArtFrameEntity, BinarySensorEntity):
    """Whether sleep keeps the frame from getting scheduled changes right now."""

    def __init__(self, entry: ArtFrameConfigEntry, frame_rt: FrameRuntime) -> None:
        """Initialize the sensor."""
        super().__init__(entry, frame_rt, "asleep")
        self.sleep = entry.runtime_data.scheduler.sleep

    async def async_added_to_hass(self) -> None:
        """Follow the sleep manager."""
        await super().async_added_to_hass()
        self.async_on_remove(self.sleep.async_add_listener(self._handle_any))

    @property
    def available(self) -> bool:
        """Sleep is local, so the sensor works while the cloud cannot be reached."""
        return True

    @property
    def is_on(self) -> bool:
        """Return True while any source keeps the frame asleep."""
        return self.sleep.asleep(self.device_id, dt_util.now())

    @property
    def extra_state_attributes(self) -> dict[str, object]:
        """Name the sources, the plans among them and the wake time."""
        reason = self.sleep.reason(self.device_id, dt_util.now())
        return {
            "reason": list(reason.kinds) if reason else [],
            "plan_ids": list(reason.plan_ids) if reason else [],
            "until": reason.until.isoformat() if reason and reason.until else None,
        }


class CloudConnection(ArtFrameHubEntity, BinarySensorEntity):
    """Whether the last status reads reached the SwitchBot cloud.

    It follows the frame coordinators, whose polling the library sync keeps running for the
    whole entry anyway, so listening here adds no request.
    """

    _attr_device_class = BinarySensorDeviceClass.CONNECTIVITY
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, entry: ArtFrameConfigEntry) -> None:
        """Initialize the sensor."""
        super().__init__(entry, "cloud")

    async def async_added_to_hass(self) -> None:
        """Follow every frame's coordinator."""
        await super().async_added_to_hass()
        for frame_rt in self.runtime.handles():
            self.async_on_remove(frame_rt.coordinator.async_add_listener(self._handle_any))

    @property
    def is_on(self) -> bool | None:
        """Return True when a frame's last read succeeded, None without an answer to judge."""
        coordinators = [h.coordinator for h in self.runtime.handles()]
        if any(c.last_update_success for c in coordinators):
            return True
        # A used up budget stops the reads; that says nothing about the connection.
        # shortcut: a coordinator tells its listeners only when success flips, so a failure
        # that changes its reason (network, then budget) shows at the next flip, upgrade if
        # the sensor is used to tell the two apart.
        if all(
            isinstance(getattr(c.last_exception, "__cause__", None), ApiBudgetError)
            for c in coordinators
        ):
            return None
        return False


class AppLogin(ArtFrameHubEntity, BinarySensorEntity):
    """On while the SwitchBot app account needs a new login (albums are off until then)."""

    _attr_device_class = BinarySensorDeviceClass.PROBLEM
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, entry: ArtFrameConfigEntry) -> None:
        """Initialize the sensor."""
        super().__init__(entry, "app_login")

    async def async_added_to_hass(self) -> None:
        """Follow the app login changes the panel is told about."""
        await super().async_added_to_hass()
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_CHANGED, self._on_changed))

    @callback
    def _on_changed(self, kind: str, _detail: object = None) -> None:
        if kind == "app_auth":
            self.async_write_ha_state()

    @property
    def is_on(self) -> bool:
        """Return True while the login must be renewed."""
        return self.runtime.app_connection == "needs_login"
