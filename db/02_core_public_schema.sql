-- =============================================================================
-- ASU Public Research Discovery Atlas — PostgreSQL 17 Schema
-- File 02: Core Relational Tables (Public Sources Only)
--
-- Design Principles:
--   1. Strict Public Privacy Boundary: ZERO Nexus/prod/dev internal user IDs,
--      passwords, or hidden Skysong ACF inventor email fields.
--   2. Source Provenance First: Every major entity carries source_system,
--      source_captured_at, and raw_archive_uri (cold GCS/R2 pointer for raw
--      HTML/PDF blobs so Postgres stays compact, fast, and cost-effective).
--   3. Honest Identity Resolution: Cross-source links live in
--      `person_source_links` with explicit match_status_enum and evidence JSONB,
--      so namesakes are never silently merged.
--   4. Data Hygiene Safeguards: Source anomalies (such as Pure's 18 `year=1800`
--      placeholder dates or placeholder avatar flags) are preserved faithfully
--      via explicit flags rather than silently deleted.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. ETL INGESTION RUNS & PROVENANCE TRACKING
-- -----------------------------------------------------------------------------
CREATE TABLE etl_ops.ingestion_runs (
  run_id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_system       public_atlas.source_system_enum NOT NULL,
  snapshot_label      TEXT NOT NULL,               -- e.g. 'asu_all_2433_20261008', 'skysong_20261202'
  captured_at         TIMESTAMPTZ NOT NULL,
  started_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at        TIMESTAMPTZ,
  status              TEXT NOT NULL CHECK (status IN ('running', 'validated', 'published', 'failed', 'superseded')),
  records_loaded      INTEGER NOT NULL DEFAULT 0,
  records_skipped     INTEGER NOT NULL DEFAULT 0,
  raw_archive_uri     TEXT,                        -- Cold GCS/R2 prefix holding raw JSONL/HTML/PDF
  checksum_sha256     TEXT,
  validation_report   JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes               TEXT
);

CREATE INDEX idx_ingestion_runs_source_status
  ON etl_ops.ingestion_runs (source_system, status, captured_at DESC);

