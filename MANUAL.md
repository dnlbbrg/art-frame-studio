# Art Frame Studio · Maintainer manual

How to build, test, release, roll back and look after Art Frame Studio without help. Paths are relative to the
repository root unless they start with `/config` (the Home Assistant configuration directory).

Related: [changelog](CHANGELOG.md), [contributing](CONTRIBUTING.md), [security](SECURITY.md).

## 1. Setup

Python 3.14 and Node 20 or newer are needed.

```sh
python3.14 -m venv .venv
.venv/bin/pip install -r requirements_test.txt
(cd frontend && npm ci)
git config core.hooksPath .githooks
```

The pre-commit hook (`.githooks/pre-commit`) needs `.venv/` in the repository root and `frontend/node_modules/`. It
runs `scripts/gate-fast.sh`: the cheap checks first (dev notes, size and bundle budgets, German copy, private scan, ruff, format,
lint, mypy, tsc), then vitest and pytest on 6 workers without the `exhaustive` cases, and prints the total time. The
pre-push hook runs `scripts/gate-push.sh`, which ends with the complete pytest suite.

## 2. Test, lint, typecheck

Python, from the repository root:

```sh
.venv/bin/ruff check custom_components tests
.venv/bin/ruff format --check custom_components tests
.venv/bin/mypy custom_components/artframe_studio
.venv/bin/pytest -q -p no:cacheprovider -n 6 -m "not exhaustive"   # what the commit gate runs
.venv/bin/pytest -q -p no:cacheprovider -n 6                        # everything, what the push gate runs
```

Plain `pytest` (no `-n`, no `-m`) also runs everything, one case after the other. Use at most 6 workers, never `-n auto`:
the machine is shared. The marker `exhaustive` (registered in `pyproject.toml`) is on the full products and the
random state machines of the delivery and the library; each is split into cases of a fixed seed or a fixed share of the
rows, so workers share them. A new product or state machine that runs longer than a few seconds gets the marker and
is split the same way (`tests/machine_support.py` seeds one share of a state machine).

Panel, from `frontend/`:

```sh
npx tsc --noEmit                    # or: npm run typecheck
npm test                            # check-components, check-tokens, then vitest
node scripts/check-copy.mjs         # German copy rules
```

The repository's own ruff and mypy settings live in `pyproject.toml` (`[tool.ruff]`, `[tool.mypy]`); use them, not
a global configuration.

Lab gates (Playwright, screenshots plus DOM assertions) live in `frontend/lab/` and are started by the `lab:*`
scripts in `frontend/package.json`; `frontend/lab/gates/README.md` lists them. They run locally only.

## 3. Build and commit the bundle

The panel is shipped prebuilt in `custom_components/artframe_studio/frontend/`, because the Marketplace installs only
that directory.

```sh
cd frontend
npm run build                       # tsc --noEmit, then vite build into the integration
node scripts/check-bundle.mjs       # fails when a chunk or the total is above its budget
```

Commit the bundle in its own commit ("Bundle: ...") after the source commit. Raise a budget in
`frontend/scripts/check-bundle.mjs` only with a measured reason in the commit message.

## 4. Release

1. Every gate is green: `scripts/gate-fast.sh`, `scripts/gate-push.sh`, `scripts/upgrade-check.sh` (section 12), the HACS and hassfest actions, and
   `scripts/release-notes.sh <version>`.
2. The version is equal in `custom_components/artframe_studio/manifest.json`, `pyproject.toml` and
   `frontend/package.json`.
3. Move the `Unreleased` section of `CHANGELOG.md` under the new version with today's date.
4. Tag `v<version>` (for example `v0.1.0`) on the commit that holds the matching bundle, push the tag.
5. Create a full GitHub release with `scripts/release-notes.sh <version> --publish`: it takes the changelog section
   as notes, lints them for the Home Assistant update dialog and titles the release with the tag. Attach no ZIP
   asset: the Marketplace then uses the source archive, which contains `hacs.json`
   (HACS reads it from the source archive).

