"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ExternalLink, Search, Shield } from "lucide-react";
import { formatDateShort, formatNumber } from "@/lib/format";

interface TechItem {
  technology_id: string;
  case_id: string;
  title: string;
  source_url: string;
  is_featured: boolean;
  published_date: string | null;
  summary_snippet: string;
  licensing_officer: string | null;
  licensing_email: string | null;
  categories: string[];
  inventors: Array<{ name: string; slug: string | null; match_status: string }>;
  linked_papers_count: number;
  patents_count: number;
}

function TechnologiesInner() {
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") || "");
  const [category, setCategory] = useState("");
  const [featured, setFeatured] = useState(false);
  const [items, setItems] = useState<TechItem[]>([]);
  const [cats, setCats] = useState<Array<{ slug: string; label: string; count: number }>>([]);
  const [total, setTotal] = useState(0);
  const [ms, setMs] = useState<number | null>(null);

  useEffect(() => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (category) params.set("category", category);
    if (featured) params.set("featured", "true");
    params.set("limit", "36");
    fetch(`/api/technologies?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => {
        setItems(d.technologies || []);
        setTotal(d.total || 0);
        setMs(d.elapsedMs ?? null);
        if (d.categories && cats.length === 0) setCats(d.categories);
      })
      .catch(() => {});
  }, [q, category, featured, cats.length]);

  return (
    <div className="mx-auto max-w-[1320px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#0f52ba]">
            <Shield className="h-3.5 w-3.5" />
            Skysong Innovations Public IP Marketplace (Inventor Emails Scrubbed)
          </div>
          <h1 className="mt-1 font-serif text-3xl font-medium text-neutral-950">
            Licensable ASU Technologies
          </h1>
        </div>
        <div className="font-mono text-xs text-neutral-500">
          {formatNumber(total)} public cases · {ms ?? "—"} ms
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-black/10 bg-white p-4">
        <div className="flex flex-1 min-w-[240px] items-center gap-2 rounded-xl border border-black/10 bg-[#faf9f6] px-3 py-2">
          <Search className="h-4 w-4 text-neutral-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search Case ID (M25-...), PFAS, solar, nanotech, therapeutic..."
            className="flex-1 bg-transparent text-xs outline-none"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-xl border border-black/10 bg-[#faf9f6] px-3 py-2 text-xs outline-none"
        >
          <option value="">All Categories</option>
          {cats.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.label} ({c.count})
            </option>
          ))}
        </select>
        <button
          onClick={() => setFeatured((v) => !v)}
          className={`rounded-full border px-3.5 py-1.5 font-mono text-xs transition ${
            featured
              ? "border-[#0f52ba] bg-[#0f52ba] text-white"
              : "border-black/10 bg-[#faf9f6] text-neutral-700"
          }`}
        >
          Featured Only
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {items.map((t) => (
          <article
            key={t.technology_id}
            className="flex flex-col justify-between rounded-2xl border border-black/10 bg-white p-4 transition hover:border-[#0f52ba]/40"
          >
            <div>
              <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                <span className="font-semibold text-[#0f52ba]">{t.case_id}</span>
                <span className="text-[10px] text-neutral-400">
                  {formatDateShort(t.published_date)}
                </span>
              </div>
              <a
                href={t.source_url}
                target="_blank"
                rel="noreferrer"
                className="mt-1.5 block text-sm font-semibold leading-snug text-neutral-900 hover:text-[#0f52ba]"
              >
                {t.title}
              </a>
              <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-neutral-600">
                {t.summary_snippet}
              </p>
              <div className="mt-3 flex flex-wrap gap-1">
                {t.inventors.slice(0, 4).map((inv, idx) =>
                  inv.slug ? (
                    <Link
                      key={idx}
                      href={`/scholars/${inv.slug}`}
                      className="rounded-full bg-[#8c1d40]/10 px-2 py-0.5 text-[10px] font-medium text-[#8c1d40] hover:bg-[#8c1d40]/20"
                    >
                      {inv.name}
                    </Link>
                  ) : (
                    <span
                      key={idx}
                      className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] text-neutral-600"
                    >
                      {inv.name}
                    </span>
                  )
                )}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-black/[0.06] pt-2.5 font-mono text-[10px] text-neutral-500">
              <span>
                {t.licensing_officer || "Skysong Licensing"}
                {t.linked_papers_count > 0 ? ` · ${t.linked_papers_count} Pure DOIs` : ""}
              </span>
              <a
                href={t.source_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[#0f52ba] hover:underline"
              >
                Case <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

export default function TechnologiesPage() {
  return (
    <Suspense fallback={<div className="p-8 font-mono text-xs text-neutral-500">Loading Skysong IP Marketplace...</div>}>
      <TechnologiesInner />
    </Suspense>
  );
}
