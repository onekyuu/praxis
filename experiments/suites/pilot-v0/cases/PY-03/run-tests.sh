#!/bin/sh
set -eu

repo=${PILOT_SOURCE:-$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)}
runtime=$(mktemp -d "${TMPDIR:-/tmp}/inventree-pilot.XXXXXX")
trap 'rm -rf "$runtime"' EXIT
printf '{}\n' > "$runtime/config.yaml"
printf '# Empty plugin list\n' > "$runtime/plugins.txt"

export PYTHONDONTWRITEBYTECODE=1
export XDG_CACHE_HOME="$runtime/cache"
export INVENTREE_CONFIG_FILE="$runtime/config.yaml"
export INVENTREE_PLUGIN_FILE="$runtime/plugins.txt"
export INVENTREE_DB_ENGINE=sqlite3
export INVENTREE_DB_NAME="$runtime/inventree.sqlite"
export INVENTREE_MEDIA_ROOT="$runtime/media"
export INVENTREE_STATIC_ROOT="$runtime/static"
export INVENTREE_BACKUP_DIR="$runtime/backup"
export INVENTREE_SECRET_KEY=inventree-pilot-tests-local-key
export INVENTREE_DEBUG=true
export INVENTREE_SITE_URL=http://localhost:8000
export INVENTREE_AUTO_UPDATE=false
export INVENTREE_LOG_LEVEL=ERROR

cd "$repo"
"${PILOT_PYTHON:-python3.13}" src/backend/InvenTree/manage.py test --keepdb --noinput --debug-mode "$@"
