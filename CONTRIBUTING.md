# Contributing

1. Set up as in [MANUAL.md section 1](MANUAL.md#1-setup), including `git config core.hooksPath .githooks`.
2. Run the tests locally before every commit; the pre-commit hook runs `scripts/gate-fast.sh` (budgets, copy check,
   ruff, mypy, tsc, `npm test`, and pytest without the `exhaustive` cases). The pre-push hook runs the complete
   suite, `exhaustive` included (commands in `MANUAL.md` section 2). Mark a new full product or state machine
   `@pytest.mark.exhaustive` and split it into cases.
3. GitHub Actions run only the HACS and hassfest validation. There are no test jobs in Actions: tests run locally.
4. Code, comments, commits and docs in English. German UI copy uses real umlauts, no dash as punctuation, no comma
   next to "und".
5. Build every screen from `frontend/src/components` and the tokens in `frontend/src/styles/tokens.css`.
6. Rebuild and commit the panel bundle in its own commit (`MANUAL.md` section 3).
7. Never paste tokens, secrets, passwords, signed URLs or real device serials into issues, tests or fixtures.
8. The README stays short. Details go into the chapter in `docs/guide`, and `docs/guide.de.md` (German, on purpose) is
   updated in the same change. New screenshots for both languages:
   `cd frontend && npm run build:lab && node lab/readme-shots.mjs && node lab/readme-shots.mjs --lang de`.

## What is checked and how

Everything runs locally, in git hooks and gates; the only GitHub workflow validates the repository for HACS and hassfest. Nothing below talks to a real SwitchBot account.

- **Python:** ruff and ruff format, mypy on the integration and pytest (`tests/`, with fake cloud clients and the Home Assistant test harness).
- **Panel:** TypeScript type check and vitest unit tests (`frontend/test`), including a test that every help link in the panel and in the setup texts points to an existing heading of the guide in `docs/guide`.
- **Look and layout:** the lab (`frontend/lab`) renders every screen with mock data in headless Chromium at desktop and phone sizes, in light and dark and in both languages. Gates check alignment, rhythm, hover states, fields, tooltips and empty or error states.
- **Budgets:** size limits for the bundle and for source files, a check that the committed bundle equals a fresh build, and one version number everywhere.
- **Private data and secrets:** a scan for real device serials and names, and gitleaks.
- **Copy:** German texts are checked for umlauts, dashes and English leftovers.

This is no replacement for a long run with real frames: see [Honest limits](docs/guide/privacy-and-limits.md#honest-limits). Commands are in [`MANUAL.md`](MANUAL.md).
