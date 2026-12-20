#!/usr/bin/env bash
# =============================================================================
# Safely register local PostgreSQL 18 Dev & Staging connections in DBeaver
# without modifying or touching any existing DBeaver connections.
# Also prints exact Local Client Home (/opt/homebrew/opt/postgresql@18/bin).
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DBEAVER_APP="/Applications/DBeaver.app"
PG18_BIN="/opt/homebrew/opt/postgresql@18/bin"

if [[ ! -d "$DBEAVER_APP" ]]; then
  echo "DBeaver not found at $DBEAVER_APP"
  exit 1
fi

extract_pw() {
  local env_file="$1"
  python3 - "$env_file" <<'PY'
import sys, urllib.parse
with open(sys.argv[1]) as f:
    for line in f:
        if line.startswith("DATABASE_URL_ADMIN="):
            url = line.strip().split("=", 1)[1]
            print(urllib.parse.urlparse(url).password or "")
            break
PY
}

DEV_PW="$(extract_pw "$ROOT_DIR/.env.local")"
STG_PW="$(extract_pw "$ROOT_DIR/.env.staging.local")"

echo "Adding local PG18 Dev & Staging connections to DBeaver (preserving all existing connections)..."
echo "Local Client Home for native pg_dump/psql in DBeaver: $PG18_BIN"

# Use DBeaver's official -con CLI argument to append connections cleanly
"$DBEAVER_APP/Contents/MacOS/dbeaver" \
  -con "driver=postgresql|host=localhost|port=5432|database=asu_research_atlas_dev|user=atlas_admin|password=${DEV_PW}|name=ASU Atlas — Local Dev (PG18)|folder=ASU Research Discovery Atlas|save=true|savePassword=true|openConsole=false" \
  -con "driver=postgresql|host=localhost|port=5432|database=asu_research_atlas_staging|user=atlas_admin|password=${STG_PW}|name=ASU Atlas — Local Staging (PG18)|folder=ASU Research Discovery Atlas|save=true|savePassword=true|openConsole=false" \
  >/dev/null 2>&1 &

echo "DBeaver connection registration dispatched."
echo "Starter SQL script ready to open in DBeaver: $ROOT_DIR/db/dbeaver_starter_queries.sql"
