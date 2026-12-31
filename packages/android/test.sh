#!/bin/sh
# The Kotlin tests, with short output. Give a class name to run only that one.
cd "$(dirname "$0")" || exit 1
command -v gradle >/dev/null || { echo "gradle is missing: load android-tools/env.sh first"; exit 1; }
# Old reports go first, or a run that never began would look like a good one.
mkdir -p app/build; rm -f app/build/test-results/testDebugUnitTest/*.xml
gradle --no-daemon --offline --console=plain -q testDebugUnitTest --rerun ${1:+--tests "app.pocket.$1"} > app/build/tests.txt 2>&1
code=$?
grep -E "^e: " app/build/tests.txt | cut -c1-260 | head -40
python -I failures.py
[ $code -eq 0 ] || { echo "gradle ended with $code"; grep -A3 "went wrong" app/build/tests.txt | cut -c1-260; }
exit $code
