"use client";

import React, { useState } from "react";
import { Sparkles, X, ArrowUp, Database, ShieldCheck, ExternalLink, Loader2, Zap } from "lucide-react";
import { SimpleMarkdown } from "./blueprint-primitives";

export interface AiChatScope {
  personId?: string;
  personSlug?: string;
  personName?: string;
  biodesignOnly?: boolean;
  asOfDate?: string;
}

interface AiCitation {
  ref: number;
  entityType: string;
  label: string;
  sourceSystem: string;
  capturedAt: string;
  url: string | null;
}

interface AiTrace {
  tool: string;
  summary: string;
  sql?: string;
  elapsedMs: number;
  rowCount: number;
  privateRows: 0;
}

interface AiWidget {
  type: "table" | "kpi_strip";
  title: string;
  columns?: string[];
  rows?: Record<string, unknown>[];
}

export interface AiTurn {
  id: string;
  question: string;
  markdown: string;
  cached?: boolean;
  totalLatencyMs?: number;
  model?: string;
  citations: AiCitation[];
  toolTrace: AiTrace[];
  widgets: AiWidget[];
}

const DEFAULT_PROMPTS = [
  "Who are the top 5 ASU scholars combining >$1M grants, Skysong IP, and Faculty Excellence honors?",
  "Summarize Biodesign Institute's active remaining grant runway as of today.",
  "Which ASU researchers work on DNA nanotechnology or mRNA diagnostics with licensable Skysong technologies?",
];