The changelog section is the text Home Assistant shows in its update dialog, every release since the installed one
stacked. Write it for users: `###` sections, one line per bullet (at most 160 characters, at most 10 bullets), no
file or function names; a change the user must act on goes first as one `> [!WARNING]` or `> [!IMPORTANT]`.

## 5. Rollback

1. Before every update, take a Home Assistant backup (Settings, System, Backups). The integration flushes its
   delayed saves before a backup (`custom_components/artframe_studio/backup.py`).
2. To go back: Settings, Marketplace, Art Frame Studio, "Redownload", pick the older version, restart Home Assistant.
   An older version that cannot read the newer data does not start, shows the repair "Saved data from a newer version" and changes
   none of the saved files.
3. If the newer version ran a one-way migration (list below), restore the backup taken before the update, at least
   the `/config/.storage/artframe_studio.*` files and the config entry.

One-way migrations (an older version cannot read the result):

| Migration | Where | Effect |
|---|---|---|
| Quiet hours of rotations become sleep plans | `migrate_quiet_hours` in `custom_components/artframe_studio/sleep_migration.py`, called by `SleepManager.async_load` | Sets `migrated_quiet_hours` in `.storage/artframe_studio.sleep`; the old quiet hour fields are no longer written. |
| Flat app token file is removed | `_setup_app` in `custom_components/artframe_studio/app_login.py` | A token file of the old flat layout is deleted; the user signs in to the app account again. |
| Stored app password is removed | `_drop_legacy_password` in `custom_components/artframe_studio/app_login.py` | A plain text password in the entry options is dropped after a login worked. |
| Panel frame names move to Home Assistant | `_migrate_panel_names` in `custom_components/artframe_studio/migrations.py` | Names move into the device's `name_by_user`; the stored panel name is dropped. |

## 6. Where data lives

| Path | Content | Truth or derived |
|---|---|---|
| `/config/artframe_studio/library/<aa>/<uuid>/original.*` | The stored picture: a photo at most 2400 px on the long edge as sRGB JPEG without a GPS fix, a graphic lossless, a file that is lean already as received (`library_intake.py`) | truth |
| `/config/artframe_studio/library/<aa>/<uuid>/meta.json` | Sidecar: name, albums, origins, edit recipe, trash date | truth |
| `/config/artframe_studio/library/<aa>/<uuid>/thumb.webp`, `display.webp` | Thumbnail and display copy | derived (rebuilt from the original) |
| `/config/artframe_studio/library/<aa>/<uuid>/variants/<key>.jpg` | Frame variants per size, fit and recipe, EXIF-free | derived (cache) |
| `/config/artframe_studio/library/albums.json` | Album names and order | truth for album names |
| `/config/artframe_studio/backgrounds/<id>.jpg`, `<id>.orig.jpg` | Own wall photos | truth (`.orig.jpg`), derived (`.jpg` crop) |
| `/config/.storage/artframe_studio.library_index` | Index of the library | derived (rebuilt from the sidecars, `library_index.py`), except the keys `apart` (pairs a person kept apart) and `merging` (merges a restart cut short), which only the index holds |
| `/config/.storage/artframe_studio.library_tidy` | State, plan and progress of the one-time library tidy (store smaller, titles, merge duplicates) | derived (a run goes on from it after a restart; deleting it only forgets a paused or finished run) |
| `custom_components/artframe_studio/geo/cities.tsv.gz` | Place names for the photo titles, shipped with the integration | derived (rebuild it with `scripts/build_cities.py`, section 12) |
| `/config/.storage/artframe_studio.places` | Walls, placements, own background settings | truth |
| `/config/.storage/artframe_studio.insights` | Fitting slideshows: the chosen AI Task entity, own days, one reading per picture hash, the failed tries and their retry times, the count of pictures sent today | truth (entity, own days), readings can be asked again |
| `/config/.storage/artframe_studio.rotations`, `.sleep` | Schedules and sleep plans | truth |
| `/config/.storage/artframe_studio.frame_settings` | Per-frame settings | truth |
| `/config/.storage/artframe_studio.app_tokens` | App account tokens (no password) | truth (secret) |
| `/config/.storage/artframe_studio.limiter` | Request counters, seven days | derived (statistics) |
| `/config/.storage/artframe_studio.frame_sync_<frame>` | Frame backup map, the pictures a person keeps on the frame (`kept`, `wanted` for those on their way) and the deletes that wait for the frame (`pending`) | derived from the next listings, except `kept`, `wanted` and `pending`, which only this file holds |
| `/config/.storage/artframe_studio.deliveries_<frame>`, `.frame_sync_downloads`, `.shown_since`, `.offline_since`, `.battery_readings`, `.frame_dedupe`, `.presence` | Delivery history, daily downloads, shown-since and offline-since times, battery readings, picture matches of frame copies, since when counted persons are away | derived or history |
| `/config/.storage/core.config_entries` | SwitchBot token and secret, options such as the daily share | truth (secret) |

