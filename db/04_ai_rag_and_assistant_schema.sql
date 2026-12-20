-- =============================================================================
-- ASU Public Research Discovery Atlas — PostgreSQL 17 Schema
-- File 04: AI Research Assistant, Hybrid pgvector RAG, Precomputed Briefs,
--          Semantic Cache, & Read-Only Analytical Tool Sandbox
--
-- Cost-Effectiveness Highlights:
--   - Uses `halfvec(768)` (float16 Matryoshka embeddings from Gemini
--     `gemini-embedding-001` or `text-embedding-004` with output_dimensionality=768).
--   - Cuts vector RAM & storage by 75% vs float32(1536):
--       ~148,000 chunks × 768 × 2 bytes ≈ 227 MB raw + ~380 MB HNSW index!
--   - Eliminates Pinecone/Weaviate/Qdrant (~$70–$300/mo saved).
--   - Precomputed Audience-Adaptive Summaries (`person_ai_summaries`) eliminate
--     repeated LLM calls on popular profile visits (~80–90% LLM cost reduction).
--   - Semantic query cache (`query_response_cache`) serves common FAQ/discovery
--     prompts in <30ms at $0 token cost.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. UNIFIED SEMANTIC VECTOR + BM25 RETRIEVAL CORPUS (~148K chunks total)
--    Tiered Coverage:
--      - ~4,900  person_profile centroids (bio + top fingerprints + awards + IP)
--      - 122,915 publication_abstract chunks (1 per paper with abstract)
--      - 16,259  grant_summary chunks (title + funder + description + investigators)
--      - ~2,810  skysong_technology chunks (~2 per tech: overview/apps + benefits)
--      - 2,053   faculty_excellence_award chunks
--      - 2,038   cv_section chunks (narrative, education, teaching, mentoring, service)
-- -----------------------------------------------------------------------------
CREATE TABLE ai_copilot.knowledge_chunks (
  chunk_id            BIGSERIAL PRIMARY KEY,
  entity_type         ai_copilot.chunk_entity_type_enum NOT NULL,
  entity_id           UUID NOT NULL,               -- FK-by-convention to people / publications / grants / technologies / honors / orgs
  person_id           UUID REFERENCES public_atlas.people(person_id) ON DELETE CASCADE, -- Denormalized for fast person-scoped RAG!
  org_id              UUID REFERENCES public_atlas.organizations(org_id) ON DELETE SET NULL,
  source_system       public_atlas.source_system_enum NOT NULL,
  source_captured_at  TIMESTAMPTZ NOT NULL,
  source_url          TEXT,

  -- Filterable structured facets right inside the vector table (enables pre/post-filtered HNSW iterative scan!)
  pub_or_award_year   SMALLINT,
  domain_tags         TEXT[] NOT NULL DEFAULT '{}',
  title               TEXT NOT NULL,
  chunk_index         SMALLINT NOT NULL DEFAULT 0,
  chunk_text          TEXT NOT NULL,
  citation_label      TEXT NOT NULL,               -- e.g. 'Pure Pub (2025) · Nature · DOI:10.1038/...' or 'Skysong M25-086L^'
  metadata_json       JSONB NOT NULL DEFAULT '{}'::jsonb,

  -- Hybrid retrieval columns: Lexical (BM25/tsvector) + Dense Semantic (halfvec 768)
  content_tsv         TSVECTOR GENERATED ALWAYS AS (
                        setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(title, ''))), 'A') ||
                        setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(chunk_text, ''))), 'B')
                      ) STORED,
  embedding           halfvec(768) NOT NULL,
  embedding_model     TEXT NOT NULL DEFAULT 'gemini-embedding-001@768',
  content_sha256      TEXT NOT NULL,               -- Incremental ETL: only re-embed chunks whose hash actually changed!
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- HNSW cosine index on halfvec(768) — fast (<15ms), memory-frugal, supports pgvector 0.8+ iterative scans
CREATE INDEX idx_chunks_embedding_hnsw
  ON ai_copilot.knowledge_chunks
  USING hnsw (embedding halfvec_cosine_ops)
  WITH (m = 16, ef_construction = 128);

