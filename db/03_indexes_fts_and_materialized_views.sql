-- =============================================================================
-- ASU Public Research Discovery Atlas — PostgreSQL 17 Schema
-- File 03: Production Indexes, Full-Text Search Triggers, & Materialized Views
--
-- Performance Targets (on ~3 GB hot dataset, 2–4 GB RAM Postgres):
--   - Instant Omni-Search typeahead (people/pubs/grants/techs/honors): < 20 ms
--   - Faceted catalog page (50 rows + counts):                         < 35 ms
--   - Researcher 360° profile header + KPIs + timeline + top concepts: < 15 ms
--   - Collaboration graph (2-hop ego network):                         < 10 ms
--   - Zero Elasticsearch / Algolia / Neo4j operational overhead!
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. WEIGHTED FULL-TEXT SEARCH TRIGGERS (BM25-style ts_rank_cd scoring)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public_atlas.trg_people_search_tsv()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.search_tsv :=
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.display_name, ''))), 'A') ||
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.primary_title, ''))), 'B') ||
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.bio_personal_text, ''))), 'C') ||
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.bio_overview_text, ''))), 'D');
  RETURN NEW;
END;
$$;

CREATE TRIGGER people_search_tsv_update
  BEFORE INSERT OR UPDATE OF display_name, primary_title, bio_personal_text, bio_overview_text
  ON public_atlas.people
  FOR EACH ROW EXECUTE FUNCTION public_atlas.trg_people_search_tsv();

CREATE OR REPLACE FUNCTION public_atlas.trg_publications_search_tsv()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.search_tsv :=
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.title, ''))), 'A') ||
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.journal_name, '') || ' ' || array_to_string(NEW.subject_areas, ' '))), 'B') ||
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.abstract, ''))), 'C') ||
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.authors_display, ''))), 'D');
  RETURN NEW;
END;
$$;

CREATE TRIGGER publications_search_tsv_update
  BEFORE INSERT OR UPDATE OF title, journal_name, subject_areas, abstract, authors_display
  ON public_atlas.publications
  FOR EACH ROW EXECUTE FUNCTION public_atlas.trg_publications_search_tsv();

CREATE OR REPLACE FUNCTION public_atlas.trg_grants_search_tsv()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.search_tsv :=
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.title, ''))), 'A') ||
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(array_to_string(NEW.organisations, ' '))), 'B') ||
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.description, ''))), 'C');
  RETURN NEW;
END;
$$;

CREATE TRIGGER grants_search_tsv_update
  BEFORE INSERT OR UPDATE OF title, organisations, description
  ON public_atlas.grants
  FOR EACH ROW EXECUTE FUNCTION public_atlas.trg_grants_search_tsv();

CREATE OR REPLACE FUNCTION public_atlas.trg_technologies_search_tsv()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.search_tsv :=
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.case_id, '') || ' ' || coalesce(NEW.title, ''))), 'A') ||
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.summary_text, ''))), 'B') ||
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.applications_text, '') || ' ' || coalesce(NEW.benefits_text, ''))), 'C') ||
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.full_plain_text, ''))), 'D');
  RETURN NEW;
END;
$$;

CREATE TRIGGER technologies_search_tsv_update
  BEFORE INSERT OR UPDATE OF case_id, title, summary_text, applications_text, benefits_text, full_plain_text
  ON public_atlas.technologies
  FOR EACH ROW EXECUTE FUNCTION public_atlas.trg_technologies_search_tsv();

CREATE OR REPLACE FUNCTION public_atlas.trg_honors_search_tsv()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.search_tsv :=
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.award_title, '') || ' ' || coalesce(NEW.award_subtitle, ''))), 'A') ||
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.faculty_name_raw, '') || ' ' || coalesce(NEW.academic_units_raw, ''))), 'B') ||
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.citation_or_bio, ''))), 'C');
  RETURN NEW;
END;
$$;

CREATE TRIGGER honors_search_tsv_update
  BEFORE INSERT OR UPDATE OF award_title, award_subtitle, faculty_name_raw, academic_units_raw, citation_or_bio
  ON public_atlas.person_honors_and_roles
  FOR EACH ROW EXECUTE FUNCTION public_atlas.trg_honors_search_tsv();

