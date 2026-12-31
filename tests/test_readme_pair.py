"""scripts/readme-pair.mjs: the English README and the German page stay equal."""

from __future__ import annotations

import os
from pathlib import Path
import shutil
import subprocess

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "readme-pair.mjs"
GERMAN = "docs/guide.de.md"

pytestmark = pytest.mark.skipif(
    shutil.which("node") is None or shutil.which("git") is None,
    reason="node and git are needed",
)


@pytest.fixture(autouse=True)
def no_waiver(monkeypatch: pytest.MonkeyPatch) -> None:
    """A commit that sets the waiver runs these tests in its hook: they judge without it."""
    monkeypatch.delenv("README_PAIR_ONE_LANGUAGE", raising=False)


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    """A committed copy of both pages and their pictures."""
    shutil.copytree(ROOT / "docs", tmp_path / "docs")
    shutil.copy(ROOT / "README.md", tmp_path)
    _git(tmp_path, "init", "-q")
    _git(tmp_path, "add", "-A")
    _git(tmp_path, "commit", "-q", "-m", "start")
    return tmp_path


def _git(repo: Path, *args: str) -> None:
    identity = ["-c", "user.name=t", "-c", "user.email=t@example.com"]
    config = ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false"]
    subprocess.run(["git", *identity, *config, *args], cwd=repo, check=True)


def _check(repo: Path, *args: str, **env: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["node", str(SCRIPT), "--root", str(repo), *args],
        capture_output=True,
        text=True,
        check=False,
        env={**os.environ, **env},
    )


def _replace(path: Path, old: str, new: str) -> None:
    text = path.read_text(encoding="utf-8")
    assert old in text
    path.write_text(text.replace(old, new, 1), encoding="utf-8")


def test_the_two_pages_are_equal() -> None:
    result = _check(ROOT)
    assert result.returncode == 0, result.stderr


@pytest.mark.parametrize(
    ("page", "old", "new", "problem"),
    [
        (GERMAN, "https://ko-fi.com/allesautomatisch", "https://x.test/", "badges differ"),
        ("README.md", "Assistant-2026.12", "Assistant-2027.1", "badges differ"),
        (GERMAN, '"https://www.youtube.com/watch?v=rNkDUXucO5I"', '"x"', "video cards"),
        (GERMAN, "images/de/library.png", "images/de/frames.png", "lacks the picture"),
        (GERMAN, "## Gut zu wissen", "## Anderes", "lacks the section"),
        (GERMAN, "](../SECURITY.md)", "](../MANUAL.md)", "lacks the link SECURITY.md"),
        ("README.md", "## Videos", "- **New.** Text.\n\n## News", "has no German name"),
        ("README.md", "\n<table", "- **New.** Text.\n\n<table", "differ in length"),
    ],
)
def test_a_difference_is_named(repo: Path, page: str, old: str, new: str, problem: str) -> None:
    _replace(repo / page, old, new)
    result = _check(repo)
    assert result.returncode == 1
    assert problem in result.stderr


@pytest.mark.parametrize("page", ["README.md", GERMAN])
def test_a_commit_changes_both_pages(repo: Path, page: str) -> None:
    for name in ("README.md", GERMAN):
        with (repo / name).open("a", encoding="utf-8") as file:
            file.write("\nMore.\n")
    _git(repo, "add", page)
    alone = _check(repo, "--staged")
    assert alone.returncode == 1
    assert "change both in one commit" in alone.stderr
    assert _check(repo, "--staged", README_PAIR_ONE_LANGUAGE="1").returncode == 0
    _git(repo, "add", "-A")
    assert _check(repo, "--staged").returncode == 0


def test_a_picture_changes_with_its_twin(repo: Path) -> None:
    (repo / "docs/images/library.png").write_bytes(b"new")
    _git(repo, "add", "-A")
    result = _check(repo, "--staged")
    assert result.returncode == 1
    assert "without docs/images/de/library.png" in result.stderr
