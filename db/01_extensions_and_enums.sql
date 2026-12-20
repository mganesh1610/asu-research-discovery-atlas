-- =============================================================================
-- ASU Public Research Discovery Atlas — PostgreSQL 17 Schema
-- File 01: Extensions, Custom Schemas, and Domain Enumerations
--
-- Scope: PUBLIC DATA ONLY (excludes Nexus Research Roster, internal Biodesign
-- dev/prod `users` tables, passwords, internal user IDs, and hidden non-public
-- inventor emails).
--
-- Target Engine: PostgreSQL 16/17 with pgvector (>= 0.7.0 for halfvec + HNSW
-- iterative scan), pg_trgm, unaccent, btree_gin, pgcrypto.
-- =============================================================================

-- Core extensions (supported natively on Neon, Supabase, GCP Cloud SQL, AWS RDS)
CREATE EXTENSION IF NOT EXISTS pgcrypto;      -- gen_random_uuid(), digest()
CREATE EXTENSION IF NOT EXISTS pg_trgm;       -- Fast fuzzy/prefix ILIKE & typo search
CREATE EXTENSION IF NOT EXISTS unaccent;      -- Diacritic-insensitive author/title search
CREATE EXTENSION IF NOT EXISTS btree_gin;     -- Composite GIN indexes (scalar + tsvector)
CREATE EXTENSION IF NOT EXISTS vector;        -- pgvector >= 0.7.0 (halfvec + HNSW)

-- Logical schema separation:
--   public_atlas : Serving tables, materialized views, and search functions
--   ai_copilot   : Vector chunks, precomputed AI briefs, chat sessions, cache
--   etl_ops      : Ingestion runs, staging metadata, provenance audit logs
-- (Future private Nexus integration, if ever authorized, belongs in a separate
--  isolated database or schema with strict RBAC — never mixed into public_atlas.)
CREATE SCHEMA IF NOT EXISTS public_atlas;
CREATE SCHEMA IF NOT EXISTS ai_copilot;
CREATE SCHEMA IF NOT EXISTS etl_ops;

-- Immutable unaccent wrapper so it can be used inside GENERATED columns & indexes
CREATE OR REPLACE FUNCTION public_atlas.immutable_unaccent(text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE STRICT AS
$$
  SELECT public.unaccent('public.unaccent', $1);
$$;

-- Canonical name normalizer (lowercased, unaccented, punctuation collapsed)
CREATE OR REPLACE FUNCTION public_atlas.normalize_name(text)
RETURNS text
LANGUAGE sql
IMMUTABLE PARALLEL SAFE STRICT AS
$$
  SELECT btrim(regexp_replace(lower(public_atlas.immutable_unaccent($1)), '[^a-z0-9]+', ' ', 'g'));
$$;

-- =============================================================================
-- ENUMERATIONS (Preserving exact evidence & provenance distinctions)
-- =============================================================================

-- Source systems strictly limited to public repositories
CREATE TYPE public_atlas.source_system_enum AS ENUM (
  'asu_pure',                 -- https://asu.elsevierpure.com/ (2026-10-08 capture)
  'skysong_innovations',      -- https://skysonginnovations.com/ (2026-12-02 capture)
  'asu_faculty_excellence',   -- https://www.asu.edu/academics/faculty-excellence/ (2026-12-02)
  'asu_search_directory',     -- https://search.asu.edu/ public profile API & HTML (2026-11-06 / 12-02)
  'public_faculty_cv',        -- Publicly linked faculty CVs (2026-11-02 / CV Extract)
  'orcid_public',             -- Public ORCID registry verification (2026-11-06)
  'openalex_public'           -- Public OpenAlex scholarly metadata enrichment
);

-- Explicit identity-reconciliation states (never conflate provisional vs verified!)
CREATE TYPE public_atlas.match_status_enum AS ENUM (
  'confirmed_match',          -- Corroborated by stable ID (ORCID/EID/Pure URL/DOI) or manual review
  'possible_match',           -- Candidate name/unit match pending review (visibly labeled in UI)
  'observed_conflict',        -- Verified disagreement (e.g. namesake or conflicting ORCID)
  'coverage_gap',             -- Source has no corresponding record (not treated as an error)
  'source_native'             -- Primary canonical record originating from this single source
);

-- Normalized publication broad category (mapping Pure's 10+ hierarchical type strings)
CREATE TYPE public_atlas.publication_category_enum AS ENUM (
  'journal_article',
  'review_article',
  'conference_paper',
  'book_chapter',
  'book_or_monograph',
  'editorial_or_comment',
  'letter_or_note',
  'preprint',
  'patent_or_disclosure',
  'report_or_thesis',
  'other'
);

-- Grant lifecycle status
CREATE TYPE public_atlas.grant_status_enum AS ENUM (
  'active',
  'finished',
  'pending',
  'unknown'
);

-- Faculty Excellence & Honors category
CREATE TYPE public_atlas.honor_section_enum AS ENUM (
  'distinguished_memberships_honors',
  'highly_prestigious_awards',
  'regents_professors',
  'presidents_professors',
  'asu_search_honors_awards',
  'professional_association',
  'editorial_board',
  'advisory_governance_board',
  'academic_service',
  'cv_honor_award'
);

-- Public CV structured section categories (matching extracted CV archive taxonomy)
CREATE TYPE public_atlas.cv_section_category_enum AS ENUM (
  'education_training',
  'appointments_experience',
  'teaching',
  'mentoring_advising',
  'grants_research_support',
  'honors_awards',
  'service_memberships',
  'presentations_talks',
  'patents_disclosures',
  'software_data',
  'media_outreach',
  'research_narrative',
  'other'
);

-- Audience personas for precomputed & on-demand AI research summaries
CREATE TYPE ai_copilot.summary_audience_enum AS ENUM (
  'scientists',         -- Technical scientific synthesis (mechanisms, models, findings)
  'students',           -- Undergrad/grad accessible with defined terminology
  'industry_licensing', -- Commercialization potential, TRL, IP & partnership angle
  'executive_brief',    -- Concise leadership overview with careful scope caveats
  'general_public'      -- Everyday language for community & newcomers
);

-- Vector chunk entity types for unified hybrid RAG retrieval
CREATE TYPE ai_copilot.chunk_entity_type_enum AS ENUM (
  'person_profile',
  'publication_abstract',
  'grant_summary',
  'skysong_technology',
  'faculty_excellence_award',
  'cv_section',
  'organization_overview'
);