## 7. Backup and restore drill

The library is part of every Home Assistant backup (repair `library_large_for_backup` warns above 10 GB). Drill,
once per release:

1. Take a backup on a test Home Assistant with a few pictures, one album, one schedule and one wall.
2. Remove the integration and delete `/config/artframe_studio/`.
3. Restore the backup, restart, open the panel.
4. Check: pictures and thumbnails show, the album and its order are there, the schedule and the wall are there, the
   frames answer.
5. Write the date below.

Last drill: 2026-12-12, 0.1.0 (Home Assistant 2026.12.1), passed. Partial: the panel data was read through its websocket bootstrap, not opened in a browser, and the frames were offline (no internet) by design.

## 8. Export and delete

Export:

- Per album: the panel's album menu offers a ZIP of the originals (`http_zip.py`, admin only).
- Everything: copy `/config/artframe_studio/` and `/config/.storage/artframe_studio.*` (plain files).

Delete:

1. Trash: pictures in the trash are purged after 30 days (`TRASH_RETENTION_DAYS`), or at once with "Empty trash".
2. Remove the integration (Settings, Devices and services). This deletes the app tokens but keeps the library; the
   repair `library_retained_after_removal` names the folder.
3. Delete `/config/artframe_studio/` to remove the library and the walls.
4. Copies in the SwitchBot cloud: remove pictures from a frame's album with "Delete from frame" in the menu of each
   picture on the frame's page, the `artframe_studio.delete_from_frame` action (admin) or the SwitchBot app, before
   removing the integration.

## 9. Debugging

- Debug log, in `configuration.yaml`:

  ```yaml
  logger:
    logs:
      custom_components.artframe_studio: debug
  ```

- Diagnostics: Settings, Devices and services, Art Frame Studio, three dots, "Download diagnostics". Tokens,
  secrets, e-mail, presigned URLs and object keys are redacted and serials are replaced by aliases
  (`custom_components/artframe_studio/diagnostics.py`). Check the file before attaching it to an issue.
- Request counters per kind, device and hour are in the diagnostics and on the panel's settings page.

## 10. Repairs

Each repair links here (`learn_more_url` points to `MANUAL.md#repair-<id>`).