CREATE OR REPLACE FUNCTION public_atlas.trg_cv_sections_search_tsv()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.search_tsv :=
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.raw_heading, ''))), 'A') ||
    setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(NEW.content_text, ''))), 'B');
  RETURN NEW;
END;
$$;

CREATE TRIGGER cv_sections_search_tsv_update
  BEFORE INSERT OR UPDATE OF raw_heading, content_text
  ON public_atlas.person_cv_sections
  FOR EACH ROW EXECUTE FUNCTION public_atlas.trg_cv_sections_search_tsv();

-- -----------------------------------------------------------------------------
-- 2. HIGH-SELECTIVITY INDEXES (B-Tree, Partial, GIN FTS, & pg_trgm Fuzzy)
-- -----------------------------------------------------------------------------

-- Organizations
CREATE INDEX idx_org_parent ON public_atlas.organizations (parent_org_id);
CREATE INDEX idx_org_aliases_norm ON public_atlas.organization_aliases (normalized_name);
CREATE INDEX idx_org_name_trgm ON public_atlas.organizations USING gin (canonical_name gin_trgm_ops);

-- People (typeahead + facet filters + external ID lookups)
CREATE INDEX idx_people_search_tsv ON public_atlas.people USING gin (search_tsv);
CREATE INDEX idx_people_name_trgm ON public_atlas.people USING gin (normalized_name gin_trgm_ops);
CREATE INDEX idx_people_primary_org ON public_atlas.people (primary_org_id) WHERE primary_org_id IS NOT NULL;
CREATE INDEX idx_people_orcid ON public_atlas.people (orcid_id) WHERE orcid_id IS NOT NULL;
CREATE INDEX idx_people_citations_desc ON public_atlas.people (pure_citations_count DESC NULLS LAST, pure_h_index DESC NULLS LAST);
CREATE INDEX idx_people_source_flags ON public_atlas.people (has_pure_profile, has_skysong_ip, has_faculty_excellence, has_public_cv);
CREATE INDEX idx_person_source_links_person ON public_atlas.person_source_links (person_id, source_system);
CREATE INDEX idx_person_affiliations_person ON public_atlas.person_affiliations (person_id, display_order);
CREATE INDEX idx_person_affiliations_org ON public_atlas.person_affiliations (org_id) WHERE org_id IS NOT NULL;

-- Publications (139K rows: fast year/type/citation sorting, DOI/PMID exact, FTS, subject array)
CREATE INDEX idx_pubs_search_tsv ON public_atlas.publications USING gin (search_tsv);
CREATE INDEX idx_pubs_title_trgm ON public_atlas.publications USING gin (title_normalized gin_trgm_ops);
CREATE INDEX idx_pubs_doi ON public_atlas.publications (doi) WHERE doi IS NOT NULL;
CREATE INDEX idx_pubs_pmid ON public_atlas.publications (pmid) WHERE pmid IS NOT NULL;
CREATE INDEX idx_pubs_year_citations ON public_atlas.publications (pub_year DESC NULLS LAST, scopus_citations DESC NULLS LAST)
  WHERE NOT is_anomalous_year;
CREATE INDEX idx_pubs_category_year ON public_atlas.publications (pub_category, pub_year DESC NULLS LAST);
CREATE INDEX idx_pubs_journal ON public_atlas.publications (journal_name) WHERE journal_name IS NOT NULL;
CREATE INDEX idx_pubs_subject_areas_gin ON public_atlas.publications USING gin (subject_areas);
CREATE INDEX idx_person_pubs_pub ON public_atlas.person_publications (publication_id);

