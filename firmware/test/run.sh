#!/usr/bin/env bash
# Host tests for the HTML the panel generates (#50), and for the screensaver rules and player
# engine. No device, no browser, no network.
#
# Compiles onair_table.h and onair_page.h against a small shim (shim/) that stands in for the
# handful of ESPHome symbols they touch, then asserts on the strings they produce.
set -euo pipefail
cd "$(dirname "$0")"

WORK="$(mktemp -d "${TMPDIR:-/tmp}/onair-page-tests.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
OUT="$WORK/onair-page-tests"
CXX="${CXX:-c++}"

# -fno-exceptions matches the device: ESP-IDF builds C++ with exceptions off, which is WHY a
# failed allocation there is abort() rather than a throw. Building the tests the same way
# keeps the byte-budget assertions honest about what they are protecting against.
build_page_tests() {
  "$CXX" -std=c++17 -fno-exceptions -fno-rtti -O1 -Wall -Wextra \
    -Wno-unused-parameter -Wno-missing-field-initializers \
    -I shim -I ../configs \
    test_page.cpp -o "$OUT"
}

# An argument is meant for the page tests alone.
if [ $# -gt 0 ]; then
  build_page_tests
  "$OUT" "$@"
  exit
fi

# Sanitizers on, because the engine reads files somebody uploaded.
build_saver_tests() {
  "$CXX" -std=c++17 -fno-exceptions -fno-rtti -O1 -g -Wall -Wextra \
    -fsanitize=address,undefined -fno-sanitize-recover=all \
    -Wno-unused-parameter -Wno-missing-field-initializers \
    -I shim -I ../configs \
    test_saver.cpp -o "$WORK/onair-saver-tests"
}

build_page_tests & page_build=$!
build_saver_tests & saver_build=$!
wait "$page_build"
wait "$saver_build"

# The parts share nothing, so they run together. Each writes its own log, printed in order.
"$OUT" > "$WORK/0-page.log" 2>&1 & pids=($!)
logs=("$WORK/0-page.log")
"$WORK/onair-saver-tests" > "$WORK/1-rules.log" 2>&1 & pids+=($!)
logs+=("$WORK/1-rules.log")
for file in ../../screensavers/built/*.onsaver; do
  [ -e "$file" ] || continue
  log="$WORK/2-$(basename "$file").log"
  "$WORK/onair-saver-tests" "$file" > "$log" 2>&1 & pids+=($!)
  logs+=("$log")
done
failed=0
for i in "${!pids[@]}"; do
  wait "${pids[$i]}" || failed=1
  cat "${logs[$i]}"
done
exit "$failed"
