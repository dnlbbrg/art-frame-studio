#!/usr/bin/env bash
# Prove that an install of 0.1.7 upgrades cleanly to this working tree, and that going back is refused safely.
#
# Usage: scripts/upgrade-check.sh [work-dir]
#   BASE_COMMIT  the released version to start from (default e55e2bba, 0.1.7)
#   VIA_COMMIT   a version to run in between (for example the last release): its data is what the tree starts from
#   HA_IMAGE     the Home Assistant image (default ghcr.io/home-assistant/home-assistant:stable)
#   PORT         the port of the panel on 127.0.0.1 (default 8231)
#   HA_LANGUAGE  the language of the Home Assistant server, en or de (default en)
#   FRONTEND     a folder with a panel build to serve instead of the committed bundle, for a look at what the
#                sources would ship: (cd frontend && npx vite build --outDir <folder> --emptyOutDir)
#   KEEP=1       leave the containers and the network up when the check ends (default: removed)
#   LOOK="new old"  after a passing check, start that version on the data for a look in a browser at
#                   http://127.0.0.1:$PORT/ (login upgrade / upgrade-check-password) until Enter is pressed
#
# Local only, never in CI: it needs Docker and about 2 GB of memory. It starts a fake SwitchBot cloud (a second
# container that answers api.switch-bot.com on a private network; nothing real is ever called), onboards a fresh
# Home Assistant, installs BASE_COMMIT, sets up an account and creates what a used install holds through the same
# commands the panel and the automations use: pictures with edits, crops and a trashed one, albums, three frames
# with their settings, walls on a shipped and an own photo, a slideshow of every kind 0.1.7 stored (windows on
# weekdays and daily, over midnight, interval, library, the frame's own pictures, static, off, paused, a whole
# place), sleep plans of the home, a place and frames, holds and quiet hours of the old action. Then it stops Home
# Assistant, swaps in this tree, starts it again and checks the log, every store file, the panel and that the
# data survived: that each window became the same rule and the slideshow is on at the same times, and that
# saving everything back, switching and restoring work. Last it starts the old version on the upgraded data: it
# must refuse (store_too_new) and leave every file as it was.
# Between the two it opens the panel of this tree in a headless browser (Node and frontend/node_modules needed),
# in German at 1280 and 390 wide, on every page and in a slideshow editor: no console error, the migrated names
# on screen, no sideways scrolling. The screenshots land in <work-dir>/shots.
# The result of each phase is a line "ok:" or "FAIL:"; the exit code is 0 only when none failed.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
BASE_COMMIT="${BASE_COMMIT:-e55e2bba}"
HA_IMAGE="${HA_IMAGE:-ghcr.io/home-assistant/home-assistant:stable}"
PORT="${PORT:-8231}"
HA_LANGUAGE="${HA_LANGUAGE:-en}"
NAME="afs-upgrade-$$"
NET="$NAME-net"
HERE="$PWD/scripts/upgrade_check"
WORK="${1:-$(mktemp -d "${TMPDIR:-/tmp}/afs-upgrade.XXXXXX")}"
case "$WORK" in /*) ;; *) WORK="$PWD/$WORK" ;; esac

fail() { echo "FAIL: $*" >&2; exit 1; }
VIA_COMMIT="${VIA_COMMIT:-}"
docker info >/dev/null 2>&1 || fail "docker is not running"
git cat-file -e "$BASE_COMMIT^{commit}" 2>/dev/null || fail "commit $BASE_COMMIT is not in this repository"
[ -z "$VIA_COMMIT" ] || git cat-file -e "$VIA_COMMIT^{commit}" 2>/dev/null || fail "commit $VIA_COMMIT is not in this repository"

cleanup() {
  # A failed phase leaves the container up: keep what it logged before it goes.
  if [ -d "$WORK/logs" ] && docker inspect "$NAME" >/dev/null 2>&1; then
    docker logs "$NAME" >"$WORK/logs/failed.log" 2>&1
  fi
  if [ "${KEEP:-0}" != 1 ]; then
    docker rm -f "$NAME" "$NAME-cloud" "$NAME-drive" >/dev/null 2>&1 || true
    docker network rm "$NET" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

# Same image for Home Assistant, the fake cloud and the checks: it holds aiohttp, Pillow and cryptography.
run_python() { # run_python <extra docker args...> -- <script args...>
  local extra=()
  while [ "$1" != -- ]; do extra+=("$1"); shift; done
  shift
  docker run --rm --memory 512m --entrypoint python3 -v "$HERE:/drive:ro" "${extra[@]}" "$HA_IMAGE" "$@"
}
drive() { # drive <phase> [args...]
  run_python --name "$NAME-drive" --network "$NET" -e "HA_LANGUAGE=$HA_LANGUAGE" -v "$WORK:/work" -v "$WORK/new:/new:ro" -- /drive/drive.py "$@"
}
start_ha() { # start_ha <integration dir> <phase>
  docker run -d --name "$NAME" --network "$NET" --network-alias ha --memory 2g \
    -p "127.0.0.1:$PORT:8123" -e TZ=Europe/Berlin -e REQUESTS_CA_BUNDLE=/net/bundle.pem \
    -v "$WORK/config:/config" -v "$WORK/net:/net:ro" -v "$1:/config/custom_components/artframe_studio" \
    "$HA_IMAGE" >/dev/null
  echo "$2: Home Assistant starting ($1)"
}
stop_ha() { # stop_ha <phase>: a clean stop flushes every store, then the log is kept
  docker stop -t 120 "$NAME" >/dev/null
  docker logs "$NAME" >"$WORK/logs/$1.log" 2>&1
  docker rm "$NAME" >/dev/null
}

[ ! -e "$WORK/config/.storage" ] || fail "$WORK holds an earlier run; use an empty folder"
mkdir -p "$WORK"/{old,new,net,logs,config/custom_components/artframe_studio}
echo "work dir: $WORK"
git archive "$BASE_COMMIT" custom_components/artframe_studio | tar -x -C "$WORK/old"
rsync -a --exclude __pycache__ custom_components/artframe_studio "$WORK/new/custom_components/"
[ -z "${FRONTEND:-}" ] || rsync -a --delete "$FRONTEND/" "$WORK/new/custom_components/artframe_studio/frontend/"
cat >"$WORK/config/configuration.yaml" <<YAML
default_config:
homeassistant:
  language: $HA_LANGUAGE
logger:
  default: warning
  logs:
    custom_components.artframe_studio: info
YAML

docker network create "$NET" >/dev/null
run_python -v "$WORK/net:/net" -- /drive/fake_switchbot.py certs /net
docker run -d --name "$NAME-cloud" --network "$NET" --network-alias api.switch-bot.com --memory 256m \
  --entrypoint python3 -v "$HERE:/drive:ro" -v "$WORK/net:/net" "$HA_IMAGE" \
  /drive/fake_switchbot.py serve /net >/dev/null

start_ha "$WORK/old/custom_components/artframe_studio" old
drive seed
stop_ha old
drive storage before
drive scan-log old --baseline

if [ -n "$VIA_COMMIT" ]; then
  mkdir -p "$WORK/via"
  git archive "$VIA_COMMIT" custom_components/artframe_studio | tar -x -C "$WORK/via"
  start_ha "$WORK/via/custom_components/artframe_studio" via
  # The panel module is served only once the config entry has set up the integration.
  for _ in $(seq 1 60); do
    curl -fs -o /dev/null "http://127.0.0.1:$PORT/artframe_studio_static/artframe-studio.js" && break
    sleep 2
  done
  curl -fs -o /dev/null "http://127.0.0.1:$PORT/artframe_studio_static/artframe-studio.js" || fail "the version in between did not start"
  sleep 20
  stop_ha via
  drive scan-log via
fi

start_ha "$WORK/new/custom_components/artframe_studio" upgrade
drive verify upgraded
mkdir -p "$WORK/shots"
node "$HERE/panel.mjs" "http://127.0.0.1:$PORT" "$WORK/shots"
stop_ha upgrade
drive storage after
drive scan-log upgrade

drive storage freeze
start_ha "$WORK/old/custom_components/artframe_studio" downgrade
drive verify refused
stop_ha downgrade
drive storage unchanged

start_ha "$WORK/new/custom_components/artframe_studio" return
drive verify returned
stop_ha return
drive scan-log return
drive cloud
for version in ${LOOK:-}; do
  start_ha "$WORK/$version/custom_components/artframe_studio" "look-$version"
  echo "look: the $version version is on http://127.0.0.1:$PORT/ (login upgrade / upgrade-check-password); Enter stops it"
  read -r _ || true
  stop_ha "look-$version"
done
echo "ok: the upgrade check passed (work dir $WORK)"
