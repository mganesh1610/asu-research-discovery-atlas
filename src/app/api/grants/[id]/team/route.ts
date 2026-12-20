import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const asOf = req.nextUrl.searchParams.get("asOf") || new Date().toISOString().slice(0, 10);
  const t0 = performance.now();

  try {
    const grantRes = await query(
      `
      SELECT g.grant_id, g.pure_grant_slug, g.title, g.grant_url, g.status::text,
             g.start_date, g.end_date, g.period_display, g.funding_total_usd::float8,
             g.organisations,
             COALESCE(ARRAY_AGG(DISTINCT gft.raw_funder_name) FILTER (WHERE gft.raw_funder_name IS NOT NULL), '{}') AS funders
      FROM public_atlas.grants g
      LEFT JOIN public_atlas.grant_funding_tranches gft ON gft.grant_id = g.grant_id
      WHERE g.grant_id::text = $1 OR g.pure_grant_slug = $1
      GROUP BY g.grant_id
      LIMIT 1
      `,
      [id]
    );

    if (grantRes.rows.length === 0) {
      return NextResponse.json({ error: "Grant not found" }, { status: 404 });
    }

    const grant = grantRes.rows[0];
    const teamRes = await query(
      `
      SELECT t.*, d.slug
      FROM public_atlas.get_grant_shared_team_as_of($1::uuid, $2::date) t
      LEFT JOIN public_atlas.mv_researcher_directory d ON d.person_id = t.person_id
      ORDER BY t.member_order ASC
      `,
      [grant.grant_id, asOf]
    );

    return NextResponse.json({
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
      asOf,
      grant,
      team: teamRes.rows,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load shared team roster" },
      { status: 500 }
    );
  }
}
