#!/usr/bin/env bash
# =============================================================================
# Automated Multi-Stage Promotion Gate (dev -> staging -> main)
# Verifies secret scan, public-only DB & repo privacy audit, Worker tests,
# Next.js lint/typecheck/unit tests/build, and <30ms SQL benchmarks before
# promoting changes to the target Git stage branch.
#
# Usage:
#   ./scripts/promote_stage.sh staging   # Promotes current/dev -> staging + runs staging DB gate
#   ./scripts/promote_stage.sh main      # Promotes staging -> main after full staging verification
# =============================================================================
set -euo pipefail

TARGET_BRANCH="${1:-staging}"
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

if [[ "$TARGET_BRANCH" != "staging" && "$TARGET_BRANCH" != "main" ]]; then
  echo "Usage: ./scripts/promote_stage.sh [staging|main]"
  exit 1
fi

DB_STAGE="staging"
echo "=== [1/6] Running gitleaks repository secret scan ==="
gitleaks git --redact --no-banner --exit-code 1

echo "=== [2/6] Running Public-Only Privacy & Sandbox Audit on [$DB_STAGE] ==="
(cd etl && uv run python ../scripts/audit_public_only.py --env "$DB_STAGE")

echo "=== [3/6] Running PostgreSQL 18 + pgvector Latency Benchmarks on [$DB_STAGE] ==="
(cd etl && uv run python ../scripts/benchmark_db.py --env "$DB_STAGE")

echo "=== [4/6] Verifying Cloudflare Worker types & Vitest suite ==="
(cd workers/gemini-proxy && npm run typecheck && npm test)

echo "=== [5/6] Verifying Next.js typecheck, ESLint, Vitest & Turbopack build ==="
npm run typecheck
npm run lint
npm test
npm run build

SOURCE_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
echo "=== [6/6] Promoting [$SOURCE_BRANCH] -> [$TARGET_BRANCH] ==="
git checkout "$TARGET_BRANCH"
git merge --no-edit "$SOURCE_BRANCH"
echo "Stage [$TARGET_BRANCH] updated and verified cleanly."