-- Grants & Funding (16.2K grants: active first, funding amount desc, funder lookup)
CREATE INDEX idx_grants_search_tsv ON public_atlas.grants USING gin (search_tsv);
CREATE INDEX idx_grants_status_amount ON public_atlas.grants (status, funding_total_usd DESC NULLS LAST);
CREATE INDEX idx_grants_years ON public_atlas.grants (start_year DESC NULLS LAST, end_year DESC NULLS LAST);
CREATE INDEX idx_grants_orgs_gin ON public_atlas.grants USING gin (organisations);
CREATE INDEX idx_grant_funding_grant ON public_atlas.grant_funding_tranches (grant_id);
CREATE INDEX idx_grant_funding_funder ON public_atlas.grant_funding_tranches (funder_id, amount_numeric DESC NULLS LAST);
CREATE INDEX idx_grant_inv_person ON public_atlas.grant_investigators (person_id) WHERE person_id IS NOT NULL;
CREATE INDEX idx_grant_inv_grant ON public_atlas.grant_investigators (grant_id);

-- Research Concepts / Fingerprints (208K edges: top concepts per person + top people per concept!)
CREATE INDEX idx_concepts_term_trgm ON public_atlas.research_concepts USING gin (term_normalized gin_trgm_ops);
CREATE INDEX idx_concepts_category ON public_atlas.research_concepts (category, term);
CREATE INDEX idx_person_concepts_concept_weight ON public_atlas.person_concepts (concept_id, weight_percentage DESC NULLS LAST);
CREATE INDEX idx_person_concepts_person_weight ON public_atlas.person_concepts (person_id, weight_percentage DESC NULLS LAST);

-- Skysong Technologies & IP (1,405 techs: category/keyword facets, date, featured, DOI cross-link)
CREATE INDEX idx_tech_search_tsv ON public_atlas.technologies USING gin (search_tsv);
CREATE INDEX idx_tech_title_trgm ON public_atlas.technologies USING gin (title gin_trgm_ops);
CREATE INDEX idx_tech_published_desc ON public_atlas.technologies (is_featured DESC, published_date DESC NULLS LAST);
CREATE INDEX idx_tech_dois_gin ON public_atlas.technologies USING gin (referenced_dois);
CREATE INDEX idx_tech_tax_links_tax ON public_atlas.technology_taxonomy_links (taxonomy_id, technology_id);
CREATE INDEX idx_tech_inv_tech ON public_atlas.technology_inventors (technology_id, inventor_order);
CREATE INDEX idx_tech_inv_person ON public_atlas.technology_inventors (person_id) WHERE person_id IS NOT NULL;
CREATE INDEX idx_tech_patents_tech ON public_atlas.technology_patents (technology_id);

-- Faculty Excellence & Honors (2,053 FE + ASU Search honors/boards)
CREATE INDEX idx_honors_search_tsv ON public_atlas.person_honors_and_roles USING gin (search_tsv);
CREATE INDEX idx_honors_person ON public_atlas.person_honors_and_roles (person_id, award_year DESC NULLS LAST)
  WHERE NOT is_placeholder_entry;
CREATE INDEX idx_honors_section_year ON public_atlas.person_honors_and_roles (section_type, award_year DESC NULLS LAST)
  WHERE NOT is_placeholder_entry;
CREATE INDEX idx_honors_institute ON public_atlas.person_honors_and_roles (institute_id) WHERE institute_id IS NOT NULL;
CREATE INDEX idx_honors_videos ON public_atlas.person_honors_and_roles (award_year DESC NULLS LAST)
  WHERE recognition_video_url IS NOT NULL;

-- CVs & Career/Education
CREATE INDEX idx_cv_sections_person_cat ON public_atlas.person_cv_sections (person_id, category);
CREATE INDEX idx_cv_sections_tsv ON public_atlas.person_cv_sections USING gin (search_tsv);
CREATE INDEX idx_career_edu_person ON public_atlas.person_career_education (person_id, entry_kind, end_year DESC NULLS LAST);

-- Collaboration Graph (instant ego-network lookup in either direction)
CREATE INDEX idx_collab_a_weight ON public_atlas.person_collaboration_edges (person_a_id, total_weight DESC);
CREATE INDEX idx_collab_b_weight ON public_atlas.person_collaboration_edges (person_b_id, total_weight DESC);

-- -----------------------------------------------------------------------------
-- 3. READ-OPTIMIZED MATERIALIZED VIEWS (Refreshed concurrently after each ETL)
-- -----------------------------------------------------------------------------

