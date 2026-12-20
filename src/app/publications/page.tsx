"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BookOpen, ExternalLink, Search } from "lucide-react";
import { formatNumber } from "@/lib/format";

interface PubItem {
  publication_id: string;
  title: string;
  pub_year: number | null;
  journal_name: string | null;
  pub_category: string;
  doi: string | null;
  publication_url: string | null;
  scopus_citations: number | null;
  authors_display: string | null;
  abstract_snippet: string;
  asu_authors: Array<{ name: string; slug: string }>;
}

function PublicationsInner() {
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") || "");
  const [yearMin, setYearMin] = useState("");
  const [sort, setSort] = useState("citations");
  const [offset, setOffset] = useState(0);
  const [pubs, setPubs] = useState<PubItem[]>([]);
  const [total, setTotal] = useState(0);
  const [ms, setMs] = useState<number | null>(null);

  useEffect(() => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (yearMin) params.set("yearMin", yearMin);
    params.set("sort", sort);
    params.set("limit", "25");
    params.set("offset", String(offset));
    fetch(`/api/publications?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => {
        setPubs(d.publications || []);
        setTotal(d.total || 0);
        setMs(d.elapsedMs ?? null);
      })
      .catch(() => {});
  }, [q, yearMin, sort, offset]);

  return (
    <div className="mx-auto max-w-[1320px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#8c1d40]">
            <BookOpen className="h-3.5 w-3.5" />
            PostgreSQL 18 GIN Full-Text Search · 139,149 Public ASU Pure Works
          </div>
          <h1 className="mt-1 font-serif text-3xl font-medium text-neutral-950">
            Publications Explorer
          </h1>
        </div>
        <div className="font-mono text-xs text-neutral-500">
          {formatNumber(total)} works matched · {ms ?? "—"} ms
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-black/10 bg-white p-4">
        <div className="flex flex-1 min-w-[240px] items-center gap-2 rounded-xl border border-black/10 bg-[#faf9f6] px-3 py-2">
          <Search className="h-4 w-4 text-neutral-400" />
          <input
            value={q}
            onChange={(e) => {
              setOffset(0);
              setQ(e.target.value);
            }}
            placeholder="Search titles, abstracts, journals, or exact DOI..."
            className="flex-1 bg-transparent text-xs outline-none"
          />
        </div>
        <select
          value={yearMin}
          onChange={(e) => {
            setOffset(0);
            setYearMin(e.target.value);
          }}
          className="rounded-xl border border-black/10 bg-[#faf9f6] px-3 py-2 font-mono text-xs outline-none"
        >
          <option value="">All Years</option>
          <option value="2024">2024–2026</option>
          <option value="2020">2020–2026</option>
          <option value="2015">2015–2026</option>
        </select>
        <select
          value={sort}
          onChange={(e) => {
            setOffset(0);
            setSort(e.target.value);
          }}
          className="rounded-xl border border-black/10 bg-[#faf9f6] px-3 py-2 font-mono text-xs outline-none"
        >
          <option value="citations">Sort: Highest Citations</option>
          <option value="recent">Sort: Most Recent</option>
        </select>
      </div>

      <div className="divide-y divide-black/[0.06] rounded-2xl border border-black/10 bg-white">
        {pubs.map((p) => (
          <div key={p.publication_id} className="p-5 transition hover:bg-[#faf9f6]">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <a
                  href={p.doi ? `https://doi.org/${p.doi}` : p.publication_url || "#"}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm font-semibold text-neutral-950 hover:text-[#8c1d40] hover:underline"
                >
                  {p.title}
                </a>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                  <span>{p.journal_name || p.pub_category.replace(/_/g, " ")}</span>
                  <span>· {p.pub_year || "n.d."}</span>
                  {p.doi ? (
                    <a
                      href={`https://doi.org/${p.doi}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[10px] text-[#0f52ba] hover:underline"
                    >
                      doi:{p.doi} <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  ) : null}
                </div>
                {p.abstract_snippet ? (
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-neutral-600">
                    {p.abstract_snippet}
                  </p>
                ) : null}
                {p.asu_authors.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {p.asu_authors.slice(0, 6).map((a) => (
                      <Link
                        key={a.slug}
                        href={`/scholars/${a.slug}`}
                        className="rounded-full bg-[#8c1d40]/10 px-2 py-0.5 text-[10px] font-medium text-[#8c1d40] hover:bg-[#8c1d40]/20"
                      >
                        {a.name}
                      </Link>
                    ))}
                  </div>
                ) : null}
              </div>
              <div className="shrink-0 text-right font-mono tabular-nums">
                <div className="text-sm font-semibold text-neutral-900">
                  {p.scopus_citations !== null ? formatNumber(p.scopus_citations) : "—"}
                </div>
                <div className="text-[10px] text-neutral-400">cites</div>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between text-xs text-neutral-600">
        <button
          disabled={offset === 0}
          onClick={() => setOffset((o) => Math.max(0, o - 25))}
          className="rounded-full border border-black/10 bg-white px-4 py-1.5 font-medium disabled:opacity-40"
        >
          ← Previous
        </button>
        <span className="font-mono">
          Showing {offset + 1}–{Math.min(offset + 25, total)} of {formatNumber(total)}
        </span>
        <button
          disabled={offset + 25 >= total}
          onClick={() => setOffset((o) => o + 25)}
          className="rounded-full border border-black/10 bg-white px-4 py-1.5 font-medium disabled:opacity-40"
        >
          Next →
        </button>
      </div>
    </div>
  );
}

export default function PublicationsPage() {
  return (
    <Suspense fallback={<div className="p-8 font-mono text-xs text-neutral-500">Loading 139,149 publications...</div>}>
      <PublicationsInner />
    </Suspense>
  );
}