-- Lexical GIN index for exact jargon, gene names, Case IDs (M25-255P^), DOIs, acronyms
CREATE INDEX idx_chunks_content_tsv
  ON ai_copilot.knowledge_chunks USING gin (content_tsv);

-- Targeted facet indexes for scoped RAG ("Ask AI about THIS researcher / THIS unit / 2022-2026")
CREATE INDEX idx_chunks_person_type
  ON ai_copilot.knowledge_chunks (person_id, entity_type, pub_or_award_year DESC NULLS LAST)
  WHERE person_id IS NOT NULL;
CREATE INDEX idx_chunks_type_year
  ON ai_copilot.knowledge_chunks (entity_type, pub_or_award_year DESC NULLS LAST);
CREATE INDEX idx_chunks_org
  ON ai_copilot.knowledge_chunks (org_id) WHERE org_id IS NOT NULL;
CREATE INDEX idx_chunks_entity_lookup
  ON ai_copilot.knowledge_chunks (entity_type, entity_id, chunk_index);

-- -----------------------------------------------------------------------------
-- 2. HYBRID SEARCH FUNCTION (Reciprocal Rank Fusion: Dense Vector + Lexical FTS)
--    Single SQL round-trip! Supports global OR researcher/unit/year/type-scoped RAG.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ai_copilot.hybrid_search_chunks(
  p_query_text        TEXT,
  p_query_embedding   halfvec(768),
  p_limit             INTEGER DEFAULT 15,
  p_entity_types      ai_copilot.chunk_entity_type_enum[] DEFAULT NULL,
  p_person_id         UUID DEFAULT NULL,
  p_org_id            UUID DEFAULT NULL,
  p_year_min          SMALLINT DEFAULT NULL,
  p_year_max          SMALLINT DEFAULT NULL,
  p_vector_weight     DOUBLE PRECISION DEFAULT 0.65,
  p_lexical_weight    DOUBLE PRECISION DEFAULT 0.35,
  p_rrf_k             INTEGER DEFAULT 60
)
RETURNS TABLE (
  chunk_id            BIGINT,
  entity_type         ai_copilot.chunk_entity_type_enum,
  entity_id           UUID,
  person_id           UUID,
  source_system       public_atlas.source_system_enum,
  source_captured_at  TIMESTAMPTZ,
  source_url          TEXT,
  title               TEXT,
  chunk_text          TEXT,
  citation_label      TEXT,
  pub_or_award_year   SMALLINT,
  vector_similarity   DOUBLE PRECISION,
  lexical_rank        DOUBLE PRECISION,
  rrf_score           DOUBLE PRECISION
)
LANGUAGE sql
STABLE AS $$
  WITH vector_hits AS (
    SELECT
      kc.chunk_id,
      (1.0 - (kc.embedding <=> p_query_embedding))::double precision AS sim,
      ROW_NUMBER() OVER (ORDER BY kc.embedding <=> p_query_embedding) AS v_rank
    FROM ai_copilot.knowledge_chunks kc
    WHERE (p_entity_types IS NULL OR kc.entity_type = ANY(p_entity_types))
      AND (p_person_id IS NULL OR kc.person_id = p_person_id)
      AND (p_org_id IS NULL OR kc.org_id = p_org_id)
      AND (p_year_min IS NULL OR kc.pub_or_award_year >= p_year_min)
      AND (p_year_max IS NULL OR kc.pub_or_award_year <= p_year_max)
    ORDER BY kc.embedding <=> p_query_embedding
    LIMIT GREATEST(p_limit * 4, 50)
  ),
  lexical_hits AS (
    SELECT
      kc.chunk_id,
      ts_rank_cd(kc.content_tsv, websearch_to_tsquery('english', public_atlas.immutable_unaccent(p_query_text)))::double precision AS lex,
      ROW_NUMBER() OVER (
        ORDER BY ts_rank_cd(kc.content_tsv, websearch_to_tsquery('english', public_atlas.immutable_unaccent(p_query_text))) DESC
      ) AS l_rank
    FROM ai_copilot.knowledge_chunks kc
    WHERE kc.content_tsv @@ websearch_to_tsquery('english', public_atlas.immutable_unaccent(p_query_text))
      AND (p_entity_types IS NULL OR kc.entity_type = ANY(p_entity_types))
      AND (p_person_id IS NULL OR kc.person_id = p_person_id)
      AND (p_org_id IS NULL OR kc.org_id = p_org_id)
      AND (p_year_min IS NULL OR kc.pub_or_award_year >= p_year_min)
      AND (p_year_max IS NULL OR kc.pub_or_award_year <= p_year_max)
    ORDER BY lex DESC
    LIMIT GREATEST(p_limit * 4, 50)
  ),
  fused AS (
    SELECT
      COALESCE(v.chunk_id, l.chunk_id) AS chunk_id,
      COALESCE(v.sim, 0.0) AS vector_similarity,
      COALESCE(l.lex, 0.0) AS lexical_rank,
      (
        COALESCE(p_vector_weight / (p_rrf_k + v.v_rank), 0.0) +
        COALESCE(p_lexical_weight / (p_rrf_k + l.l_rank), 0.0)
      ) AS rrf_score
    FROM vector_hits v
    FULL OUTER JOIN lexical_hits l ON l.chunk_id = v.chunk_id
  )
  SELECT
    kc.chunk_id,
    kc.entity_type,
    kc.entity_id,
    kc.person_id,
    kc.source_system,
    kc.source_captured_at,
    kc.source_url,
    kc.title,
    kc.chunk_text,
    kc.citation_label,
    kc.pub_or_award_year,
    f.vector_similarity,
    f.lexical_rank,
    f.rrf_score
  FROM fused f
  JOIN ai_copilot.knowledge_chunks kc ON kc.chunk_id = f.chunk_id
  ORDER BY f.rrf_score DESC
  LIMIT p_limit;