-- MV 1: Researcher 360° Directory Card & Faceted Rollup
-- Eliminates multi-table joins on directory browse & instant filtering!
CREATE MATERIALIZED VIEW public_atlas.mv_researcher_directory AS
WITH pub_stats AS (
  SELECT
    pp.person_id,
    COUNT(*) AS linked_pubs_count,
    COUNT(*) FILTER (WHERE p.pub_year >= EXTRACT(YEAR FROM now())::int - 5 AND NOT p.is_anomalous_year) AS recent_5yr_pubs_count,
    COALESCE(SUM(p.scopus_citations), 0) AS computed_citations_sum,
    MAX(p.pub_year) FILTER (WHERE NOT p.is_anomalous_year) AS latest_pub_year
  FROM public_atlas.person_publications pp
  JOIN public_atlas.publications p ON p.publication_id = pp.publication_id
  GROUP BY pp.person_id
),
grant_stats AS (
  SELECT
    gi.person_id,
    COUNT(DISTINCT gi.grant_id) AS linked_grants_count,
    COUNT(DISTINCT gi.grant_id) FILTER (WHERE g.status = 'active') AS active_grants_count,
    COALESCE(SUM(g.funding_total_usd), 0) AS total_grant_funding_usd
  FROM public_atlas.grant_investigators gi
  JOIN public_atlas.grants g ON g.grant_id = gi.grant_id
  WHERE gi.person_id IS NOT NULL
  GROUP BY gi.person_id
),
tech_stats AS (
  SELECT
    ti.person_id,
    COUNT(DISTINCT ti.technology_id) AS technologies_count
  FROM public_atlas.technology_inventors ti
  WHERE ti.person_id IS NOT NULL
  GROUP BY ti.person_id
),
honor_stats AS (
  SELECT
    h.person_id,
    COUNT(*) FILTER (WHERE h.source_system = 'asu_faculty_excellence') AS fe_awards_count,
    COUNT(*) FILTER (WHERE h.recognition_video_url IS NOT NULL) AS video_spotlights_count,
    COUNT(*) FILTER (WHERE h.section_type = 'editorial_board') AS editorial_boards_count,
    COUNT(*) FILTER (WHERE h.section_type = 'professional_association') AS prof_associations_count
  FROM public_atlas.person_honors_and_roles h
  WHERE h.person_id IS NOT NULL AND NOT h.is_placeholder_entry
  GROUP BY h.person_id
),
top_concepts AS (
  SELECT
    pc.person_id,
    ARRAY(
      SELECT rc.term
      FROM public_atlas.person_concepts pc2
      JOIN public_atlas.research_concepts rc ON rc.concept_id = pc2.concept_id
      WHERE pc2.person_id = pc.person_id
      ORDER BY pc2.weight_percentage DESC NULLS LAST, pc2.weight DESC NULLS LAST
      LIMIT 6
    ) AS top_fingerprint_terms,
    ARRAY(
      SELECT DISTINCT rc.category
      FROM public_atlas.person_concepts pc3
      JOIN public_atlas.research_concepts rc ON rc.concept_id = pc3.concept_id
      WHERE pc3.person_id = pc.person_id AND rc.category <> 'Keyphrases'
      LIMIT 3
    ) AS top_disciplines
  FROM (SELECT DISTINCT person_id FROM public_atlas.person_concepts) pc
)
SELECT
  p.person_id,
  p.slug,
  p.display_name,
  p.normalized_name,
  p.primary_title,
  p.academic_rank,
  p.primary_org_id,
  o.canonical_name AS primary_org_name,
  o.short_code AS primary_org_code,
  (
    COALESCE(o.is_biodesign_unit, FALSE) OR EXISTS (
      SELECT 1
      FROM public_atlas.person_affiliations pa_bio
      JOIN public_atlas.organizations o_bio ON o_bio.org_id = pa_bio.org_id
      WHERE pa_bio.person_id = p.person_id AND o_bio.is_biodesign_unit = TRUE
    )
  ) AS is_biodesign_unit,
  p.portrait_url,
  p.portrait_is_placeholder,
  p.orcid_id,
  p.orcid_verified,
  p.has_pure_profile,
  p.has_skysong_ip,
  p.has_faculty_excellence,
  p.has_asu_search,
  p.has_public_cv,
  COALESCE(p.pure_citations_count, ps.computed_citations_sum, 0) AS display_citations,
  COALESCE(p.pure_h_index, 0) AS display_h_index,
  COALESCE(ps.linked_pubs_count, p.pure_publications_count, 0) AS publications_count,
  COALESCE(ps.recent_5yr_pubs_count, 0) AS recent_5yr_pubs_count,
  ps.latest_pub_year,
  COALESCE(gs.linked_grants_count, p.pure_grants_count, 0) AS grants_count,
  COALESCE(gs.active_grants_count, 0) AS active_grants_count,
  COALESCE(gs.total_grant_funding_usd, 0) AS total_grant_funding_usd,
  COALESCE(ts.technologies_count, 0) AS technologies_count,
  COALESCE(hs.fe_awards_count, 0) AS fe_awards_count,
  COALESCE(hs.video_spotlights_count, 0) AS video_spotlights_count,
  COALESCE(hs.editorial_boards_count, 0) AS editorial_boards_count,
  COALESCE(hs.prof_associations_count, 0) AS prof_associations_count,
  COALESCE(tc.top_fingerprint_terms, '{}'::text[]) AS top_fingerprint_terms,
  COALESCE(tc.top_disciplines, '{}'::text[]) AS top_disciplines,
  p.search_tsv
