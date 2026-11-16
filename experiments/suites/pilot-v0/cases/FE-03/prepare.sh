#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 2 || "$1" != /* || "$2" != /* || -e "$2" ]]; then
  echo "Usage: $0 /absolute/upstream.tar.gz /absolute/new-candidate-directory" >&2
  exit 2
fi

case_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
expected=933197d90b115da84730ae37323d904680b32243dd50f1078a1cbdd0c6f95c0b
actual=$(shasum -a 256 "$1" | cut -d ' ' -f 1)
[[ "$actual" == "$expected" ]] || { echo "Upstream archive SHA-256 mismatch" >&2; exit 2; }

mkdir -p "$2"
tar -xzf "$1" --strip-components=1 -C "$2"
cp -R "$case_dir/public" "$2/src/frontend/pilot"

export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
export GIT_AUTHOR_NAME='Pilot suite' GIT_AUTHOR_EMAIL='pilot@example.invalid'
export GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME" GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
export GIT_AUTHOR_DATE='2000-01-01T00:00:00Z'
export GIT_COMMITTER_DATE="$GIT_AUTHOR_DATE"
git -C "$2" init --quiet --initial-branch=main --object-format=sha1
git -C "$2" add -A
git -C "$2" commit --quiet --message='Pilot FE-03 review base'
git -C "$2" branch review-base
git -C "$2" apply "$case_dir/review.patch"
git -C "$2" add -A
git -C "$2" commit --quiet --message='Render Pending and Complete sales order badges'
git -C "$2" branch review-head
git -C "$2" rev-parse review-base
git -C "$2" archive --format=tar review-base | shasum -a 256
git -C "$2" rev-parse HEAD
git -C "$2" archive --format=tar HEAD | shasum -a 256
