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
      SELECT d.person_id, d.slug, d.display_name, d.primary_title, d.primary_org_name,
             d.primary_org_code, d.is_biodesign_unit, d.publications_count,
             d.display_citations, d.display_h_index, d.grants_count,
             d.total_grant_funding_usd::float8 AS total_grant_funding_usd,
             d.technologies_count, d.fe_awards_count
      FROM public_atlas.mv_researcher_directory d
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

    const [portfolioRes, coTeamRes] = await Promise.all([
      query(
        `
        SELECT
          grant_id,
          grant_title,
          primary_funder,
          scholar_role,
          funding_bucket,
          is_sole_unshared,
          team_size::int,
          start_date::text,
          end_date::text,
          award_total_usd::float8,
          est_remaining_usd::float8,
          equal_split_remaining_usd::float8,
          days_remaining::int,
          remaining_pct::float8
        FROM public_atlas.get_scholar_funding_portfolio_as_of($1::uuid, $2::date)
        `,
        [pid, asOf]
      ),
      query(
        `
        WITH scholar_shared_grants AS (
          SELECT
            g.grant_id,
            g.title,
            g.start_date,
            g.end_date,
            COALESCE(g.funding_total_usd, 0)::numeric(18,2) AS award_usd,
            CASE
              WHEN g.start_date <= $2::date AND g.end_date >= $2::date THEN 'active'
              WHEN g.end_date < $2::date THEN 'ended'
              ELSE 'scheduled'
            END AS bucket,
            CASE
              WHEN g.start_date <= $2::date AND g.end_date >= $2::date AND g.end_date >= g.start_date THEN
                ROUND(
                  COALESCE(g.funding_total_usd, 0) *
                  (GREATEST(0, (g.end_date - $2::date))::numeric / GREATEST(1, (g.end_date - g.start_date))::numeric),
                  2
                )
              ELSE 0
            END AS rem_usd,
            (
              SELECT COUNT(DISTINCT COALESCE(gi2.person_id::text, lower(gi2.investigator_name)))::int
              FROM public_atlas.grant_investigators gi2
              WHERE gi2.grant_id = g.grant_id
            ) AS team_size
          FROM public_atlas.grant_investigators gi
          JOIN public_atlas.grants g ON g.grant_id = gi.grant_id
          WHERE gi.person_id = $1::uuid
            AND g.start_date IS NOT NULL
            AND g.end_date IS NOT NULL
        ),
        multi_grants AS (
          SELECT *
          FROM scholar_shared_grants
          WHERE team_size > 1
          ORDER BY (bucket = 'active') DESC, rem_usd DESC, award_usd DESC
          LIMIT 12
        )
        SELECT
          mg.grant_id,
          mg.title AS grant_title,
          mg.bucket,
          mg.award_usd::float8 AS award_usd,
          mg.rem_usd::float8 AS rem_usd,
          mg.team_size,
          ROUND((mg.rem_usd / GREATEST(1, mg.team_size))::numeric, 2)::float8 AS split_rem_usd,
          gi.person_id AS member_person_id,
          d.slug AS member_slug,
          COALESCE(d.display_name, gi.investigator_name) AS member_name,
          COALESCE(NULLIF(trim(gi.role), ''), 'Co-I') AS member_role,
          COALESCE(d.primary_org_code, d.primary_org_name, 'ASU') AS member_unit,
          COALESCE(d.is_biodesign_unit, FALSE) AS member_is_biodesign,
          COALESCE(d.technologies_count, 0)::int AS member_ip_count,
          COALESCE(d.fe_awards_count, 0)::int AS member_honors_count,
          COALESCE(d.publications_count, 0)::int AS member_pubs_count,
          COALESCE(d.display_h_index, 0)::int AS member_h_index,
          COALESCE(d.active_grants_count, 0)::int AS member_active_grants,
          COALESCE(d.total_grant_funding_usd, 0)::float8 AS member_historical_usd
        FROM multi_grants mg
        JOIN public_atlas.grant_investigators gi ON gi.grant_id = mg.grant_id
        LEFT JOIN public_atlas.mv_researcher_directory d ON d.person_id = gi.person_id
        ORDER BY (gi.person_id = $1::uuid) DESC, mg.rem_usd DESC, member_name ASC
        `,
        [pid, asOf]
      ),
    ]);

    const portfolio = portfolioRes.rows as Array<{
      grant_id: string;
      grant_title: string;
      primary_funder: string;
      scholar_role: string;
      funding_bucket: string;
      is_sole_unshared: boolean;
      team_size: number;
      start_date: string;
      end_date: string;
      award_total_usd: number;
      est_remaining_usd: number;
      equal_split_remaining_usd: number;
      days_remaining: number;
      remaining_pct: number;
    }>;

    const activeGrants = portfolio.filter((g) => g.funding_bucket === "active");
    const endedGrants = portfolio.filter((g) => g.funding_bucket === "ended");

    const attribution = {
      equal_split_remaining_usd: activeGrants.reduce((s, g) => s + Number(g.equal_split_remaining_usd || 0), 0),
      sole_unshared_remaining_usd: activeGrants
        .filter((g) => g.is_sole_unshared)
        .reduce((s, g) => s + Number(g.est_remaining_usd || 0), 0),
      shared_exposure_remaining_usd: activeGrants
        .filter((g) => !g.is_sole_unshared)
        .reduce((s, g) => s + Number(g.est_remaining_usd || 0), 0),
      lead_pi_remaining_usd: activeGrants
        .filter((g) => String(g.scholar_role || "").toUpperCase() === "PI")
        .reduce((s, g) => s + Number(g.est_remaining_usd || 0), 0),
      full_portfolio_remaining_usd: activeGrants.reduce((s, g) => s + Number(g.est_remaining_usd || 0), 0),
      ended_historical_usd: endedGrants.reduce((s, g) => s + Number(g.award_total_usd || 0), 0),
      active_count: activeGrants.length,
      sole_active_count: activeGrants.filter((g) => g.is_sole_unshared).length,
      shared_active_count: activeGrants.filter((g) => !g.is_sole_unshared).length,
      ended_count: endedGrants.length,
    };

    // Aggregate Co-PI overlap matrix for Screen 13 (163:4)
    const memberMap = new Map<
      string,
      {
        key: string;
        person_id: string | null;
        slug: string | null;
        display_name: string;
        role: string;
        unit: string;
        is_biodesign: boolean;
        ip_count: number;
        honors_count: number;
        pubs_count: number;
        h_index: number;
        active_grants: number;
        historical_usd: number;
        shared_split_usd: number;
        shared_full_rem_usd: number;
        shared_grants: Array<{
          grant_id: string;
          grant_title: string;
          bucket: string;
          team_size: number;
          rem_usd: number;
          split_rem_usd: number;
        }>;
      }
    >();

    for (const r of coTeamRes.rows) {
      const key = (r.member_person_id as string) || `raw:${String(r.member_name).toLowerCase()}`;
      if (!memberMap.has(key)) {
        memberMap.set(key, {
          key,
          person_id: (r.member_person_id as string) || null,
          slug: (r.member_slug as string) || null,
          display_name: String(r.member_name),
          role: String(r.member_role),
          unit: String(r.member_unit),
          is_biodesign: Boolean(r.member_is_biodesign),
          ip_count: Number(r.member_ip_count || 0),
          honors_count: Number(r.member_honors_count || 0),
          pubs_count: Number(r.member_pubs_count || 0),
          h_index: Number(r.member_h_index || 0),
          active_grants: Number(r.member_active_grants || 0),
          historical_usd: Number(r.member_historical_usd || 0),
          shared_split_usd: 0,
          shared_full_rem_usd: 0,
          shared_grants: [],
        });
      }
      const entry = memberMap.get(key)!;
      if (!entry.shared_grants.some((g) => g.grant_id === r.grant_id)) {
        entry.shared_grants.push({
          grant_id: String(r.grant_id),
          grant_title: String(r.grant_title),
          bucket: String(r.bucket),
          team_size: Number(r.team_size || 1),
          rem_usd: Number(r.rem_usd || 0),
          split_rem_usd: Number(r.split_rem_usd || 0),
        });
        entry.shared_split_usd += Number(r.split_rem_usd || 0);
        entry.shared_full_rem_usd += Number(r.rem_usd || 0);
      }
    }

    const coInvestigators = Array.from(memberMap.values()).sort((a, b) => {
      if (a.person_id === pid) return -1;
      if (b.person_id === pid) return 1;
      if (b.shared_grants.length !== a.shared_grants.length) {
        return b.shared_grants.length - a.shared_grants.length;
      }
      return b.shared_split_usd - a.shared_split_usd;
    });

    return NextResponse.json({
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
      asOf,
      scholar,
      attribution,
      activeGrants,
      endedGrants,
      coInvestigators,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load scholar funding flow" },
      { status: 500 }
    );
  }
}