FROM public_atlas.people p
LEFT JOIN public_atlas.organizations o ON o.org_id = p.primary_org_id
LEFT JOIN pub_stats ps ON ps.person_id = p.person_id
LEFT JOIN grant_stats gs ON gs.person_id = p.person_id
LEFT JOIN tech_stats ts ON ts.person_id = p.person_id
LEFT JOIN honor_stats hs ON hs.person_id = p.person_id
LEFT JOIN top_concepts tc ON tc.person_id = p.person_id;

CREATE UNIQUE INDEX idx_mv_researcher_dir_pk ON public_atlas.mv_researcher_directory (person_id);
CREATE INDEX idx_mv_researcher_dir_org ON public_atlas.mv_researcher_directory (primary_org_id);
CREATE INDEX idx_mv_researcher_dir_rank ON public_atlas.mv_researcher_directory (display_citations DESC, total_grant_funding_usd DESC);
CREATE INDEX idx_mv_researcher_dir_tech ON public_atlas.mv_researcher_directory (technologies_count DESC) WHERE technologies_count > 0;
CREATE INDEX idx_mv_researcher_dir_terms_gin ON public_atlas.mv_researcher_directory USING gin (top_fingerprint_terms);
CREATE INDEX idx_mv_researcher_dir_disc_gin ON public_atlas.mv_researcher_directory USING gin (top_disciplines);
CREATE INDEX idx_mv_researcher_dir_tsv ON public_atlas.mv_researcher_directory USING gin (search_tsv);

-- MV 2: Organization / Unit Research Impact & Benchmarking Rollup
CREATE MATERIALIZED VIEW public_atlas.mv_organization_metrics AS
SELECT
  o.org_id,
  o.slug,
  o.canonical_name,
  o.short_code,
  o.org_type,
  o.is_biodesign_unit,
  COUNT(DISTINCT pa.person_id) AS affiliated_researchers,
  COUNT(DISTINCT pa.person_id) FILTER (WHERE d.has_pure_profile) AS pure_researchers,
  COUNT(DISTINCT pa.person_id) FILTER (WHERE d.technologies_count > 0) AS inventor_researchers,
  COUNT(DISTINCT pa.person_id) FILTER (WHERE d.fe_awards_count > 0) AS honored_researchers,
  COALESCE(SUM(d.publications_count), 0) AS person_pub_links_sum,
  COALESCE(SUM(d.display_citations), 0) AS total_citations_sum,
  COALESCE(SUM(d.total_grant_funding_usd), 0) AS total_grant_funding_usd,
  COALESCE(SUM(d.technologies_count), 0) AS inventor_tech_links_sum,
  COALESCE(SUM(d.fe_awards_count), 0) AS fe_awards_sum
