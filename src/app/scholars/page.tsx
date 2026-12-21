"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Download, Search, SlidersHorizontal, Sparkles } from "lucide-react";
import { useAtlasUi } from "@/components/atlas-shell";
import {
  cleanOrgLabel,
  exportRowsToCsv,
  formatCompact,
  formatNumber,
  formatUsd,
  getInitials,
} from "@/lib/format";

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

const SORT_TABS = [
  { id: "funding", label: "Total Funding ↓" },
  { id: "citations", label: "Scopus Citations" },
  { id: "h_index", label: "h-index" },
  { id: "publications", label: "Publications" },
  { id: "technologies", label: "Skysong IP" },
  { id: "honors", label: "Excellence Awards" },
  { id: "name", label: "Name A–Z" },
];

function ScholarsDirectoryInner() {
  const searchParams = useSearchParams();
  const { openAiDrawer } = useAtlasUi();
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

  const topThree = scholars.slice(0, 3);

  return (
    <div className="mx-auto max-w-[1320px] space-y-5">
      {/* Header + Export CSV + Analyze Top 10 in AI (Figma 84:5) */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-widest text-neutral-500">
            Glass Blueprint · 07 Researcher Leaderboard &amp; Multi-Facet Filters
          </div>
          <h1 className="mt-1 font-serif text-3xl font-medium tracking-tight text-neutral-950">
            Public ASU Scholars Leaderboard
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs text-neutral-500">
            {formatNumber(total)} ranked · {elapsedMs ?? "—"} ms
          </span>
          <button
            type="button"
            onClick={() =>
              exportRowsToCsv(
                `asu-public-scholars-${sort}.csv`,
                scholars.map((s, idx) => ({
                  rank: offset + idx + 1,
                  name: s.display_name,
                  title: s.primary_title || "",
                  unit: s.primary_org_name || "",
                  biodesign: s.is_biodesign_unit,
                  funding_usd: s.total_grant_funding_usd,
                  grants: s.grants_count,
                  publications: s.publications_count,
                  citations: s.display_citations,
                  h_index: s.display_h_index,
                  skysong_ip: s.technologies_count,
                  excellence_honors: s.fe_awards_count,
                }))
              )
            }
            className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-white px-3.5 py-1.5 font-mono text-xs font-medium text-neutral-700 hover:bg-neutral-100"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV ↗
          </button>
          <button
            type="button"
            onClick={() =>
              openAiDrawer({
                scope: { biodesignOnly },
                prompt: `Compare the top 10 ASU ${biodesignOnly ? "Biodesign " : ""}scholars ranked by ${sort} across grant runway, Skysong IP disclosures, and h-index.`,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-full bg-[#111214] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#8c1d40]"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#f06a93]" />
            Analyze Top 10 in AI ⌘J
          </button>
        </div>
      </div>

      {/* Top Metric Sort Pill Tabs + Filter Controls (Figma 84:5) */}
      <div className="rounded-2xl border border-black/10 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5 border-b border-black/[0.06] pb-3">
          {SORT_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setOffset(0);
                setSort(t.id);
              }}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                sort === t.id
                  ? "bg-[#171717] text-white"
                  : "bg-[#faf9f6] text-neutral-600 hover:bg-neutral-100"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="grid gap-3 md:grid-cols-[1.5fr_1fr]">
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
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <SlidersHorizontal className="h-3.5 w-3.5 text-neutral-400" />
          {[
            {
              label: "Biodesign Institute (177)",
              active: biodesignOnly,
              toggle: () => setBiodesignOnly((v) => !v),
            },
            { label: "Has Skysong IP", active: hasSkysong, toggle: () => setHasSkysong((v) => !v) },
            {
              label: "Has Excellence Honors",
              active: hasHonors,
              toggle: () => setHasHonors((v) => !v),
            },
            {
              label: "Triple-Crown (Grants + IP + Honors)",
              active: tripleCrown,
              toggle: () => setTripleCrown((v) => !v),
            },
          ].map((chip) => (
            <button
              key={chip.label}
              type="button"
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

      {/* 3-Column #01 / #02 / #03 Category Podium Leader Strip (matching Figma 84:5) */}
      {offset === 0 && topThree.length === 3 ? (
        <section className="grid rounded-2xl border border-black/10 bg-white md:grid-cols-3">
          {topThree.map((leader, idx) => {
            const rankLabels = [
              "#01 CURRENT SLICE LEADER",
              "#02 RUNNER-UP LEADER",
              "#03 COHORT #3 LEADER",
            ];
            const accentColors = ["text-[#171717]", "text-[#1f6b36]", "text-[#8c1d40]"];
            return (
              <Link
                key={leader.person_id}
                href={`/scholars/${leader.slug}`}
                className={`blueprint-cell p-5 transition hover:bg-[#faf9f6] ${
                  idx < 2 ? "border-b border-black/10 md:border-b-0 md:border-r" : ""
                }`}
              >
                <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-neutral-500">
                  {rankLabels[idx]}
                </div>
                <div className="mt-1.5 flex items-baseline justify-between gap-2">
                  <div className="truncate font-serif text-xl font-medium text-neutral-950">
                    {leader.display_name}
                  </div>
                  <div
                    className={`shrink-0 font-mono text-xl font-semibold tabular-nums ${accentColors[idx]}`}
                  >
                    {sort === "citations"
                      ? formatCompact(leader.display_citations)
                      : sort === "h_index"
                        ? `h=${leader.display_h_index}`
                        : sort === "technologies"
                          ? `${leader.technologies_count} IP`
                          : sort === "honors"
                            ? `${leader.fe_awards_count} Exc`
                            : sort === "publications"
                              ? `${formatNumber(leader.publications_count)} pubs`
                              : formatUsd(leader.total_grant_funding_usd)}
                  </div>
                </div>
                <div className="mt-0.5 truncate text-xs text-neutral-500">
                  {cleanOrgLabel(leader.primary_org_name, leader.primary_org_code, 36)}
                </div>
                <div className="mt-2 font-mono text-[10.5px] text-neutral-500">
                  {leader.grants_count} grants · {leader.publications_count} pubs · h=
                  {leader.display_h_index} · {leader.technologies_count} IP ·{" "}
                  {leader.fe_awards_count} honors
                </div>
              </Link>
            );
          })}
        </section>
      ) : null}

      {/* Ranked Leaderboard Table */}
      <div className="overflow-x-auto rounded-2xl border border-black/10 bg-white">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-black/10 bg-[#faf9f6] font-mono text-[10px] uppercase tracking-wider text-neutral-500">
              <th className="w-12 px-4 py-3">Rk</th>
              <th className="px-4 py-3">Researcher · Unit &amp; Biodesign Tag</th>
              <th className="px-4 py-3 text-right">Funding</th>
              <th className="px-4 py-3 text-right">Grants</th>
              <th className="px-4 py-3 text-right">Skysong IP</th>
              <th className="px-4 py-3 text-right">Pubs</th>
              <th className="px-4 py-3 text-right">h-Idx / Cites</th>
              <th className="px-4 py-3 text-right">Honors</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.06]">
            {scholars.map((s, idx) => {
              const rk = offset + idx + 1;
              return (
                <tr key={s.person_id} className="ledger-row transition hover:bg-[#faf9f6]">
                  <td className="px-4 py-3 font-mono text-[11px] font-semibold text-neutral-400">
                    #{String(rk).padStart(2, "0")}
                  </td>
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
                          <span
                            className="h-1.5 w-1.5 rounded-full bg-[#1f6b36]"
                            title="Confirmed public portal record"
                          />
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
                  <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-neutral-900">
                    {formatUsd(s.total_grant_funding_usd)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-neutral-600">
                    {formatNumber(s.grants_count)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#0f52ba]">
                    {s.technologies_count > 0 ? `${s.technologies_count} Skysong` : "—"}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-neutral-800">
                    {formatNumber(s.publications_count)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    <span className="font-semibold text-neutral-900">{s.display_h_index}</span>
                    <span className="ml-1.5 text-[10px] text-neutral-400">
                      ({formatCompact(s.display_citations)})
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#1f6b36]">
                    {s.fe_awards_count > 0 ? `${s.fe_awards_count} Exc` : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between text-xs text-neutral-600">
        <button
          type="button"
          disabled={offset === 0}
          onClick={() => setOffset((o) => Math.max(0, o - 40))}
          className="rounded-full border border-black/10 bg-white px-4 py-1.5 font-medium disabled:opacity-40"
        >
          ← Previous
        </button>
        <span className="font-mono">
          Showing {total === 0 ? 0 : offset + 1}–{Math.min(offset + 40, total)} of{" "}
          {formatNumber(total)}
        </span>
        <button
          type="button"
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
    <Suspense
      fallback={
        <div className="p-8 font-mono text-xs text-neutral-500">Loading scholars directory...</div>
      }
    >
      <ScholarsDirectoryInner />
    </Suspense>
  );
}