| Repair id | Cause | Action |
|---|---|---|
| <a id="repair-frame_full"></a>`frame_full` | The frame's album holds ten pictures and no app account is connected, so nothing can be removed safely. | Connect the app account in the integration options, or remove a picture in the SwitchBot app. |
| <a id="repair-frame_offline"></a>`frame_offline` | The cloud reports the frame offline for more than a day: an empty battery or no Wi-Fi. A sleeping frame is not offline. Pictures still go to the cloud, the frame keeps the old one. | Charge and restart the frame, then check its Wi-Fi in the SwitchBot app. The repair clears itself. |
| <a id="repair-app_auth_failed"></a>`app_auth_failed` | SwitchBot no longer accepts the saved app account sign-in. Albums and the backup before making room stop. | Use the repair's fix flow and sign in again. |
| <a id="repair-clock_skew"></a>`clock_skew` | SwitchBot rejects signed requests because the Home Assistant host clock is off. | Fix the system time (on Home Assistant OS a host restart usually helps). The repair clears itself. |
| <a id="repair-budget_exhausted"></a>`budget_exhausted` | Our share of the daily request budget is used up; updates pause until local midnight. | Wait, or raise the daily share in the integration options (see section 11). |
| <a id="repair-library_retained_after_removal"></a>`library_retained_after_removal` | The integration was removed, the library folder stays. | Keep or copy the folder, or delete it (section 8). |
| <a id="repair-storage_low"></a>`storage_low` | Less than 5 GB are free on the server; below 1 GB no new pictures are taken. | Empty the library trash or free space on the server. |
| <a id="repair-library_large_for_backup"></a>`library_large_for_backup` | The library is above 10 GB and is part of every backup. | Check that the backup target has room, or thin out the library. |
| <a id="repair-rotation_never_runs"></a>`rotation_never_runs` | Sleep times cover every time of a slideshow, so it never changes the picture. | Shorten a sleep time or change the slideshow's times. |
| <a id="repair-condition_missing"></a>`condition_missing` | A slideshow condition names an entity that is not in Home Assistant, so the slideshow waits. | Open the slideshow under Slideshows and choose another entity or remove the condition. The repair clears itself. |
| <a id="repair-quiet_hours_widened"></a>`quiet_hours_widened` | The quiet hours of older slideshows became sleep times for the whole frame (one-way migration, section 5). | Review the listed slideshows in the panel under Slideshows. |
| <a id="repair-deprecated_quiet_hours_fields"></a>`deprecated_quiet_hours_fields` | An automation passes `quiet_hours_start` or `quiet_hours_end` to `artframe_studio.start_rotation`. | Remove the fields from the automation and set sleep times in the panel. |
| <a id="repair-store_too_new"></a>`store_too_new` | A saved file in `/config/.storage` was written by a newer version, for example after going back to an older release. This version does not start and changes no saved file. | Install the newer version again, or restore a backup made with this version (section 5). The repair clears itself once every file can be read. |

## 11. Daily request budget

SwitchBot allows 10,000 OpenAPI requests per account and day (`ACCOUNT_DAILY_LIMIT` in `api/limiter_budget.py`). The budget is shared with core
`switchbot_cloud`, the SwitchBot app and every other tool on the same token. Our share defaults to 5,000 (1,000 to
9,500, `DEFAULT_DAILY_SHARE`, `MIN_DAILY_SHARE` and `MAX_DAILY_SHARE` in `const.py`), with a reserve of 500 kept for commands.

Per frame:

- Idle polling: every 5 min for 10 min after activity, 15 min when calm, 30 min when more than 70 % of the share is used
  (`INTERVAL_*` and `TIGHT_FRACTION` in `api/limiter_budget.py`). Calm: 96 status calls per frame and day, about 384 for four frames.
- One rotation step: up to 11 calls (a status read, the upload, up to 8 confirmation polls and the delete of the
  image it replaces; `CALLS_PER_ROTATION` in `api/limiter_budget.py`, `CONFIRM_SCHEDULE` in `const.py`). A step on
  the frame's own pictures costs 3 (`CALLS_PER_STEP`).
- App account calls are counted but do not use the OpenAPI budget.

## 12. Jobs that need a developer machine

