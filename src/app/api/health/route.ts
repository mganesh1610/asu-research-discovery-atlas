import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getServerEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  const t0 = performance.now();
  try {
    const env = getServerEnv();
    const { rows } = await query<{
      scholars: string;
      publications: string;
      grants: string;
      grants_usd: string;
      technologies: string;
      honors: string;
      vector_chunks: string;
    }>(`
      SELECT
        (SELECT COUNT(*) FROM public_atlas.people) AS scholars,
        (SELECT COUNT(*) FROM public_atlas.publications) AS publications,
        (SELECT COUNT(*) FROM public_atlas.grants) AS grants,
        (SELECT COALESCE(SUM(funding_total_usd), 0) FROM public_atlas.grants) AS grants_usd,
        (SELECT COUNT(*) FROM public_atlas.technologies) AS technologies,
        (SELECT COUNT(*) FROM public_atlas.person_honors_and_roles) AS honors,
        (SELECT COUNT(*) FROM ai_copilot.knowledge_chunks) AS vector_chunks
    `);
    const r = rows[0];
    return NextResponse.json({
      ok: true,
      env: env.NEXT_PUBLIC_APP_ENV,
      corpusVersion: env.CORPUS_VERSION_TAG,
      dataScope: "public_only",
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
      counts: {
        scholars: Number(r.scholars),
        publications: Number(r.publications),
        grants: Number(r.grants),
        grantsUsd: Number(r.grants_usd),
        technologies: Number(r.technologies),
        honors: Number(r.honors),
        vectorChunks: Number(r.vector_chunks),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Database unavailable" },
      { status: 500 }
    );
  }
}
