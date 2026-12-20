-- =============================================================================
-- ASU Public Research Discovery Atlas — Production Query Playbook
-- File 05: Core Application & AI Assistant Queries (Fast Indexed Paths)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Q1. GLOBAL OMNI-SEARCH TYPEAHEAD (⌘K Bar — Returns grouped top hits in <15ms)
-- -----------------------------------------------------------------------------
WITH q AS (
  SELECT
    'nanotechnology'::text AS raw_q,
    public_atlas.normalize_name('nanotechnology') AS norm_q,
    websearch_to_tsquery('english', public_atlas.immutable_unaccent('nanotechnology')) AS tsq
)
(
  SELECT 'researcher' AS kind, d.person_id AS id, d.slug, d.display_name AS title,
         d.primary_title || ' · ' || COALESCE(d.primary_org_name, 'ASU') AS subtitle,
         (ts_rank_cd(d.search_tsv, q.tsq) + similarity(d.normalized_name, q.norm_q) * 2.0) AS score
  FROM public_atlas.mv_researcher_directory d, q
  WHERE d.search_tsv @@ q.tsq OR d.normalized_name % q.norm_q
  ORDER BY score DESC, d.display_citations DESC
  LIMIT 5
)
UNION ALL
(
  SELECT 'technology' AS kind, t.technology_id AS id, t.slug,
         t.case_id || ' — ' || t.title AS title,
         'Skysong Innovations · ' || COALESCE(to_char(t.published_date, 'YYYY'), 'Public IP') AS subtitle,
         ts_rank_cd(t.search_tsv, q.tsq) AS score
  FROM public_atlas.technologies t, q
  WHERE t.search_tsv @@ q.tsq
  ORDER BY score DESC, t.published_date DESC NULLS LAST
  LIMIT 4
)
UNION ALL
(
  SELECT 'grant' AS kind, g.grant_id AS id, g.pure_grant_slug AS slug, g.title,
         COALESCE(g.status::text, '') || ' · $' || COALESCE(to_char(g.funding_total_usd, 'FM999,999,999'), 'N/A') AS subtitle,
         ts_rank_cd(g.search_tsv, q.tsq) AS score
  FROM public_atlas.grants g, q
  WHERE g.search_tsv @@ q.tsq
  ORDER BY score DESC, g.funding_total_usd DESC NULLS LAST
  LIMIT 4
)
UNION ALL
(
  SELECT 'publication' AS kind, p.publication_id AS id, p.pure_pub_slug AS slug, p.title,
         COALESCE(p.journal_name, p.pub_category::text) || ' (' || COALESCE(p.pub_year::text, 'n.d.') || ')' AS subtitle,
         ts_rank_cd(p.search_tsv, q.tsq) AS score
  FROM public_atlas.publications p, q
  WHERE p.search_tsv @@ q.tsq
  ORDER BY score DESC, p.scopus_citations DESC NULLS LAST
  LIMIT 5
);

-- -----------------------------------------------------------------------------
-- Q2. RESEARCHER 360° PROFILE — MULTI-SOURCE PROVENANCE + CROSS-LINKED IP
-- -----------------------------------------------------------------------------
-- Fetch researcher's licensable Skysong technologies + linked peer-reviewed DOIs
SELECT
  t.case_id,
  t.title,
  t.published_date,
  t.summary_text,
  t.pdf_links,
  lc.full_name AS licensing_officer,
  lc.public_email AS licensing_email,
  COALESCE(
    ARRAY_AGG(DISTINCT tt.label) FILTER (WHERE tt.taxonomy_type = 'category'),
    '{}'
  ) AS categories,
  COUNT(DISTINCT tp.publication_id) AS linked_pure_papers,
  COUNT(DISTINCT pat.patent_id) AS patent_records
