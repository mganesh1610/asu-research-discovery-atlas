import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const asOf = req.nextUrl.searchParams.get("asOf") || new Date().toISOString().slice(0, 10);
  const t0 = performance.now();

  try {
    const [centersRes, scholarsRes, bridgesRes, leaderboardRes] = await Promise.all([
      query(`
        SELECT org_id, slug, canonical_name, short_code, affiliated_researchers::int,
               inventor_researchers::int, honored_researchers::int,
               person_pub_links_sum::int, total_citations_sum::bigint,
               total_grant_funding_usd::float8, inventor_tech_links_sum::int, fe_awards_sum::int
        FROM public_atlas.mv_organization_metrics
        WHERE is_biodesign_unit = TRUE
        ORDER BY total_grant_funding_usd DESC, affiliated_researchers DESC
      `),
      query(`
        SELECT person_id, slug, display_name, primary_title, primary_org_name, primary_org_code,
               portrait_url, portrait_is_placeholder,
               display_citations::int, display_h_index::int, publications_count::int,
               grants_count::int, active_grants_count::int,
               total_grant_funding_usd::float8, technologies_count::int, fe_awards_count::int,
               top_fingerprint_terms[1:4] AS top_terms
        FROM public_atlas.mv_researcher_directory
        WHERE is_biodesign_unit = TRUE
        ORDER BY total_grant_funding_usd DESC, display_citations DESC
        LIMIT 80
      `),
      query(`
        SELECT org_a_name, org_a_code, org_a_biodesign, org_b_name, org_b_code, org_b_biodesign,
               collaborator_pairs::int, shared_publications::int, shared_grants::int,
               shared_technologies::int, corridor_weight::float8
        FROM public_atlas.mv_unit_collaboration_edges
        WHERE org_a_biodesign = TRUE OR org_b_biodesign = TRUE
        ORDER BY corridor_weight DESC
        LIMIT 16
      `),
      query(
        `
        SELECT lb.*, d.slug
        FROM public_atlas.get_scholar_funding_leaderboard_as_of($1::date, 'lead_pi', TRUE, 30) lb
        LEFT JOIN public_atlas.mv_researcher_directory d ON d.person_id = lb.person_id
        ORDER BY lb.rank_pos ASC
        `,
        [asOf]
      ),
    ]);

    return NextResponse.json({
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
      asOf,
      centers: centersRes.rows,
      scholars: scholarsRes.rows,
      bridges: bridgesRes.rows,
      remainingLeaderboard: leaderboardRes.rows,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load Biodesign hub" },
      { status: 500 }
    );
  }
}
