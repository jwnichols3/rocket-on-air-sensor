#!/usr/bin/env bash
# render.sh FILE.onsaver OUTDIR MS [MS ...] - writes OUTDIR/<MS>.png, drawn by the panel's engine.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
bin="$(mktemp -d "${TMPDIR:-/tmp}/onsaver-render.XXXXXX")/render"
"${CXX:-c++}" -std=c++17 -O2 -Wall -Wextra -fno-exceptions -fno-rtti \
  -I "$here/../../firmware/configs" "$here/render.cpp" -o "$bin"
"$bin" "$@"