FROM public_atlas.technology_inventors ti
JOIN public_atlas.technologies t ON t.technology_id = ti.technology_id
LEFT JOIN public_atlas.skysong_licensing_contacts lc ON lc.contact_id = t.licensing_contact_id
LEFT JOIN public_atlas.technology_taxonomy_links ttl ON ttl.technology_id = t.technology_id
LEFT JOIN public_atlas.technology_taxonomies tt ON tt.taxonomy_id = ttl.taxonomy_id
LEFT JOIN public_atlas.technology_publications tp ON tp.technology_id = t.technology_id
LEFT JOIN public_atlas.technology_patents pat ON pat.technology_id = t.technology_id
WHERE ti.person_id = :person_id
GROUP BY t.technology_id, lc.contact_id
ORDER BY t.published_date DESC NULLS LAST;

-- -----------------------------------------------------------------------------
-- Q3. COLLABORATION EGO-NETWORK (1-Hop Co-Authors, Co-PIs, & Co-Inventors)
-- -----------------------------------------------------------------------------
SELECT
  CASE WHEN e.person_a_id = :person_id THEN e.person_b_id ELSE e.person_a_id END AS collaborator_id,
  d.slug,
  d.display_name,
  d.primary_org_name,
  d.portrait_url,
  e.co_publications,
  e.co_grants,
  e.co_technologies,
  e.total_weight,
  e.is_cross_unit,
  e.latest_collab_year
FROM public_atlas.person_collaboration_edges e
JOIN public_atlas.mv_researcher_directory d
  ON d.person_id = CASE WHEN e.person_a_id = :person_id THEN e.person_b_id ELSE e.person_a_id END
WHERE e.person_a_id = :person_id OR e.person_b_id = :person_id
ORDER BY e.total_weight DESC
LIMIT 25;

-- -----------------------------------------------------------------------------
-- Q4. AI ASSISTANT ANALYTICAL QUERY — "Who combines NIH/NSF funding, high
--     citations, Faculty Excellence honors, AND licensable Skysong IP?"
-- -----------------------------------------------------------------------------
SELECT
  d.display_name,
  d.primary_title,
  d.primary_org_name,
  d.display_citations,
  d.display_h_index,
  d.total_grant_funding_usd,
  d.technologies_count,
  d.fe_awards_count,
  d.top_fingerprint_terms[1:4] AS core_topics
FROM public_atlas.mv_researcher_directory d
WHERE d.has_pure_profile = TRUE
  AND d.technologies_count >= 1
  AND d.fe_awards_count >= 1
  AND d.total_grant_funding_usd >= 1000000
ORDER BY d.technologies_count DESC, d.total_grant_funding_usd DESC
LIMIT 20;

-- -----------------------------------------------------------------------------
-- Q5. COLLABORATOR RECOMMENDER (High Semantic Topic Overlap, Zero Prior Edges)
--     Finds untapped interdisciplinary partners across different ASU units!
-- -----------------------------------------------------------------------------
WITH target_vec AS (
  SELECT embedding, org_id
  FROM ai_copilot.knowledge_chunks
  WHERE entity_type = 'person_profile' AND person_id = :person_id
  LIMIT 1
)
SELECT
  d.person_id,
  d.slug,
  d.display_name,
  d.primary_org_name,
  d.top_fingerprint_terms[1:5] AS shared_theme_signals,
  ROUND((1.0 - (kc.embedding <=> tv.embedding))::numeric, 3) AS semantic_affinity
FROM ai_copilot.knowledge_chunks kc
CROSS JOIN target_vec tv
JOIN public_atlas.mv_researcher_directory d ON d.person_id = kc.person_id
WHERE kc.entity_type = 'person_profile'
  AND kc.person_id <> :person_id
  AND (d.primary_org_id IS DISTINCT FROM tv.org_id)
  AND NOT EXISTS (
    SELECT 1 FROM public_atlas.person_collaboration_edges e
    WHERE (e.person_a_id = LEAST(:person_id, kc.person_id)
       AND e.person_b_id = GREATEST(:person_id, kc.person_id))
  )
ORDER BY kc.embedding <=> tv.embedding
LIMIT 10;
