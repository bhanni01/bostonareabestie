#!/usr/bin/env bash
# Downloads the labeled face pairs used by `npm run face:eval` into .data/face-eval/ (gitignored).
# Source: the deepface project's unit-test photos (MIT repo). They are photos of real people:
# keep them out of git.
set -euo pipefail

BASE="https://raw.githubusercontent.com/serengil/deepface/master/tests/unit/dataset"
DIR="$(cd "$(dirname "$0")/.." && pwd)/.data/face-eval"
mkdir -p "$DIR"

curl -sSfL -o "$DIR/master.csv" "$BASE/master.csv"
# The CSV has CRLF line endings.
tr -d '\r' < "$DIR/master.csv" > "$DIR/pairs.csv"

awk -F, 'NR > 1 { print $1; print $2 }' "$DIR/pairs.csv" | sort -u | while read -r name; do
  case "$name" in
    *[!A-Za-z0-9._-]*) echo "skipping odd file name: $name" >&2; continue ;;
  esac
  [ -s "$DIR/$name" ] || curl -sSfL -o "$DIR/$name" "$BASE/$name"
done

echo "$(awk 'NR > 1' "$DIR/pairs.csv" | wc -l | tr -d ' ') pairs in $DIR"
