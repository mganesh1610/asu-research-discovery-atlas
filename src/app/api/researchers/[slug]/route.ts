import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const asOf = req.nextUrl.searchParams.get("asOf") || new Date().toISOString().slice(0, 10);
  const t0 = performance.now();

  try {
    const profileRes = await query(
      `
      SELECT d.*, p.bio_personal_text, p.bio_overview_text, p.pure_profile_url,
             p.scopus_url, p.scopus_author_id, p.last_refreshed_at
      FROM public_atlas.mv_researcher_directory d
      JOIN public_atlas.people p ON p.person_id = d.person_id
      WHERE d.slug = $1 OR d.person_id::text = $1
      LIMIT 1
      `,
      [slug]
    );

    if (profileRes.rows.length === 0) {
      return NextResponse.json({ error: "Scholar not found" }, { status: 404 });
    }

    const scholar = profileRes.rows[0];
    const pid = scholar.person_id as string;

    const [
      affilRes,
      fundingRunwayRes,
      fundingPortfolioRes,
      pubsRes,
      techsRes,
      honorsRes,
      conceptsRes,
      annualRes,
      collabRes,
      briefsRes,
      recsRes,
    ] = await Promise.all([
      query(
        `
        SELECT pa.raw_org_name, pa.role_title, pa.is_primary, o.org_id, o.canonical_name, o.short_code, o.is_biodesign_unit
        FROM public_atlas.person_affiliations pa
        LEFT JOIN public_atlas.organizations o ON o.org_id = pa.org_id
        WHERE pa.person_id = $1
        ORDER BY pa.display_order ASC
        `,
        [pid]
      ),
      query(
        `SELECT * FROM public_atlas.get_funding_runway_as_of($1::date, $2::uuid, NULL)`,
        [asOf, pid]
      ),
      query(
        `SELECT * FROM public_atlas.get_scholar_funding_portfolio_as_of($1::uuid, $2::date)`,
        [pid, asOf]
      ),
      query(
        `
        SELECT p.publication_id, p.pure_pub_slug, p.title, p.pub_year, p.date_display,
               p.journal_name, p.pub_category::text, p.doi, p.publication_url,
               p.scopus_citations, p.authors_display, LEFT(COALESCE(p.abstract,''), 360) AS abstract_snippet
        FROM public_atlas.person_publications pp
        JOIN public_atlas.publications p ON p.publication_id = pp.publication_id
        WHERE pp.person_id = $1
        ORDER BY p.scopus_citations DESC NULLS LAST, p.pub_year DESC NULLS LAST
        LIMIT 30
        `,
        [pid]
      ),
      query(
        `
        SELECT t.technology_id, t.case_id, t.slug, t.title, t.published_date, t.is_featured,
               t.source_url, LEFT(COALESCE(t.summary_text,''), 320) AS summary_snippet,
               t.pdf_links, ti.match_status::text,
               lc.full_name AS licensing_officer, lc.public_email AS licensing_email,
               COALESCE(ARRAY_AGG(DISTINCT tt.label) FILTER (WHERE tt.taxonomy_type = 'category'), '{}') AS categories,
               COUNT(DISTINCT tp.publication_id)::int AS linked_pure_papers,
               COUNT(DISTINCT pat.patent_id)::int AS patent_records
        FROM public_atlas.technology_inventors ti
        JOIN public_atlas.technologies t ON t.technology_id = ti.technology_id
        LEFT JOIN public_atlas.skysong_licensing_contacts lc ON lc.contact_id = t.licensing_contact_id
        LEFT JOIN public_atlas.technology_taxonomy_links ttl ON ttl.technology_id = t.technology_id
        LEFT JOIN public_atlas.technology_taxonomies tt ON tt.taxonomy_id = ttl.taxonomy_id
        LEFT JOIN public_atlas.technology_publications tp ON tp.technology_id = t.technology_id
        LEFT JOIN public_atlas.technology_patents pat ON pat.technology_id = t.technology_id
        WHERE ti.person_id = $1
        GROUP BY t.technology_id, ti.match_status, lc.contact_id
        ORDER BY t.published_date DESC NULLS LAST
        `,
        [pid]
      ),
      query(
        `
        SELECT honor_id, section_type::text, award_title, award_subtitle, award_year, year_raw,
               academic_units_raw, citation_or_bio, recognition_video_url, match_status::text, source_page_url
        FROM public_atlas.person_honors_and_roles
        WHERE person_id = $1 AND NOT is_placeholder_entry
        ORDER BY award_year DESC NULLS LAST, award_title ASC
        `,
        [pid]
      ),
      query(
        `
        SELECT rc.term, rc.category, pc.weight_percentage::float8 AS weight_pct
        FROM public_atlas.person_concepts pc
        JOIN public_atlas.research_concepts rc ON rc.concept_id = pc.concept_id
        WHERE pc.person_id = $1
        ORDER BY pc.weight_percentage DESC NULLS LAST, pc.weight DESC NULLS LAST
        LIMIT 24
        `,
        [pid]
      ),
      query(
        `
        SELECT year, scholarly_works, grants_count, all_pubs_count
        FROM public_atlas.person_annual_metrics
        WHERE person_id = $1 AND NOT is_anomalous_year AND year BETWEEN 1995 AND 2026
        ORDER BY year ASC
        `,
        [pid]
      ),
      query(
        `
        SELECT
          CASE WHEN e.person_a_id = $1 THEN e.person_b_id ELSE e.person_a_id END AS collaborator_id,
          d.slug, d.display_name, d.primary_org_name, d.primary_org_code, d.is_biodesign_unit,
          e.co_publications, e.co_grants, e.co_technologies,
          e.total_weight::float8, e.is_cross_unit, e.latest_collab_year
        FROM public_atlas.person_collaboration_edges e
        JOIN public_atlas.mv_researcher_directory d
          ON d.person_id = CASE WHEN e.person_a_id = $1 THEN e.person_b_id ELSE e.person_a_id END
        WHERE e.person_a_id = $1 OR e.person_b_id = $1
        ORDER BY e.total_weight DESC
        LIMIT 20
        `,
        [pid]
      ),
      query(
        `
        SELECT audience::text, tldr_one_sentence, overview_100w, expanded_300w, themes_json, model_name, generated_at
        FROM ai_copilot.person_ai_summaries
        WHERE person_id = $1
        ORDER BY audience
        `,
        [pid]
      ),
      query(
        `
        WITH target_vec AS (
          SELECT embedding, org_id FROM ai_copilot.knowledge_chunks
          WHERE entity_type = 'person_profile' AND person_id = $1 LIMIT 1
        )
        SELECT d.person_id, d.slug, d.display_name, d.primary_org_name, d.primary_org_code,
               d.top_fingerprint_terms[1:4] AS shared_signals,
               ROUND((1.0 - (kc.embedding <=> tv.embedding))::numeric, 3)::float8 AS semantic_affinity
        FROM ai_copilot.knowledge_chunks kc
        CROSS JOIN target_vec tv
        JOIN public_atlas.mv_researcher_directory d ON d.person_id = kc.person_id
        WHERE kc.entity_type = 'person_profile'
          AND kc.person_id <> $1
          AND (d.primary_org_id IS DISTINCT FROM tv.org_id)
          AND NOT EXISTS (
            SELECT 1 FROM public_atlas.person_collaboration_edges e
            WHERE e.person_a_id = LEAST($1::uuid, kc.person_id)
              AND e.person_b_id = GREATEST($1::uuid, kc.person_id)
          )
        ORDER BY kc.embedding <=> tv.embedding
        LIMIT 6
        `,
        [pid]
      ),
    ]);

    return NextResponse.json({
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
      asOf,
      scholar: {
        ...scholar,
        total_grant_funding_usd: Number(scholar.total_grant_funding_usd || 0),
      },
      affiliations: affilRes.rows,
      fundingRunway: fundingRunwayRes.rows[0] || null,
      fundingPortfolio: fundingPortfolioRes.rows,
      publications: pubsRes.rows,
      technologies: techsRes.rows,
      honors: honorsRes.rows,
      concepts: conceptsRes.rows,
      annualMetrics: annualRes.rows,
      collaborators: collabRes.rows,
      aiBriefs: briefsRes.rows,
      recommendedPartners: recsRes.rows,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load scholar dossier" },
      { status: 500 }
    );
  }
}
