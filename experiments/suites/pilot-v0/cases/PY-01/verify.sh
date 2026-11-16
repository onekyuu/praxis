#!/bin/sh
set -eu

case "${1:-}" in
    /*) ;;
    *) echo "Usage: sh verify.sh <absolute candidate directory> [existing|acceptance]" >&2; exit 2 ;;
esac
if [ "$#" -gt 2 ] || [ ! -f "$1/src/backend/InvenTree/manage.py" ]; then
    echo "Expected a prepared InvenTree checkout" >&2
    exit 2
fi
case "${2:-all}" in
    all) labels='stock.test_adjustment_report stock.test_api.StockItemListTest.test_export pilot_acceptance' ;;
    existing) labels='stock.test_adjustment_report stock.test_api.StockItemListTest.test_export' ;;
    acceptance) labels=pilot_acceptance ;;
    *) echo "Expected existing or acceptance" >&2; exit 2 ;;
esac

here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
PILOT_SOURCE="$1" PYTHONPATH="$here" sh "$here/run-tests.sh" --verbosity 2 $labels
