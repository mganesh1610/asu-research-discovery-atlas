import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") || "").trim();
  const section = sp.get("section") || null;
  const videosOnly = sp.get("videosOnly") === "true";
  const limit = Math.min(Math.max(Number(sp.get("limit") || 50), 1), 120);
  const t0 = performance.now();

  const where: string[] = ["NOT h.is_placeholder_entry"];
  const params: unknown[] = [];

  if (q.length >= 2) {
    params.push(q);
    where.push(
      `(h.search_tsv @@ websearch_to_tsquery('english', public_atlas.immutable_unaccent($${params.length})) OR h.faculty_name_raw ILIKE '%' || $${params.length} || '%' OR h.award_title ILIKE '%' || $${params.length} || '%')`
    );
  }
  if (section) {
    params.push(section);
    where.push(`h.section_type::text = $${params.length}`);
  }
  if (videosOnly) {
    where.push("h.recognition_video_url IS NOT NULL");
  }

  const whereSql = where.join(" AND ");

  try {
    const [countRes, rowsRes, instRes] = await Promise.all([
      query<{ total: string }>(
        `SELECT COUNT(*) AS total FROM public_atlas.person_honors_and_roles h WHERE ${whereSql}`,
        params
      ),
      query(
        `
        SELECT
          h.honor_id, h.section_type::text, h.faculty_name_raw, h.award_title,
          h.award_subtitle, h.academic_units_raw, h.award_year, h.year_raw,
          h.citation_or_bio, h.recognition_video_url, h.match_status::text,
          h.source_page_url, d.slug AS scholar_slug, d.primary_org_name
        FROM public_atlas.person_honors_and_roles h
        LEFT JOIN public_atlas.mv_researcher_directory d ON d.person_id = h.person_id
        WHERE ${whereSql}
        ORDER BY (h.recognition_video_url IS NOT NULL) DESC, h.award_year DESC NULLS LAST, h.award_title ASC
        LIMIT $${params.length + 1}
        `,
        [...params, limit]
      ),
      query(`
        SELECT ai.institute_id, ai.name, ai.section_type::text, COUNT(h.honor_id)::int AS recipients
        FROM public_atlas.awarding_institutes ai
        LEFT JOIN public_atlas.person_honors_and_roles h ON h.institute_id = ai.institute_id
        GROUP BY ai.institute_id
        ORDER BY recipients DESC
        LIMIT 30
      `),
    ]);

    return NextResponse.json({
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
      total: Number(countRes.rows[0]?.total || 0),
      honors: rowsRes.rows,
      institutes: instRes.rows,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load excellence honors" },
      { status: 500 }
    );
  }
}