$$;

-- -----------------------------------------------------------------------------
-- 3. PRECOMPUTED AUDIENCE-ADAPTIVE RESEARCHER BRIEFS
--    Directly operationalizes the 16 proven Notion research-trend prompt archetypes:
--    1-sentence TL;DR + 100-word Overview + 300-word Deep Dive across 5 audiences!
--    Generated asynchronously on demand / batch -> instant $0 repeat renders.
-- -----------------------------------------------------------------------------
CREATE TABLE ai_copilot.person_ai_summaries (
  summary_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id           UUID NOT NULL REFERENCES public_atlas.people(person_id) ON DELETE CASCADE,
  audience            ai_copilot.summary_audience_enum NOT NULL,
  window_label        TEXT NOT NULL DEFAULT 'last_5_years', -- 'last_5_years' or 'career_all'
  tldr_one_sentence   TEXT NOT NULL,
  overview_100w       TEXT NOT NULL,
  expanded_300w       TEXT NOT NULL,
  themes_json         JSONB NOT NULL DEFAULT '[]'::jsonb,   -- [{theme, questions, methods, findings, limitations}]
  cited_chunk_ids     BIGINT[] NOT NULL DEFAULT '{}',       -- Auditable provenance to exact abstracts/grants/techs
  source_corpus_hash  TEXT NOT NULL,                        -- Invalidates cleanly when new papers/grants arrive
  model_name          TEXT NOT NULL,
  generated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (person_id, audience, window_label)
);

