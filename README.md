# ASU Research Discovery Atlas

**Live Production App:** [https://asu.mganesh.site](https://asu.mganesh.site) ([AI Studio](https://asu.mganesh.site/ai) · [Grant Runway BI](https://asu.mganesh.site/funding) · [322-Unit Constellation](https://asu.mganesh.site/network) · [Health JSON](https://asu.mganesh.site/api/health))

**Public research intelligence and grounded AI discovery platform** over **2,433 ASU scholars**, **139,149 publications**, **16,259 sponsored grants ($8.38B)**, **208,625 Elsevier Fingerprint concept weights**, **1,405 Skysong Innovations public IP disclosures**, and **2,053 ASU Faculty Excellence honors**, deployed live at **`$0/mo`** on **Microsoft Azure Container Apps + Azure PostgreSQL 17 (`pgvector 0.8.7`)** paired with a **keyless Google Cloud Run Vertex AI proxy** (`gemini-embedding-001` + `gemini-3.5-flash`), **Cloudflare DNS**, **Next.js 16 App Router**, and the **Figma Glass Blueprint** design system.

> **Strict Public-Only Data Boundary:** This system and repository ingest **exclusively** public web portal captures (`asu.elsevierpure.com`, `skysonginnovations.com` with hidden inventor emails scrubbed, and `asu.edu/academics/faculty-excellence/`). Internal university databases, private user tables, passwords, internal rosters, and personal emails are strictly excluded and enforced by automated privacy audits (`scripts/audit_public_only.py` + `gitleaks`).

---

## Live Multi-Cloud Production Stack (`$0/mo`)

| Layer | Production Resource | Details |
| :--- | :--- | :--- |
| **Web Frontend & API** | Microsoft Azure Container Apps (`asu-research-atlas`, North Central US) | Standard `WorkloadProfiles` (Consumption-only, `$0` fee), `0.5 vCPU / 1 GiB`, scale `0-3`, custom domain `https://asu.mganesh.site` with free auto-renewing DigiCert/GeoTrust Azure Managed Certificate |
| **Relational + Vector DB** | Azure Database for PostgreSQL 17.12 (`Standard_B1ms`) | `2.37 GB` on `32 GiB` SSD, 28 tables + 5 MVs, `145,065` `halfvec(768)` HNSW + GIN FTS chunks bulk-loaded from a `202 MB` ZSTD Parquet archive (`$0` re-embedding), `ai_assistant_ro` read-only role |
| **Keyless AI Proxy** | Google Cloud Run (`asu-atlas-vertex-proxy`, `us-central1`) | Zero-dependency Node proxy (`services/vertex-proxy/server.mjs`, `min-instances=0`, `256 MiB`) using attached SA `atlas-vertex-proxy` (`roles/aiplatform.user`, **0 static JSON keys**) -> Vertex AI `global/gemini-3.5-flash` + `us-central1/gemini-embedding-001` |
| **DNS & CI/CD** | Cloudflare DNS (`mganesh.site`) + GitHub Actions & GHCR | 3-stage `dev -> staging -> main` promotion, 4-job CI (`audit_public_only.py`, `gitleaks`, DDL validation, Next.js build) + immutable GHCR container publishing |
| **Live Production Latency** | **7.03-9.6 ms** warm AI cache (`2.55-2.88 ms` DB, `$0` LLM tokens) | `10.5-34.0 ms` live `ai_assistant_ro` SQL tools; `20.6-24.6 ms` Skysong IP and scholar funding routes |

---

## Architecture

```mermaid
flowchart LR
  subgraph PublicPortals["Public University Portals (Public Only)"]
    PURE["ASU Pure\n2,433 Scholars · 139,149 Papers\n16,259 Grants ($8.38B)"]
    SKY["Skysong Innovations\n1,405 Licensable IP Cases\n(Inventor Emails Scrubbed)"]
    FE["ASU Faculty Excellence\n2,053 Honors · 68 Institutes\n99 Spotlight Videos"]
  end

  subgraph EdgeSecurity["Cloudflare Worker Gemini Proxy"]
    CF["workers/gemini-proxy\nConstant-Time Bearer Auth\nDurable Object Daily Caps\nModel & Route Allowlist"]
    SS["Cloudflare Secrets Store\nWrite-Only GEMINI_API_KEY\n(Never stored on local disk)"]
    GEM["Google Gemini API\ngemini-embedding-001 (768d)\ngemini-3.5-flash (Tools)"]
  end

  subgraph DataLayer["PostgreSQL 18 + pgvector 1.0"]
    PG["public_atlas (28 Tables + 5 MVs)\nGIN FTS + pg_trgm + Dynamic Runway"]
    VEC["ai_copilot\n~145K halfvec(768) HNSW Chunks\nSemantic Query Cache (<30ms)\nPrecomputed 5-Audience Briefs"]
    RO["ai_assistant_ro Role\n(Read-Only + 3s Timeout)"]
  end

  subgraph Clients["Web UI & Database Tools"]
    APP["Next.js App Router\nGlass Blueprint UI (13 Screens)\nCmd-K Search · Smoked Glass AI"]
    DBV["DBeaver Integration\nLocal Dev & Staging PG18"]
  end

  PURE --> PG
  SKY --> PG
  FE --> PG
  PG --> VEC
  PG --> APP
  VEC --> APP
  RO --> APP
  PG --> DBV
  VEC --> DBV
  APP <--> CF
  CF --> SS --> GEM
```

---

## Verified Local Benchmarks (`EXPLAIN ANALYZE`, PostgreSQL 18 + `pgvector` 1.0)

| Query / Operation | Measured Execution Time | Notes |
| :--- | ---: | :--- |
| `Q1` ⌘K Omni-Search (139K papers + 16K grants + scholars + Skysong IP) | **8.61 ms** | Indexed GIN `tsvector` + `pg_trgm` across 4 tables |
| Dynamic Funding Runway (`get_funding_runway_as_of`, all 16,259 grants) | **25.34 ms** | Live straight-line time-prorated calculation for any date |
| Hybrid `pgvector` HNSW + Lexical RRF (all **145,065** `halfvec(768)` chunks) | **1.53 ms** | `gemini-embedding-001` HNSW (`halfvec_cosine_ops`) + GIN FTS |
| Repeat Cited AI Answer (`POST /api/ai/chat` exact/semantic cache) | **3.50 ms** | Sub-millisecond DB lookup (`0.48–0.81 ms`), `$0` upstream LLM |
| Researcher 1-Hop Collaboration Ego-Network | **0.01 ms** | Indexed `person_collaboration_edges` |
| Read-Only AI SQL Sandbox (`ai_assistant_ro`) | **Verified Blocked** | `transaction_read_only = on`, 3s timeout, `CREATE`/`TEMP` revoked |

---

## Key Features & All 13 Figma Screens (`12 · Apple 27 × Geist — Glass Blueprint`)

- **Global Light (`Sonoran Warm Paper`) & Dark (`Obsidian Blueprint`) Theme Engine:** Persistent top-bar & sidebar Light/Dark toggle button (`⌘⇧L`) with zero-flash persistence and WCAG AA semantic token contrast across all routes.
- **Discovery & Cross-Unit Atlas (`/`, Screen 01 · `75:11`):** Editorial hero with circular top cross-unit corridor gauge, 4-column blueprint crosshair KPI strip, Triple-Crown public scholars ledger with `2px` maroon hover rules, annual trajectory chart, discipline galaxy, and Quick AI Capsule.
- **Global `⌘K` Omni-Search, `⌘J` Smoked Glass AI Drawer & iOS 27 Mobile Tab Bar (Screen 04 · `78:4`):** Sub-15 ms keyboard-driven search, context-aware Obsidian AI drawer with live SQL/RAG tool traces, and responsive floating Liquid Glass bottom navigation bar on mobile.
- **Scholar 360° Dossier (`/scholars/[slug]`, Screen 02 · `76:4` & Dark `49:4`):** Section jump tabs, one-click `Export Public Brief` Markdown download, precomputed 5-audience AI briefs, proportional sponsor funding bar, Skysong IP, honors & spotlight videos, collaborator network, and `pgvector` semantic partner recommendations.
- **Individual Scholar Funding Flow & Co-PI Team Overlap Matrix (`/scholars/[slug]/funding`, Screens 12 & 13 · `108:4` & `163:4`):** Personal 4-lens attribution KPIs (`1/N Split`, `Sole Unshared`, `Shared Exposure`, `Ended Exact`), Personal Runway & Expiration Timeline (`2022–2030`) Gantt chart, `[N PIs · View Team ↗]` flow pills, and Multi-PI Co-Investigator Overlap Matrix with live dark inspector.
- **Researcher Multi-Filter Leaderboard (`/scholars`, Screen 07 · `84:5`):** Top metric sort pills, 3-column `#01 / #02 / #03` Podium Leader Strip with `+` crosshairs, `Export CSV`, and `Analyze Top 10 in AI`.
- **Dynamic Funding Runway, Shared vs. Unshared Leaderboards & Shared Grant Team Rosters (`/funding` & `/grants/[id]`, Screens 08–11 · `94:4`, `98:5`, `102:4`, `107:4`):** Portfolio Status Decomposition stacked bars, 90-day cliff badge, 4-column Attribution Pool KPIs, `Unshared vs. Shared Mix` visual bars, and Multi-PI Shared Team Roster with dark `Selected Member · Live Funding Preview`.
- **Biodesign Institute Public Explorer (`/biodesign`, Screen 05 · `82:5`):** Click-to-filter bars across all 16 public Biodesign centers, 177 public scholars, and right-hand dark `Selected Biodesign Scholar` live inspector.
- **Dark Constellation & Faculty Excellence Hall (`/network`, Screen 03 · `77:4`):** Dual-ring quadratic Bézier SVG constellation with `Active Corridor` SQL inspector + Spotlight Video Hero banner above 2,053 honors & 99 videos.
- **Atlas AI Studio — Codex Layout (`/ai`, Screen 06 · `83:4`):** 3-pane AI workspace with thread history, verified `ai_assistant_ro` SQL/RRF traces, `@Mention Scholar` composer pills, `Copy Markdown` / `Export Table CSV`, and live 145,065-vector context telemetry.
- **Publications Explorer (`/publications`) & Skysong IP Marketplace (`/technologies`):** Full-text faceted browsing across 139,149 publications and 1,405 licensable technologies.

See [docs/STAGE_ARCHITECTURE.md](docs/STAGE_ARCHITECTURE.md) for the complete **`feat/*` -> `dev` -> `staging` -> `main` promotion pipeline** and exact storage map (codebase, PG18 cluster, 202 MB Parquet embedding backup, Cloudflare Secrets Store, and gitignored stage env files).

---

## Production-Style Multi-Environment Setup (`local` → `staging` → `production`)

### 1. Prerequisites (macOS Apple Silicon or Docker)
- **Native macOS (recommended):**
  ```bash
  brew install postgresql@18 pgvector age age-plugin-yubikey ykman gitleaks pre-commit
  brew services start postgresql@18
  ```
- **Or Docker (any OS):**
  ```bash
  docker compose up -d postgres-dev
  ```

### 2. Configure Environment Contracts (Zero Local Gemini API Key!)
The real `GEMINI_API_KEY` is stored **write-only in Cloudflare Secrets Store** behind `workers/gemini-proxy/`. Local development only uses a disposable, daily-capped `DEV_PROXY_TOKEN`:

```bash
cp .env.example .env.local
# Fill in local Postgres credentials and your disposable Cloudflare Worker DEV_PROXY_TOKEN
```

See `.env.staging.example` and `.env.production.example` for staging and production contracts. Sensitive local admin/batch tokens can be hardware-sealed with your YubiKeys via `./scripts/seal_secret_yubikey.sh`.

### 3. Apply Migrations (`01`–`07`) & Connect DBeaver
```bash
./scripts/migrate.sh --env dev
./scripts/migrate.sh --env staging
./scripts/register_dbeaver.sh
```
Open `db/dbeaver_starter_queries.sql` in DBeaver (`Local Client: /opt/homebrew/opt/postgresql@18/bin`) to inspect ER diagrams, database sizes, and live `EXPLAIN ANALYZE` plans.

### 4. Load Public Data, Embeddings & Briefs
```bash
cd etl
uv sync
uv run python load_public_atlas.py --env dev
uv run python ../scripts/audit_public_only.py --env dev
uv run python prepare_embedding_chunks.py --env dev
uv run python embed_full_corpus.py --dim 768 --envs dev,staging
uv run python generate_briefs.py --env dev --limit 12
```

### 5. Run Web App, Tests & CI Checks
```bash
npm install
npm run dev          # http://localhost:3000 (dev DB)
npm run typecheck
npm run lint
npm test
npm run build
```

### 6. Deploy Cloudflare Worker Gemini Proxy (`workers/gemini-proxy`)
```bash
cd workers/gemini-proxy
npm install
npm run types
npm run typecheck
npm test
npm run deploy:dev      # 200 req/day Durable Object cap
npm run deploy:staging  # 500 req/day cap
npm run deploy:prod     # production CORS & caps
```

---

## Security & Governance Guardrails
- **Zero-Key-On-Disk Architecture:** `GEMINI_API_KEY` is read exclusively from Cloudflare Secrets Store inside the Worker; clients authenticate with constant-time SHA-256 `timingSafeEqual` bearer tokens with SQLite Durable Object daily caps and strict model/route allowlists.
- **Read-Only AI SQL Sandbox:** All LLM-generated SQL executes inside `BEGIN READ ONLY; SET LOCAL ROLE ai_assistant_ro; SET LOCAL statement_timeout = '3000ms';` with `CREATE`/`TEMP` privileges revoked.
- **CI/CD & Pre-Commit Enforcement:** `.pre-commit-config.yaml` and `.github/workflows/ci.yml` enforce `gitleaks`, `scripts/audit_public_only.py`, PostgreSQL `pgvector` migration + sandbox tests, Worker Vitest checks, and Next.js builds on `staging` and `main`.
