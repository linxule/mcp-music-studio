#!/bin/sh
# From nothing to the shelf and the index: get.py fetches 1.5 GB, our own machines are computed, the others are cut,
# and then every sound that the player knows is heard. scripts/recordings/files.mjs --pack makes the archive of it.
# Usage: scripts/sounds/make.sh <downloads> <folder>
set -e
cd "$(dirname "$0")/../.."
with="uv run -q --with numpy --with soundfile --with scipy python3"
python3 -I scripts/sounds/get.py "$1"
$with scripts/sounds/machines.py "$2"
$with -I scripts/sounds/chapel.py "$2"
$with -I scripts/sounds/cut.py "$1" "$2"
bun scripts/sounds/shelf.mjs "$2"
$with -I scripts/sounds/rounds.py erhu aah ooh comboorgan
$with -I scripts/sounds/check.py
bun scripts/sounds/hear.mjs "$2"
bun scripts/sounds/index.mjs "$2"
