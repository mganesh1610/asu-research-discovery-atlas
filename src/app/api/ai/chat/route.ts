import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query, runReadOnlyAnalyticsSql } from "@/lib/db";
import { getServerEnv } from "@/lib/env";
import {
  embedQueryText,
  generateGeminiContent,
  toPgVectorLiteral,
  type GeminiContent,
  type GeminiToolDeclaration,
} from "@/lib/gemini-proxy";

export const dynamic = "force-dynamic";

const chatSchema = z.object({
  message: z.string().min(2).max(2000),
  sessionId: z.string().uuid().optional(),
  scope: z
    .object({
      personId: z.string().uuid().optional(),
      personSlug: z.string().optional(),
      orgId: z.string().uuid().optional(),
      biodesignOnly: z.boolean().optional(),
      asOfDate: z.string().optional(),
    })
    .optional(),
});

interface CitationItem {
  ref: number;
  chunkId?: number;
  entityType: string;
  label: string;
  sourceSystem: string;
  capturedAt: string;
  url: string | null;
}

interface ToolTraceItem {
  tool: string;
  summary: string;
  sql?: string;
  elapsedMs: number;
  rowCount: number;
  privateRows: 0;
}

interface StructuredWidget {
  type: "table" | "kpi_strip";
  title: string;
  columns?: string[];
  rows?: Record<string, unknown>[];
}

const ATLAS_TOOLS: GeminiToolDeclaration[] = [
  {
    name: "search_research_corpus",
    description:
      "Hybrid pgvector HNSW + PostgreSQL lexical search across ASU Pure profiles (2,433), publication abstracts (122,915), grants (16,259 / $8.38B), Skysong IP technologies (1,405), and ASU Faculty Excellence awards (2,053).",
    parameters: {
      type: "object",
      properties: {
        query_text: { type: "string", description: "Search query text" },
        limit: { type: "integer", description: "Max chunks to return (default 10, max 20)" },
        entity_types: {
          type: "array",
          items: {
            type: "string",
            enum: [
              "person_profile",
              "publication_abstract",
              "grant_summary",
              "skysong_technology",
              "faculty_excellence_award",
            ],
          },
        },
        year_min: { type: "integer" },
      },
      required: ["query_text"],
    },
  },
  {
    name: "get_funding_runway",
    description:
      "Computes exact Ended vs. Active vs. Straight-Line Time-Prorated Remaining grant funding across all 16,259 ASU Pure grants as of any date (default today).",
    parameters: {
      type: "object",
      properties: {
        as_of_date: { type: "string", description: "ISO date YYYY-MM-DD (default today)" },
        person_id: { type: "string", description: "Optional scholar UUID" },
      },
    },
  },
  {
    name: "get_funding_leaderboard",
    description:
      "Returns the top ASU or Biodesign scholars ranked by active remaining grant funding under lead_pi, equal_split, sole_unshared, or full_credit attribution.",
    parameters: {
      type: "object",
      properties: {
        as_of_date: { type: "string", description: "ISO date YYYY-MM-DD" },
        allocation_mode: {
          type: "string",
          enum: ["lead_pi", "equal_split", "sole_unshared", "full_credit"],
        },
        biodesign_only: { type: "boolean" },
        limit: { type: "integer" },
      },
    },
  },
  {
    name: "run_readonly_analytics_sql",
    description:
      "Executes a read-only PostgreSQL SELECT/WITH query under role `ai_assistant_ro` (3s timeout, public_atlas schema ONLY). Useful for exact counts, aggregations, top-N leaderboards, and cross-unit joins. Key relations: public_atlas.mv_researcher_directory, public_atlas.mv_organization_metrics, public_atlas.mv_unit_collaboration_edges, public_atlas.grants, public_atlas.grant_investigators, public_atlas.publications, public_atlas.technologies, public_atlas.person_honors_and_roles.",
    parameters: {
      type: "object",
      properties: {
        sql: { type: "string", description: "Read-only SELECT or WITH PostgreSQL query (LIMIT <= 50)" },
      },
      required: ["sql"],
    },
  },
];

