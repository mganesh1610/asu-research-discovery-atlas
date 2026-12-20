import { NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const t0 = performance.now();
  try {
    const [kpisRes, scholarsRes, corridorsRes, disciplinesRes, trendsRes, runsRes] =
      await Promise.all([
        query(`
          SELECT
            (SELECT COUNT(*) FROM public_atlas.people)::int AS scholars_count,
            (SELECT COUNT(*) FROM public_atlas.organizations)::int AS orgs_count,
            (SELECT COUNT(*) FROM public_atlas.organizations WHERE is_biodesign_unit)::int AS biodesign_units_count,
            (SELECT COUNT(*) FROM public_atlas.mv_researcher_directory WHERE is_biodesign_unit)::int AS biodesign_scholars_count,
            (SELECT COUNT(*) FROM public_atlas.mv_researcher_directory WHERE has_pure_profile AND technologies_count > 0 AND fe_awards_count > 0)::int AS triple_crown_count,
            (SELECT COUNT(*) FROM public_atlas.publications)::int AS publications_count,
            (SELECT COUNT(*) FROM public_atlas.publications WHERE doi IS NOT NULL)::int AS dois_count,
            (SELECT COALESCE(SUM(display_citations), 0) FROM public_atlas.mv_researcher_directory)::bigint AS total_citations,
            (SELECT COUNT(*) FROM public_atlas.grants)::int AS grants_count,
            (SELECT COALESCE(SUM(funding_total_usd), 0) FROM public_atlas.grants)::numeric AS total_grant_usd,
            (SELECT COUNT(*) FROM public_atlas.technologies)::int AS technologies_count,
            (SELECT COUNT(*) FROM public_atlas.technology_patents)::int AS patents_count,
            (SELECT COUNT(*) FROM public_atlas.person_honors_and_roles)::int AS honors_count,
            (SELECT COUNT(*) FROM public_atlas.person_honors_and_roles WHERE recognition_video_url IS NOT NULL)::int AS videos_count,
            (SELECT COUNT(*) FROM ai_copilot.knowledge_chunks)::int AS vector_chunks_count
        `),
        query(`
          SELECT person_id, slug, display_name, primary_title, primary_org_name, primary_org_code,
                 is_biodesign_unit, portrait_url, portrait_is_placeholder,
                 display_citations, display_h_index, publications_count, grants_count,
                 total_grant_funding_usd::float8 AS total_grant_funding_usd,
                 technologies_count, fe_awards_count, top_fingerprint_terms[1:4] AS top_terms
          FROM public_atlas.mv_researcher_directory
          ORDER BY
            (technologies_count > 0 AND fe_awards_count > 0 AND total_grant_funding_usd > 1000000) DESC,
            total_grant_funding_usd DESC,
            display_citations DESC
          LIMIT 12
        `),
        query(`
          SELECT org_a_id, org_b_id, org_a_name, org_a_code, org_b_name, org_b_code,
                 org_a_biodesign, org_b_biodesign,
                 collaborator_pairs::int, shared_publications::int, shared_grants::int,
                 shared_technologies::int, corridor_weight::float8
          FROM public_atlas.mv_unit_collaboration_edges
          ORDER BY shared_publications DESC, corridor_weight DESC
          LIMIT 10
        `),
        query(`
          SELECT category, unique_concepts::int, researcher_count::int,
                 avg_weight_pct::float8, top_terms[1:6] AS top_terms
          FROM public_atlas.mv_discipline_landscape
          WHERE category <> 'Keyphrases'
          ORDER BY researcher_count DESC
          LIMIT 12
        `),
        query(`
          SELECT year, publications_count::int, grants_started::int,
                 funding_awarded_usd::float8, technologies_published::int, fe_honors_awarded::int
          FROM public_atlas.mv_annual_institution_trends
          WHERE year BETWEEN 2005 AND 2026
          ORDER BY year ASC
        `),
        query(`
          SELECT source_system, snapshot_label, captured_at, records_loaded
          FROM public_atlas.v_public_source_snapshots
        `),
      ]);

    return NextResponse.json({
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
      kpis: kpisRes.rows[0],
      featuredScholars: scholarsRes.rows,
      topCorridors: corridorsRes.rows,
      disciplines: disciplinesRes.rows,
      annualTrends: trendsRes.rows,
      snapshots: runsRes.rows,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load overview" },
      { status: 500 }
    );
  }
}
