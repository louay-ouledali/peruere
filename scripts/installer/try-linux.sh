#!/usr/bin/env bash
# Only for the build on GitHub: installs the .deb, starts Peruere on a screen that nobody sees, twice, and takes pictures.
# bash scripts/installer/try-linux.sh <folder with the installers> <folder for the pictures>
set -euo pipefail
from=$1; look=$2; mkdir -p "$look"
[ -n "${CI:-}" ] || { echo "This installs a program. It is only meant for the build."; exit 2; }
sudo apt-get update -qq
sudo apt-get install -y -qq xvfb imagemagick x11-utils > /dev/null
sudo apt-get install -y -qq "$(ls "$from"/*.deb)" > "$look/install.txt" 2>&1 || { tail -30 "$look/install.txt"; exit 1; }
program=$(dpkg -L peruere | grep -E '^/opt/[^/]+/peruere$')
echo "Installed: $program, $(dpkg-query -W -f '${Installed-Size}' peruere) KB"
dpkg -L peruere | grep -E '\.desktop$|hicolor.*png$' | head
missing=$(ldd "$program" | grep 'not found' || true); [ -z "$missing" ] || { echo "Missing: $missing"; exit 1; }
start() { # name for its words, its picture and its home folder, program, seconds
  xvfb-run -a -s '-screen 0 1440x900x24' bash -c '
    mkdir -p "$1"; HOME="$1" "$2" > "$3.txt" 2>&1 & app=$!
    sleep "$4"
    import -window root "$3.png"
    xwininfo -root -tree | grep -i peruere || true
    kill -0 $app && echo "It runs." || { echo "It ended by itself:"; tail -40 "$3.txt"; exit 1; }
    kill $app; for i in $(seq 1 40); do kill -0 $app 2>/dev/null || { echo "It ended when asked."; exit 0; }; sleep 0.25; done; echo "It did not end when asked."; kill -9 $app
  ' _ "$RUNNER_TEMP/home-$1" "$2" "$look/$1" "$3"
}
start deb "$program" 20
image=$(ls "$from"/*.AppImage); chmod +x "$image"
APPIMAGE_EXTRACT_AND_RUN=1 start appimage "$image" 30
