#!/bin/sh
set -eu
case_root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
receipt=${1:?需要校准日志目录}
mkdir -p "$receipt"
reference=$(mktemp -d "${TMPDIR:-/tmp}/praxis-js01-ref.XXXXXX")
trap 'rm -rf "$reference"' EXIT
cp -R "$case_root/baseline/." "$reference/"
(cd "$case_root/baseline" && npm test) > "$receipt/existing.log" 2>&1
status=0
"$case_root/verify.sh" "$case_root/baseline" > "$receipt/target-before.log" 2>&1 || status=$?
test "$status" = 1
rg -q '✖ accepts the free quote through the checkout middleware|not ok .* accepts the free quote' "$receipt/target-before.log"
rg -q 'ℹ fail 4|# fail 4' "$receipt/target-before.log"
(cd "$reference" && git apply "$case_root/reference.patch" && npm test) > "$receipt/reference-existing.log" 2>&1
"$case_root/verify.sh" "$reference" > "$receipt/target-after.log" 2>&1
printf '基线已有测试通过，目标检查 4 项预期失败，参考实现已有测试和全部 7 项独立检查通过。\n'
