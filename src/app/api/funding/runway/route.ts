import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const asOf = sp.get("asOf") || new Date().toISOString().slice(0, 10);
  const personId = sp.get("personId") || null;
  const orgId = sp.get("orgId") || null;
  const biodesignOnly = sp.get("biodesignOnly") === "true";
  const t0 = performance.now();

  try {
    const [summaryRes, cliffRes, biodesignRes, activeGrantsRes, topBioScholarsRes] =
      await Promise.all([
        query(
          `SELECT * FROM public_atlas.get_funding_runway_as_of($1::date, $2::uuid, $3::uuid)`,
          [asOf, personId, orgId]
        ),
        query(
          `SELECT expiry_year, active_grants::int, active_award_usd::float8, est_remaining_usd::float8
           FROM public_atlas.get_funding_expiry_cliff_as_of($1::date)`,
          [asOf]
        ),
        query(
          `
          WITH bio_grants AS (
            SELECT DISTINCT g.grant_id, g.start_date, g.end_date, COALESCE(g.funding_total_usd, 0)::numeric(18,2) AS amt
            FROM public_atlas.grants g
            JOIN public_atlas.grant_investigators gi ON gi.grant_id = g.grant_id
            JOIN public_atlas.mv_researcher_directory d ON d.person_id = gi.person_id
            WHERE d.is_biodesign_unit = TRUE
          ),
          cls AS (
            SELECT amt,
              CASE WHEN end_date < $1::date THEN 'ended'
                   WHEN start_date <= $1::date AND end_date >= $1::date THEN 'active'
                   ELSE 'other' END AS bucket,
              CASE WHEN start_date <= $1::date AND end_date >= $1::date AND end_date >= start_date THEN
                ROUND(amt * (GREATEST(0, (end_date - $1::date))::numeric / GREATEST(1, (end_date - start_date))::numeric), 2)
              ELSE 0 END AS rem
            FROM bio_grants
          )
          SELECT
            COUNT(*)::int AS total_grants,
            COUNT(*) FILTER (WHERE bucket = 'active')::int AS active_grants,
            COALESCE(SUM(amt) FILTER (WHERE bucket = 'ended'), 0)::float8 AS ended_usd,
            COALESCE(SUM(amt) FILTER (WHERE bucket = 'active'), 0)::float8 AS active_award_usd,
            COALESCE(SUM(amt - rem) FILTER (WHERE bucket = 'active'), 0)::float8 AS active_elapsed_usd,
            COALESCE(SUM(rem) FILTER (WHERE bucket = 'active'), 0)::float8 AS est_remaining_usd
          FROM cls
          `,
          [asOf]
        ),
        query(
          `
          WITH team_sizes AS (
            SELECT grant_id,
                   COUNT(DISTINCT COALESCE(person_id::text, lower(investigator_name)))::int AS team_size,
                   (ARRAY_AGG(investigator_name ORDER BY CASE WHEN upper(coalesce(role,'')) = 'PI' THEN 0 ELSE 1 END, grant_inv_id))[1] AS lead_name,
                   BOOL_OR(EXISTS (SELECT 1 FROM public_atlas.mv_researcher_directory d WHERE d.person_id = grant_investigators.person_id AND d.is_biodesign_unit)) AS has_biodesign
            FROM public_atlas.grant_investigators
            GROUP BY grant_id
          ),
          funder_top AS (
            SELECT DISTINCT ON (grant_id) grant_id, raw_funder_name
            FROM public_atlas.grant_funding_tranches
            ORDER BY grant_id, amount_numeric DESC NULLS LAST
          )
          SELECT
            g.grant_id, g.pure_grant_slug, g.title, g.start_date, g.end_date, g.period_display,
            COALESCE(ft.raw_funder_name, 'External Sponsor') AS primary_funder,
            COALESCE(ts.lead_name, 'ASU Team') AS lead_pi_name,
            COALESCE(ts.team_size, 1) AS team_size,
            COALESCE(ts.has_biodesign, FALSE) AS is_biodesign,
            COALESCE(g.funding_total_usd, 0)::float8 AS award_total_usd,
            GREATEST(0, (g.end_date - $1::date))::int AS days_left,
            ROUND(100.0 * GREATEST(0, (g.end_date - $1::date))::numeric / GREATEST(1, (g.end_date - g.start_date))::numeric, 1)::float8 AS remaining_pct,
            ROUND(COALESCE(g.funding_total_usd, 0) * (GREATEST(0, (g.end_date - $1::date))::numeric / GREATEST(1, (g.end_date - g.start_date))::numeric), 2)::float8 AS est_remaining_usd
          FROM public_atlas.grants g
          LEFT JOIN team_sizes ts ON ts.grant_id = g.grant_id
          LEFT JOIN funder_top ft ON ft.grant_id = g.grant_id
          WHERE g.start_date IS NOT NULL AND g.end_date IS NOT NULL
            AND g.end_date >= g.start_date
            AND g.start_date <= $1::date AND g.end_date >= $1::date
            AND ($2::boolean = FALSE OR COALESCE(ts.has_biodesign, FALSE) = TRUE)
          ORDER BY est_remaining_usd DESC
          LIMIT 60
          `,
          [asOf, biodesignOnly]
        ),
        query(
          `SELECT * FROM public_atlas.get_scholar_funding_leaderboard_as_of($1::date, 'lead_pi', TRUE, 8)`,
          [asOf]
        ),
      ]);

    return NextResponse.json({
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
      asOf,
      summary: summaryRes.rows[0] || null,
      expiryCliff: cliffRes.rows,
      biodesignSummary: biodesignRes.rows[0] || null,
      biodesignTopScholars: topBioScholarsRes.rows,
      activeGrants: activeGrantsRes.rows,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to compute funding runway" },
      { status: 500 }
    );
  }
}