| Job | What it needs | Alternative without it |
|---|---|---|
| `scripts/deploy-test-ha.sh` | Docker container `artframe-ha` and a dev config directory | Copy `custom_components/artframe_studio/` into any test Home Assistant's `/config/custom_components/` and restart it. |
| `scripts/upgrade-check.sh [empty-dir]` | Docker, about 2.5 GB free memory, `rsync` | Install 0.1.7 in a throwaway Home Assistant by hand, create an album, a slideshow and a sleep plan, swap in the new tree, restart, and compare `.storage/artframe_studio.*` before and after. See below the table. |
| `scripts/run-size-labs.sh` | Docker, about 6 GB free memory | Skip; the measured peaks set the limits in `custom_components/artframe_studio/decode_gate.py`. Re-run on any Docker host. |
| `frontend/lab/live-ha.mjs` | A running test Home Assistant and a local login file | Check the panel by hand in a test Home Assistant. |
| `scripts/build_cities.py` | Internet access and a few hundred MB of free disk for the GeoNames downloads (`cities5000.zip`, `alternateNamesV2.zip`) | Keep the committed `geo/cities.tsv.gz`; without it titles have a date but no place. Run `.venv/bin/python scripts/build_cities.py --cache <dir> --out custom_components/artframe_studio/geo/cities.tsv.gz` on any machine and commit the file. |
| `.githooks/pre-commit` | `.venv/` and `frontend/node_modules/` from section 1 | Run the commands of section 2 by hand. |

### The upgrade check

`scripts/upgrade-check.sh` proves that an install of the last release upgrades cleanly to the working tree. It runs
locally only (never in CI) and needs Docker; the container of Home Assistant gets `--memory 2g`, the fake cloud 256 MB.
Run it before a release and after any change to a store, a migration, a websocket command or a service:

```sh
scripts/upgrade-check.sh                      # work dir in $TMPDIR, kept for the logs
BASE_COMMIT=e55e2bba PORT=8231 scripts/upgrade-check.sh /path/to/empty-dir
```

It starts a second container that answers `api.switch-bot.com` on a private Docker network (a throwaway CA, signed
requests, fake token and serials), so nothing real is ever called. Then it onboards a fresh Home Assistant through
its REST API, installs `BASE_COMMIT` (default: 0.1.7) and creates a used installation through the websocket commands
and the upload endpoint of that version: pictures with titles, an edit and one in the trash, albums, a place, two
slideshows, sleep plans, an away hold, a delivery still on its way and a changed daily share. Home Assistant is
stopped, the working tree replaces the integration, and it starts again. Each phase prints `ok:` or `FAIL:`:

- the log holds no error or traceback from the integration, and no warning is hidden;
- every `.storage/artframe_studio.*` file is at the version `storage.py` declares, and the old windows and
  `only_when` of the slideshows are rules and conditions;
- albums, pictures (byte for byte), slideshows, sleep plans, the hold, the delivery, frame settings and the share are
  the same; entities, devices, services, device triggers and event types a user relies on are still there;
- the panel module and every lazy chunk it imports are served, the bootstrap command answers, the diagnostics hold no
  token, the library tidy check and an entry reload work;
- 0.1.7 started on the upgraded data stops with the repair `store_too_new` and leaves every store file and the
  whole library folder byte for byte as it was; the new version then starts again on the same data.

On a failure the container keeps its log in `<work dir>/logs/failed.log`; `KEEP=1` leaves the containers up to look
at (remove them with `docker rm -f afs-upgrade-<pid> afs-upgrade-<pid>-cloud`). The script never touches a real frame,
cloud or Home Assistant.

## 13. Running cost

| Item | Cost |
|---|---|
| Hosting | 0 EUR (runs on the user's own Home Assistant; there is no server) |
| SwitchBot OpenAPI and app API | 0 EUR (free within the daily limit) |
| GitHub repository and releases | 0 EUR (public repository) |
| GitHub Actions | 0 EUR (only the HACS and hassfest validation on public standard runners; tests run in local hooks) |
| Marketplace listing (`hacs/default`) | 0 EUR |
| Documentation on alles-automatisch.de | 0 EUR for this project (existing site) |
| Total | 0 EUR |
