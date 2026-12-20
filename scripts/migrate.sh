#!/usr/bin/env bash
# =============================================================================
# Apply SQL schema migrations (01 -> 07) cleanly against dev, staging, or custom URL.
# Usage: ./scripts/migrate.sh --env dev|staging [--reset]
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PG_BIN="${PG_BIN:-/opt/homebrew/opt/postgresql@18/bin}"
PSQL="${PG_BIN}/psql"
if [[ ! -x "$PSQL" ]]; then
  PSQL="$(command -v psql)"
fi

TARGET_ENV="dev"
RESET_SCHEMAS="false"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env) TARGET_ENV="$2"; shift 2 ;;
    --reset) RESET_SCHEMAS="true"; shift ;;
    *) echo "Unknown arg: $1"; exit 1 ;;
  esac
done

if [[ -n "${DATABASE_URL_ADMIN:-}" ]]; then
  DB_URL="$DATABASE_URL_ADMIN"
else
  ENV_FILE="$ROOT_DIR/.env.local"
  if [[ "$TARGET_ENV" == "staging" ]]; then
    ENV_FILE="$ROOT_DIR/.env.staging.local"
  fi
  if [[ ! -f "$ENV_FILE" ]]; then
    echo "Missing env file: $ENV_FILE"
    exit 1
  fi
  DB_URL="$(grep '^DATABASE_URL_ADMIN=' "$ENV_FILE" | head -n1 | cut -d= -f2-)"
fi

if [[ "$RESET_SCHEMAS" == "true" ]]; then
  echo "Resetting public_atlas, ai_copilot, etl_ops schemas on [$TARGET_ENV]..."
  "$PSQL" "$DB_URL" -v ON_ERROR_STOP=1 -c "DROP SCHEMA IF EXISTS ai_copilot, public_atlas, etl_ops CASCADE;"
fi

for sql_file in \
  "$ROOT_DIR/db/01_extensions_and_enums.sql" \
  "$ROOT_DIR/db/02_core_public_schema.sql" \
  "$ROOT_DIR/db/03_indexes_fts_and_materialized_views.sql" \
  "$ROOT_DIR/db/04_ai_rag_and_assistant_schema.sql" \
  "$ROOT_DIR/db/06_dynamic_funding_runway.sql" \
  "$ROOT_DIR/db/07_cross_unit_and_ui_views.sql"; do
  echo "Applying $(basename "$sql_file") -> [$TARGET_ENV]..."
  "$PSQL" "$DB_URL" -v ON_ERROR_STOP=1 -f "$sql_file" >/dev/null
done

echo "Migrations 01-07 completed cleanly on [$TARGET_ENV]."
