import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") || "").trim();
  const category = sp.get("category") || null;
  const featuredOnly = sp.get("featured") === "true";
  const limit = Math.min(Math.max(Number(sp.get("limit") || 36), 1), 100);
  const offset = Math.max(Number(sp.get("offset") || 0), 0);
  const t0 = performance.now();

  const where: string[] = ["1=1"];
  const params: unknown[] = [];
  if (q.length >= 2) {
    params.push(q);
    where.push(
      `(t.search_tsv @@ websearch_to_tsquery('english', public_atlas.immutable_unaccent($${params.length})) OR t.case_id ILIKE '%' || $${params.length} || '%' OR t.title ILIKE '%' || $${params.length} || '%')`
    );
  }
  if (category) {
    params.push(category);
    where.push(
      `EXISTS (SELECT 1 FROM public_atlas.technology_taxonomy_links ttl JOIN public_atlas.technology_taxonomies tt ON tt.taxonomy_id = ttl.taxonomy_id WHERE ttl.technology_id = t.technology_id AND tt.slug = $${params.length})`
    );
  }
  if (featuredOnly) where.push("t.is_featured = TRUE");

  const whereSql = where.join(" AND ");

  try {
    const [countRes, rowsRes, catsRes] = await Promise.all([
      query<{ total: string }>(
        `SELECT COUNT(*) AS total FROM public_atlas.technologies t WHERE ${whereSql}`,
        params
      ),
      query(
        `
        SELECT
          t.technology_id, t.case_id, t.slug, t.title, t.source_url, t.is_featured,
          t.published_date, LEFT(COALESCE(t.summary_text, ''), 320) AS summary_snippet,
          t.pdf_links, t.referenced_dois,
          lc.full_name AS licensing_officer, lc.public_email AS licensing_email,
          COALESCE(
            (SELECT ARRAY_AGG(DISTINCT tt.label)
             FROM public_atlas.technology_taxonomy_links ttl
             JOIN public_atlas.technology_taxonomies tt ON tt.taxonomy_id = ttl.taxonomy_id
             WHERE ttl.technology_id = t.technology_id AND tt.taxonomy_type = 'category'),
            '{}'
          ) AS categories,
          COALESCE(
            (SELECT JSONB_AGG(JSONB_BUILD_OBJECT('name', ti.inventor_full_name, 'slug', d.slug, 'match_status', ti.match_status::text) ORDER BY ti.inventor_order)
             FROM public_atlas.technology_inventors ti
             LEFT JOIN public_atlas.mv_researcher_directory d ON d.person_id = ti.person_id
             WHERE ti.technology_id = t.technology_id),
            '[]'::jsonb
          ) AS inventors,
          (SELECT COUNT(*)::int FROM public_atlas.technology_publications tp WHERE tp.technology_id = t.technology_id) AS linked_papers_count,
          (SELECT COUNT(*)::int FROM public_atlas.technology_patents pat WHERE pat.technology_id = t.technology_id) AS patents_count
        FROM public_atlas.technologies t
        LEFT JOIN public_atlas.skysong_licensing_contacts lc ON lc.contact_id = t.licensing_contact_id
        WHERE ${whereSql}
        ORDER BY t.is_featured DESC, t.published_date DESC NULLS LAST
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}
        `,
        [...params, limit, offset]
      ),
      query(`
        SELECT tt.slug, tt.label, COUNT(ttl.technology_id)::int AS count
        FROM public_atlas.technology_taxonomies tt
        JOIN public_atlas.technology_taxonomy_links ttl ON ttl.taxonomy_id = tt.taxonomy_id
        WHERE tt.taxonomy_type = 'category'
        GROUP BY tt.taxonomy_id
        ORDER BY count DESC
        LIMIT 30
      `),
    ]);

    return NextResponse.json({
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
      total: Number(countRes.rows[0]?.total || 0),
      technologies: rowsRes.rows,
      categories: catsRes.rows,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load technologies" },
      { status: 500 }
    );
  }
}
