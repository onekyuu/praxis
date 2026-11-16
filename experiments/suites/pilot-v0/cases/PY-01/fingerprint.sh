#!/bin/sh
set -eu

if [ "$#" -ne 2 ]; then
    echo "Usage: sh fingerprint.sh <candidate directory> <Git tree>" >&2
    exit 2
fi

snapshot=$(mktemp "${TMPDIR:-/tmp}/inventree-snapshot.XXXXXX")
trap 'rm -f "$snapshot"' EXIT
git -C "$1" -c tar.umask=0000 archive --format=tar \
    --mtime=2026-01-01T00:00:00Z -o "$snapshot" "$2"
sha256=$(shasum -a 256 < "$snapshot")
printf '%s %s\n' "$2" "${sha256%% *}"
