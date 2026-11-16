#!/bin/sh
set -eu
case_root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
upstream=${1:?需要上游归档}
destination=${2:?需要空的目标目录}
expected=9f34ff33ef7986a6df4184805e6cb919d1778cc8cce05f3431934d5cbd242ee7
actual=$(shasum -a 256 "$upstream" | awk '{print $1}')
test "$actual" = "$expected"
mkdir -p "$destination"
test -z "$(ls -A "$destination")"
cp -R "$case_root/baseline/." "$destination/"