const SYSTEM_INSTRUCTION = `You are Atlas AI, the grounded public research discovery assistant for Arizona State University (ASU Research Discovery Atlas).

STRICT RULES:
1. PUBLIC DATA ONLY: You only access verified public records from ASU Pure (2026-10-08), Skysong Innovations public IP catalog (2026-12-02, inventor emails scrubbed), and ASU Faculty Excellence (2026-12-02). Never claim access to private Nexus Roster, internal Biodesign dev/prod users, or ERP expenditure ledgers.
2. ALWAYS GROUND NUMERIC ANSWERS: Use your tools (run_readonly_analytics_sql, get_funding_runway, get_funding_leaderboard, search_research_corpus) rather than guessing counts, grant totals, or scholar names.
3. FUNDING CAVEAT: When reporting remaining active grant funds, clearly note that ended totals are exact Pure award sums while active remaining balances are straight-line time-prorated estimates (not ERP expenditure).
4. CITATIONS: Cite sources inline as [1], [2], etc. matching the retrieved evidence. Keep responses concise, structured, and executive-ready.`;

async function fallbackLexicalChunks(q: string, personId?: string, limit = 10) {
  const { rows } = await query<{
    entity_type: string;
    entity_id: string;
    source_system: string;
    source_captured_at: string;
    source_url: string | null;
    title: string;
    chunk_text: string;
    citation_label: string;
    pub_or_award_year: number | null;
  }>(
    `
    WITH q AS (SELECT websearch_to_tsquery('english', public_atlas.immutable_unaccent($1)) AS tsq)
    (
      SELECT 'person_profile' AS entity_type, d.person_id::text AS entity_id, 'asu_pure' AS source_system,
             '2026-10-08T22:00:00Z' AS source_captured_at, p.pure_profile_url AS source_url,
             d.display_name || ' — ' || COALESCE(d.primary_org_name, 'ASU') AS title,
             LEFT(COALESCE(p.bio_personal_text, p.bio_overview_text, d.display_name) || ' | Citations: ' || d.display_citations || ' | Grants: $' || ROUND(d.total_grant_funding_usd) || ' | Techs: ' || d.technologies_count || ' | Honors: ' || d.fe_awards_count, 700) AS chunk_text,
             'ASU Pure Profile · ' || d.display_name AS citation_label,
             d.latest_pub_year::int AS pub_or_award_year
      FROM public_atlas.mv_researcher_directory d
      JOIN public_atlas.people p ON p.person_id = d.person_id, q
      WHERE ($2::uuid IS NULL OR d.person_id = $2::uuid)
        AND (d.search_tsv @@ q.tsq OR d.display_name ILIKE '%' || $1 || '%')
      ORDER BY d.total_grant_funding_usd DESC, d.display_citations DESC
      LIMIT 4
    )
    UNION ALL
    (
      SELECT 'grant_summary', g.grant_id::text, 'asu_pure', g.captured_at::text, g.grant_url,
             g.title,
             'Grant (' || g.status::text || ', ' || COALESCE(g.period_display, '') || ') $' || COALESCE(to_char(g.funding_total_usd, 'FM999,999,999'), '0') || ' — ' || g.title,
             'Pure Grant (' || COALESCE(g.period_display, '') || ') · $' || COALESCE(to_char(g.funding_total_usd, 'FM999,999,999'), '0'),
             g.start_year::int
      FROM public_atlas.grants g, q
      WHERE g.search_tsv @@ q.tsq
      ORDER BY g.funding_total_usd DESC NULLS LAST
      LIMIT 4
    )
    UNION ALL
    (
      SELECT 'skysong_technology', t.technology_id::text, 'skysong_innovations', t.captured_at::text, t.source_url,
             t.case_id || ' — ' || t.title,
             LEFT(COALESCE(t.summary_text, t.title), 600),
             'Skysong IP · ' || t.case_id,
             EXTRACT(YEAR FROM t.published_date)::int
      FROM public_atlas.technologies t, q
      WHERE t.search_tsv @@ q.tsq
      ORDER BY t.published_date DESC NULLS LAST
      LIMIT 4
    )
    LIMIT $3
    `,
    [q, personId || null, limit]
  );
  return rows;
}