-- -----------------------------------------------------------------------------
-- 4. CONVERSATIONAL AI SESSIONS, TURNS, TOOL TRACE, & CITATIONS
--    Supports anonymous public sessions (ephemeral token) & shareable permalinks.
-- -----------------------------------------------------------------------------
CREATE TABLE ai_copilot.chat_sessions (
  session_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_fingerprint  TEXT,                        -- Hashed anonymous browser/rate-limit key (no PII)
  title               TEXT,
  context_scope_json  JSONB NOT NULL DEFAULT '{}'::jsonb, -- e.g. {page: 'researcher', person_id: '...'}
  is_public_shared    BOOLEAN NOT NULL DEFAULT FALSE,
  share_slug          TEXT UNIQUE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_active_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ai_copilot.chat_messages (
  message_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id          UUID NOT NULL REFERENCES ai_copilot.chat_sessions(session_id) ON DELETE CASCADE,
  turn_index          INTEGER NOT NULL,
  role                TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content_markdown    TEXT NOT NULL,
  -- Structured visual payload rendered inline in UI (comparison tables, bar/trend charts, expert cards)
  structured_widgets  JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- Transparent provenance pills: [{ref: 1, chunk_id, entity_type, entity_id, label, source_system, captured_at, url}]
  citations_json      JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- Tool audit log (hybrid_search, sql_analytics, collaborator_graph) for reliability & debugging
  tool_trace_json     JSONB NOT NULL DEFAULT '[]'::jsonb,
  model_name          TEXT,
  input_tokens        INTEGER,
  output_tokens       INTEGER,
  latency_ms          INTEGER,
  feedback_rating     SMALLINT CHECK (feedback_rating IN (-1, 1)),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (session_id, turn_index)
);

CREATE INDEX idx_chat_messages_session ON ai_copilot.chat_messages (session_id, turn_index);

-- -----------------------------------------------------------------------------
-- 5. SEMANTIC QUERY RESPONSE CACHE (Cuts LLM cost 40–70% on repeat public queries)
-- -----------------------------------------------------------------------------
CREATE TABLE ai_copilot.query_response_cache (
  cache_id            BIGSERIAL PRIMARY KEY,
  normalized_query    TEXT NOT NULL,
  scope_key           TEXT NOT NULL DEFAULT 'global', -- e.g. 'global' or 'person:<uuid>'
  query_embedding     halfvec(768) NOT NULL,
  response_markdown   TEXT NOT NULL,
  structured_widgets  JSONB NOT NULL DEFAULT '[]'::jsonb,
  citations_json      JSONB NOT NULL DEFAULT '[]'::jsonb,
  corpus_version_tag  TEXT NOT NULL,                  -- Bumped on ETL publish to invalidate stale answers
  hit_count           INTEGER NOT NULL DEFAULT 1,
  expires_at          TIMESTAMPTZ NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_query_cache_hnsw
  ON ai_copilot.query_response_cache
  USING hnsw (query_embedding halfvec_cosine_ops);
CREATE INDEX idx_query_cache_scope_ver
  ON ai_copilot.query_response_cache (scope_key, corpus_version_tag, expires_at);

-- -----------------------------------------------------------------------------
-- 6. SAFE READ-ONLY ROLE FOR AI ANALYTICAL SQL TOOL CALLING
--    Allows the AI Assistant to answer quantitative questions ("Top 10 NSF-funded
--    units with Skysong patents") safely with strict 3s timeout & zero write access.
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_assistant_ro') THEN
    CREATE ROLE ai_assistant_ro NOLOGIN;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public_atlas TO ai_assistant_ro;
GRANT USAGE ON SCHEMA ai_copilot TO ai_assistant_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public_atlas TO ai_assistant_ro;
GRANT SELECT ON public_atlas.mv_researcher_directory,
                public_atlas.mv_organization_metrics,
                public_atlas.mv_discipline_landscape,
                public_atlas.mv_annual_institution_trends TO ai_assistant_ro;
GRANT SELECT ON ai_copilot.knowledge_chunks,
                ai_copilot.person_ai_summaries TO ai_assistant_ro;
GRANT EXECUTE ON FUNCTION ai_copilot.hybrid_search_chunks TO ai_assistant_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA public_atlas GRANT SELECT ON TABLES TO ai_assistant_ro;

-- Strict runtime guardrails applied whenever the backend executes AI-generated SQL:
ALTER ROLE ai_assistant_ro SET default_transaction_read_only = on;
ALTER ROLE ai_assistant_ro SET statement_timeout = '3000ms';
ALTER ROLE ai_assistant_ro SET lock_timeout = '500ms';
ALTER ROLE ai_assistant_ro SET work_mem = '32MB';
