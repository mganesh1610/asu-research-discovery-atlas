# Multi-Stage Environment (`dev` -> `staging` -> `main`) & Storage Architecture

This document explains **how stage-wise development works** in the **ASU Research Discovery Atlas** and **where every codebase, database, vector embedding backup, raw public snapshot, and credential is stored**.

---

## 1. Stage-Wise Engineering Pipeline (`feat/GAN-*` -> `dev` -> `staging` -> `main`)

Every change progresses through **three isolated environments**—each backed by its own Git branch, environment contract, PostgreSQL database, and rate-capped Cloudflare Worker proxy:

| Stage | Git Branch | Local Port & Command | PostgreSQL 18 + `pgvector` DB | Cloudflare Gemini Proxy Worker | Daily Rate Cap | Purpose |
| --- | --- | --- | --- | --- | --- | --- |
| **Feature / Dev** | `feat/GAN-*` -> `dev` | `http://localhost:3000` (`npm run dev` / `npm run start`) | `asu_research_atlas_dev` (2.66 GB, 145,065 HNSW vectors) | `asu-atlas-gemini-proxy-dev.defender-asu.workers.dev` | `200` req/day | Rapid UI, SQL, and AI prompt development with disposable dev token |
| **Staging (QA Gate)** | `staging` | `http://localhost:3001` (`npm run dev:staging` / `npm run start:staging`) | `asu_research_atlas_staging` (2.66 GB, 145,065 HNSW vectors) | `asu-atlas-gemini-proxy-staging.defender-asu.workers.dev` | `500` live / `5,000` batch | Full production-mirror QA: `audit_public_only.py`, `<30 ms` SQL benchmarks, Light+Dark browser verification, and 4-job GitHub Actions CI |
| **Production** | `main` (`v1.x.0` tags) | Production host / container | Production PostgreSQL + `pgvector` | `asu-atlas-gemini-proxy.defender-asu.workers.dev` | `2,000` req/day | Immutable tagged releases promoted strictly from verified `staging` |

### Automated Promotion Commands

```bash
# 1. Develop on a Linear-linked feature branch off `dev`
git checkout dev
git checkout -b feat/gan-XX-description

# 2. Merge into `dev` and push (triggers 4-job GitHub Actions CI on `dev`)
git checkout dev && git merge feat/gan-XX-description && git push origin dev

# 3. Promote `dev` -> `staging` (automatically runs gitleaks, staging DB privacy audit,
#    <30ms SQL EXPLAIN ANALYZE benchmarks, Worker tests, Next.js lint/tsc/vitest/build)
./scripts/promote_stage.sh staging
git push origin staging

# 4. Promote verified `staging` -> `main` and tag release
./scripts/promote_stage.sh main
git tag -a v1.1.0 -m "Release v1.1.0"
git push origin main --tags
```

---

## 2. Where Everything Is Stored (Complete Storage Map)

### A. Git-Tracked Source Code (`public-research-atlas/` -> Public GitHub `mganesh1610/asu-research-discovery-atlas`)
Located on disk at:
`/Users/ganesh/Library/CloudStorage/OneDrive-ArizonaStateUniversity/Biodesign/Elsevierpure/public-research-atlas/`

* `src/app/` — All 13 Figma Glass Blueprint screens (with global Light `Sonoran Paper` & Dark `Obsidian Blueprint` theme engine) + 16 Next.js App Router REST/AI routes (`src/app/api/`).
* `src/components/` — `atlas-shell.tsx` (Floating Liquid Glass sidebar, Top Glass Header with **Light/Dark Mode Toggle**, `⌘K` Omni-Search, iOS 27 Mobile Liquid Glass bottom tab bar), `smoked-glass-ai-drawer.tsx` (`⌘J`), and `blueprint-primitives.tsx`.
* `src/lib/` — `db.ts` (`pg` pool + `runReadOnlyAnalyticsSql` `ai_assistant_ro` sandbox), `gemini-proxy.ts`, `env.ts` (`zod` validation), `format.ts`.
* `db/` — PostgreSQL 18 + `pgvector` 1.0 migrations `01` through `07` + `dbeaver_starter_queries.sql`.
* `etl/` — Public-only Python ingestion & Gemini embedding scripts (`load_public_atlas.py`, `prepare_embedding_chunks.py`, `embed_full_corpus.py`, `generate_briefs.py`, `sync_checkpoint_to_db.py`).
* `workers/gemini-proxy/` — Cloudflare Worker TypeScript source (`src/index.ts`, `src/rate-limiter.ts`), `wrangler.jsonc` (`dev`, `staging`, `production` environments), and Miniflare Vitest suite.
* `scripts/` — `migrate.sh`, `run_stage.sh`, `promote_stage.sh`, `audit_public_only.py`, `benchmark_db.py`, `register_dbeaver.sh`, `seal_secret_yubikey.sh`.
* `.github/workflows/ci.yml` — 4-job GitHub Actions pipeline running on every push/PR to `dev`, `staging`, and `main`.

### B. Local PostgreSQL 18.7 + `pgvector` 1.0 Cluster (Outside Git, Local Mac SSD)
* **Cluster Data Directory:** `/opt/homebrew/var/postgresql@18/` (managed via `brew services start postgresql@18`, binaries at `/opt/homebrew/opt/postgresql@18/bin`).
* **Databases:**
  * `asu_research_atlas_dev` (`2,664 MB`, full 145,065 HNSW vectors + 40 precomputed briefs)
  * `asu_research_atlas_staging` (`2,664 MB`, full 145,065 HNSW vectors + 40 precomputed briefs)
* **DBeaver Connections:** Registered non-destructively in `/Applications/DBeaver.app` under folder `ASU Research Discovery Atlas`.

### C. Reusable 145,065-Vector Embedding Backup (Outside Git, Local Mac SSD)
* **Path:** `/Users/ganesh/.local/share/asu-atlas-backups/embeddings_768.parquet` (**202 MB** ZSTD-compressed Parquet containing all 145,065 L2-normalized `gemini-embedding-001` 768d vectors).
* Allows instant ~65-second rebuilds of `dev` or `staging` without re-calling or re-billing the Gemini API.

### D. Upstream Public Portal Captures (Read-Only Inputs, Outside Git Repo)
* `../output/playwright/asu_all_2433_20261008/exports/` (ASU Pure public portal)
* `../output/playwright/skysong_20261202/` (Skysong Innovations public WP catalog; inventor emails scrubbed during ETL)
* `../output/playwright/asu_faculty_excellence_20261202/` (ASU Faculty Excellence public honors & videos)
* *All internal Biodesign dev/prod databases, Nexus Research Roster files, CVs, and internal directories are strictly blocklisted by `etl/load_public_atlas.py` and `scripts/audit_public_only.py`.*

### E. Secrets & Hardware Encryption (Zero Raw Keys on Disk or GitHub)
* **Master `GEMINI_API_KEY`:** Stored **write-only** in **Cloudflare Secrets Store** (`db0d450844df417195d44997850621d9` -> `GEMINI_API_KEY`). Never stored on the Mac SSD, `.env*`, or GitHub.
* **Per-Stage Worker Bearer Tokens & Local DB URLs:** Stored locally in gitignored `0600` files (`.env.local` for `dev`, `.env.staging.local` for `staging`, and `secrets/batch.env` hardware-sealable via YubiKey `age` using `./scripts/seal_secret_yubikey.sh`).
