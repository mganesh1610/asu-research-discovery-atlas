# ASU Research Discovery Atlas

**Public research intelligence & grounded AI discovery platform** over **2,433 ASU scholars**, **139,149 publications**, **16,259 sponsored grants ($8.38B)**, **208,625 Elsevier Fingerprint concept weights**, **1,405 Skysong Innovations public IP disclosures**, and **2,053 ASU Faculty Excellence honors**—built with **PostgreSQL 18**, **`pgvector` 1.0**, **Gemini** (`gemini-embedding-001` + `gemini-3.5-flash`) behind a **Cloudflare Worker security proxy**, **Next.js App Router**, and the **Figma Glass Blueprint** design system.

> **Strict Public-Only Data Boundary:** This system and repository ingest **exclusively** public web portal captures (`asu.elsevierpure.com`, `skysonginnovations.com` with hidden inventor emails scrubbed, and `asu.edu/academics/faculty-excellence/`). Internal university databases, private user tables, passwords, Nexus Research Roster records, and personal emails are strictly excluded and enforced by automated privacy audits (`scripts/audit_public_only.py` + `gitleaks`).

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
| `Q1` ⌘K Omni-Search (139K papers + 16K grants + scholars + Skysong IP) | **8.11 ms** | Indexed GIN `tsvector` + `pg_trgm` across 4 tables |
| Dynamic Funding Runway (`get_funding_runway_as_of`, all 16,259 grants) | **23.47 ms** | Live straight-line time-prorated calculation for any date |
| Researcher 1-Hop Collaboration Ego-Network | **0.01 ms** | Indexed `person_collaboration_edges` |
| Read-Only AI SQL Sandbox (`ai_assistant_ro`) | **Verified Blocked** | `transaction_read_only = on`, 3s timeout, `CREATE`/`TEMP` revoked |

---

## Key Features & Screens (`Figma · 12 Apple 27 × Geist — Glass Blueprint`)

- **Discovery & Cross-Unit Atlas (`/`):** Editorial hero with circular top cross-unit corridor gauge, 4-column blueprint crosshair KPI strip, Triple-Crown public scholars table, annual trajectory chart, discipline galaxy, and Quick AI Capsule.
- **Global `⌘K` Omni-Search & `⌘J` Smoked Glass AI Drawer:** Sub-15 ms keyboard-driven search across scholars, papers, grants, and Skysong IP, paired with a context-aware Obsidian AI drawer showing live SQL/RAG tool traces and verified citations.
- **Scholar 360° Dossier (`/scholars/[slug]`):** Multi-source provenance badges, precomputed 5-audience AI briefs (`Scientists`, `Students`, `Industry/IP`, `Executive`, `Public`), dynamic funding portfolio with clickable multi-PI team drills, Skysong IP, honors & spotlight videos, collaborator network, and `pgvector` semantic partner recommendations.
- **Dynamic Funding Runway Suite (`/funding` & `/grants/[id]`):** Interactive date scrubber (`2024`–`2030`) recomputing exact Ended vs. straight-line time-prorated Active Elapsed & Remaining balances, Expiration Cliff chart, Shared vs. Unshared Remaining Funds Leaderboard (`Lead PI`, `Equal Split 1/N`, `Sole Unshared`, `Full Credit`), and Multi-PI Shared Team Roster drill-down.
- **Biodesign Institute Public Explorer (`/biodesign`):** Strictly public slice across all 16 ASU Biodesign centers, 177 public scholars, cross-unit bridges, and Biodesign remaining funding leaderboard.
- **Dark Constellation & Faculty Excellence Hall (`/network`):** Dark-mode cross-unit collaboration network graph paired with searchable Faculty Excellence honors and 99 spotlight videos.
- **Atlas AI Studio — Codex Layout (`/ai`):** Full-screen split AI workspace with thread history, verified tool call traces (`ai_assistant_ro`), inline SQL result tables, citation pills, and live context/vector telemetry.
- **Publications Explorer (`/publications`) & Skysong IP Marketplace (`/technologies`):** Full-text faceted browsing across 139,149 publications and 1,405 licensable technologies.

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
