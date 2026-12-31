#!/bin/sh
# Builds the screens and the signed APK, checks it, and puts it into a folder: release.sh <folder with the key> <folder for the APK>
# The password stays out of Gradle's caches, that's why the configuration cache is off here.
set -e
KEY="$(cd "$1" && pwd)"; OUT="$(cd "$2" && pwd)"; cd "$(dirname "$0")"
mixed() { cygpath -m "$1" 2>/dev/null || echo "$1"; }
TOOLS="$ANDROID_HOME/build-tools/37.0.0"
(cd ../.. && npm run build -w packages/android >/dev/null 2>&1)
gradle --no-daemon --offline --no-configuration-cache --console=plain -q assembleRelease -PkeyFolder="$(mixed "$KEY")"
APK=app/build/outputs/apk/release/app-release.apk
java -jar "$(mixed "$TOOLS/lib/apksigner.jar")" verify --verbose --print-certs $APK | grep -E "^Verifies|v[0-9.]+ scheme.*true|certificate (DN|SHA-256)"
"$TOOLS/aapt2" dump badging $APK > app/build/badging.txt
grep -E "^package|dkVersion|uses-permission|application-label:|native-code|debuggable" app/build/badging.txt
if grep -q debuggable app/build/badging.txt; then echo "It can be debugged, so it isn't one to give away."; exit 1; fi
NAME="$(sed -n "s/^application-label:'\(.*\)'/\1/p" app/build/badging.txt | tr "A-Z " "a-z-")-$(sed -n "s/.*versionName='\([^']*\)'.*/\1/p" app/build/badging.txt).apk"
cp $APK "$OUT/$NAME"; ls -l "$OUT/$NAME" | awk '{print $5, "bytes"}'; sha256sum "$OUT/$NAME"
