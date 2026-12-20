import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

const SORT_SQL: Record<string, string> = {
  funding: "d.total_grant_funding_usd DESC, d.display_citations DESC",
  citations: "d.display_citations DESC, d.display_h_index DESC",
  h_index: "d.display_h_index DESC, d.display_citations DESC",
  publications: "d.publications_count DESC, d.display_citations DESC",
  technologies: "d.technologies_count DESC, d.total_grant_funding_usd DESC",
  honors: "d.fe_awards_count DESC, d.display_citations DESC",
  name: "d.display_name ASC",
};

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") || "").trim();
  const orgId = sp.get("orgId") || null;
  const biodesignOnly = sp.get("biodesignOnly") === "true";
  const hasSkysong = sp.get("hasSkysong") === "true";
  const hasHonors = sp.get("hasHonors") === "true";
  const tripleCrown = sp.get("tripleCrown") === "true";
  const sortKey = sp.get("sort") || "funding";
  const limit = Math.min(Math.max(Number(sp.get("limit") || 40), 1), 100);
  const offset = Math.max(Number(sp.get("offset") || 0), 0);

  const orderBy = SORT_SQL[sortKey] || SORT_SQL.funding;
  const where: string[] = ["1=1"];
  const params: unknown[] = [];

  if (q.length >= 2) {
    params.push(q);
    const idx = params.length;
    where.push(
      `(d.search_tsv @@ websearch_to_tsquery('english', public_atlas.immutable_unaccent($${idx})) OR d.normalized_name % public_atlas.normalize_name($${idx}) OR d.display_name ILIKE '%' || $${idx} || '%')`
    );
  }
  if (orgId) {
    params.push(orgId);
    const idx = params.length;
    where.push(
      `(d.primary_org_id = $${idx}::uuid OR EXISTS (SELECT 1 FROM public_atlas.person_affiliations pa WHERE pa.person_id = d.person_id AND pa.org_id = $${idx}::uuid))`
    );
  }
  if (biodesignOnly) where.push("d.is_biodesign_unit = TRUE");
  if (hasSkysong) where.push("d.technologies_count > 0");
  if (hasHonors) where.push("d.fe_awards_count > 0");
  if (tripleCrown) where.push("d.technologies_count > 0 AND d.fe_awards_count > 0 AND d.grants_count > 0");

  const whereSql = where.join(" AND ");
  const t0 = performance.now();

  try {
    const [countRes, rowsRes, unitsRes] = await Promise.all([
      query<{ total: string }>(
        `SELECT COUNT(*) AS total FROM public_atlas.mv_researcher_directory d WHERE ${whereSql}`,
        params
      ),
      query(
        `
        SELECT d.person_id, d.slug, d.display_name, d.primary_title, d.academic_rank,
               d.primary_org_id, d.primary_org_name, d.primary_org_code, d.is_biodesign_unit,
               d.portrait_url, d.portrait_is_placeholder,
               d.has_pure_profile, d.has_skysong_ip, d.has_faculty_excellence,
               d.display_citations::int, d.display_h_index::int,
               d.publications_count::int, d.recent_5yr_pubs_count::int, d.latest_pub_year,
               d.grants_count::int, d.active_grants_count::int,
               d.total_grant_funding_usd::float8 AS total_grant_funding_usd,
               d.technologies_count::int, d.fe_awards_count::int, d.video_spotlights_count::int,
               d.top_fingerprint_terms[1:5] AS top_terms,
               d.top_disciplines
        FROM public_atlas.mv_researcher_directory d
        WHERE ${whereSql}
        ORDER BY ${orderBy}
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}
        `,
        [...params, limit, offset]
      ),
      query(`
        SELECT org_id, canonical_name, short_code, is_biodesign_unit, affiliated_researchers::int
        FROM public_atlas.mv_organization_metrics
        WHERE affiliated_researchers > 0
        ORDER BY is_biodesign_unit DESC, affiliated_researchers DESC
        LIMIT 80
      `),
    ]);

    return NextResponse.json({
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
      total: Number(countRes.rows[0]?.total || 0),
      limit,
      offset,
      scholars: rowsRes.rows,
      units: unitsRes.rows,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load researchers" },
      { status: 500 }
    );
  }
}
