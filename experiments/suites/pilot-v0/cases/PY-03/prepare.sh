#!/bin/sh
set -eu

if [ "$#" -ne 2 ]; then
    echo "Usage: sh prepare.sh <upstream archive> <new candidate directory>" >&2
    exit 2
fi

here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
archive=$1
destination=$2
expected=933197d90b115da84730ae37323d904680b32243dd50f1078a1cbdd0c6f95c0b
actual=$(shasum -a 256 < "$archive")
if [ "${actual%% *}" != "$expected" ]; then
    echo "InvenTree source archive SHA-256 mismatch" >&2
    exit 2
fi

mkdir -p -- "$destination"
if [ -n "$(find "$destination" -mindepth 1 -maxdepth 1 -print -quit)" ]; then
    echo "The candidate directory must be empty" >&2
    exit 2
fi
tar -xzf "$archive" -C "$destination" --strip-components 1
git -C "$destination" init --quiet --object-format=sha1 --initial-branch=pilot --template=
git -C "$destination" config core.autocrlf false
git -C "$destination" apply "$here/prepare.patch"
git -C "$destination" add -f -- .

export GIT_AUTHOR_NAME='Pilot Fixture'
export GIT_AUTHOR_EMAIL='pilot@example.invalid'
export GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME"
export GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
export GIT_AUTHOR_DATE=2026-01-01T00:00:00Z
export GIT_COMMITTER_DATE="$GIT_AUTHOR_DATE"

git -C "$destination" commit --quiet --no-gpg-sign -m 'Prepare pilot fixture'
base=$(git -C "$destination" rev-parse HEAD)
tree=$(git -C "$destination" rev-parse 'HEAD^{tree}')
printf '%s ' "$base"
sh "$here/fingerprint.sh" "$destination" "$tree"

git -C "$destination" apply "$here/review.patch"
git -C "$destination" add -u
git -C "$destination" commit --quiet --no-gpg-sign -m 'Refactor confirmation processing'
head=$(git -C "$destination" rev-parse HEAD)
tree=$(git -C "$destination" rev-parse 'HEAD^{tree}')
printf '%s ' "$head"
sh "$here/fingerprint.sh" "$destination" "$tree"
