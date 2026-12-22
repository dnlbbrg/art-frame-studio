"""One place for every store's version and its data migrations.

Each store has a major and a minor version here. A minor bump is a change an older
version can still read; its migration is a pure function of the stored data, run once by
Home Assistant's ``Store`` when it loads data with an older minor version. A file written
by a newer major version (after a downgrade) raises ``UnsupportedStorageVersionError``;
the setup turns that into a repair instead of a crash.

A change an older version cannot survive needs a major bump, so that version stops at its
first read and overwrites nothing. A major bump here is such a guard: the data keeps its
layout and the migration from the older major is the minor migration of the same name.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any, Final

from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store

from .const import DOMAIN
from .storage_rotations import migrate_rotation_1_3

# Migrates the data of one store from an older minor version: (old_minor, data) -> data.
Migration = Callable[[int, Any], Any]

# Names that are a prefix: one file per frame, the slug follows.
PER_FRAME_PREFIXES: Final = ("deliveries_", "frame_sync_")

# Store name -> (major, minor). Bump the minor with a migration below. Bump the major only
# to make an older version refuse the file; the older versions then do not start.
#
# Released 0.1.7 reads (1, 1) frame_settings and (1, 2) rotations. It cannot read the
# rotations of this version (no `windows`) and, once it fails there, its shutdown empties
# every deliveries file, because that happens after its queues exist but before they load.
# frame_settings is the first store 0.1.7 reads (it holds the saved frame list of every
# good start, so the file exists on every install), before any queue is built: the major 2
# there stops it with its repair. rotations gets the same major as a second guard.
STORE_VERSIONS: Final[dict[str, tuple[int, int]]] = {
    "app_tokens": (1, 1),
    "battery_readings": (1, 1),
    "deliveries_": (1, 1),
    "frame_dedupe": (1, 1),
    "frame_settings": (2, 1),
    "frame_sync_": (1, 1),
    "frame_sync_downloads": (1, 1),
    "insights": (1, 1),
    "library_index": (1, 2),
    "library_tidy": (1, 1),
    "offline_since": (1, 1),
    "limiter": (1, 2),
    "places": (1, 2),
    "presence": (1, 1),
    "rotations": (2, 3),
    "shown_since": (1, 1),
    # The quiet hours move into sleep plans is no data-only migration (it reads and
    # rewrites the rotation store); the stored "migrated_quiet_hours" flag marks it.
    "sleep": (1, 1),
}

# Fallback names a place was stored with before it got the default_name marker.
LEGACY_DEFAULT_NAMES: Final = ("All frames", "Alle Rahmen")


def version_of(name: str) -> tuple[int, int]:
    """Return (major, minor) of a store name, per-frame names by their prefix."""
    if name in STORE_VERSIONS:
        return STORE_VERSIONS[name]
    for prefix in PER_FRAME_PREFIXES:
        if name.startswith(prefix) and name != "frame_sync_downloads":
            return STORE_VERSIONS[prefix]
    raise KeyError(name)


def _migrate_limiter(old_minor: int, data: Any) -> Any:
    """1.1 -> 1.2: a day stored with only a total gets it as status reads (mostly were)."""
    if (
        old_minor < 2
        and isinstance(data, dict)
        and not isinstance(data.get("by_kind"), dict)
        and "used" in data
    ):
        data = {**data, "by_kind": {"status": int(data.get("used") or 0)}}
    return data


def _migrate_places(old_minor: int, data: Any) -> Any:
    """1.1 -> 1.2: mark literal default names, and give name-only backgrounds a dict.

    Only a place stored before default_name existed can carry a fallback name; once the key
    is stored, a place with that name is one the user named so, and it keeps the name.
    """
    if old_minor >= 2 or not isinstance(data, dict):
        return data
    places = data.get("places")
    if isinstance(places, list):
        data = {
            **data,
            "places": [
                {**p, "name": "", "default_name": True}
                if isinstance(p, dict)
                and "default_name" not in p
                and p.get("name") in LEGACY_DEFAULT_NAMES
                else p
                for p in places
            ],
        }
    backgrounds = data.get("backgrounds")
    if isinstance(backgrounds, dict):
        data = {
            **data,
            "backgrounds": {
                bid: value if isinstance(value, dict) else {"name": value}
                for bid, value in backgrounds.items()
            },
        }
    return data


def _migrate_rotations(old_minor: int, data: Any) -> Any:
    """1.1 -> 1.2: source, album_ids, mode and replaces_place. 1.2 -> 1.3: rules and conditions.

    Both keep the behaviour: the windows become weekly rules, `only_when` an entity condition.
    """
    if old_minor >= 3 or not isinstance(data, dict) or not isinstance(data.get("rotations"), list):
        return data
    rotations = data["rotations"]
    if old_minor < 2:
        rotations = [
            {
                "source": "albums",
                "album_ids": [r["album_id"]] if r.get("album_id") else [],
                "mode": "rotate",
                "replaces_place": False,
                **r,
            }
            if isinstance(r, dict)
            else r
            for r in rotations
        ]
    return {
        **data,
        "rotations": [migrate_rotation_1_3(r) if isinstance(r, dict) else r for r in rotations],
    }


def _migrate_library_index(old_minor: int, data: Any) -> Any:
    """1.1 -> 1.2: the index gains the pairs kept apart and the journal of merges in flight."""
    if old_minor >= 2 or not isinstance(data, dict):
        return data
    return {"apart": [], "merging": {}, **data}


MIGRATIONS: Final[dict[str, Migration]] = {
    "library_index": _migrate_library_index,
    "limiter": _migrate_limiter,
    "places": _migrate_places,
    "rotations": _migrate_rotations,
}


class VersionedStore(Store[Any]):
    """A ``Store`` whose version comes from ``STORE_VERSIONS`` and that runs its migration."""

    def __init__(
        self,
        hass: HomeAssistant,
        name: str,
        *,
        key: str | None = None,
        atomic_writes: bool = False,
        private: bool = False,
    ) -> None:
        """Create the store ``artframe_studio.<name>`` (or ``key``) at its current version."""
        major, minor = version_of(name)
        super().__init__(
            hass,
            major,
            key or f"{DOMAIN}.{name}",
            private=private,
            atomic_writes=atomic_writes,
            minor_version=minor,
        )
        self.name = name

    async def _async_migrate_func(
        self, old_major_version: int, old_minor_version: int, old_data: Any
    ) -> Any:
        """Run this store's minor migration; an older major has the same layout (see above)."""
        if old_major_version > self.version:
            raise NotImplementedError
        prefix = next((p for p in PER_FRAME_PREFIXES if self.name.startswith(p)), self.name)
        migrate = MIGRATIONS.get(prefix)
        return migrate(old_minor_version, old_data) if migrate else old_data


__all__ = [
    "LEGACY_DEFAULT_NAMES",
    "MIGRATIONS",
    "STORE_VERSIONS",
    "VersionedStore",
    "version_of",
]
