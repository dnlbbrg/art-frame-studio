"""Removal of every store the integration wrote, when the entry is deleted."""

from __future__ import annotations

from pathlib import Path
import re
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers.storage import Store

from .const import DOMAIN, STORAGE_VERSION
from .runtime import ArtFrameConfigEntry
from .storage import VersionedStore
from .store_data import stored_dict

# Every store the integration writes, without the per-frame ones (``<name>_<slug>``).
STORE_NAMES = (
    "app_tokens",
    "battery_readings",
    "frame_dedupe",
    "frame_settings",
    "frame_sync_downloads",
    "insights",
    "library_index",
    "library_tidy",
    "offline_since",
    "limiter",
    "places",
    "presence",
    "rotations",
    "shown_since",
    "sleep",
)
PER_FRAME_STORES = ("deliveries", "frame_sync")


async def _async_remove_stores(hass: HomeAssistant, entry: ArtFrameConfigEntry) -> None:
    """Delete every ``artframe_studio.*`` store; the library folder with the images stays.

    Per-frame stores are found by the frames the registry and the stores still know, and by
    the files in ``.storage`` (whatever a frame that left long ago wrote).
    """
    device_ids: set[str] = set()
    for device in dr.async_entries_for_config_entry(dr.async_get(hass), entry.entry_id):
        device_ids.update(i for d, i in device.identifiers if d == DOMAIN)
    for name in ("frame_settings", "shown_since"):
        store = VersionedStore(hass, name)
        device_ids.update(stored_dict(await store.async_load(), store.key))
    keys = {f"{DOMAIN}.{name}" for name in STORE_NAMES}
    for device_id in device_ids:
        slug = re.sub(r"[^a-z0-9]+", "_", device_id.lower())
        keys.update(f"{DOMAIN}.{name}_{slug}" for name in PER_FRAME_STORES)
    keys.update(await hass.async_add_executor_job(_stored_keys, Path(hass.config.path(".storage"))))
    for key in sorted(keys):
        await Store[dict[str, Any]](hass, STORAGE_VERSION, key).async_remove()


def _stored_keys(directory: Path) -> set[str]:
    """Return the keys of the integration's store files in ``.storage``."""
    try:
        return {p.name for p in directory.glob(f"{DOMAIN}.*") if p.is_file()}
    except OSError:
        return set()
