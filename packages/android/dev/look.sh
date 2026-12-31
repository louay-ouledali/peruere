#!/bin/sh
# Both halves of the walk side by side: look.sh <folder> [size]
D="$(dirname "$0")"
node "$D/look.ts" "$1" "${2:-360x800}" chats & node "$D/look.ts" "$1" "${2:-360x800}" rest & wait
