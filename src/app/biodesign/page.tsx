"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Microscope, Sparkles, Filter, X } from "lucide-react";
import { useAtlasUi } from "@/components/atlas-shell";
import { cleanOrgLabel, formatCompact, formatUsd, getInitials } from "@/lib/format";

interface BiodesignScholar {
  person_id: string;
  slug: string;
  display_name: string;
  primary_title: string | null;
  primary_org_name: string | null;
  primary_org_code?: string | null;
  publications_count?: number;
  display_citations: number;
  display_h_index: number;
  grants_count: number;
  total_grant_funding_usd: number;
  technologies_count: number;
  fe_awards_count: number;
}

interface BiodesignData {
  elapsedMs: number;
  asOf: string;
  centers: Array<{
    org_id: string;
    canonical_name: string;
    short_code: string | null;
    affiliated_researchers: number;
    inventor_researchers: number;
    honored_researchers: number;
    total_citations_sum: number;
    total_grant_funding_usd: number;
    inventor_tech_links_sum: number;
    fe_awards_sum: number;
  }>;
  scholars: BiodesignScholar[];
  bridges: Array<{
    org_a_name: string;
    org_a_code: string | null;
    org_b_name: string;
    org_b_code: string | null;
    collaborator_pairs: number;
    shared_publications: number;
    shared_grants: number;
  }>;
  remainingLeaderboard: Array<{
    rank_pos: number;
    person_id: string;
    slug: string | null;
    full_name: string;
    primary_unit: string;
    active_grants_count: number;
    lead_pi_remaining_usd: number;
    equal_split_remaining_usd: number;
    ended_awarded_usd: number;
  }>;
}

