"""Errors a person can see carry a translation key, never an English sentence.

A new ``ServiceValidationError("...")``, ``HomeAssistantError(f"...")`` or
``ConfigEntryNotReady("...")`` (the retry notice of the integrations page) with a positional
text fails here. The allowlist holds the programmer guards: checks behind a schema that
already refused the input, so the panel and the actions never show their text.
"""

from __future__ import annotations

import ast
from collections import Counter
import json
from pathlib import Path

from custom_components.artframe_studio.library_text import UNTITLED_LABELS

ROOT = Path(__file__).parents[1]
PACKAGE = ROOT / "custom_components" / "artframe_studio"
NAMES = {"ServiceValidationError", "HomeAssistantError", "ConfigEntryNotReady"}

# (file, start of the text) -> how many raises may use it.
PROGRAMMER_GUARDS: Counter[tuple[str, str]] = Counter(
    {
        # Device ids come from the registry, the panel never types them.
        ("house.py", "Frame {} has no device in Home Assistant"): 1,
        # Shapes the websocket schema already checked.
        ("places.py", "{} needs x, y, w and h"): 1,
        ("places.py", "A measure needs x1, y1, x2, y2 and mm"): 1,
        ("places.py", "Cannot update {}"): 2,
        ("places.py", "rotation must be one of {}"): 1,
        ("runtime.py", "frame_color {} does not exist for {}"): 1,
        ("runtime.py", "size_class {} does not exist for {}"): 1,
    }
)


def _head(node: ast.expr) -> str:
    """The first 40 characters of a text argument, ``{}`` for each placeholder."""
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value[:40]
    if isinstance(node, ast.JoinedStr):
        parts = [v.value if isinstance(v, ast.Constant) else "{}" for v in node.values]
        return "".join(str(p) for p in parts)[:40]
    return "<expression>"


def literal_raises() -> Counter[tuple[str, str]]:
    """Every error call of the package with a positional argument."""
    found: Counter[tuple[str, str]] = Counter()
    for path in sorted(PACKAGE.rglob("*.py")):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if (
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Name)
                and node.func.id in NAMES
                and node.args
            ):
                found[(str(path.relative_to(PACKAGE)), _head(node.args[0]))] += 1
    return found


def test_no_new_error_with_an_english_text() -> None:
    extra = literal_raises() - PROGRAMMER_GUARDS
    assert not extra, (
        "Raise these with translation_domain=DOMAIN and a translation_key under "
        f"'exceptions' in strings.json, en.json and de.json: {sorted(extra)}"
    )


def test_allowlist_has_no_stale_entries() -> None:
    stale = PROGRAMMER_GUARDS - literal_raises()
    assert not stale, f"Remove from PROGRAMMER_GUARDS, the raise is gone: {sorted(stale)}"


def test_the_gate_catches_a_literal_text() -> None:
    """The scanner itself binds: a planted literal raise is found."""
    tree = ast.parse('raise ServiceValidationError(f"Unknown {x}")')
    call = next(n for n in ast.walk(tree) if isinstance(n, ast.Call))
    assert isinstance(call.func, ast.Name) and call.func.id in NAMES
    assert _head(call.args[0]) == "Unknown {}"


def test_untitled_labels_match_the_panel() -> None:
    """The library names an untitled image like the panel does, in both languages."""
    panel = [
        json.loads((ROOT / "frontend" / "src" / "i18n" / f"{lang}.json").read_text())[
            "common.untitled"
        ]
        for lang in ("de", "en")
    ]
    # The search text holds both labels, German first.
    assert list(UNTITLED_LABELS) == panel
