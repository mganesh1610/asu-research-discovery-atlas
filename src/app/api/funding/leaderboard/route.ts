import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const asOf = sp.get("asOf") || new Date().toISOString().slice(0, 10);
  const mode = sp.get("mode") || "lead_pi";
  const biodesignOnly = sp.get("biodesignOnly") === "true";
  const limit = Math.min(Math.max(Number(sp.get("limit") || 50), 1), 200);
  const t0 = performance.now();

  try {
    const { rows } = await query(
      `
      SELECT lb.*, d.slug
      FROM public_atlas.get_scholar_funding_leaderboard_as_of($1::date, $2::text, $3::boolean, $4::int) lb
      LEFT JOIN public_atlas.mv_researcher_directory d ON d.person_id = lb.person_id
      ORDER BY lb.rank_pos ASC
      `,
      [asOf, mode, biodesignOnly, limit]
    );
    return NextResponse.json({
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
      asOf,
      mode,
      biodesignOnly,
      scholars: rows,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load funding leaderboard" },
      { status: 500 }
    );
  }
}
