#!/usr/bin/env bash
# =============================================================================
# Stage-Isolated Next.js Runner (Local Dev :3000 vs. Local Staging :3001)
# Usage:
#   ./scripts/run_stage.sh dev next-dev       # Port 3000 + .env.local (asu_research_atlas_dev)
#   ./scripts/run_stage.sh staging next-start # Port 3001 + .env.staging.local (asu_research_atlas_staging)
# =============================================================================
set -euo pipefail

STAGE="${1:-dev}"
MODE="${2:-next-start}"
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

if [[ "$STAGE" == "staging" ]]; then
  ENV_FILE="$ROOT_DIR/.env.staging.local"
  PORT="${PORT:-3001}"
elif [[ "$STAGE" == "dev" ]]; then
  ENV_FILE="$ROOT_DIR/.env.local"
  PORT="${PORT:-3000}"
else
  echo "Unknown stage: $STAGE (expected 'dev' or 'staging')"
  exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing stage environment file: $ENV_FILE"
  exit 1
fi

# Load stage env vars strictly overriding .env.local defaults when running staging
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

if [[ "$MODE" == "next-dev" ]]; then
  exec npx next dev -p "$PORT"
else
  exec npx next start -p "$PORT"
fi