FROM public_atlas.organizations o
LEFT JOIN public_atlas.person_affiliations pa ON pa.org_id = o.org_id
LEFT JOIN public_atlas.mv_researcher_directory d ON d.person_id = pa.person_id
GROUP BY o.org_id, o.slug, o.canonical_name, o.short_code, o.org_type, o.is_biodesign_unit;

CREATE UNIQUE INDEX idx_mv_org_metrics_pk ON public_atlas.mv_organization_metrics (org_id);
CREATE INDEX idx_mv_org_metrics_sort ON public_atlas.mv_organization_metrics (affiliated_researchers DESC, total_grant_funding_usd DESC);

-- MV 3: Discipline & Concept Galaxy Treemap (powers Landing Page interactive visualization)
CREATE MATERIALIZED VIEW public_atlas.mv_discipline_landscape AS
SELECT
  rc.category,
  COUNT(DISTINCT rc.concept_id) AS unique_concepts,
  COUNT(DISTINCT pc.person_id) AS researcher_count,
  ROUND(AVG(pc.weight_percentage)::numeric, 2) AS avg_weight_pct,
  ARRAY(
    SELECT rc2.term
    FROM public_atlas.research_concepts rc2
    JOIN public_atlas.person_concepts pc2 ON pc2.concept_id = rc2.concept_id
    WHERE rc2.category = rc.category
    GROUP BY rc2.term
    ORDER BY COUNT(DISTINCT pc2.person_id) DESC
    LIMIT 12
  ) AS top_terms
FROM public_atlas.research_concepts rc
JOIN public_atlas.person_concepts pc ON pc.concept_id = rc.concept_id
GROUP BY rc.category;

CREATE UNIQUE INDEX idx_mv_discipline_cat ON public_atlas.mv_discipline_landscape (category);

-- MV 4: Institution-Wide Annual Research Output & Funding Trends (powers Hero & Analytics)
CREATE MATERIALIZED VIEW public_atlas.mv_annual_institution_trends AS
WITH pub_yr AS (
  SELECT
    pub_year AS year,
    COUNT(*) AS publications_count,
    COUNT(*) FILTER (WHERE has_abstract) AS abstracts_count,
    COALESCE(SUM(scopus_citations), 0) AS citations_accrued
  FROM public_atlas.publications
  WHERE pub_year BETWEEN 1970 AND 2027 AND NOT is_anomalous_year
  GROUP BY pub_year
),
grant_yr AS (
  SELECT
    start_year AS year,
    COUNT(*) AS grants_started,
    COALESCE(SUM(funding_total_usd), 0) AS funding_awarded_usd
  FROM public_atlas.grants
  WHERE start_year BETWEEN 1970 AND 2027
  GROUP BY start_year
),
tech_yr AS (
  SELECT
    EXTRACT(YEAR FROM published_date)::smallint AS year,
    COUNT(*) AS technologies_published
  FROM public_atlas.technologies
  WHERE published_date IS NOT NULL
  GROUP BY 1
),
honor_yr AS (
  SELECT
    award_year AS year,
    COUNT(*) AS fe_honors_awarded
  FROM public_atlas.person_honors_and_roles
  WHERE source_system = 'asu_faculty_excellence' AND award_year BETWEEN 1970 AND 2027
  GROUP BY award_year
)
SELECT
  y.year,
  COALESCE(p.publications_count, 0) AS publications_count,
  COALESCE(p.abstracts_count, 0) AS abstracts_count,
  COALESCE(p.citations_accrued, 0) AS citations_accrued,
  COALESCE(g.grants_started, 0) AS grants_started,
  COALESCE(g.funding_awarded_usd, 0) AS funding_awarded_usd,
  COALESCE(t.technologies_published, 0) AS technologies_published,
  COALESCE(h.fe_honors_awarded, 0) AS fe_honors_awarded
FROM generate_series(1970, 2027) AS y(year)
LEFT JOIN pub_yr p ON p.year = y.year
LEFT JOIN grant_yr g ON g.year = y.year
LEFT JOIN tech_yr t ON t.year = y.year
LEFT JOIN honor_yr h ON h.year = y.year;

CREATE UNIQUE INDEX idx_mv_annual_trends_year ON public_atlas.mv_annual_institution_trends (year);
