"""services.yaml against the action schemas: every action is described with the fields it takes."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from homeassistant.helpers import config_validation as cv
import yaml

from custom_components.artframe_studio import services, services_keep, services_tidy
from tests.test_services_combinations import ALL_SERVICES

TARGET_KEYS = {str(k) for k in cv.TARGET_FIELDS}
SCHEMAS: dict[str, Any] = {
    "show_image": services.SHOW_IMAGE_SCHEMA,
    "show_random": services.SHOW_RANDOM_SCHEMA,
    "show_temporarily": services.SHOW_TEMPORARILY_SCHEMA,
    "restore": services.TARGET_ONLY_SCHEMA,
    "next": services.TARGET_ONLY_SCHEMA,
    "previous": services.TARGET_ONLY_SCHEMA,
    "import_media": services.IMPORT_SCHEMA,
    "sleep": services.SLEEP_SCHEMA,
    "wake": services.TARGET_ONLY_SCHEMA,
    "start_rotation": services.START_ROTATION_SCHEMA,
    "stop_rotation": services.TARGET_ONLY_SCHEMA,
    "delete_from_frame": services.DELETE_SCHEMA,
    "keep_on_frame": services_keep.KEEP_SCHEMA,
    "tidy_library": services_tidy.TIDY_SCHEMA,
}


def _schema_keys(schema: Any) -> set[str]:
    inner = schema.schema
    if not isinstance(inner, dict):
        inner = inner.validators[0]
    return {str(k) for k in inner} - TARGET_KEYS


def test_services_yaml_matches_schemas() -> None:
    path = Path(services.__file__).with_name("services.yaml")
    described = yaml.safe_load(path.read_text())
    assert sorted(described) == sorted([*ALL_SERVICES, "keep_on_frame", "tidy_library"])
    mismatches: list[tuple[Any, ...]] = []
    for name, spec in described.items():
        fields = set(spec.get("fields", {}))
        if fields != _schema_keys(SCHEMAS[name]):
            mismatches.append((name, sorted(fields), sorted(_schema_keys(SCHEMAS[name]))))
        has_target = "target" in spec
        if has_target != (name not in ("import_media", "tidy_library")):
            mismatches.append((name, "target", has_target))
    rotation = described["start_rotation"]["fields"]
    number = rotation["interval_minutes"]["selector"]["number"]
    checks: list[tuple[str, Any, Any]] = [
        ("interval range", (number["min"], number["max"]), (15, 10080)),
        ("interval default", rotation["interval_minutes"]["default"], 60),
        (
            "order",
            rotation["order"]["selector"]["select"]["options"],
            ["shuffle", "sequential", "fitting"],
        ),
        (
            "which",
            described["delete_from_frame"]["fields"]["which"]["selector"]["select"]["options"],
            ["oldest", "newest", "random"],
        ),
        (
            "duration required",
            described["show_temporarily"]["fields"]["duration"]["required"],
            True,
        ),
    ]
    for name in ("show_image", "show_random", "show_temporarily"):
        fit = described[name]["fields"]["fit"]
        checks.append(
            (
                f"{name} fit",
                (fit["default"], fit["selector"]["select"]["options"]),
                ("cover", ["cover", "contain"]),
            )
        )
    mismatches.extend(c for c in checks if c[1] != c[2])
    assert mismatches == []


def test_matrix_services_5_delete_from_frame_yaml_lists_place_id() -> None:
    described = yaml.safe_load(Path(services.__file__).with_name("services.yaml").read_text())
    fields = set(described["delete_from_frame"]["fields"])
    assert fields == _schema_keys(services.DELETE_SCHEMA)
