import { NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const t0 = performance.now();
  try {
    const [nodesRes, edgesRes] = await Promise.all([
      query(`
        SELECT org_id, slug, canonical_name, short_code, org_type, is_biodesign_unit,
               affiliated_researchers::int, total_citations_sum::bigint,
               total_grant_funding_usd::float8, inventor_tech_links_sum::int, fe_awards_sum::int
        FROM public_atlas.mv_organization_metrics
        WHERE affiliated_researchers >= 5 OR is_biodesign_unit = TRUE
        ORDER BY total_grant_funding_usd DESC, affiliated_researchers DESC
        LIMIT 40
      `),
      query(`
        SELECT org_a_id, org_b_id, org_a_name, org_a_code, org_a_biodesign,
               org_b_name, org_b_code, org_b_biodesign,
               collaborator_pairs::int, shared_publications::int, shared_grants::int,
               shared_technologies::int, corridor_weight::float8
        FROM public_atlas.mv_unit_collaboration_edges
        ORDER BY corridor_weight DESC
        LIMIT 50
      `),
    ]);

    return NextResponse.json({
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
      nodes: nodesRes.rows,
      edges: edgesRes.rows,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load unit constellation" },
      { status: 500 }
    );
  }
}