-- -----------------------------------------------------------------------------
-- 2. CANONICAL ORGANIZATIONAL UNITS (Normalizing 322 Pure orgs + Skysong/Search aliases)
-- -----------------------------------------------------------------------------
CREATE TABLE public_atlas.organizations (
  org_id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                TEXT NOT NULL UNIQUE,
  canonical_name      TEXT NOT NULL,               -- e.g. 'School for Engineering of Matter, Transport and Energy'
  short_code          TEXT,                        -- e.g. 'SEMTE', 'SOLS', 'IAFSE', 'GFL', 'BIODESIGN'
  org_type            TEXT NOT NULL DEFAULT 'unit' -- 'college', 'school', 'institute', 'center', 'lab', 'initiative', 'department', 'unit'
                        CHECK (org_type IN ('university','college','school','institute','center','lab','initiative','department','unit')),
  parent_org_id       UUID REFERENCES public_atlas.organizations(org_id) ON DELETE SET NULL,
  pure_org_url        TEXT,
  website_url         TEXT,
  description         TEXT,
  is_biodesign_unit   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Maps noisy source strings ('SEMTE', 'Sch Elect Comptr & Energy Engr', 'Fulton - CIDSE')
-- cleanly to canonical organizations without losing raw source text.
CREATE TABLE public_atlas.organization_aliases (
  alias_id            BIGSERIAL PRIMARY KEY,
  org_id              UUID NOT NULL REFERENCES public_atlas.organizations(org_id) ON DELETE CASCADE,
  source_system       public_atlas.source_system_enum NOT NULL,
  raw_name            TEXT NOT NULL,
  normalized_name     TEXT GENERATED ALWAYS AS (public_atlas.normalize_name(raw_name)) STORED,
  UNIQUE (source_system, raw_name)
);

-- -----------------------------------------------------------------------------
-- 3. UNIFIED PUBLIC RESEARCHERS / SCHOLARS (~4,900+ unified; 2,433 full Pure)
-- -----------------------------------------------------------------------------
CREATE TABLE public_atlas.people (
  person_id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                TEXT NOT NULL UNIQUE,        -- URL-safe slug (e.g. 'hao-yan', 'jeffrey-kordower')
  display_name        TEXT NOT NULL,
  first_name          TEXT,
  middle_name         TEXT,
  last_name           TEXT,
  normalized_name     TEXT GENERATED ALWAYS AS (public_atlas.normalize_name(display_name)) STORED,

  -- Public academic identity & presentation
  primary_title       TEXT,                        -- e.g. 'Regents Professor', 'Assistant Professor'
  academic_rank       TEXT,                        -- Normalized rank bucket for fast faceting
  primary_org_id      UUID REFERENCES public_atlas.organizations(org_id) ON DELETE SET NULL,
  portrait_url        TEXT,                        -- Public headshot URL (Pure or ASU Search)
  portrait_is_placeholder BOOLEAN NOT NULL DEFAULT TRUE,

  -- Public bios (kept distinct from AI-generated summaries)
  bio_personal_text   TEXT,                        -- Pure personal_profile_text (852 populated)
  bio_overview_text   TEXT,                        -- Pure profile_overview_text (2,433 populated)

  -- Verified public external identifiers (NEVER private/internal Nexus IDs!)
  pure_person_slug    TEXT UNIQUE,                 -- e.g. 'amanda-urbina-hunter'
  pure_profile_url    TEXT,
  asu_search_eid      TEXT UNIQUE,                 -- Public https://search.asu.edu/profile/<eid>
  asu_search_url      TEXT,
  orcid_id            TEXT,                        -- Canonical 0000-0000-0000-000X when corroborated
  orcid_verified      BOOLEAN NOT NULL DEFAULT FALSE,
  scopus_author_id    TEXT,
  scopus_url          TEXT,
  personal_website    TEXT,
  research_lab_url    TEXT,
  linkedin_public_url TEXT,
  public_cv_url       TEXT,

  -- Source-reported Pure bibliometrics (preserved verbatim alongside computed rollups)
  pure_citations_count    INTEGER,                 -- 2,260 populated (sum 7.62M)
  pure_h_index            INTEGER,                 -- 2,260 populated (median 15, max 136)
  pure_publications_count INTEGER NOT NULL DEFAULT 0,
  pure_grants_count       INTEGER NOT NULL DEFAULT 0,
  pure_fingerprints_count INTEGER NOT NULL DEFAULT 0,

  -- Source coverage & freshness badges (powers UI provenance pills)
  primary_source      public_atlas.source_system_enum NOT NULL,
  has_pure_profile    BOOLEAN NOT NULL DEFAULT FALSE,
  has_skysong_ip      BOOLEAN NOT NULL DEFAULT FALSE,
  has_faculty_excellence BOOLEAN NOT NULL DEFAULT FALSE,
  has_asu_search      BOOLEAN NOT NULL DEFAULT FALSE,
  has_public_cv       BOOLEAN NOT NULL DEFAULT FALSE,
  last_refreshed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Weighted full-text search document (populated/maintained by trigger or ETL)
  search_tsv          TSVECTOR
);

-- Cross-source identity bridge with explicit confidence & conflict tracking.
-- Never merges a namesake silently: possible_match and observed_conflict stay auditable.
CREATE TABLE public_atlas.person_source_links (
  link_id             BIGSERIAL PRIMARY KEY,
  person_id           UUID NOT NULL REFERENCES public_atlas.people(person_id) ON DELETE CASCADE,
  source_system       public_atlas.source_system_enum NOT NULL,
  source_record_key   TEXT NOT NULL,               -- e.g. Pure person_id, FE record_id, ASU EID, CV slug
  source_url          TEXT,
  match_status        public_atlas.match_status_enum NOT NULL,
  match_rule          TEXT NOT NULL,               -- e.g. 'exact_eid', 'verified_orcid', 'bibliography_doi_overlap', 'name_and_unit_provisional'
  confidence_score    NUMERIC(4,3) CHECK (confidence_score BETWEEN 0 AND 1),
  evidence_json       JSONB NOT NULL DEFAULT '{}'::jsonb,
  captured_at         TIMESTAMPTZ NOT NULL,
  ingestion_run_id    UUID REFERENCES etl_ops.ingestion_runs(run_id) ON DELETE SET NULL,
  UNIQUE (source_system, source_record_key)
);

-- Person ↔ Organization affiliations (6,370 Pure rows + ASU Search departments)
CREATE TABLE public_atlas.person_affiliations (
  affiliation_id      BIGSERIAL PRIMARY KEY,
  person_id           UUID NOT NULL REFERENCES public_atlas.people(person_id) ON DELETE CASCADE,
  org_id              UUID REFERENCES public_atlas.organizations(org_id) ON DELETE SET NULL,
  raw_org_name        TEXT NOT NULL,
  role_title          TEXT,
  display_text        TEXT,
  display_order       SMALLINT NOT NULL DEFAULT 1,
  is_primary          BOOLEAN NOT NULL DEFAULT FALSE,
  source_system       public_atlas.source_system_enum NOT NULL,
  source_url          TEXT,
  captured_at         TIMESTAMPTZ NOT NULL
);

-- Public portrait/media variants (22,971 Pure image_links rows)
CREATE TABLE public_atlas.person_media (
  media_id            BIGSERIAL PRIMARY KEY,
  person_id           UUID NOT NULL REFERENCES public_atlas.people(person_id) ON DELETE CASCADE,
  image_url           TEXT NOT NULL,
  variant             TEXT,                        -- e.g. 'thumbnail', 'portrait_160', 'original'
  is_placeholder      BOOLEAN NOT NULL DEFAULT FALSE,
  source_system       public_atlas.source_system_enum NOT NULL,
  source_url          TEXT,
  UNIQUE (person_id, image_url)
);

-- -----------------------------------------------------------------------------
-- 4. SCHOLARLY PUBLICATIONS (139,149 unique works; 158,278 person links)
--    NOTE: Raw `source_page_text` HTML (~2 GB bloat) is offloaded to GCS/R2 via
--    `raw_archive_uri` so hot Postgres stays <1 GB for structured text!
-- -----------------------------------------------------------------------------
CREATE TABLE public_atlas.publications (
  publication_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pure_pub_slug       TEXT UNIQUE,                 -- Pure publication_id slug
  title               TEXT NOT NULL,
  title_normalized    TEXT GENERATED ALWAYS AS (public_atlas.normalize_name(title)) STORED,
  abstract            TEXT,                        -- 122,915 populated (~204 MB; TOAST-compressed ~85 MB on disk!)
  has_abstract        BOOLEAN GENERATED ALWAYS AS (abstract IS NOT NULL AND btrim(abstract) <> '') STORED,

  -- Publication dates with anomaly hygiene (18 Pure rows have year=1800)
  pub_year            SMALLINT,
  pub_date            DATE,
  date_display        TEXT,
  is_anomalous_year   BOOLEAN NOT NULL DEFAULT FALSE, -- TRUE when source year < 1900 (preserved transparently!)

  -- Standardized identifiers
  doi                 TEXT,                        -- Normalized lowercase DOI without https://doi.org/ prefix
  pmid                TEXT,
  publication_url     TEXT,

  -- Venue & bibliographic metadata
  pub_category        public_atlas.publication_category_enum NOT NULL DEFAULT 'other',
  raw_type            TEXT,                        -- Original Pure hierarchical type string
  publication_status  TEXT,
  journal_name        TEXT,                        -- 12,665 unique journals
  publisher           TEXT,
  volume              TEXT,
  issue               TEXT,
  pages               TEXT,
  article_number      TEXT,
  language            TEXT,
  subject_areas       TEXT[] NOT NULL DEFAULT '{}', -- 9,061 unique subject areas (indexed via GIN)
  authors_full_names  TEXT[] NOT NULL DEFAULT '{}', -- Full ordered author array
  authors_display     TEXT,                        -- Listing string (e.g. 'Baker, A., Smith, J.')
  bibliography_text   TEXT,

  -- Impact & external links
  scopus_citations    INTEGER,                     -- 120,493 populated!
  scopus_citations_url TEXT,
  document_links      JSONB NOT NULL DEFAULT '[]'::jsonb,
  citation_metadata   JSONB NOT NULL DEFAULT '{}'::jsonb,

  -- Provenance & cold storage pointer
  source_system       public_atlas.source_system_enum NOT NULL DEFAULT 'asu_pure',
  raw_archive_uri     TEXT,                        -- Cold GCS/R2 byte-offset or object key for source_page_text
  captured_at         TIMESTAMPTZ NOT NULL,
  ingestion_run_id    UUID REFERENCES etl_ops.ingestion_runs(run_id) ON DELETE SET NULL,

  -- Weighted FTS vector (A=title, B=journal+subject_areas, C=abstract+authors)
  search_tsv          TSVECTOR
);

-- Person ↔ Publication authorship links (158,278 Pure links)
CREATE TABLE public_atlas.person_publications (
  person_id           UUID NOT NULL REFERENCES public_atlas.people(person_id) ON DELETE CASCADE,
  publication_id      UUID NOT NULL REFERENCES public_atlas.publications(publication_id) ON DELETE CASCADE,
  author_position     SMALLINT,                    -- 1 = first author, etc. (when derivable)
  is_corresponding    BOOLEAN,
  match_status        public_atlas.match_status_enum NOT NULL DEFAULT 'source_native',
  source_system       public_atlas.source_system_enum NOT NULL DEFAULT 'asu_pure',
  source_page         TEXT,
  PRIMARY KEY (person_id, publication_id)
);

-- -----------------------------------------------------------------------------
-- 5. GRANTS & RESEARCH FUNDING (16,259 grants; $8.38B across 1,239 funders)
-- -----------------------------------------------------------------------------
CREATE TABLE public_atlas.funders (
  funder_id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  canonical_name      TEXT NOT NULL UNIQUE,        -- e.g. 'National Science Foundation (NSF)'
  funder_sector       TEXT NOT NULL DEFAULT 'other'
                        CHECK (funder_sector IN ('federal','industry','foundation','state_local','international','internal_asu','other')),
  short_code          TEXT                         -- 'NSF', 'NIH', 'NASA', 'DOD-ONR', etc.
);

CREATE TABLE public_atlas.grants (
  grant_id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pure_grant_slug     TEXT UNIQUE,
  title               TEXT NOT NULL,
  grant_url           TEXT,
  status              public_atlas.grant_status_enum NOT NULL DEFAULT 'unknown',
  grant_type          TEXT,                        -- e.g. 'Project: Research project'
  start_date          DATE,
  end_date            DATE,
  start_year          SMALLINT,
  end_year            SMALLINT,
  period_display      TEXT,                        -- e.g. '9/15/23 → 5/14/24'
  funding_total_usd   NUMERIC(15,2),               -- Sum across funding tranches ($8.38B total!)
  description         TEXT,
  organisations       TEXT[] NOT NULL DEFAULT '{}',
  properties_json     JSONB NOT NULL DEFAULT '{}'::jsonb,

  source_system       public_atlas.source_system_enum NOT NULL DEFAULT 'asu_pure',
  raw_archive_uri     TEXT,
  captured_at         TIMESTAMPTZ NOT NULL,
  ingestion_run_id    UUID REFERENCES etl_ops.ingestion_runs(run_id) ON DELETE SET NULL,
  search_tsv          TSVECTOR
);

-- Grant funding tranches (16,273 Pure grant_funding rows)
CREATE TABLE public_atlas.grant_funding_tranches (
  tranche_id          BIGSERIAL PRIMARY KEY,
  grant_id            UUID NOT NULL REFERENCES public_atlas.grants(grant_id) ON DELETE CASCADE,
  funder_id           UUID REFERENCES public_atlas.funders(funder_id) ON DELETE SET NULL,
  raw_funder_name     TEXT NOT NULL,
  amount_numeric      NUMERIC(15,2),
  amount_display      TEXT,
  currency_symbol     TEXT DEFAULT '$',
  source_url          TEXT
);

-- Grant investigators (22,810 rows; links to public_atlas.people when matched, preserves external co-PIs cleanly!)
CREATE TABLE public_atlas.grant_investigators (
  grant_inv_id        BIGSERIAL PRIMARY KEY,
  grant_id            UUID NOT NULL REFERENCES public_atlas.grants(grant_id) ON DELETE CASCADE,
  person_id           UUID REFERENCES public_atlas.people(person_id) ON DELETE SET NULL,
  investigator_name   TEXT NOT NULL,
  role                TEXT,                        -- 'PI', 'Co-PI', 'Investigator', etc.
  pure_person_url     TEXT,
  display_text        TEXT,
  match_status        public_atlas.match_status_enum NOT NULL DEFAULT 'source_native',
  source_url          TEXT
);

-- -----------------------------------------------------------------------------
-- 6. ELSEVIER FINGERPRINTS / SEMANTIC RESEARCH CONCEPTS (96,879 concepts; 208,627 weights)
-- -----------------------------------------------------------------------------
CREATE TABLE public_atlas.research_concepts (
  concept_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pure_concept_uuid   TEXT UNIQUE,                 -- 96,879 unique UUIDs from Pure
  term                TEXT NOT NULL,               -- 80,548 unique concept terms
  term_normalized     TEXT GENERATED ALWAYS AS (public_atlas.normalize_name(term)) STORED,
  category            TEXT NOT NULL,               -- 21 discipline categories (Keyphrases, Social Sciences, CS, Engineering...)
  category_order      SMALLINT
);

CREATE TABLE public_atlas.person_concepts (
  person_id           UUID NOT NULL REFERENCES public_atlas.people(person_id) ON DELETE CASCADE,
  concept_id          UUID NOT NULL REFERENCES public_atlas.research_concepts(concept_id) ON DELETE CASCADE,
  rank_in_category    SMALLINT,
  weight              DOUBLE PRECISION,
  weight_percentage   NUMERIC(6,3),                -- percentage_display_numeric (0..100)
  source_url          TEXT,
  PRIMARY KEY (person_id, concept_id)
);

-- Pre-captured Pure annual publication & grant series (41,696 rows; retained for fidelity & reconciliation)
CREATE TABLE public_atlas.person_annual_metrics (
  person_id           UUID NOT NULL REFERENCES public_atlas.people(person_id) ON DELETE CASCADE,
  year                SMALLINT NOT NULL,
  scholarly_works     INTEGER NOT NULL DEFAULT 0,
  grants_count        INTEGER NOT NULL DEFAULT 0,
  all_pubs_count      INTEGER,
  chart_matches_list  BOOLEAN,
  is_anomalous_year   BOOLEAN NOT NULL DEFAULT FALSE,
  source_system       public_atlas.source_system_enum NOT NULL DEFAULT 'asu_pure',
  PRIMARY KEY (person_id, year, source_system)
);

-- -----------------------------------------------------------------------------
-- 7. SKYSONG INNOVATIONS PUBLIC TECHNOLOGY TRANSFER & IP (1,405 technologies)
--    PRIVACY GUARDRAIL: Hidden ACF inventor email addresses are intentionally
--    OMITTED from this public database. Only public licensing contacts are stored.
-- -----------------------------------------------------------------------------
CREATE TABLE public_atlas.skysong_licensing_contacts (
  contact_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name           TEXT NOT NULL UNIQUE,        -- 9 public officers/teams (e.g. 'Jovan Heusser', 'Shen Yan', 'Physical Sciences Team')
  first_name          TEXT,
  last_name           TEXT,
  title               TEXT,
  public_email        TEXT,                        -- Public @skysonginnovations.com licensing desk email
  public_phone        TEXT
);

CREATE TABLE public_atlas.technologies (
  technology_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  wp_post_id          INTEGER UNIQUE,
  case_id             TEXT NOT NULL UNIQUE,        -- e.g. 'M25-255P^', 'M25-086L^'
  slug                TEXT NOT NULL UNIQUE,
  title               TEXT NOT NULL,
  source_url          TEXT NOT NULL,               -- https://skysonginnovations.com/technology/...
  is_featured         BOOLEAN NOT NULL DEFAULT FALSE,
  published_date      DATE,                        -- Parsed from skytech_published_date (2010–2026)
  modified_date       DATE,

  -- Structured parsed sections (clean Markdown/plain text for fast UI + RAG; raw HTML offloaded)
  summary_text        TEXT,                        -- Parsed Invention Description
  applications_text   TEXT,                        -- Parsed Potential Applications
  benefits_text       TEXT,                        -- Parsed Benefits and Advantages
  references_text     TEXT,                        -- Parsed More Info & References
  full_plain_text     TEXT,                        -- Clean stripped body text for FTS

  -- Rich public media & cross-links extracted from description
  pdf_links           TEXT[] NOT NULL DEFAULT '{}', -- 131 technologies have downloadable PDF datasheets
  embedded_image_urls TEXT[] NOT NULL DEFAULT '{}', -- 55 technologies have technical figures
  referenced_dois     TEXT[] NOT NULL DEFAULT '{}', -- 182 technologies cite peer-reviewed DOIs!
  referenced_pmids    TEXT[] NOT NULL DEFAULT '{}',
  licensing_contact_id UUID REFERENCES public_atlas.skysong_licensing_contacts(contact_id) ON DELETE SET NULL,

  source_system       public_atlas.source_system_enum NOT NULL DEFAULT 'skysong_innovations',
  raw_archive_uri     TEXT,
  captured_at         TIMESTAMPTZ NOT NULL,
  ingestion_run_id    UUID REFERENCES etl_ops.ingestion_runs(run_id) ON DELETE SET NULL,
  search_tsv          TSVECTOR
);

-- 51 Technology Categories + 451 Technology Keywords
CREATE TABLE public_atlas.technology_taxonomies (
  taxonomy_id         SERIAL PRIMARY KEY,
  taxonomy_type       TEXT NOT NULL CHECK (taxonomy_type IN ('category', 'keyword')),
  slug                TEXT NOT NULL,
  label               TEXT NOT NULL,
  UNIQUE (taxonomy_type, slug)
);

CREATE TABLE public_atlas.technology_taxonomy_links (
  technology_id       UUID NOT NULL REFERENCES public_atlas.technologies(technology_id) ON DELETE CASCADE,
  taxonomy_id         INTEGER NOT NULL REFERENCES public_atlas.technology_taxonomies(taxonomy_id) ON DELETE CASCADE,
  PRIMARY KEY (technology_id, taxonomy_id)
);

-- 4,295 Inventor Mentions (PUBLIC fields only — NO hidden inventor email/phone!)
CREATE TABLE public_atlas.technology_inventors (
  tech_inventor_id    BIGSERIAL PRIMARY KEY,
  technology_id       UUID NOT NULL REFERENCES public_atlas.technologies(technology_id) ON DELETE CASCADE,
  person_id           UUID REFERENCES public_atlas.people(person_id) ON DELETE SET NULL,
  inventor_order      SMALLINT NOT NULL DEFAULT 1,
  inventor_full_name  TEXT NOT NULL,
  inventor_title      TEXT,
  raw_department      TEXT,
  org_id              UUID REFERENCES public_atlas.organizations(org_id) ON DELETE SET NULL,
  public_asu_profile_url TEXT,                     -- Only when publicly linked in description HTML
  match_status        public_atlas.match_status_enum NOT NULL DEFAULT 'source_native'
);

-- Public Patents attached to Skysong Technologies (12 records across 10 techs; extensible for USPTO/CV sync)
CREATE TABLE public_atlas.technology_patents (
  patent_id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  technology_id       UUID NOT NULL REFERENCES public_atlas.technologies(technology_id) ON DELETE CASCADE,
  patent_title        TEXT NOT NULL,
  application_type    TEXT,                        -- e.g. 'Nationalized PCT', 'Utility'
  country_code        TEXT,                        -- e.g. 'US', 'EPO'
  patent_number       TEXT,
  serial_number       TEXT,
  file_date           DATE,
  issued_date         DATE,
  expire_date         DATE
);

-- Cross-link Skysong Technologies ↔ Pure Publications via normalized DOI / PMID!
-- Creates an extraordinary discovery bridge: Paper → Commercializable Invention!
CREATE TABLE public_atlas.technology_publications (
  technology_id       UUID NOT NULL REFERENCES public_atlas.technologies(technology_id) ON DELETE CASCADE,
  publication_id      UUID NOT NULL REFERENCES public_atlas.publications(publication_id) ON DELETE CASCADE,
  link_method         TEXT NOT NULL CHECK (link_method IN ('exact_doi', 'exact_pmid', 'curated_reference')),
  PRIMARY KEY (technology_id, publication_id)
);

-- -----------------------------------------------------------------------------
-- 8. ASU FACULTY EXCELLENCE & PUBLIC HONORS / BOARDS / ASSOCIATIONS
--    Combines: 2,053 Faculty Excellence records (68 institutes + 99 videos)
--              + Public ASU Search HTML/API honors, associations, boards, editorships
-- -----------------------------------------------------------------------------
CREATE TABLE public_atlas.awarding_institutes (
  institute_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                TEXT NOT NULL UNIQUE,
  name                TEXT NOT NULL UNIQUE,        -- 68 institutes (Fulbright, NSF CAREER, AAAS, Guggenheim, IEEE, NAS...)
  section_type        public_atlas.honor_section_enum NOT NULL,
  description         TEXT,
  source_page_url     TEXT
);

CREATE TABLE public_atlas.person_honors_and_roles (
  honor_id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id           UUID REFERENCES public_atlas.people(person_id) ON DELETE SET NULL,
  source_record_id    TEXT,
  section_type        public_atlas.honor_section_enum NOT NULL,
  institute_id        UUID REFERENCES public_atlas.awarding_institutes(institute_id) ON DELETE SET NULL,

  faculty_name_raw    TEXT NOT NULL,               -- Preserved verbatim even if person_id unresolved
  asu_profile_eid     TEXT,
  award_title         TEXT NOT NULL,               -- Institute name, board/journal title, or honor title
  award_subtitle      TEXT,
  academic_units_raw  TEXT,
  award_year          SMALLINT,                    -- 1931–2026
  year_raw            TEXT,
  citation_or_bio     TEXT,                        -- 195 FE citations/bios + parsed ASU Search text
  recognition_video_url TEXT,                      -- 99 Faculty Excellence spotlight videos!
  is_placeholder_entry BOOLEAN NOT NULL DEFAULT FALSE, -- Flags "See CV." / "none" entries transparently

  match_status        public_atlas.match_status_enum NOT NULL DEFAULT 'source_native',
  source_system       public_atlas.source_system_enum NOT NULL,
  source_page_url     TEXT,
  captured_at         TIMESTAMPTZ NOT NULL,
  ingestion_run_id    UUID REFERENCES etl_ops.ingestion_runs(run_id) ON DELETE SET NULL,
  search_tsv          TSVECTOR
);

-- -----------------------------------------------------------------------------
-- 9. PUBLIC FACULTY CVs (101+ public ASU CVs: Education, Appointments, Teaching,
--    Mentoring, Service, Talks, Software — explicitly provenance-badged!)
-- -----------------------------------------------------------------------------
CREATE TABLE public_atlas.public_cv_documents (
  cv_doc_id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id           UUID NOT NULL REFERENCES public_atlas.people(person_id) ON DELETE CASCADE,
  source_cv_url       TEXT,
  file_format         TEXT CHECK (file_format IN ('pdf', 'doc', 'docx', 'html', 'txt')),
  file_sha256         TEXT NOT NULL,
  page_count          SMALLINT,
  char_count          INTEGER,
  raw_archive_uri     TEXT,                        -- Cold GCS/R2 copy of public CV file
  identity_match_status public_atlas.match_status_enum NOT NULL,
  captured_at         TIMESTAMPTZ NOT NULL,
  ingestion_run_id    UUID REFERENCES etl_ops.ingestion_runs(run_id) ON DELETE SET NULL
);

CREATE TABLE public_atlas.person_cv_sections (
  cv_section_id       BIGSERIAL PRIMARY KEY,
  cv_doc_id           UUID NOT NULL REFERENCES public_atlas.public_cv_documents(cv_doc_id) ON DELETE CASCADE,
  person_id           UUID NOT NULL REFERENCES public_atlas.people(person_id) ON DELETE CASCADE,
  category            public_atlas.cv_section_category_enum NOT NULL,
  raw_heading         TEXT,
  page_start          SMALLINT,
  page_end            SMALLINT,
  content_text        TEXT NOT NULL,
  metadata_json       JSONB NOT NULL DEFAULT '{}'::jsonb,
  search_tsv          TSVECTOR
);

-- Structured Education & Career Timeline entries (populated from public CVs, ORCID public, & verified public directory)
CREATE TABLE public_atlas.person_career_education (
  entry_id            BIGSERIAL PRIMARY KEY,
  person_id           UUID NOT NULL REFERENCES public_atlas.people(person_id) ON DELETE CASCADE,
  entry_kind          TEXT NOT NULL CHECK (entry_kind IN ('education', 'appointment')),
  institution_name    TEXT NOT NULL,
  department_or_field TEXT,
  degree_or_role      TEXT NOT NULL,               -- e.g. 'PhD in Chemistry', 'Postdoctoral Fellow'
  start_year          SMALLINT,
  end_year            SMALLINT,
  is_current          BOOLEAN NOT NULL DEFAULT FALSE,
  location            TEXT,
  source_system       public_atlas.source_system_enum NOT NULL,
  match_status        public_atlas.match_status_enum NOT NULL DEFAULT 'confirmed_match',
  source_evidence_url TEXT,
  captured_at         TIMESTAMPTZ NOT NULL
);

-- -----------------------------------------------------------------------------
-- 10. COLLABORATION GRAPH EDGES (Co-author, Co-PI, Co-inventor — replaces Neo4j!)
-- -----------------------------------------------------------------------------
CREATE TABLE public_atlas.person_collaboration_edges (
  person_a_id         UUID NOT NULL REFERENCES public_atlas.people(person_id) ON DELETE CASCADE,
  person_b_id         UUID NOT NULL REFERENCES public_atlas.people(person_id) ON DELETE CASCADE,
  co_publications     INTEGER NOT NULL DEFAULT 0,
  co_grants           INTEGER NOT NULL DEFAULT 0,
  co_technologies     INTEGER NOT NULL DEFAULT 0,
  total_weight        NUMERIC(8,2) GENERATED ALWAYS AS (
                        co_publications * 1.0 + co_grants * 3.0 + co_technologies * 4.0
                      ) STORED,
  first_collab_year   SMALLINT,
  latest_collab_year  SMALLINT,
  is_cross_unit       BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (person_a_id, person_b_id),
  CHECK (person_a_id < person_b_id)                -- Undirected canonical edge ordering
);