export async function POST(req: NextRequest) {
  const tStart = performance.now();
  try {
    const body = await req.json();
    const parsed = chatSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid chat request", details: parsed.error.issues },
        { status: 400 }
      );
    }

    const { message, scope } = parsed.data;
    const env = getServerEnv();
    const asOfDate = scope?.asOfDate || new Date().toISOString().slice(0, 10);
    const scopeKey = scope?.personId
      ? `person:${scope.personId}`
      : scope?.biodesignOnly
        ? "biodesign"
        : "global";

    const normalizedMsg = message.trim().toLowerCase();

    // 1a. Ultra-fast exact normalized cache lookup (<5 ms end-to-end, zero upstream RTT)
    {
      const tExact = performance.now();
      const exactRes = await query<{
        cache_id: number;
        response_markdown: string;
        structured_widgets: StructuredWidget[];
        citations_json: CitationItem[];
      }>(
        `
        SELECT cache_id, response_markdown, structured_widgets, citations_json
        FROM ai_copilot.query_response_cache
        WHERE normalized_query = $1
          AND scope_key = $2
          AND corpus_version_tag = $3
          AND expires_at > now()
        ORDER BY created_at DESC
        LIMIT 1
        `,
        [normalizedMsg, scopeKey, env.CORPUS_VERSION_TAG]
      );
      const exactHit = exactRes.rows[0];
      if (exactHit) {
        const cacheMs = Math.round((performance.now() - tExact) * 100) / 100;
        await query(
          "UPDATE ai_copilot.query_response_cache SET hit_count = hit_count + 1 WHERE cache_id = $1",
          [exactHit.cache_id]
        );
        return NextResponse.json({
          cached: true,
          cacheLatencyMs: cacheMs,
          totalLatencyMs: Math.round((performance.now() - tStart) * 100) / 100,
          model: `${env.GEMINI_CHAT_MODEL} (exact-cache)`,
          markdown: exactHit.response_markdown,
          citations: exactHit.citations_json,
          widgets: exactHit.structured_widgets,
          toolTrace: [
            {
              tool: "semantic_query_cache",
              summary: `Exact query cache hit (0 upstream RTT, scope=${scopeKey})`,
              elapsedMs: cacheMs,
              rowCount: 1,
              privateRows: 0,
            },
          ],
        });
      }
    }

    // 1b. Embed query once through Cloudflare Worker proxy
    let queryVec: number[] | null = null;
    let queryVecLiteral: string | null = null;
    try {
      queryVec = await embedQueryText(message);
      queryVecLiteral = toPgVectorLiteral(queryVec);
    } catch {
      queryVec = null;
    }

    // 2. Sub-30 ms Semantic Query Cache Lookup (exact/near-duplicate repeat queries)
    if (queryVecLiteral) {
      const tCache = performance.now();
      const cacheRes = await query<{
        cache_id: number;
        response_markdown: string;
        structured_widgets: StructuredWidget[];
        citations_json: CitationItem[];
        sim: number;
      }>(
        `
        SELECT cache_id, response_markdown, structured_widgets, citations_json,
               (1.0 - (query_embedding <=> $1::halfvec(768)))::double precision AS sim
        FROM ai_copilot.query_response_cache
        WHERE scope_key = $2
          AND corpus_version_tag = $3
          AND expires_at > now()
        ORDER BY query_embedding <=> $1::halfvec(768)
        LIMIT 1
        `,
        [queryVecLiteral, scopeKey, env.CORPUS_VERSION_TAG]
      );
      const hit = cacheRes.rows[0];
      if (hit && hit.sim >= 0.965) {
        const cacheMs = Math.round((performance.now() - tCache) * 100) / 100;
        await query(
          "UPDATE ai_copilot.query_response_cache SET hit_count = hit_count + 1 WHERE cache_id = $1",
          [hit.cache_id]
        );
        return NextResponse.json({
          cached: true,
          cacheLatencyMs: cacheMs,
          totalLatencyMs: Math.round(performance.now() - tStart),
          model: `${env.GEMINI_CHAT_MODEL} (semantic-cache)`,
          markdown: hit.response_markdown,
          citations: hit.citations_json,
          widgets: hit.structured_widgets,
          toolTrace: [
            {
              tool: "semantic_query_cache",
              summary: `HNSW cache hit (cosine ${hit.sim.toFixed(3)}, scope=${scopeKey})`,
              elapsedMs: cacheMs,
              rowCount: 1,
              privateRows: 0,
            },
          ],
        });
      }
    }

    // 3. Initial Hybrid RAG Retrieval (pgvector HNSW + lexical RRF, or lexical fallback)
    const citations: CitationItem[] = [];
    const toolTrace: ToolTraceItem[] = [];
    const widgets: StructuredWidget[] = [];

    const runHybridRetrieval = async (
      qText: string,
      limit = 10,
      entityTypes?: string[],
      yearMin?: number
    ) => {
      const t0 = performance.now();
      const cntRes = await query<{ cnt: string }>("SELECT COUNT(*) AS cnt FROM ai_copilot.knowledge_chunks");
      const hasVectors = Number(cntRes.rows[0]?.cnt || 0) > 0;

      if (hasVectors) {
        const vecLit =
          qText === message && queryVecLiteral
            ? queryVecLiteral
            : toPgVectorLiteral(await embedQueryText(qText));
        const { rows } = await query<{
          chunk_id: number;
          entity_type: string;
          source_system: string;
          source_captured_at: string;
          source_url: string | null;
          title: string;
          chunk_text: string;
          citation_label: string;
          pub_or_award_year: number | null;
          vector_similarity: number;
          rrf_score: number;
        }>(
          `
          SELECT chunk_id, entity_type::text, source_system::text, source_captured_at::text,
                 source_url, title, chunk_text, citation_label, pub_or_award_year,
                 vector_similarity, rrf_score
          FROM ai_copilot.hybrid_search_chunks(
            p_query_text => $1,
            p_query_embedding => $2::halfvec(768),
            p_limit => $3,
            p_entity_types => $4::ai_copilot.chunk_entity_type_enum[],
            p_person_id => $5::uuid,
            p_org_id => $6::uuid,
            p_year_min => $7::smallint
          )
          `,
          [
            qText,
            vecLit,
            Math.min(limit, 20),
            entityTypes && entityTypes.length > 0 ? entityTypes : null,
            scope?.personId || null,
            scope?.orgId || null,
            yearMin || null,
          ]
        );
        const ms = Math.round((performance.now() - t0) * 100) / 100;
        toolTrace.push({
          tool: "hybrid_search_chunks",
          summary: `RRF pgvector(halfvec 768) + FTS · top_k=${rows.length} · role=ai_assistant_ro`,
          sql: `SELECT chunk_id, source_system, rrf_score FROM ai_copilot.hybrid_search_chunks(p_query_text => '${qText.slice(0, 60).replace(/'/g, "''")}', p_limit => ${limit});`,
          elapsedMs: ms,
          rowCount: rows.length,
          privateRows: 0,
        });
        return rows.map((r) => {
          const ref = citations.length + 1;
          citations.push({
            ref,
            chunkId: r.chunk_id,
            entityType: r.entity_type,
            label: r.citation_label,
            sourceSystem: r.source_system,
            capturedAt: r.source_captured_at.slice(0, 10),
            url: r.source_url,
          });
          return { ref, ...r, chunk_text: r.chunk_text.slice(0, 520) };
        });
      }

      // Lexical fallback while full batch vectors are loading
      const rows = await fallbackLexicalChunks(qText, scope?.personId, limit);
      const ms = Math.round((performance.now() - t0) * 100) / 100;
      toolTrace.push({
        tool: "lexical_fts_search",
        summary: `PostgreSQL GIN FTS across public_atlas · top_k=${rows.length}`,
        elapsedMs: ms,
        rowCount: rows.length,
        privateRows: 0,
      });
      return rows.map((r) => {
        const ref = citations.length + 1;
        citations.push({
          ref,
          entityType: r.entity_type,
          label: r.citation_label,
          sourceSystem: r.source_system,
          capturedAt: r.source_captured_at.slice(0, 10),
          url: r.source_url,
        });
        return { ref, ...r };
      });
    };

    const initialHits = await runHybridRetrieval(message, 8);

    const contextHeader = [
      `Active Scope: ${scopeKey} | As-of Date: ${asOfDate}`,
      scope?.personSlug ? `Focused Scholar Slug: ${scope.personSlug}` : "",
      `Initial Retrieved Public Chunks (${initialHits.length}):`,
      ...initialHits.map((h) => `[${h.ref}] (${h.citation_label}) ${h.chunk_text}`),
    ]
      .filter(Boolean)
      .join("\n");

    const contents: GeminiContent[] = [
      {
        role: "user",
        parts: [{ text: `${contextHeader}\n\nUSER QUESTION:\n${message}` }],
      },
    ];

    // 4. Multi-turn Tool Calling Loop (up to 4 rounds + guaranteed final synthesis)
    let finalMarkdown = "";
    let totalInTok = 0;
    let totalOutTok = 0;

    for (let round = 0; round < 4; round++) {
      const resp = await generateGeminiContent({
        systemInstruction: SYSTEM_INSTRUCTION,
        contents,
        tools: ATLAS_TOOLS,
        temperature: 0.15,
      });
      totalInTok += resp.usageMetadata?.promptTokenCount || 0;
      totalOutTok += resp.usageMetadata?.candidatesTokenCount || 0;

      const modelContent = resp.candidates?.[0]?.content;
      if (!modelContent || !modelContent.parts) break;
      contents.push(modelContent);

      const fnCalls = modelContent.parts.filter((p) => p.functionCall);
      if (fnCalls.length === 0) {
        finalMarkdown = modelContent.parts
          .map((p) => p.text || "")
          .join("")
          .trim();
        break;
      }

      const fnResponseParts = [];
      for (const part of fnCalls) {
        const fc = part.functionCall!;
        const args = (fc.args || {}) as Record<string, unknown>;
        try {
          if (fc.name === "search_research_corpus") {
            const hits = await runHybridRetrieval(
              String(args.query_text || message),
              Number(args.limit || 10),
              Array.isArray(args.entity_types) ? (args.entity_types as string[]) : undefined,
              args.year_min ? Number(args.year_min) : undefined
            );
            fnResponseParts.push({
              functionResponse: { name: fc.name, response: { hits } },
            });
          } else if (fc.name === "get_funding_runway") {
            const t0 = performance.now();
            const dt = String(args.as_of_date || asOfDate);
            const pid = args.person_id ? String(args.person_id) : scope?.personId || null;
            const res = await query(
              `SELECT * FROM public_atlas.get_funding_runway_as_of($1::date, $2::uuid, NULL)`,
              [dt, pid]
            );
            const ms = Math.round((performance.now() - t0) * 100) / 100;
            toolTrace.push({
              tool: "get_funding_runway_as_of",
              summary: `Dynamic funding runway as of ${dt}`,
              sql: `SELECT * FROM public_atlas.get_funding_runway_as_of('${dt}', ${pid ? `'${pid}'` : "NULL"}, NULL);`,
              elapsedMs: ms,
              rowCount: res.rows.length,
              privateRows: 0,
            });
            fnResponseParts.push({
              functionResponse: { name: fc.name, response: { runway: res.rows[0] || null } },
            });
          } else if (fc.name === "get_funding_leaderboard") {
            const t0 = performance.now();
            const dt = String(args.as_of_date || asOfDate);
            const mode = String(args.allocation_mode || "lead_pi");
            const bio = Boolean(args.biodesign_only ?? scope?.biodesignOnly ?? false);
            const lim = Math.min(Number(args.limit || 10), 25);
            const res = await query(
              `SELECT rank_pos, full_name, primary_unit, active_grants_count, lead_pi_remaining_usd::float8, equal_split_remaining_usd::float8, sole_unshared_rem_usd::float8, ended_awarded_usd::float8
               FROM public_atlas.get_scholar_funding_leaderboard_as_of($1::date, $2::text, $3::boolean, $4::int)`,
              [dt, mode, bio, lim]
            );
            const ms = Math.round((performance.now() - t0) * 100) / 100;
            toolTrace.push({
              tool: "get_scholar_funding_leaderboard_as_of",
              summary: `Top ${res.rows.length} scholars (${mode}, biodesign=${bio})`,
              sql: `SELECT * FROM public_atlas.get_scholar_funding_leaderboard_as_of('${dt}', '${mode}', ${bio}, ${lim});`,
              elapsedMs: ms,
              rowCount: res.rows.length,
              privateRows: 0,
            });
            if (res.rows.length > 0) {
              widgets.push({
                type: "table",
                title: `Remaining Active Funding Leaderboard (${mode}, as of ${dt})`,
                columns: ["rank_pos", "full_name", "primary_unit", "active_grants_count", "lead_pi_remaining_usd"],
                rows: res.rows.slice(0, 10),
              });
            }
            fnResponseParts.push({
              functionResponse: { name: fc.name, response: { rows: res.rows } },
            });
          } else if (fc.name === "run_readonly_analytics_sql") {
            const sqlText = String(args.sql || "");
            const res = await runReadOnlyAnalyticsSql(sqlText);
            toolTrace.push({
              tool: "sql_readonly",
              summary: `role=ai_assistant_ro · ${res.rowCount} rows`,
              sql: sqlText,
              elapsedMs: res.elapsedMs,
              rowCount: res.rowCount,
              privateRows: 0,
            });
            if (res.rows.length > 0 && res.columns.length <= 8) {
              widgets.push({
                type: "table",
                title: "Verified SQL Analytics Output (ai_assistant_ro)",
                columns: res.columns,
                rows: res.rows.slice(0, 12),
              });
            }
            fnResponseParts.push({
              functionResponse: { name: fc.name, response: res },
            });
          }
        } catch (toolErr) {
          fnResponseParts.push({
            functionResponse: {
              name: fc.name,
              response: { error: toolErr instanceof Error ? toolErr.message : String(toolErr) },
            },
          });
        }
      }
      contents.push({ role: "user", parts: fnResponseParts });
    }

    // Final tool-free synthesis turn if the model spent all rounds gathering tool results
    if (!finalMarkdown) {
      const synthResp = await generateGeminiContent({
        systemInstruction:
          SYSTEM_INSTRUCTION +
          "\nYou now have all tool outputs needed. Synthesize a concise, executive-ready cited answer now without requesting additional tools.",
        contents,
        temperature: 0.15,
      });
      totalInTok += synthResp.usageMetadata?.promptTokenCount || 0;
      totalOutTok += synthResp.usageMetadata?.candidatesTokenCount || 0;
      const synthContent = synthResp.candidates?.[0]?.content;
      if (synthContent?.parts) {
        finalMarkdown = synthContent.parts
          .map((p) => p.text || "")
          .join("")
          .trim();
      }
    }

    const synthesisSucceeded = Boolean(finalMarkdown);
    if (!finalMarkdown) {
      finalMarkdown =
        "I retrieved the matching public records above, but could not complete synthesis in this turn. Please refine your query or inspect the SQL trace.";
    }

    const totalLatencyMs = Math.round(performance.now() - tStart);

    // 5. Persist chat turn & warm semantic query cache
    let sessionId = parsed.data.sessionId;
    try {
      if (!sessionId) {
        const sRes = await query<{ session_id: string }>(
          `INSERT INTO ai_copilot.chat_sessions (title, context_scope_json)
           VALUES ($1, $2::jsonb) RETURNING session_id::text`,
          [message.slice(0, 80), JSON.stringify(scope || {})]
        );
        sessionId = sRes.rows[0].session_id;
      } else {
        await query(
          `UPDATE ai_copilot.chat_sessions SET last_active_at = now() WHERE session_id = $1::uuid`,
          [sessionId]
        );
      }

      const idxRes = await query<{ next_idx: number }>(
        `SELECT COALESCE(MAX(turn_index), 0) + 1 AS next_idx FROM ai_copilot.chat_messages WHERE session_id = $1::uuid`,
        [sessionId]
      );
      const turnIdx = idxRes.rows[0]?.next_idx || 1;

      await query(
        `INSERT INTO ai_copilot.chat_messages (session_id, turn_index, role, content_markdown)
         VALUES ($1::uuid, $2, 'user', $3)`,
        [sessionId, turnIdx, message]
      );
      await query(
        `INSERT INTO ai_copilot.chat_messages
           (session_id, turn_index, role, content_markdown, structured_widgets, citations_json, tool_trace_json, model_name, input_tokens, output_tokens, latency_ms)
         VALUES ($1::uuid, $2, 'assistant', $3, $4::jsonb, $5::jsonb, $6::jsonb, $7, $8, $9, $10)`,
        [
          sessionId,
          turnIdx + 1,
          finalMarkdown,
          JSON.stringify(widgets),
          JSON.stringify(citations),
          JSON.stringify(toolTrace),
          env.GEMINI_CHAT_MODEL,
          totalInTok,
          totalOutTok,
          totalLatencyMs,
        ]
      );

      if (synthesisSucceeded && queryVecLiteral && finalMarkdown.length > 40) {
        await query(
          `INSERT INTO ai_copilot.query_response_cache
             (normalized_query, scope_key, query_embedding, response_markdown, structured_widgets, citations_json, corpus_version_tag, expires_at)
           VALUES ($1, $2, $3::halfvec(768), $4, $5::jsonb, $6::jsonb, $7, now() + interval '7 days')`,
          [
            message.trim().toLowerCase(),
            scopeKey,
            queryVecLiteral,
            finalMarkdown,
            JSON.stringify(widgets),
            JSON.stringify(citations),
            env.CORPUS_VERSION_TAG,
          ]
        );
      }
    } catch {
      // Non-fatal persistence error; still return live answer
    }

    return NextResponse.json({
      sessionId,
      cached: false,
      totalLatencyMs,
      model: env.GEMINI_CHAT_MODEL,
      tokens: { input: totalInTok, output: totalOutTok },
      markdown: finalMarkdown,
      citations,
      widgets,
      toolTrace,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Atlas AI chat failed" },
      { status: 500 }
    );
  }
}
