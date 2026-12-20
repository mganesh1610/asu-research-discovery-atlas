-- =============================================================================
-- ASU Public Research Discovery Atlas — PostgreSQL 18 + pgvector 1.0
-- File 07: Cross-Unit Collaboration View, Embedding Batch Ledger, & App Grants
-- =============================================================================

-- 1. Cross-Unit Organization Collaboration Corridors (powers Dark Constellation
--    & Biodesign Institute Explorer screens 77:4 and 82:5)
DROP MATERIALIZED VIEW IF EXISTS public_atlas.mv_unit_collaboration_edges;
CREATE MATERIALIZED VIEW public_atlas.mv_unit_collaboration_edges AS
SELECT
  LEAST(pa.primary_org_id, pb.primary_org_id) AS org_a_id,
  GREATEST(pa.primary_org_id, pb.primary_org_id) AS org_b_id,
  oa.canonical_name AS org_a_name,
  oa.short_code AS org_a_code,
  oa.is_biodesign_unit AS org_a_biodesign,
  ob.canonical_name AS org_b_name,
  ob.short_code AS org_b_code,
  ob.is_biodesign_unit AS org_b_biodesign,
  COUNT(*) AS collaborator_pairs,
  SUM(e.co_publications)::BIGINT AS shared_publications,
  SUM(e.co_grants)::BIGINT AS shared_grants,
  SUM(e.co_technologies)::BIGINT AS shared_technologies,
  ROUND(SUM(e.total_weight), 2) AS corridor_weight
FROM public_atlas.person_collaboration_edges e
JOIN public_atlas.people pa ON pa.person_id = e.person_a_id
JOIN public_atlas.people pb ON pb.person_id = e.person_b_id
JOIN public_atlas.organizations oa ON oa.org_id = LEAST(pa.primary_org_id, pb.primary_org_id)
JOIN public_atlas.organizations ob ON ob.org_id = GREATEST(pa.primary_org_id, pb.primary_org_id)
WHERE pa.primary_org_id IS NOT NULL
  AND pb.primary_org_id IS NOT NULL
  AND pa.primary_org_id <> pb.primary_org_id
GROUP BY 1, 2, 3, 4, 5, 6, 7, 8;

CREATE UNIQUE INDEX idx_mv_unit_collab_pk
  ON public_atlas.mv_unit_collaboration_edges (org_a_id, org_b_id);
CREATE INDEX idx_mv_unit_collab_weight
  ON public_atlas.mv_unit_collaboration_edges (corridor_weight DESC);

-- 2. Resumable Gemini Batch API Embedding Job Ledger
CREATE TABLE IF NOT EXISTS etl_ops.embedding_batches (
  batch_id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shard_index         INTEGER NOT NULL,
  shard_file          TEXT NOT NULL,
  chunk_count         INTEGER NOT NULL,
  embedding_model     TEXT NOT NULL DEFAULT 'gemini-embedding-001@768',
  uploaded_file_name  TEXT,
  batch_job_name      TEXT,
  output_file_name    TEXT,
  status              TEXT NOT NULL DEFAULT 'prepared'
                        CHECK (status IN ('prepared','uploaded','submitted','running','succeeded','loaded','failed')),
  error_message       TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (shard_index, embedding_model)
);

-- 2b. Public Provenance Snapshots View (keeps etl_ops schema 100% inaccessible to runtime roles)
CREATE OR REPLACE VIEW public_atlas.v_public_source_snapshots AS
SELECT
  source_system::text AS source_system,
  snapshot_label,
  captured_at,
  records_loaded
FROM etl_ops.ingestion_runs
WHERE status = 'published'
ORDER BY captured_at DESC;

-- 3. Grant least-privilege runtime access to `atlas_app` and `ai_assistant_ro`
GRANT USAGE ON SCHEMA public_atlas, ai_copilot TO atlas_app;
GRANT SELECT ON ALL TABLES IN SCHEMA public_atlas TO atlas_app;
GRANT SELECT ON public_atlas.mv_researcher_directory,
                public_atlas.mv_organization_metrics,
                public_atlas.mv_discipline_landscape,
                public_atlas.mv_annual_institution_trends,
                public_atlas.mv_unit_collaboration_edges,
                public_atlas.v_grant_funding_dynamic,
                public_atlas.v_public_source_snapshots TO atlas_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_copilot.chat_sessions,
                                        ai_copilot.chat_messages,
                                        ai_copilot.query_response_cache TO atlas_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ai_copilot TO atlas_app;
GRANT SELECT ON ai_copilot.knowledge_chunks,
                ai_copilot.person_ai_summaries TO atlas_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public_atlas TO atlas_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ai_copilot TO atlas_app;

-- Allow atlas_app to SET LOCAL ROLE ai_assistant_ro for sandboxed AI SQL execution
GRANT ai_assistant_ro TO atlas_app;
GRANT SELECT ON public_atlas.mv_researcher_directory,
                public_atlas.mv_organization_metrics,
                public_atlas.mv_discipline_landscape,
                public_atlas.mv_annual_institution_trends,
                public_atlas.mv_unit_collaboration_edges,
                public_atlas.v_grant_funding_dynamic,
                public_atlas.v_public_source_snapshots TO ai_assistant_ro;

-- Harden database & public schema so ai_assistant_ro cannot create temp or permanent objects
DO $$
DECLARE
  v_db TEXT := current_database();
BEGIN
  EXECUTE format('REVOKE CREATE, TEMP ON DATABASE %I FROM PUBLIC', v_db);
  EXECUTE format('REVOKE CREATE, TEMP ON DATABASE %I FROM ai_assistant_ro', v_db);
  EXECUTE 'REVOKE CREATE ON SCHEMA public FROM PUBLIC';
  EXECUTE 'REVOKE CREATE ON SCHEMA public FROM ai_assistant_ro';
  EXECUTE 'REVOKE ALL ON SCHEMA etl_ops FROM PUBLIC, atlas_app, ai_assistant_ro';
END $$;