export default function BiodesignExplorerPage() {
  const { openAiDrawer } = useAtlasUi();
  const [data, setData] = useState<BiodesignData | null>(null);
  const [selectedCenterName, setSelectedCenterName] = useState<string | null>(null);
  const [selectedScholarId, setSelectedScholarId] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/biodesign")
      .then((r) => r.json())
      .then((d: BiodesignData) => {
        setData(d);
        const labaer = (d.scholars || []).find((s) => s.slug === "joshua-labaer");
        setSelectedScholarId(labaer?.person_id || d.scholars?.[0]?.person_id || null);
      })
      .catch(() => {});
  }, []);

  const centers = data?.centers || [];
  const scholars = data?.scholars || [];
  const filteredScholars = selectedCenterName
    ? scholars.filter((s) =>
        (s.primary_org_name || "").toLowerCase().includes(selectedCenterName.toLowerCase())
      )
    : scholars;

  const selectedScholar =
    scholars.find((s) => s.person_id === selectedScholarId) ||
    filteredScholars[0] ||
    scholars[0] ||
    null;

  const uniqueScholarFunding = scholars.reduce(
    (s, r) => s + Number(r.total_grant_funding_usd || 0),
    0
  );
  const totalCites = scholars.reduce((s, r) => s + Number(r.display_citations || 0), 0);
  const totalTechs = scholars.reduce((s, r) => s + Number(r.technologies_count || 0), 0);
  const totalHonors = scholars.reduce((s, r) => s + Number(r.fe_awards_count || 0), 0);
  const maxCenterFunding = Math.max(
    1,
    ...centers.map((c) => Number(c.total_grant_funding_usd || 0))
  );

  return (
    <div className="mx-auto max-w-[1320px] space-y-5">
      {/* Header + 4-Column Crosshair KPI Strip (matching Figma 82:5) */}
      <section className="rounded-2xl border border-black/10 bg-white">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-black/10 p-6">
          <div>
            <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#1f6b36]">
              <Microscope className="h-3.5 w-3.5" />
              Institute Profile · 16 Verified Public Pure Centers · 2026-10-08
            </div>
            <h1 className="mt-1 font-serif text-3xl font-medium text-neutral-950">
              Biodesign Institute
            </h1>
            <p className="mt-1 max-w-2xl text-xs text-neutral-600">
              Public Pure research cohort spanning diagnostics, structural biophysics,
              immunotherapy, microbiomics &amp; environmental biotechnology (zero internal
              Biodesign DB user tables or Nexus fields).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/funding?tab=leaderboard&biodesign=true"
              className="rounded-full border border-[#8c1d40]/25 bg-[#8c1d40]/[0.06] px-3.5 py-2 font-mono text-xs font-semibold text-[#8c1d40] hover:bg-[#8c1d40]/12"
            >
              Biodesign Remaining Leaderboard →
            </Link>
            <button
              type="button"
              onClick={() =>
                openAiDrawer({
                  scope: { biodesignOnly: true },
                  prompt:
                    "Recommend a 3-PI Biodesign Institute consortium combining diagnostics, environmental biotech, and licensable Skysong IP using public records only.",
                })
              }
              className="inline-flex items-center gap-1.5 rounded-full bg-[#111214] px-4 py-2 text-xs font-medium text-white hover:bg-[#1f6b36]"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#52c478]" />
              Ask AI about Biodesign
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4">
          <div className="blueprint-cell border-b border-r border-black/10 p-4 sm:border-b-0">
            <div className="font-mono text-[10px] uppercase text-neutral-500">
              Sponsored Portfolio
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#8c1d40]">
              {formatUsd(uniqueScholarFunding)}
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-500">
              Across 177 Biodesign-affiliated PIs
            </div>
          </div>
          <div className="blueprint-cell border-b border-black/10 p-4 sm:border-b-0 sm:border-r">
            <div className="font-mono text-[10px] uppercase text-neutral-500">
              16 Public Centers
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-neutral-900">
              {scholars.length || 177}
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-500">
              Verified Pure scholars · {data?.elapsedMs ?? "—"} ms
            </div>
          </div>
          <div className="blueprint-cell border-r border-black/10 p-4">
            <div className="font-mono text-[10px] uppercase text-neutral-500">
              Scopus Citations
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-neutral-900">
              {formatCompact(totalCites)}
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-500">
              Peer-reviewed scholarly impact
            </div>
          </div>
          <div className="blueprint-cell p-4">
            <div className="font-mono text-[10px] uppercase text-neutral-500">
              Skysong IP &amp; Honors
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums">
              <span className="text-[#0f52ba]">{totalTechs}</span>
              <span className="mx-1.5 text-neutral-300">·</span>
              <span className="text-[#1f6b36]">{totalHonors}</span>
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-500">
              Inventor emails scrubbed
            </div>
          </div>
        </div>
      </section>

      {/* Main 2-Column Split: Left Centers + Scholar Ledger | Right Dark Selected Biodesign Scholar Inspector (Figma 82:5) */}
      <div className="grid gap-5 lg:grid-cols-[1.62fr_370px]">
        <div className="space-y-5">
          {/* Interactive Click-to-Filter 16 Biodesign Centers */}
          <section className="rounded-2xl border border-black/10 bg-white p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
                16 Biodesign Centers by Sponsored Funding ({centers.length})
              </h2>
              {selectedCenterName ? (
                <button
                  type="button"
                  onClick={() => setSelectedCenterName(null)}
                  className="inline-flex items-center gap-1 rounded-full bg-[#1f6b36]/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#1f6b36]"
                >
                  <Filter className="h-3 w-3" />
                  Filter: {cleanOrgLabel(selectedCenterName, null, 22)}
                  <X className="h-3 w-3" />
                </button>
              ) : (
                <span className="font-mono text-[10px] text-neutral-400">
                  Click any center bar to filter scholars
                </span>
              )}
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {centers.map((c) => {
                const isSelected = selectedCenterName === c.canonical_name;
                const barPct = Math.max(
                  8,
                  Math.round((Number(c.total_grant_funding_usd || 0) / maxCenterFunding) * 100)
                );
                return (
                  <button
                    key={c.org_id}
                    type="button"
                    onClick={() =>
                      setSelectedCenterName((prev) =>
                        prev === c.canonical_name ? null : c.canonical_name
                      )
                    }
                    className={`rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? "border-[#1f6b36] bg-[#1f6b36]/[0.07]"
                        : "border-black/[0.08] bg-[#faf9f6] hover:border-[#1f6b36]/40 hover:bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                            isSelected
                              ? "bg-[#1f6b36] text-white"
                              : "bg-[#8c1d40]/10 text-[#8c1d40]"
                          }`}
                        >
                          {c.short_code || "BDI"}
                        </span>
                        <span className="truncate text-xs font-semibold text-neutral-900">
                          {cleanOrgLabel(c.canonical_name, null, 26)}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-[#8c1d40]">
                        {formatUsd(c.total_grant_funding_usd)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-neutral-500">
                      <span>
                        {c.affiliated_researchers} scholars · {c.inventor_tech_links_sum} IP
                      </span>
                      <span>{c.fe_awards_sum} honors</span>
                    </div>
                    <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-neutral-200">
                      <div
                        className="h-full rounded-full bg-[#1f6b36]"
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Biodesign Researchers Ledger Table */}
          <section className="rounded-2xl border border-black/10 bg-white">
            <div className="flex items-center justify-between border-b border-black/10 px-5 py-3.5">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
                Biodesign Researchers ({filteredScholars.length} Public Scholars)
              </h2>
              <span className="font-mono text-[10px] text-[#8c1d40]">
                Click row to inspect · Double-click or Open Dossier →
              </span>
            </div>
            <div className="divide-y divide-black/[0.06] max-h-[540px] overflow-y-auto">
              {filteredScholars.slice(0, 50).map((s) => {
                const active = selectedScholar?.person_id === s.person_id;
                return (
                  <div
                    key={s.person_id}
                    onClick={() => setSelectedScholarId(s.person_id)}
                    className={`ledger-row flex cursor-pointer items-center justify-between gap-3 px-5 py-3 text-xs transition ${
                      active
                        ? "bg-[#1f6b36]/[0.07] shadow-[inset_3px_0_0_#1f6b36]"
                        : "hover:bg-[#faf9f6]"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#171717] font-mono text-[11px] font-semibold text-white">
                        {getInitials(s.display_name)}
                      </div>
                      <div className="min-w-0">
                        <Link
                          href={`/scholars/${s.slug}`}
                          onClick={(e) => e.stopPropagation()}
                          className="truncate font-semibold text-[#8c1d40] hover:underline"
                        >
                          {s.display_name}
                        </Link>
                        <div className="truncate text-[11px] text-neutral-500">
                          {s.primary_org_name || "Biodesign Institute"}
                        </div>
                      </div>
                    </div>

                    <div className="grid shrink-0 grid-cols-3 gap-4 text-right font-mono tabular-nums">
                      <div>
                        <div className="font-semibold text-neutral-900">
                          {formatUsd(s.total_grant_funding_usd)}
                        </div>
                        <div className="text-[10px] text-neutral-400">{s.grants_count} grants</div>
                      </div>
                      <div>
                        <div className="font-semibold text-[#0f52ba]">
                          {s.technologies_count} IP
                        </div>
                        <div className="text-[10px] text-neutral-400">{s.fe_awards_count} honors</div>
                      </div>
                      <div>
                        <div className="font-semibold text-neutral-900">h={s.display_h_index}</div>
                        <div className="text-[10px] text-neutral-400">
                          {formatCompact(s.display_citations)} cites
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right Dark Obsidian SELECTED BIODESIGN SCHOLAR Inspector (matching Figma 82:5) */}
        <aside className="smoked-glass flex flex-col justify-between rounded-2xl p-5 text-[#f3f1ec] lg:sticky lg:top-16 lg:h-fit">
          {selectedScholar ? (
            <div className="space-y-4">
              <div className="font-mono text-[10px] uppercase tracking-widest text-[#52c478]">
                ● Selected Biodesign Scholar
              </div>

              <div className="flex items-start gap-3.5">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#8c1d40] font-mono text-sm font-semibold text-white">
                  {getInitials(selectedScholar.display_name)}
                </div>
                <div className="min-w-0">
                  <h3 className="font-serif text-2xl font-medium text-white">
                    {selectedScholar.display_name}
                  </h3>
                  <div className="text-xs text-neutral-300">
                    {selectedScholar.primary_title || "Biodesign Faculty"}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[10px] text-neutral-400">
                    {selectedScholar.primary_org_name}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 border-y border-white/10 py-3.5 font-mono tabular-nums">
                <div>
                  <div className="text-2xl font-semibold text-[#f06a93]">
                    {formatUsd(selectedScholar.total_grant_funding_usd)}
                  </div>
                  <div className="text-[10px] uppercase text-neutral-400">
                    {selectedScholar.grants_count} Pure Grants
                  </div>
                </div>
                <div>
                  <div className="text-2xl font-semibold text-[#64a6ff]">
                    {selectedScholar.technologies_count}
                  </div>
                  <div className="text-[10px] uppercase text-neutral-400">Skysong IP Cases</div>
                </div>
                <div>
                  <div className="text-xl font-semibold text-white">
                    {formatCompact(selectedScholar.display_citations)}
                  </div>
                  <div className="text-[10px] uppercase text-neutral-400">Scopus Citations</div>
                </div>
                <div>
                  <div className="text-xl font-semibold text-[#52c478]">
                    h={selectedScholar.display_h_index}
                  </div>
                  <div className="text-[10px] uppercase text-neutral-400">
                    {selectedScholar.fe_awards_count} Excellence Honors
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 font-mono text-[10px]">
                <div className="uppercase tracking-wider text-neutral-400">
                  Public Data Provenance
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-300">Elsevier Pure Profile &amp; Grants</span>
                  <span className="text-[#52c478]">2026-10-08</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-300">
                    Skysong IP ({selectedScholar.technologies_count} cases · no emails)
                  </span>
                  <span className="text-[#64a6ff]">2026-12-02</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-300">ASU Faculty Excellence</span>
                  <span className="text-[#52c478]">2026-12-02</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">Nexus / Biodesign Dev Users</span>
                  <span className="text-neutral-500">EXCLUDED</span>
                </div>
              </div>

              {/* Top Remaining Biodesign Leaders Quick Strip */}
              <div className="border-t border-white/10 pt-3">
                <div className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-neutral-400">
                  Active Biodesign Runway Leaders
                </div>
                <div className="space-y-1 font-mono text-[11px]">
                  {(data?.remainingLeaderboard || []).slice(0, 4).map((r) => (
                    <Link
                      key={r.person_id}
                      href={r.slug ? `/scholars/${r.slug}/funding` : `/scholars`}
                      className="flex justify-between text-neutral-300 hover:text-white"
                    >
                      <span className="truncate pr-2">
                        #{r.rank_pos} {r.full_name}
                      </span>
                      <span className="shrink-0 text-[#52c478]">
                        {formatUsd(r.lead_pi_remaining_usd)}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          {selectedScholar ? (
            <div className="mt-5 space-y-2">
              <Link
                href={`/scholars/${selectedScholar.slug}`}
                className="block w-full rounded-full bg-[#f06a93] py-2.5 text-center text-xs font-semibold text-[#111214] transition hover:bg-[#ff85aa]"
              >
                Open Full 6-Category Dossier →
              </Link>
              <Link
                href={`/scholars/${selectedScholar.slug}/funding`}
                className="block w-full rounded-full border border-[#52c478]/35 bg-[#52c478]/10 py-2 text-center font-mono text-[11px] font-medium text-[#52c478] hover:bg-[#52c478]/20"
              >
                Individual Funding Runway &amp; Teams →
              </Link>
              <button
                type="button"
                onClick={() =>
                  openAiDrawer({
                    scope: {
                      personId: selectedScholar.person_id,
                      personSlug: selectedScholar.slug,
                      personName: selectedScholar.display_name,
                      biodesignOnly: true,
                    },
                    prompt: `Analyze ${selectedScholar.display_name}'s Biodesign grant portfolio, licensable Skysong IP, and top cross-center collaborations.`,
                  })
                }
                className="w-full rounded-full border border-white/15 py-2 font-mono text-[11px] text-neutral-200 hover:bg-white/10"
              >
                ✦ Analyze {selectedScholar.display_name.split(" ")[0]} in Atlas AI ⌘J
              </button>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
