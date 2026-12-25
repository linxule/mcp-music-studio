#!/usr/bin/env bash
# Run the real-browser acceptance checks against a local Worker (bunx cf dev --
# --local: Durable Objects, KV and rate limits run in workerd, no Cloudflare
# account needed) and the ext-apps dev harness. Same script locally and in CI.
#
#   bun run build && (cd worker && bun install)
#   scripts/ci-browser.sh                 # all checks
#   scripts/ci-browser.sh session swap    # just these (names = verify-<name>.mjs)
#
#   BROWSER=webkit scripts/ci-browser.sh  # Safari's engine
#   PART=sound scripts/ci-browser.sh      # a quarter of them: sound, sheet, stage or rest. GitHub runs them side by side
#
# Not here (5 local/live checks):
#   - verify-elsewhere (external unpkg.com CDN and local recordings)
#   - verify-ink       (hardware Metal/GPU renderer comparison)
#   - verify-sing      (Workers AI Aura-2 and Whisper)
#   - verify-sounds    (fetched shelf audio files)
#   - verify-stage     (Workers AI /tts for say())
# WebKit skips verify-sensors (Playwright's WebKit has no fake motion sensors or
# microphone) and verify-share-webmcp (WebMCP is a Chromium flag).
set -uo pipefail
cd "$(dirname "$0")/.."

WORKER_PORT="${WORKER_PORT:-8799}"
HARNESS_PORT="${HARNESS_PORT:-5177}"
INSPECTOR_PORT="${INSPECTOR_PORT:-9239}"
LOGS="${LOGS:-${TMPDIR:-/tmp}/ci-browser}"
mkdir -p "$LOGS"

CHECKS=("$@")
if [ ${#CHECKS[@]} -eq 0 ]; then
  if [ "${BROWSER:-chromium}" = "webkit" ]; then
    CHECKS=(engine fetched page standalone plain widget words lanes keep own-sounds convert session controls remember swap studio share-player share-score site sheet score-stage record)
  else
    CHECKS=(engine fetched page standalone plain widget words lanes keep own-sounds convert session controls sensors remember swap studio share-player share-score share-webmcp site sheet score-stage record)
  fi
  if [ -n "${PART:-}" ]; then
    # WebKit on a server without a loudspeaker plays nothing that could be measured, and is not Safari. There only what
    # it can judge; all of the checks run in both engines on a Mac before a release (scripts/ci-browser.sh without PART).
    [ "${BROWSER:-chromium}" = "webkit" ] && [ "$(uname)" = Linux ] && silent=" words lanes controls remember " || silent=" "
    part_of() { case "$1" in engine | fetched | keep | own-sounds) echo sound ;; sheet) echo sheet ;; score-stage) echo stage ;; *) [[ "$silent" == *" $1 "* ]] && echo none || echo rest ;; esac; }
    mine=(); for name in "${CHECKS[@]}"; do [ "$(part_of "$name")" = "$PART" ] && mine+=("$name"); done
    [ ${#mine[@]} -gt 0 ] || { echo "✗ there is no part called $PART: sound, sheet, stage or rest"; exit 1; }
    CHECKS=("${mine[@]}")
  fi
fi

# The engine is checked on a page of its own.
if [[ " ${CHECKS[*]} " == *" engine "* ]]; then
  INPUT=dev/engine.html bunx vite build > "$LOGS/engine-build.log" 2>&1 || { cat "$LOGS/engine-build.log"; exit 1; }
fi

pids=()
cleanup() {
  for p in "${pids[@]}"; do kill "$p" 2>/dev/null; done
  # bunx cf dev spawns cf-wrangler.js and workerd, which survive if only the outer parent is killed.
  pkill -f "(cf|wrangler)(\.js)? dev (-- )?--local --port $WORKER_PORT([[:space:]]|$)" 2>/dev/null
  pkill -f "workerd.*:$WORKER_PORT([[:space:]]|$)" 2>/dev/null
  true
}
trap cleanup EXIT

(cd worker && exec bunx cf dev -- --local --port "$WORKER_PORT" --inspector-port "$INSPECTOR_PORT" --ip 127.0.0.1) > "$LOGS/wrangler.log" 2>&1 &
pids+=($!)
bunx vite --config dev/vite.config.ts --host 127.0.0.1 --port "$HARNESS_PORT" --strictPort > "$LOGS/vite.log" 2>&1 &
pids+=($!)

wait_for() { # url, name, process: somebody else's server on the same port would answer as well
  for _ in $(seq 1 90); do kill -0 "$3" 2>/dev/null || break; curl -sf -m 5 -o /dev/null "$1" && return 0; sleep 1; done # -m: a server that takes the call and never answers is asked again
  echo "✗ $2 did not come up at $1"; cat "$LOGS/$2.log"; exit 1
}
wait_for "http://127.0.0.1:$WORKER_PORT/health" wrangler "${pids[0]}"
wait_for "http://127.0.0.1:$HARNESS_PORT/" vite "${pids[1]}"

export HARNESS="http://127.0.0.1:$HARNESS_PORT/"
export BASE="http://127.0.0.1:$HARNESS_PORT"
export SESSION_ORIGIN="http://127.0.0.1:$WORKER_PORT"
export ORIGIN="http://127.0.0.1:$WORKER_PORT"

failed=()
for name in "${CHECKS[@]}"; do
  echo "── verify-$name"
  # pipefail: the pipeline fails when node does, not only when tee does.
  if ! node "scripts/verify-$name.mjs" 2>&1 | tee "$LOGS/verify-$name.log"; then
    failed+=("$name")
  elif grep -q "^✗" "$LOGS/verify-$name.log"; then
    failed+=("$name")
  fi
done

echo
# Whatever a check passed over is said again here, where one looks. COMPLETE=1: nothing may be.
passed_over=$(for name in "${CHECKS[@]}"; do grep -hE "^(-|skip:) .*skipped" "$LOGS/verify-$name.log"; done || true)
if [ -n "$passed_over" ]; then
  echo "NOT CHECKED:"; echo "$passed_over"
  [ -z "${COMPLETE:-}" ] || failed+=("(not complete)")
fi
if [ ${#failed[@]} -eq 0 ]; then
  echo "all ${#CHECKS[@]} browser checks passed (${BROWSER:-chromium})"
else
  echo "FAILED: ${failed[*]} (logs in $LOGS)"
  exit 1
fi
