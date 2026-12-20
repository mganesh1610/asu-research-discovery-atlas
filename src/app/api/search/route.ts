import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const raw = (req.nextUrl.searchParams.get("q") || "").trim();
  if (raw.length < 2) {
    return NextResponse.json({ query: raw, elapsedMs: 0, results: [] });
  }

  const t0 = performance.now();
  try {
    const { rows } = await query<{
      kind: string;
      id: string;
      slug: string;
      title: string;
      subtitle: string;
      metric: string;
      score: number;
    }>(
      `
      WITH q AS (
        SELECT
          $1::text AS raw_q,
          public_atlas.normalize_name($1) AS norm_q,
          websearch_to_tsquery('english', public_atlas.immutable_unaccent($1)) AS tsq
      )
      (
        SELECT 'researcher' AS kind, d.person_id::text AS id, d.slug, d.display_name AS title,
               COALESCE(d.primary_title, 'Scholar') || ' · ' || COALESCE(d.primary_org_name, 'ASU') AS subtitle,
               d.display_citations::text || ' cites · h=' || d.display_h_index::text AS metric,
               (ts_rank_cd(d.search_tsv, q.tsq) + similarity(d.normalized_name, q.norm_q) * 2.5)::double precision AS score
        FROM public_atlas.mv_researcher_directory d, q
        WHERE d.search_tsv @@ q.tsq OR d.normalized_name % q.norm_q
        ORDER BY score DESC, d.display_citations DESC
        LIMIT 6
      )
      UNION ALL
      (
        SELECT 'technology' AS kind, t.technology_id::text AS id, t.slug,
               t.case_id || ' — ' || t.title AS title,
               'Skysong Innovations · ' || COALESCE(to_char(t.published_date, 'YYYY'), 'Public IP') AS subtitle,
               CASE WHEN t.is_featured THEN 'Featured IP' ELSE 'Licensable' END AS metric,
               ts_rank_cd(t.search_tsv, q.tsq)::double precision AS score
        FROM public_atlas.technologies t, q
        WHERE t.search_tsv @@ q.tsq OR lower(t.case_id) LIKE '%' || lower(q.raw_q) || '%'
        ORDER BY score DESC, t.published_date DESC NULLS LAST
        LIMIT 5
      )
      UNION ALL
      (
        SELECT 'grant' AS kind, g.grant_id::text AS id, g.pure_grant_slug AS slug, g.title,
               initcap(g.status::text) || ' · ' || COALESCE(g.period_display, '') AS subtitle,
               '$' || COALESCE(to_char(g.funding_total_usd, 'FM999,999,999'), 'N/A') AS metric,
               ts_rank_cd(g.search_tsv, q.tsq)::double precision AS score
        FROM public_atlas.grants g, q
        WHERE g.search_tsv @@ q.tsq
        ORDER BY score DESC, g.funding_total_usd DESC NULLS LAST
        LIMIT 5
      )
      UNION ALL
      (
        SELECT 'publication' AS kind, p.publication_id::text AS id, COALESCE(p.pure_pub_slug, p.publication_id::text) AS slug,
               p.title,
               COALESCE(p.journal_name, replace(p.pub_category::text, '_', ' ')) || ' (' || COALESCE(p.pub_year::text, 'n.d.') || ')' AS subtitle,
               COALESCE(p.scopus_citations::text || ' cites', 'Public Work') AS metric,
               ts_rank_cd(p.search_tsv, q.tsq)::double precision AS score
        FROM public_atlas.publications p, q
        WHERE p.search_tsv @@ q.tsq
        ORDER BY score DESC, p.scopus_citations DESC NULLS LAST
        LIMIT 6
      )
      `,
      [raw]
    );
    const elapsedMs = Math.round((performance.now() - t0) * 100) / 100;
    return NextResponse.json({ query: raw, elapsedMs, results: rows });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Search failed" },
      { status: 500 }
    );
  }
}
