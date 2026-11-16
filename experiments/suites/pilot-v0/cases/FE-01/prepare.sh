#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 2 || "$1" != /* || "$2" != /* || -e "$2" ]]; then
  echo "Usage: $0 /absolute/upstream.tar.gz /absolute/new-candidate-directory" >&2
  exit 2
fi

case_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
expected=5becae6768cab4817a4a4f552af72cc243f9c8b959e720e7b60ed43fb3194c4b
actual=$(shasum -a 256 "$1" | cut -d ' ' -f 1)
[[ "$actual" == "$expected" ]] || { echo "Upstream archive SHA-256 mismatch" >&2; exit 2; }

# Only copy the candidate-visible snapshot. The lockfile is part of the snapshot.
(cd "$case_dir/baseline" && shasum -a 256 -c ../baseline.sha256)
mkdir -p "$2"
while read -r checksum file; do
  mkdir -p "$2/$(dirname -- "$file")"
  cp -- "$case_dir/baseline/$file" "$2/$file"
done < "$case_dir/baseline.sha256"
(cd "$2" && shasum -a 256 -c "$case_dir/baseline.sha256")
