import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") || "").trim();
  const category = sp.get("category") || null;
  const yearMin = sp.get("yearMin") ? Number(sp.get("yearMin")) : null;
  const sort = sp.get("sort") || "citations";
  const limit = Math.min(Math.max(Number(sp.get("limit") || 30), 1), 100);
  const offset = Math.max(Number(sp.get("offset") || 0), 0);
  const t0 = performance.now();

  const where: string[] = ["NOT p.is_anomalous_year"];
  const params: unknown[] = [];

  if (q.length >= 2) {
    params.push(q);
    where.push(
      `(p.search_tsv @@ websearch_to_tsquery('english', public_atlas.immutable_unaccent($${params.length})) OR p.doi = lower($${params.length}))`
    );
  }
  if (category) {
    params.push(category);
    where.push(`p.pub_category::text = $${params.length}`);
  }
  if (yearMin && Number.isFinite(yearMin)) {
    params.push(yearMin);
    where.push(`p.pub_year >= $${params.length}`);
  }

  const orderBy =
    sort === "recent"
      ? "p.pub_year DESC NULLS LAST, p.scopus_citations DESC NULLS LAST"
      : "p.scopus_citations DESC NULLS LAST, p.pub_year DESC NULLS LAST";

  const whereSql = where.join(" AND ");

  try {
    const [countRes, rowsRes] = await Promise.all([
      query<{ total: string }>(
        `SELECT COUNT(*) AS total FROM public_atlas.publications p WHERE ${whereSql}`,
        params
      ),
      query(
        `
        SELECT
          p.publication_id, p.pure_pub_slug, p.title, p.pub_year, p.date_display,
          p.journal_name, p.publisher, p.pub_category::text, p.doi, p.publication_url,
          p.scopus_citations, p.authors_display, p.subject_areas[1:4] AS subject_areas,
          LEFT(COALESCE(p.abstract, ''), 340) AS abstract_snippet,
          COALESCE(
            (SELECT JSONB_AGG(JSONB_BUILD_OBJECT('name', d.display_name, 'slug', d.slug))
             FROM public_atlas.person_publications pp
             JOIN public_atlas.mv_researcher_directory d ON d.person_id = pp.person_id
             WHERE pp.publication_id = p.publication_id),
            '[]'::jsonb
          ) AS asu_authors
        FROM public_atlas.publications p
        WHERE ${whereSql}
        ORDER BY ${orderBy}
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}
        `,
        [...params, limit, offset]
      ),
    ]);

    return NextResponse.json({
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
      total: Number(countRes.rows[0]?.total || 0),
      publications: rowsRes.rows,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load publications" },
      { status: 500 }
    );
  }
}
