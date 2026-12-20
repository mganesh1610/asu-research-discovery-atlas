"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Search, SlidersHorizontal } from "lucide-react";
import { formatCompact, formatNumber, formatUsd, getInitials } from "@/lib/format";

interface ScholarRow {
  person_id: string;
  slug: string;
  display_name: string;
  primary_title: string | null;
  primary_org_name: string | null;
  primary_org_code: string | null;
  is_biodesign_unit: boolean;
  display_citations: number;
  display_h_index: number;
  publications_count: number;
  grants_count: number;
  active_grants_count: number;
  total_grant_funding_usd: number;
  technologies_count: number;
  fe_awards_count: number;
  top_terms: string[];
}

interface UnitOption {
  org_id: string;
  canonical_name: string;
  short_code: string | null;
  is_biodesign_unit: boolean;
  affiliated_researchers: number;
}

function ScholarsDirectoryInner() {
  const searchParams = useSearchParams();
  const [q, setQ] = useState(searchParams.get("q") || "");
  const [orgId, setOrgId] = useState("");
  const [biodesignOnly, setBiodesignOnly] = useState(false);
  const [hasSkysong, setHasSkysong] = useState(false);
  const [hasHonors, setHasHonors] = useState(false);
  const [tripleCrown, setTripleCrown] = useState(false);
  const [sort, setSort] = useState("funding");
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  const [scholars, setScholars] = useState<ScholarRow[]>([]);
  const [units, setUnits] = useState<UnitOption[]>([]);

  useEffect(() => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (orgId) params.set("orgId", orgId);
    if (biodesignOnly) params.set("biodesignOnly", "true");
    if (hasSkysong) params.set("hasSkysong", "true");
    if (hasHonors) params.set("hasHonors", "true");
    if (tripleCrown) params.set("tripleCrown", "true");
    params.set("sort", sort);
    params.set("limit", "40");
    params.set("offset", String(offset));

    const ctrl = new AbortController();
    fetch(`/api/researchers?${params.toString()}`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((d) => {
        setScholars(d.scholars || []);
        setTotal(d.total || 0);
        setElapsedMs(d.elapsedMs ?? null);
        if (d.units && units.length === 0) setUnits(d.units);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [q, orgId, biodesignOnly, hasSkysong, hasHonors, tripleCrown, sort, offset, units.length]);

  return (
    <div className="mx-auto max-w-[1320px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-widest text-neutral-500">
            Glass Blueprint · 07 Researcher Leaderboard &amp; Multi-Facet Filters
          </div>
          <h1 className="mt-1 font-serif text-3xl font-medium tracking-tight text-neutral-950">
            Public ASU Scholars Directory
          </h1>
        </div>
        <div className="font-mono text-xs text-neutral-500">
          {formatNumber(total)} scholars matched · {elapsedMs ?? "—"} ms
        </div>
      </div>

      {/* Filter Bar */}
      <div className="rounded-2xl border border-black/10 bg-white p-4 space-y-3">
        <div className="grid gap-3 md:grid-cols-[1.4fr_1fr_200px]">
          <div className="flex items-center gap-2 rounded-xl border border-black/10 bg-[#faf9f6] px-3 py-2">
            <Search className="h-4 w-4 text-neutral-400" />
            <input
              value={q}
              onChange={(e) => {
                setOffset(0);
                setQ(e.target.value);
              }}
              placeholder="Filter by scholar name, fingerprint topic, or keyword..."
              className="flex-1 bg-transparent text-xs outline-none"
            />
          </div>
          <select
            value={orgId}
            onChange={(e) => {
              setOffset(0);
              setOrgId(e.target.value);
            }}
            className="rounded-xl border border-black/10 bg-[#faf9f6] px-3 py-2 text-xs text-neutral-800 outline-none"
          >
            <option value="">All 322 ASU Units</option>
            {units.map((u) => (
              <option key={u.org_id} value={u.org_id}>
                {u.is_biodesign_unit ? "★ [Biodesign] " : ""}
                {u.canonical_name} ({u.affiliated_researchers})
              </option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(e) => {
              setOffset(0);
              setSort(e.target.value);
            }}
            className="rounded-xl border border-black/10 bg-[#faf9f6] px-3 py-2 font-mono text-xs text-neutral-800 outline-none"
          >
            <option value="funding">Sort: Total Funding</option>
            <option value="citations">Sort: Citations</option>
            <option value="h_index">Sort: h-Index</option>
            <option value="publications">Sort: Publications</option>
            <option value="technologies">Sort: Skysong IP</option>
            <option value="honors">Sort: Faculty Excellence</option>
            <option value="name">Sort: Name A–Z</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <SlidersHorizontal className="h-3.5 w-3.5 text-neutral-400" />
          {[
            { label: "Biodesign Institute (177)", active: biodesignOnly, toggle: () => setBiodesignOnly((v) => !v) },
            { label: "Has Skysong IP", active: hasSkysong, toggle: () => setHasSkysong((v) => !v) },
            { label: "Has Excellence Honors", active: hasHonors, toggle: () => setHasHonors((v) => !v) },
            { label: "Triple-Crown (Grants + IP + Honors)", active: tripleCrown, toggle: () => setTripleCrown((v) => !v) },
          ].map((chip) => (
            <button
              key={chip.label}
              onClick={() => {
                setOffset(0);
                chip.toggle();
              }}
              className={`rounded-full border px-3 py-1 font-medium transition ${
                chip.active
                  ? "border-[#8c1d40] bg-[#8c1d40] text-white"
                  : "border-black/10 bg-[#faf9f6] text-neutral-700 hover:bg-neutral-100"
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-2xl border border-black/10 bg-white">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-black/10 bg-[#faf9f6] font-mono text-[10px] uppercase tracking-wider text-neutral-500">
              <th className="px-4 py-3">Scholar &amp; Unit</th>
              <th className="px-4 py-3 text-right">Funding (Pure)</th>
              <th className="px-4 py-3 text-right">Publications</th>
              <th className="px-4 py-3 text-right">Citations / h</th>
              <th className="px-4 py-3 text-right">Skysong IP</th>
              <th className="px-4 py-3 text-right">Honors</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.06]">
            {scholars.map((s) => (
              <tr key={s.person_id} className="transition hover:bg-[#faf9f6]">
                <td className="px-4 py-3">
                  <Link href={`/scholars/${s.slug}`} className="flex items-center gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#171717] font-mono text-[11px] font-semibold text-white">
                      {getInitials(s.display_name)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#8c1d40] hover:underline">
                          {s.display_name}
                        </span>
                        {s.is_biodesign_unit ? (
                          <span className="rounded-full bg-[#1f6b36]/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#1f6b36]">
                            BIODESIGN
                          </span>
                        ) : null}
                      </div>
                      <div className="truncate text-[11px] text-neutral-500">
                        {s.primary_title || "Scholar"} · {s.primary_org_name || "ASU"}
                      </div>
                    </div>
                  </Link>
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">
                  <div className="font-semibold text-neutral-900">
                    {formatUsd(s.total_grant_funding_usd)}
                  </div>
                  <div className="text-[10px] text-neutral-400">{s.grants_count} grants</div>
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-neutral-800">
                  {formatNumber(s.publications_count)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">
                  <div className="font-semibold text-neutral-900">
                    {formatCompact(s.display_citations)}
                  </div>
                  <div className="text-[10px] text-neutral-400">h={s.display_h_index}</div>
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#0f52ba]">
                  {s.technologies_count > 0 ? s.technologies_count : "—"}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#1f6b36]">
                  {s.fe_awards_count > 0 ? s.fe_awards_count : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between text-xs text-neutral-600">
        <button
          disabled={offset === 0}
          onClick={() => setOffset((o) => Math.max(0, o - 40))}
          className="rounded-full border border-black/10 bg-white px-4 py-1.5 font-medium disabled:opacity-40"
        >
          ← Previous
        </button>
        <span className="font-mono">
          Showing {offset + 1}–{Math.min(offset + 40, total)} of {formatNumber(total)}
        </span>
        <button
          disabled={offset + 40 >= total}
          onClick={() => setOffset((o) => o + 40)}
          className="rounded-full border border-black/10 bg-white px-4 py-1.5 font-medium disabled:opacity-40"
        >
          Next →
        </button>
      </div>
    </div>
  );
}

export default function ScholarsPage() {
  return (
    <Suspense fallback={<div className="p-8 font-mono text-xs text-neutral-500">Loading scholars directory...</div>}>
      <ScholarsDirectoryInner />
    </Suspense>
  );
}
