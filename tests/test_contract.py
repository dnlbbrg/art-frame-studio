"""The panel's wire contract (frontend/src/api/contract.ts) matches the websocket handlers."""

from __future__ import annotations

from pathlib import Path
import re

from custom_components.artframe_studio import websocket, websocket_subscribe
from custom_components.artframe_studio.const import DOMAIN

CONTRACT = Path(__file__).parents[1] / "frontend" / "src" / "api" / "contract.ts"
INSIGHTS = CONTRACT.with_name("contract-insights.ts")
FRAMES = CONTRACT.with_name("contract-frames.ts")
SUBSCRIBE = Path(websocket_subscribe.__file__)


def _block(source: str, start: str, end: str) -> str:
    begin = source.index(start)
    return source[begin : source.index(end, begin)]


def _contract() -> str:
    return CONTRACT.read_text(encoding="utf-8")


def test_every_contract_command_has_a_handler() -> None:
    source = _contract()
    lists = _block(source, "COMMANDS = [", "]")
    maps = _block(source, "interface CommandMap", "\n}")
    # The fitting slideshow and the pictures on a frame keep their part in files of their own.
    for path, name in ((INSIGHTS, "Insights"), (FRAMES, "Frame")):
        part = path.read_text(encoding="utf-8")
        assert f"...{name.upper()}_COMMANDS," in source
        lists += _block(part, f"{name.upper()}_COMMANDS = [", "]")
        maps += _block(part, f"interface {name}Commands", "\n}")
    listed = set(re.findall(r'"(artframe_studio/[\w/]+)"', lists))
    mapped = set(re.findall(r'^\s*"(artframe_studio/[\w/]+)":', maps, re.M))
    subscribe = re.search(r'SUBSCRIBE_COMMAND = "([^"]+)"', source)
    assert subscribe is not None
    registered = set(websocket.command_names())

    assert listed == mapped, "COMMANDS and CommandMap disagree"
    assert listed, "no commands parsed from contract.ts"
    assert listed | {subscribe.group(1)} <= registered
    # Nothing the backend offers is missing from the contract either.
    assert registered - listed == {f"{DOMAIN}/subscribe"}


def test_every_live_event_type_is_sent() -> None:
    events = set(
        re.findall(r'\{\s*type:\s*"(\w+)"', _block(_contract(), "type LiveEvent", ";\n\n"))
    )
    sent = set(re.findall(r'\{"type":\s*"(\w+)"', SUBSCRIBE.read_text(encoding="utf-8")))
    assert events, "no LiveEvent types parsed from contract.ts"
    assert events == sent
