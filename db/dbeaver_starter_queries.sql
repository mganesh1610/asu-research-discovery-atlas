-- =============================================================================
-- ASU Research Discovery Atlas — DBeaver Starter Verification & Benchmark Script
-- Safe Public-Only Local PostgreSQL 18 + pgvector 1.0
-- =============================================================================

-- 1. Verify PostgreSQL 18 + pgvector 1.0 and extensions
SELECT version();
SELECT extname, extversion
FROM pg_extension
WHERE extname IN ('vector', 'pg_trgm', 'unaccent', 'btree_gin', 'pgcrypto')
ORDER BY extname;

-- 2. Verify Total Database Size & Top Tables by On-Disk Size
SELECT pg_size_pretty(pg_database_size(current_database())) AS total_db_size;

SELECT
  schemaname || '.' || relname AS relation,
  pg_size_pretty(pg_total_relation_size(relid)) AS total_size,
  pg_size_pretty(pg_relation_size(relid)) AS table_size,
  pg_size_pretty(pg_indexes_size(relid)) AS index_size,
  n_live_tup AS est_rows
FROM pg_stat_user_tables
ORDER BY pg_total_relation_size(relid) DESC
LIMIT 20;

-- 3. Public-Only Data Counts & Total Grant Funding ($8.38B check)
SELECT
  (SELECT COUNT(*) FROM public_atlas.people) AS scholars,
  (SELECT COUNT(*) FROM public_atlas.publications) AS publications,
  (SELECT COUNT(*) FROM public_atlas.grants) AS grants,
  (SELECT ROUND(SUM(funding_total_usd) / 1e9, 2) FROM public_atlas.grants) AS total_grants_billions_usd,
  (SELECT COUNT(*) FROM public_atlas.technologies) AS skysong_technologies,
  (SELECT COUNT(*) FROM public_atlas.person_honors_and_roles) AS excellence_honors,
  (SELECT COUNT(*) FROM ai_copilot.knowledge_chunks) AS embedded_vector_chunks;

-- 4. Sub-30ms Omni-Search Benchmark (EXPLAIN ANALYZE)
EXPLAIN (ANALYZE, BUFFERS)
WITH q AS (
  SELECT
    'nanotechnology'::text AS raw_q,
    public_atlas.normalize_name('nanotechnology') AS norm_q,
    websearch_to_tsquery('english', public_atlas.immutable_unaccent('nanotechnology')) AS tsq
)
SELECT 'researcher' AS kind, d.slug, d.display_name, d.display_citations
FROM public_atlas.mv_researcher_directory d, q
WHERE d.search_tsv @@ q.tsq OR d.normalized_name % q.norm_q
ORDER BY (ts_rank_cd(d.search_tsv, q.tsq) + similarity(d.normalized_name, q.norm_q) * 2.0) DESC
LIMIT 5;

-- 5. Dynamic Funding Runway as of Today (Straight-Line Time-Prorated)
SELECT * FROM public_atlas.get_funding_runway_as_of(CURRENT_DATE, NULL, NULL);

-- 6. Top 10 Scholars by Remaining Active Funding (Shared vs Unshared)
SELECT display_name, primary_org_name, active_grants_count,
       total_est_remaining_usd, unshared_est_remaining_usd, shared_est_remaining_usd
FROM public_atlas.get_scholar_funding_leaderboard_as_of(CURRENT_DATE, 'all', FALSE, 10);

-- 7. Verify Read-Only AI Sandbox Role Guardrails
SELECT rolname, rolconfig
FROM pg_roles
WHERE rolname = 'ai_assistant_ro';
