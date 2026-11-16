#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 || "$1" != /* || ! -d "$1" ]]; then
  echo "Usage: $0 /absolute/candidate-directory" >&2
  exit 2
fi

case_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$1"
npm run build
node "$case_dir/judge/verify.mjs" "$1"
