#!/bin/sh
set -eu
case_root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
candidate=$(CDPATH= cd -- "${1:?需要候选工作目录}" && pwd)
PRAXIS_CANDIDATE="$candidate" node --test "$case_root/verification/quote.test.cjs"
