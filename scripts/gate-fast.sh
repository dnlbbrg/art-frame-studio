#!/usr/bin/env bash
# Fast gate, the contract of .githooks/pre-commit: lint, format, types, copy, tests, budgets, private data, secrets.
# Runs locally on every commit, never in CI (by design). Optional scanners missing: a warning, not a failure.
# Cheap checks first (size, bundle, copy, format, lint, types, private data), tests last, total time at the end.
# pytest runs on 6 workers (never `auto`: the Mac is shared) and skips the `exhaustive` marker (the full products
# and random state machines); scripts/gate-push.sh runs those, so no case is ever skipped for good.
# No step depends on the date or the network (the allowlist expiry check is the push gate's), so the gate is red
# only for what the commit changed.
# Usage: scripts/gate-fast.sh
set -euo pipefail
# Git exports GIT_DIR and friends into hooks; tests with their own temp repos would commit into this one.
unset $(git rev-parse --local-env-vars)
cd "$(git rev-parse --show-toplevel)"

PY=.venv/bin
[ -x "$PY/pytest" ] || { echo "gate-fast: .venv missing; run: python3.14 -m venv .venv && .venv/bin/pip install -r requirements_test.txt" >&2; exit 1; }
[ -d frontend/node_modules ] || { echo "gate-fast: frontend/node_modules missing; run: (cd frontend && npm ci)" >&2; exit 1; }

step() {
  local name="$1" start=$SECONDS
  shift
  if ! "$@"; then echo "gate-fast: FAILED $name" >&2; exit 1; fi
  echo "gate-fast: $name ok ($((SECONDS - start)) s)"
}
has_script() { node -e 'process.exit(require("./frontend/package.json").scripts?.[process.argv[1]] ? 0 : 1)' "$1"; }

step "dev-notes" scripts/check-dev-notes.sh
step "check-size" node frontend/scripts/check-size.mjs
step "check-bundle" node frontend/scripts/check-bundle.mjs
# German copy: no ae/oe/ue for umlauts, no dashes as punctuation, no comma next to "und", no English
step "check-copy" node frontend/scripts/check-copy.mjs
# README.md and docs/guide.de.md: same badges, videos, links, pictures and sections, changed in the same commit
step "readme-pair" node scripts/readme-pair.mjs --staged
step "private-scan" node scripts/private-scan.mjs --staged
step "ruff check" "$PY/ruff" check -q custom_components tests
step "ruff format" "$PY/ruff" format --check -q custom_components tests
if has_script format:check; then step "format" npm --prefix frontend run --silent format:check; fi
if has_script lint; then step "lint" npm --prefix frontend run --silent lint; fi
step "mypy" "$PY/mypy" custom_components/artframe_studio
step "typecheck" npm --prefix frontend run --silent typecheck
if command -v gitleaks >/dev/null; then
  step "gitleaks" gitleaks git --pre-commit --staged --redact --no-banner --log-level warn -c .gitleaks.toml .
else
  echo "gate-fast: WARNING gitleaks not installed (brew install gitleaks); staged secrets not scanned" >&2
fi
# The slow steps last.
step "frontend tests" npm --prefix frontend test --silent
step "pytest" "$PY/pytest" -q -x -p no:cacheprovider -n 6 -m "not exhaustive"
echo "gate-fast: all ok ($SECONDS s)"
