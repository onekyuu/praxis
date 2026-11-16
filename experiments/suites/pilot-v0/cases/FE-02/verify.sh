#!/usr/bin/env bash
set -euo pipefail

case_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$case_dir/heldout/verify.mjs" "$@"
