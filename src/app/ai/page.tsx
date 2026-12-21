"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowUp,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  Loader2,
  Plus,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { GeistGauge, SimpleMarkdown } from "@/components/blueprint-primitives";
import type { AiTurn } from "@/components/smoked-glass-ai-drawer";
import { exportRowsToCsv, formatNumber } from "@/lib/format";

interface SessionSummary {
  session_id: string;
  title: string;
  message_count: number;
  last_active_at: string;
}

interface AiStats {
  embedded_chunks: number;
  cached_answers: number;
  total_cache_hits: number;
  precomputed_briefs: number;
}

const STUDIO_PROMPTS = [
  "Recommend the strongest 3-PI Biodesign Institute consortium for diagnostics & environmental biotech with licensable Skysong IP.",
  "Who are the top 10 ASU scholars by active remaining Lead-PI grant funding as of 2026-12-20?",
  "Compare Paul Westerhoff and Bruce Rittmann across public grants, Skysong IP, and citations.",
  "Which ASU units have the highest cross-unit publication collaboration corridors?",
];

export default function AtlasAiStudioPage() {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [aiStats, setAiStats] = useState<AiStats | null>(null);
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [turns, setTurns] = useState<AiTurn[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [biodesignOnly, setBiodesignOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function loadMeta() {
    fetch("/api/ai/sessions")
      .then((r) => r.json())
      .then((d) => {
        setSessions(d.sessions || []);
        setAiStats(d.aiStats || null);
      })
      .catch(() => {});
  }

  useEffect(() => {
    loadMeta();
  }, []);

  async function submitPrompt(promptOverride?: string) {
    const q = (promptOverride ?? input).trim();
    if (!q || loading) return;
    setLoading(true);
    setError(null);
    setInput("");
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: q,
          sessionId,
          scope: { biodesignOnly },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Atlas AI failed");
      if (data.sessionId) setSessionId(data.sessionId);
      setTurns((prev) => [
        ...prev,
        {
          id: `${Date.now()}`,
          question: q,
          markdown: data.markdown,
          cached: data.cached,
          totalLatencyMs: data.totalLatencyMs,
          model: data.model,
          citations: data.citations || [],
          toolTrace: data.toolTrace || [],
          widgets: data.widgets || [],
        },
      ]);
      loadMeta();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setLoading(false);
    }
  }

  const totalTokensUsed = turns.reduce((acc, t) => acc + (t.question.length + t.markdown.length) / 3.5, 0);

  return (
    <div className="mx-auto grid max-w-[1380px] gap-4 lg:grid-cols-[240px_1fr_300px]">
      {/* Left Rail: Sessions & Prompt Library (Codex Layout — Figma 83:4) */}
      <aside className="flex flex-col justify-between rounded-2xl border border-black/10 bg-white p-3.5">
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <Sparkles className="h-4 w-4 text-[#8c1d40]" />
              Atlas AI Studio
            </div>
            <span className="font-mono text-[9px] text-neutral-400">CODEX</span>
          </div>

          <button
            onClick={() => {
              setSessionId(undefined);
              setTurns([]);
              setError(null);
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#171717] px-3 py-2 text-xs font-medium text-white transition hover:bg-[#8c1d40]"
          >
            <Plus className="h-3.5 w-3.5" />
            New Thread
          </button>

          <div className="space-y-1.5">
            <div className="font-mono text-[9px] uppercase tracking-widest text-neutral-400">
              Verified Templates
            </div>
            {STUDIO_PROMPTS.map((p) => (
              <button
                key={p}
                onClick={() => submitPrompt(p)}
                className="w-full rounded-xl border border-black/[0.08] bg-[#faf9f6] p-2.5 text-left text-[11px] leading-snug text-neutral-700 transition hover:border-[#8c1d40]/35 hover:bg-white"
              >
                {p}
              </button>
            ))}
          </div>

          {sessions.length > 0 ? (
            <div className="space-y-1">
              <div className="font-mono text-[9px] uppercase tracking-widest text-neutral-400">
                Recent Saved Threads
              </div>
              {sessions.slice(0, 8).map((s) => (
                <div
                  key={s.session_id}
                  className="truncate rounded-lg px-2 py-1.5 text-[11px] text-neutral-600 hover:bg-neutral-100"
                  title={s.title}
                >
                  {s.title}
                </div>
              ))}
            </div>
          ) : null}
        </div>

        <div className="mt-4 rounded-xl border border-[#1f6b36]/20 bg-[#1f6b36]/[0.06] p-2.5 font-mono text-[10px] text-[#1f6b36]">
          <div className="font-semibold">Cloudflare Proxy Protected</div>
          <div className="mt-0.5 text-[9px] text-neutral-600">
            GEMINI_API_KEY lives write-only in Cloudflare Secrets Store.
          </div>
        </div>
      </aside>

      {/* Center Conversational Workspace */}
      <section className="flex min-h-[76vh] flex-col justify-between rounded-2xl border border-black/10 bg-white">
        <div className="flex items-center justify-between border-b border-black/10 px-5 py-3">
          <div className="text-xs font-semibold text-neutral-900">
            Grounded Research Synthesis · Public ASU Corpus
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              onClick={() => setBiodesignOnly((v) => !v)}
              className={`whitespace-nowrap rounded-full border px-3 py-1 font-mono text-[10px] font-medium transition ${
                biodesignOnly
                  ? "border-[#1f6b36] bg-[#1f6b36] text-white"
                  : "border-black/10 bg-[#faf9f6] text-neutral-600"
              }`}
            >
              {biodesignOnly ? "Scope: Biodesign (16)" : "Scope: All ASU Public"}
            </button>
            <span className="whitespace-nowrap rounded-full bg-[#1f6b36]/10 px-2.5 py-1 font-mono text-[10px] font-semibold text-[#1f6b36]">
              PUBLIC ONLY · RO
            </span>
          </div>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {turns.length === 0 && !loading ? (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#8c1d40]/10 text-[#8c1d40]">
                <Sparkles className="h-6 w-6" />
              </div>
              <h2 className="mt-3 font-serif text-2xl font-medium text-neutral-900">
                Ask Anything Across 139K+ Papers &amp; $8.38B in Grants
              </h2>
              <p className="mt-1.5 max-w-md text-xs text-neutral-500">
                Every response executes hybrid <code className="font-mono">pgvector</code> HNSW +
                lexical search and read-only SQL analytics under{" "}
                <code className="font-mono text-[#1f6b36]">ai_assistant_ro</code>, returning
                verifiable public citations.
              </p>
            </div>
          ) : null}

          {turns.map((t) => (
            <div key={t.id} className="space-y-4">
              <div className="ml-auto max-w-2xl rounded-2xl bg-[#171717] px-4 py-3 text-xs font-medium text-white">
                {t.question}
              </div>

              {/* Verified Tool Trace Strip (matching Figma 83:4) */}
              {t.toolTrace.length > 0 ? (
                <div className="rounded-xl border border-black/10 bg-[#faf9f6] p-3 font-mono text-[11px]">
                  <div className="mb-2 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-neutral-600">
                    <span className="flex items-center gap-1.5 text-[#1f6b36]">
                      {t.cached ? <Zap className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                      ATLAS AI · {t.toolTrace.length} VERIFIED TOOL CALLS (0 PRIVATE COLUMNS)
                    </span>
                    <span>{t.totalLatencyMs} ms</span>
                  </div>
                  <div className="space-y-1.5">
                    {t.toolTrace.map((tr, i) => (
                      <div key={i} className="rounded-lg border border-black/[0.06] bg-white px-3 py-2">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#0f52ba]">✓ {tr.tool}</span>
                          <span className="text-[10px] text-[#1f6b36]">
                            {tr.elapsedMs} ms · {tr.rowCount} rows
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-[10px] text-neutral-500">
                          {tr.sql || tr.summary}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              <SimpleMarkdown text={t.markdown} />

              {t.widgets.map((w, wi) =>
                w.type === "table" && w.rows && w.rows.length > 0 && w.columns ? (
                  <div key={wi} className="overflow-x-auto rounded-xl border border-black/10">
                    <div className="border-b border-black/10 bg-[#faf9f6] px-3.5 py-2 font-mono text-[10px] font-semibold uppercase text-neutral-600">
                      {w.title}
                    </div>
                    <table className="w-full text-left font-mono text-xs">
                      <thead>
                        <tr className="border-b border-black/10 bg-white text-[10px] uppercase text-neutral-500">
                          {w.columns.map((c) => (
                            <th key={c} className="px-3 py-2">
                              {c}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/[0.06]">
                        {w.rows.map((row, ri) => (
                          <tr key={ri} className="hover:bg-[#faf9f6]">
                            {w.columns!.map((c) => (
                              <td key={c} className="px-3 py-2 tabular-nums text-neutral-800">
                                {String(row[c] ?? "—")}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null
              )}

              {t.citations.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 border-t border-black/[0.06] pt-3">
                  <span className="font-mono text-[10px] uppercase text-neutral-400">CITATIONS:</span>
                  {t.citations.slice(0, 8).map((c) => (
                    <a
                      key={c.ref}
                      href={c.url || "#"}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full border border-black/10 bg-[#faf9f6] px-2.5 py-0.5 font-mono text-[10px] text-neutral-700 hover:border-[#8c1d40]/40 hover:text-[#8c1d40]"
                    >
                      <span className="font-semibold text-[#8c1d40]">[{c.ref}]</span>
                      <span className="max-w-[200px] truncate">{c.label}</span>
                      {c.url ? <ExternalLink className="h-2.5 w-2.5" /> : null}
                    </a>
                  ))}
                </div>
              ) : null}

              {/* Response Actions Toolbar (Copy Markdown + Export CSV — Figma 83:4) */}
              <div className="flex flex-wrap items-center gap-3 font-mono text-[10.5px] text-neutral-500">
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(t.markdown)}
                  className="inline-flex items-center gap-1 hover:text-[#8c1d40]"
                >
                  <Copy className="h-3 w-3" />
                  Copy Markdown
                </button>
                {t.widgets.some((w) => w.rows && w.rows.length > 0) ? (
                  <button
                    type="button"
                    onClick={() => {
                      const tbl = t.widgets.find((w) => w.rows && w.rows.length > 0);
                      if (tbl?.rows) exportRowsToCsv("atlas-ai-sql-output.csv", tbl.rows);
                    }}
                    className="inline-flex items-center gap-1 hover:text-[#0f52ba]"
                  >
                    <Download className="h-3 w-3" />
                    Export Table CSV
                  </button>
                ) : null}
                <span>
                  · {t.cached ? "Served from semantic cache ($0 LLM)" : `${t.totalLatencyMs} ms`}
                </span>
              </div>
            </div>
          ))}

          {loading ? (
            <div className="flex items-center gap-2 rounded-xl border border-black/10 bg-[#faf9f6] px-4 py-3 font-mono text-xs text-neutral-700">
              <Loader2 className="h-4 w-4 animate-spin text-[#8c1d40]" />
              Executing pgvector hybrid search + ai_assistant_ro SQL tools via Cloudflare Worker...
            </div>
          ) : null}

          {error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
              {error}
            </div>
          ) : null}
        </div>

        {/* Studio Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitPrompt();
          }}
          className="border-t border-black/10 p-4"
        >
          <div className="rounded-2xl border border-black/15 bg-[#faf9f6] p-3">
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submitPrompt();
                }
              }}
              placeholder="Ask a quantitative funding question, compare scholars, or search across 139,149 papers & 1,405 Skysong IP disclosures..."
              className="w-full resize-none bg-transparent text-xs text-neutral-900 placeholder-neutral-500 outline-none"
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-neutral-500">
                {["@Joshua LaBaer", "@Vel Murugan", "@Petra Fromme", "@Paul Westerhoff"].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setInput((prev) => `${prev ? prev + " " : ""}${m.slice(1)} `)}
                    className="rounded-full border border-black/10 bg-white px-2 py-0.5 text-[10px] text-neutral-600 hover:border-[#8c1d40]/40 hover:text-[#8c1d40]"
                  >
                    {m}
                  </button>
                ))}
                <span className="ml-1">· Mode: SQL + Hybrid pgvector RAG</span>
              </div>
              <button
                type="submit"
                disabled={loading || input.trim().length < 2}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#8c1d40] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#a6234d] disabled:opacity-40"
              >
                Run
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Right Obsidian Telemetry & Guardrails Panel (matching Figma 83:4) */}
      <aside className="smoked-glass flex flex-col justify-between rounded-2xl p-4 text-[#f3f1ec]">
        <div className="space-y-5">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-widest text-[#f06a93]">
              Context Window &amp; Corpus Telemetry
            </div>
            <div className="mt-3 flex items-center gap-3.5">
              <GeistGauge
                value={Math.max(4200, Math.round(totalTokensUsed + 4200))}
                max={200000}
                label={`${Math.min(99, Math.round(((totalTokensUsed + 4200) / 200000) * 100))}%`}
                sublabel="USED"
                size={76}
                accent="#52c478"
              />
              <div>
                <div className="font-mono text-lg font-semibold tabular-nums">
                  {formatNumber(Math.round(totalTokensUsed + 4200))} tok
                </div>
                <div className="text-[11px] text-emerald-400">Optimal range (&lt; 60%)</div>
              </div>
            </div>
          </div>

          <div className="space-y-2 border-t border-white/10 pt-4 font-mono text-[11px]">
            <div className="text-[10px] uppercase tracking-widest text-neutral-400">
              Live PostgreSQL 18 + pgvector Index
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-400">Embedded Chunks</span>
              <span className="font-semibold text-[#52c478]">
                {formatNumber(aiStats?.embedded_chunks ?? 0)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-400">Semantic Cache Rows</span>
              <span className="text-[#64a6ff]">{formatNumber(aiStats?.cached_answers ?? 0)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-400">Cache Hits ($0 LLM)</span>
              <span>{formatNumber(aiStats?.total_cache_hits ?? 0)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-neutral-400">Precomputed Briefs</span>
              <span>{formatNumber(aiStats?.precomputed_briefs ?? 0)}</span>
            </div>
          </div>

          <div className="space-y-2 border-t border-white/10 pt-4 text-[11px]">
            <div className="font-mono text-[10px] uppercase tracking-widest text-neutral-400">
              Pinned Public Sources
            </div>
            <div className="rounded-lg border border-white/10 bg-white/[0.03] p-2.5">
              <div className="flex items-center gap-2 font-mono text-[10px] text-[#64a6ff]">
                <Database className="h-3.5 w-3.5" />
                public_atlas PG18
              </div>
              <div className="mt-0.5 text-[10px] text-neutral-400">
                2,433 scholars · 139,149 pubs · 16,259 grants ($8.38B)
              </div>
            </div>
            <div className="rounded-lg border border-white/10 bg-white/[0.03] p-2.5">
              <div className="flex items-center gap-2 font-mono text-[10px] text-[#f06a93]">
                <Sparkles className="h-3.5 w-3.5" />
                ai_copilot.knowledge_chunks
              </div>
              <div className="mt-0.5 text-[10px] text-neutral-400">
                gemini-embedding-001 · halfvec(768) HNSW + FTS RRF
              </div>
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-emerald-400/25 bg-emerald-500/10 p-3 font-mono text-[10px] text-emerald-300">
          <div className="flex items-center gap-1.5 font-semibold">
            <ShieldCheck className="h-3.5 w-3.5" />
            READ-ONLY PUBLIC GUARDRAILS
          </div>
          <p className="mt-1 font-sans text-[11px] leading-snug text-neutral-300">
            Role <code>ai_assistant_ro</code> · 3s timeout · Nexus Roster, Biodesign dev users &amp;
            hidden ACF inventor emails strictly excluded.
          </p>
        </div>
      </aside>
    </div>
  );
}