export function SmokedGlassAiDrawer({
  open,
  onClose,
  scope,
  initialPrompt,
}: {
  open: boolean;
  onClose: () => void;
  scope?: AiChatScope;
  initialPrompt?: string;
}) {
  const [input, setInput] = useState(initialPrompt || "");
  const [loading, setLoading] = useState(false);
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [turns, setTurns] = useState<AiTurn[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function handleAsk(promptText?: string) {
    const q = (promptText ?? input).trim();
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
          scope: scope
            ? {
                personId: scope.personId,
                personSlug: scope.personSlug,
                biodesignOnly: scope.biodesignOnly,
                asOfDate: scope.asOfDate,
              }
            : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Atlas AI error");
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
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to reach Atlas AI");
    } finally {
      setLoading(false);
    }
  }

  if (!open) return null;

  return (
    <aside
      data-slot="atlas-ai-command"
      className="smoked-glass fixed right-3 top-3 bottom-3 z-50 flex w-[min(440px,calc(100vw-24px))] flex-col rounded-2xl text-[#f3f1ec]"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#f06a93]" />
          <span className="text-sm font-semibold tracking-tight">Atlas AI</span>
          <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
            ai_assistant_ro
          </span>
        </div>
        <button
          onClick={onClose}
          className="rounded-lg p-1 text-neutral-400 hover:bg-white/10 hover:text-white"
          aria-label="Close Atlas AI Drawer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scope indicator */}
      <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.02] px-4 py-2 font-mono text-[10px] text-neutral-400">
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
          PUBLIC ONLY · 0 PRIVATE ROWS
        </span>
        <span>
          {scope?.personName
            ? `Scope: ${scope.personName}`
            : scope?.biodesignOnly
              ? "Scope: Biodesign (16)"
              : "Scope: All ASU Pure + IP"}
        </span>
      </div>

      {/* Conversation feed */}
      <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {turns.length === 0 && !loading ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5 text-xs text-neutral-300 leading-relaxed">
              Ask any question across <strong className="text-white">2,433 scholars</strong>,{" "}
              <strong className="text-white">139,149 papers</strong>,{" "}
              <strong className="text-white">$8.38B in grants</strong>,{" "}
              <strong className="text-white">1,405 Skysong IP cases</strong>, and{" "}
              <strong className="text-white">2,053 honors</strong>. Routed via Cloudflare Worker
              proxy + PostgreSQL <code className="text-[#f06a93]">pgvector</code> &amp; read-only SQL.
            </div>
            <div className="space-y-2">
              <div className="font-mono text-[10px] uppercase tracking-wider text-neutral-500">
                Verified Grounded Prompts
              </div>
              {DEFAULT_PROMPTS.map((p) => (
                <button
                  key={p}
                  onClick={() => handleAsk(p)}
                  className="w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-left text-xs text-neutral-200 transition hover:border-[#f06a93]/40 hover:bg-white/[0.06]"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {turns.map((t) => (
          <div key={t.id} className="space-y-3">
            {/* User prompt bubble (ASU Maroon matching Figma 76:4) */}
            <div className="ml-6 rounded-2xl bg-[#8c1d40] px-3.5 py-2.5 text-xs font-medium text-white shadow-sm">
              {t.question}
            </div>

            {/* Hybrid RRF / SQL Tool Trace */}
            {t.toolTrace.length > 0 ? (
              <div className="rounded-xl border border-white/10 bg-black/50 p-3 font-mono text-[10px]">
                <div className="mb-1.5 flex items-center justify-between text-emerald-400">
                  <span className="flex items-center gap-1.5">
                    {t.cached ? <Zap className="h-3 w-3" /> : <Database className="h-3 w-3" />}
                    {t.cached ? "SEMANTIC CACHE HIT" : "HYBRID RRF + SQL TRACE"} · {t.totalLatencyMs}ms · 0 PRIVATE ROWS
                  </span>
                </div>
                {t.toolTrace.map((tr, i) => (
                  <div key={i} className="mt-1 border-t border-white/5 pt-1 text-neutral-300">
                    <div className="flex items-center justify-between">
                      <span className="text-[#64a6ff]">{tr.tool}</span>
                      <span className="text-neutral-500">
                        {tr.elapsedMs}ms · {tr.rowCount} rows
                      </span>
                    </div>
                    {tr.sql ? (
                      <pre className="mt-1 overflow-x-auto whitespace-pre-wrap text-[10px] text-neutral-400">
                        {tr.sql}
                      </pre>
                    ) : (
                      <div className="text-neutral-400">{tr.summary}</div>
                    )}
                  </div>
                ))}
              </div>
            ) : null}

            {/* Grounded synthesis */}
            <div className="space-y-2">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#f06a93]">
                Grounded Public Synthesis
              </div>
              <SimpleMarkdown text={t.markdown} dark />
            </div>

            {/* Inline structured widget tables */}
            {t.widgets.map((w, wi) =>
              w.type === "table" && w.rows && w.rows.length > 0 && w.columns ? (
                <div key={wi} className="overflow-x-auto rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                  <div className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-neutral-400">
                    {w.title}
                  </div>
                  <table className="w-full text-left font-mono text-[10px]">
                    <thead>
                      <tr className="border-b border-white/10 text-neutral-400">
                        {w.columns.slice(0, 4).map((c) => (
                          <th key={c} className="py-1 pr-2 font-medium">
                            {c}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {w.rows.slice(0, 6).map((row, ri) => (
                        <tr key={ri} className="border-b border-white/5 text-neutral-200">
                          {w.columns!.slice(0, 4).map((c) => (
                            <td key={c} className="py-1 pr-2 tabular-nums">
                              {String(row[c] ?? "—").slice(0, 28)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null
            )}

            {/* Verified citations ledger */}
            {t.citations.length > 0 ? (
              <div className="space-y-1 border-t border-white/10 pt-2.5">
                <div className="font-mono text-[10px] uppercase tracking-wider text-neutral-400">
                  Verified Citations ({t.citations.length} Public Sources)
                </div>
                {t.citations.slice(0, 6).map((c) => (
                  <div
                    key={c.ref}
                    className="flex items-center justify-between gap-2 text-[11px] text-neutral-300"
                  >
                    <span className="truncate">
                      <span className="mr-1.5 font-mono text-[10px] text-[#f06a93]">[{c.ref}]</span>
                      {c.label}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px] text-neutral-500">
                      <span>{c.capturedAt}</span>
                      {c.url ? (
                        <a
                          href={c.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-neutral-400 hover:text-white"
                        >
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ))}

        {loading ? (
          <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-3 font-mono text-xs text-neutral-300">
            <Loader2 className="h-4 w-4 animate-spin text-[#f06a93]" />
            Running pgvector RRF + ai_assistant_ro + Gemini 3.5 Flash...
          </div>
        ) : null}

        {error ? (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        ) : null}
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleAsk();
        }}
        className="border-t border-white/10 p-3"
      >
        <div className="flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask SQL / RAG question..."
            className="flex-1 bg-transparent text-xs text-white placeholder-neutral-400 outline-none"
          />
          <button
            type="submit"
            disabled={loading || input.trim().length < 2}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-[#f06a93] text-[#111214] transition hover:bg-[#ff82a8] disabled:opacity-40"
            aria-label="Send prompt"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>
    </aside>
  );
}
