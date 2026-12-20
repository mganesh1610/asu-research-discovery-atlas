import { NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [sessionsRes, statsRes] = await Promise.all([
      query(`
        SELECT s.session_id, s.title, s.context_scope_json, s.created_at, s.last_active_at,
               (SELECT COUNT(*)::int FROM ai_copilot.chat_messages m WHERE m.session_id = s.session_id) AS message_count
        FROM ai_copilot.chat_sessions s
        ORDER BY s.last_active_at DESC
        LIMIT 25
      `),
      query(`
        SELECT
          (SELECT COUNT(*)::int FROM ai_copilot.knowledge_chunks) AS embedded_chunks,
          (SELECT COUNT(*)::int FROM ai_copilot.query_response_cache WHERE expires_at > now()) AS cached_answers,
          (SELECT COALESCE(SUM(hit_count), 0)::int FROM ai_copilot.query_response_cache) AS total_cache_hits,
          (SELECT COUNT(*)::int FROM ai_copilot.person_ai_summaries) AS precomputed_briefs
      `),
    ]);

    return NextResponse.json({
      sessions: sessionsRes.rows,
      aiStats: statsRes.rows[0],
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load AI sessions" },
      { status: 500 }
    );
  }
}
