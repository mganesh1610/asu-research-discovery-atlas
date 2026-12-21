"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { ArrowLeft, Calendar, ExternalLink, Sparkles, Users } from "lucide-react";
import { useAtlasUi } from "@/components/atlas-shell";
import { cleanOrgLabel, formatDateShort, formatUsd, getInitials } from "@/lib/format";

interface GrantRow {
  grant_id: string;
  grant_title: string;
  primary_funder: string;
  scholar_role: string;
  funding_bucket: string;
  is_sole_unshared: boolean;
  team_size: number;
  start_date: string;
  end_date: string;
  award_total_usd: number;
  est_remaining_usd: number;
  equal_split_remaining_usd: number;
  days_remaining: number;
  remaining_pct: number;
}

interface CoInvestigatorRow {
  key: string;
  person_id: string | null;
  slug: string | null;
  display_name: string;
  role: string;
  unit: string;
  is_biodesign: boolean;
  ip_count: number;
  honors_count: number;
  pubs_count: number;
  h_index: number;
  active_grants: number;
  historical_usd: number;
  shared_split_usd: number;
  shared_full_rem_usd: number;
  shared_grants: Array<{
    grant_id: string;
    grant_title: string;
    bucket: string;
    team_size: number;
    rem_usd: number;
    split_rem_usd: number;
  }>;
}

interface ScholarFundingPayload {
  elapsedMs: number;
  asOf: string;
  scholar: {
    person_id: string;
    slug: string;
    display_name: string;
    primary_title: string | null;
    primary_org_name: string | null;
    primary_org_code: string | null;
    is_biodesign_unit: boolean;
    publications_count: number;
    display_citations: number;
    display_h_index: number;
    grants_count: number;
    total_grant_funding_usd: number;
    technologies_count: number;
    fe_awards_count: number;
  };
  attribution: {
    equal_split_remaining_usd: number;
    sole_unshared_remaining_usd: number;
    shared_exposure_remaining_usd: number;
    lead_pi_remaining_usd: number;
    full_portfolio_remaining_usd: number;
    ended_historical_usd: number;
    active_count: number;
    sole_active_count: number;
    shared_active_count: number;
    ended_count: number;
  };
  activeGrants: GrantRow[];
  endedGrants: GrantRow[];
  coInvestigators: CoInvestigatorRow[];
}

function yearFraction(iso: string): number {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return 2026;
  return d.getUTCFullYear() + d.getUTCMonth() / 12 + d.getUTCDate() / 365;
}

function ScholarFundingFlowInner() {
  const params = useParams<{ slug: string }>();
  const sp = useSearchParams();
  const { openAiDrawer } = useAtlasUi();
  const [asOf, setAsOf] = useState("2026-12-20");
  const [view, setView] = useState<"individual" | "teams">(
    sp.get("view") === "teams" ? "teams" : "individual"
  );
  const [data, setData] = useState<ScholarFundingPayload | null>(null);
  const [selectedCoPiKey, setSelectedCoPiKey] = useState<string | null>(null);

  useEffect(() => {
    if (!params?.slug) return;
    fetch(`/api/researchers/${encodeURIComponent(params.slug)}/funding?asOf=${asOf}`)
      .then((r) => r.json())
      .then((d: ScholarFundingPayload) => {
        setData(d);
        const firstPartner = (d.coInvestigators || []).find(
          (c) => c.person_id !== d.scholar?.person_id
        );
        setSelectedCoPiKey(firstPartner?.key || d.coInvestigators?.[0]?.key || null);
      })
      .catch(() => {});
  }, [params?.slug, asOf]);

  if (!data?.scholar) {
    return (
      <div className="p-8 font-mono text-xs text-neutral-500">
        Loading Individual Funding Dossier &amp; Shared Co-PI Team Flow...
      </div>
    );
  }

  const s = data.scholar;
  const a = data.attribution;
  const selectedCoPi =
    data.coInvestigators.find((c) => c.key === selectedCoPiKey) ||
    data.coInvestigators.find((c) => c.person_id !== s.person_id) ||
    data.coInvestigators[0] ||
    null;

  const minYear = 2022;
  const maxYear = 2031;
  const todayFrac = yearFraction(asOf);
  const todayPct = Math.max(5, Math.min(95, ((todayFrac - minYear) / (maxYear - minYear)) * 100));
  const sharedGrantsOnly = data.activeGrants.filter((g) => g.team_size > 1);

  return (
    <div className="mx-auto max-w-[1320px] space-y-5">
      {/* Breadcrumb & Mode Header (Figma 108:4 & 163:4) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/10 bg-white px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={`/scholars/${s.slug}`}
            className="inline-flex items-center gap-1.5 font-mono text-xs text-neutral-600 hover:text-[#8c1d40]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {s.display_name} 360° Dossier
          </Link>
          <span className="text-neutral-300">/</span>
          <div className="inline-flex rounded-full border border-black/10 bg-[#faf9f6] p-0.5 text-xs font-medium">
            <button
              type="button"
              onClick={() => setView("individual")}
              className={`rounded-full px-3.5 py-1 transition ${
                view === "individual" ? "bg-[#8c1d40] text-white" : "text-neutral-600"
              }`}
            >
              12 · Individual Funding Flow
            </button>
            <button
              type="button"
              onClick={() => setView("teams")}
              className={`rounded-full px-3.5 py-1 transition ${
                view === "teams" ? "bg-[#1f6b36] text-white" : "text-neutral-600"
              }`}
            >
              13 · Shared Co-PI Team Overlap ({Math.max(0, data.coInvestigators.length - 1)})
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 rounded-full border border-[#1f6b36]/25 bg-[#1f6b36]/10 px-3 py-1 font-mono text-xs font-semibold text-[#1f6b36]">
            <Calendar className="h-3.5 w-3.5" />
            <span>As of:</span>
            <input
              type="date"
              value={asOf}
              onChange={(e) => e.target.value && setAsOf(e.target.value)}
              className="bg-transparent font-mono text-xs outline-none"
            />
          </label>
          <button
            type="button"
            onClick={() =>
              openAiDrawer({
                scope: {
                  personId: s.person_id,
                  personSlug: s.slug,
                  personName: s.display_name,
                  asOfDate: asOf,
                },
                prompt: `Break down ${s.display_name}'s active grant runway across Lead PI, 1/N Equal Split, Sole Unshared, and Multi-PI shared team overlaps as of ${asOf}.`,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-full bg-[#111214] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#8c1d40]"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#f06a93]" />
            Ask AI: {s.display_name.split(" ")[0]} Runway ⌘J
          </button>
        </div>
      </div>

      {/* Scholar Identity + 4-Column Attribution Blueprint KPI Strip (Figma 108:4 & 163:4) */}
      <section className="rounded-2xl border border-black/10 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-black/10 px-5 py-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#8c1d40] font-mono text-sm font-semibold text-white">
              {getInitials(s.display_name)}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-serif text-2xl font-medium text-neutral-950">{s.display_name}</h1>
                {s.is_biodesign_unit ? (
                  <span className="rounded-full bg-[#1f6b36]/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#1f6b36]">
                    Biodesign
                  </span>
                ) : null}
              </div>
              <div className="text-xs text-neutral-500">
                {s.primary_title || "Faculty"} · {s.primary_org_name || "ASU"} ·{" "}
                <span className="font-mono">
                  {s.publications_count} pubs · h={s.display_h_index} · {s.technologies_count} IP ·{" "}
                  {data.elapsedMs} ms
                </span>
              </div>
            </div>
          </div>

          <Link
            href={`/scholars/${s.slug}`}
            className="inline-flex items-center gap-1 rounded-full border border-black/10 bg-[#faf9f6] px-3.5 py-1.5 font-mono text-xs font-medium text-neutral-700 hover:bg-neutral-100"
          >
            360° Profile <ExternalLink className="h-3 w-3" />
          </Link>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4">
          <div className="blueprint-cell border-b border-r border-black/10 p-4 sm:border-b-0">
            <div className="font-mono text-[10px] uppercase text-neutral-500">
              Equal-Split Remaining (1/N)
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#1f6b36]">
              {formatUsd(a.equal_split_remaining_usd)}
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-500">
              1/N fractional share across {a.active_count} active awards
            </div>
          </div>

          <div className="blueprint-cell border-b border-black/10 p-4 sm:border-b-0 sm:border-r">
            <div className="font-mono text-[10px] uppercase text-neutral-500">
              Sole / Unshared (1 PI)
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#8c1d40]">
              {formatUsd(a.sole_unshared_remaining_usd)}
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-500">
              {a.sole_active_count} solo active awards (zero co-PI split)
            </div>
          </div>

          <div className="blueprint-cell border-r border-black/10 p-4">
            <div className="font-mono text-[10px] uppercase text-neutral-500">
              Shared Team Exposure
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0f52ba]">
              {formatUsd(a.shared_exposure_remaining_usd)}
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-500">
              {a.shared_active_count} multi-PI awards · Lead PI: {formatUsd(a.lead_pi_remaining_usd)}
            </div>
          </div>

          <div className="blueprint-cell p-4">
            <div className="font-mono text-[10px] uppercase text-neutral-500">
              Ended Historical Pool
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-neutral-900">
              {formatUsd(a.ended_historical_usd)}
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-500">
              {a.ended_count} completed awards (exact Pure ceilings)
            </div>
          </div>
        </div>
      </section>

      {view === "individual" ? (
        /* SCREEN 12 (108:4) — INDIVIDUAL FUNDING DOSSIER & EXPIRATION TIMELINE */
        <div className="space-y-5">
          {/* Active Grants & Team Flow Table */}
          <section className="rounded-2xl border border-black/10 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 px-5 py-3.5">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
                Active Grants &amp; Dynamic Runway ({data.activeGrants.length} Active Awards)
              </h2>
              <span className="font-mono text-[10px] uppercase text-[#0f52ba]">
                Click any Shared Team pill to inspect all co-investigators →
              </span>
            </div>

            {data.activeGrants.length === 0 ? (
              <div className="p-6 text-xs text-neutral-500">
                No active grants on {asOf}. Switch to Shared Co-PI Team Overlap or inspect the{" "}
                {data.endedGrants.length} completed historical grants below.
              </div>
            ) : (
              <div className="divide-y divide-black/[0.06]">
                {data.activeGrants.map((g) => {
                  const elapsedPct = Math.max(0, Math.min(100, 100 - g.remaining_pct));
                  return (
                    <div
                      key={g.grant_id}
                      className="ledger-row grid items-center gap-4 px-5 py-4 text-xs lg:grid-cols-[56px_1.5fr_200px_90px_90px_95px_150px]"
                    >
                      <span
                        className={`inline-flex justify-center rounded-md px-2 py-1 font-mono text-[10px] font-semibold uppercase ${
                          g.scholar_role.toUpperCase() === "PI"
                            ? "bg-[#8c1d40]/10 text-[#8c1d40]"
                            : "bg-[#0f52ba]/10 text-[#0f52ba]"
                        }`}
                      >
                        {g.scholar_role}
                      </span>

                      <div className="min-w-0">
                        <Link
                          href={`/grants/${g.grant_id}`}
                          className="font-semibold text-neutral-900 hover:text-[#8c1d40] hover:underline"
                        >
                          {g.grant_title}
                        </Link>
                        <div className="mt-0.5 text-[11px] text-neutral-500">
                          {g.primary_funder} · {formatDateShort(g.start_date)} →{" "}
                          {formatDateShort(g.end_date)}
                        </div>
                      </div>

                      <div>
                        <div className="flex h-2 overflow-hidden rounded-full bg-neutral-200">
                          <div
                            className="bg-neutral-400"
                            style={{ width: `${elapsedPct}%` }}
                          />
                          <div
                            className={g.is_sole_unshared ? "bg-[#8c1d40]" : "bg-[#0f52ba]"}
                            style={{ width: `${100 - elapsedPct}%` }}
                          />
                        </div>
                        <div className="mt-1 flex justify-between font-mono text-[10px] text-neutral-500">
                          <span>{elapsedPct.toFixed(0)}% elapsed</span>
                          <span>
                            {g.remaining_pct.toFixed(1)}% ({g.days_remaining}d)
                          </span>
                        </div>
                      </div>

                      <div className="text-right font-mono tabular-nums text-neutral-500">
                        <div className="text-[9px] uppercase">Ceiling</div>
                        <div>{formatUsd(g.award_total_usd)}</div>
                      </div>

                      <div className="text-right font-mono tabular-nums text-neutral-900">
                        <div className="text-[9px] uppercase text-neutral-400">Full Rem</div>
                        <div className="font-semibold">{formatUsd(g.est_remaining_usd)}</div>
                      </div>

                      <div className="text-right font-mono tabular-nums text-[#1f6b36]">
                        <div className="text-[9px] uppercase text-neutral-400">
                          1/{g.team_size} Share
                        </div>
                        <div className="font-semibold">
                          {formatUsd(g.equal_split_remaining_usd)}
                        </div>
                      </div>

                      <div className="text-right">
                        {g.is_sole_unshared ? (
                          <span className="inline-flex items-center rounded-full border border-[#8c1d40]/25 bg-[#8c1d40]/10 px-3 py-1 font-mono text-[10px] font-semibold text-[#8c1d40]">
                            100% SOLO (1 PI)
                          </span>
                        ) : (
                          <Link
                            href={`/grants/${g.grant_id}`}
                            className="inline-flex items-center gap-1 rounded-full bg-[#171717] px-3 py-1 font-mono text-[10px] font-semibold text-white hover:bg-[#0f52ba]"
                          >
                            <Users className="h-3 w-3" />
                            {g.team_size} PIs · View Team ↗
                          </Link>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Bottom 2-Column Split: Personal Runway Gantt Timeline + Ended Historical Grants (Figma 108:4) */}
          <div className="grid gap-5 lg:grid-cols-[1.15fr_1fr]">
            <section className="min-w-0 overflow-hidden rounded-2xl border border-black/10 bg-white p-5">
              <div className="mb-3">
                <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
                  Personal Runway &amp; Expiration Timeline ({minYear}–{maxYear - 1})
                </h2>
                <p className="text-xs text-neutral-500">
                  Elapsed funding (left of Today) vs. remaining runway past {asOf}
                </p>
              </div>

              <div className="relative space-y-4 pt-6">
                {/* Year Axis */}
                <div className="flex justify-between border-b border-black/10 pb-1.5 font-mono text-[10px] text-neutral-400">
                  {[2022, 2024, 2026, 2028, 2030].map((yr) => (
                    <span key={yr}>{yr}</span>
                  ))}
                </div>

                {/* Vertical TODAY marker */}
                <div
                  className="pointer-events-none absolute top-0 bottom-0 z-10 w-px bg-[#8c1d40]"
                  style={{ left: `${todayPct}%` }}
                >
                  <span className="-translate-x-1/2 inline-block whitespace-nowrap rounded-full bg-[#8c1d40] px-2 py-0.5 font-mono text-[9px] font-semibold text-white">
                    TODAY {asOf}
                  </span>
                </div>

                {(data.activeGrants.length > 0 ? data.activeGrants : data.endedGrants.slice(0, 5))
                  .slice(0, 7)
                  .map((g) => {
                    const startPct = Math.max(
                      0,
                      Math.min(95, ((yearFraction(g.start_date) - minYear) / (maxYear - minYear)) * 100)
                    );
                    const endPct = Math.max(
                      startPct + 3,
                      Math.min(100, ((yearFraction(g.end_date) - minYear) / (maxYear - minYear)) * 100)
                    );
                    const elapsedEnd = Math.min(endPct, Math.max(startPct, todayPct));
                    const remWidth = Math.max(0, endPct - Math.max(startPct, todayPct));
                    return (
                      <div key={g.grant_id} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="truncate font-medium text-neutral-800 pr-2">
                            {g.grant_title}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-[#1f6b36]">
                            {g.end_date.slice(0, 7)} · {formatUsd(g.equal_split_remaining_usd)} split
                          </span>
                        </div>
                        <div className="relative h-3 w-full rounded-full bg-neutral-100">
                          {elapsedEnd > startPct ? (
                            <div
                              className="absolute top-0 bottom-0 rounded-l-full bg-neutral-300"
                              style={{ left: `${startPct}%`, width: `${elapsedEnd - startPct}%` }}
                            />
                          ) : null}
                          {remWidth > 0 ? (
                            <div
                              className={`absolute top-0 bottom-0 rounded-r-full ${
                                g.is_sole_unshared ? "bg-[#8c1d40]" : "bg-[#1f6b36]"
                              }`}
                              style={{
                                left: `${Math.max(startPct, todayPct)}%`,
                                width: `${remWidth}%`,
                              }}
                            />
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </section>

            <section className="min-w-0 overflow-hidden rounded-2xl border border-black/10 bg-white p-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
                    Ended Historical Grants ({data.endedGrants.length} Completed)
                  </h2>
                  <p className="text-xs text-neutral-500">
                    Exact Pure award ceilings ({formatUsd(a.ended_historical_usd)} total)
                  </p>
                </div>
              </div>
              <div className="divide-y divide-black/[0.06] max-h-[340px] overflow-y-auto">
                {data.endedGrants.slice(0, 15).map((g) => (
                  <Link
                    key={g.grant_id}
                    href={`/grants/${g.grant_id}`}
                    className="flex items-center justify-between gap-3 py-2.5 text-xs hover:text-[#8c1d40]"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-neutral-900">{g.grant_title}</div>
                      <div className="font-mono text-[10px] text-neutral-500">
                        {g.scholar_role} · {g.is_sole_unshared ? "SOLO" : `${g.team_size} PIs`} ·{" "}
                        {g.primary_funder} · {g.start_date.slice(0, 7)} → {g.end_date.slice(0, 7)}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono font-semibold tabular-nums text-neutral-800">
                      {formatUsd(g.award_total_usd)}
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          </div>
        </div>
      ) : (
        /* SCREEN 13 (163:4) — SCHOLAR MULTI-TEAM CO-PI OVERLAP MATRIX */
        <div className="space-y-5">
          {/* Active Multi-PI Team Cards */}
          {sharedGrantsOnly.length > 0 ? (
            <div className="grid gap-3 md:grid-cols-3">
              {sharedGrantsOnly.slice(0, 3).map((g, idx) => (
                <Link
                  key={g.grant_id}
                  href={`/grants/${g.grant_id}`}
                  className="rounded-2xl border border-black/10 bg-white p-4 transition hover:border-[#1f6b36]/40"
                >
                  <div className="flex items-center justify-between font-mono text-[10px] uppercase text-neutral-500">
                    <span>
                      Grant {idx + 1} · {g.scholar_role} · {g.team_size} PIs
                    </span>
                    <span className="font-semibold text-[#1f6b36]">
                      {formatUsd(g.est_remaining_usd)}
                    </span>
                  </div>
                  <div className="mt-1 line-clamp-1 text-xs font-semibold text-neutral-900">
                    {g.grant_title}
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-100">
                    <div
                      className="h-full rounded-full bg-[#1f6b36]"
                      style={{ width: `${Math.max(4, g.remaining_pct)}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex justify-between font-mono text-[10px] text-neutral-500">
                    <span>{g.remaining_pct}% rem</span>
                    <span className="text-[#0f52ba]">
                      1/{g.team_size}: {formatUsd(g.equal_split_remaining_usd)} ea
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          ) : null}

          <div className="grid gap-5 lg:grid-cols-[1.55fr_370px]">
            {/* Co-Investigator Overlap Matrix Table */}
            <section className="overflow-x-auto rounded-2xl border border-black/10 bg-white">
              <div className="border-b border-black/10 px-5 py-3.5">
                <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
                  Shared Multi-PI Team Roster &amp; Co-PI Overlap ({data.coInvestigators.length}{" "}
                  Investigators)
                </h2>
              </div>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-black/10 bg-[#faf9f6] font-mono text-[10px] uppercase text-neutral-500">
                    <th className="px-4 py-2.5">Role</th>
                    <th className="px-4 py-2.5">Shared Team Member &amp; Unit</th>
                    <th className="px-4 py-2.5 text-center">Shared Grants</th>
                    <th className="px-4 py-2.5 text-right">Shared 1/N</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.06]">
                  {data.coInvestigators.map((m) => {
                    const isSelf = m.person_id === s.person_id;
                    const isSelected = selectedCoPi?.key === m.key;
                    return (
                      <tr
                        key={m.key}
                        className={`ledger-row transition ${
                          isSelected ? "bg-[#1f6b36]/[0.07]" : "hover:bg-[#faf9f6]"
                        }`}
                      >
                        <td className="px-4 py-3 font-mono text-[10px]">
                          <span
                            className={`rounded px-2 py-0.5 font-semibold ${
                              m.role.toUpperCase() === "PI"
                                ? "bg-[#8c1d40]/10 text-[#8c1d40]"
                                : "bg-[#0f52ba]/10 text-[#0f52ba]"
                            }`}
                          >
                            {m.role}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-neutral-900">{m.display_name}</span>
                            <span className="rounded bg-[#1f6b36]/10 px-1.5 py-0.5 font-mono text-[9px] text-[#1f6b36]">
                              {cleanOrgLabel(m.unit, null, 18)}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-center font-mono text-[11px] font-semibold text-[#1f6b36]">
                          {m.shared_grants.length} shared
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#0f52ba]">
                          {formatUsd(m.shared_split_usd)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {isSelf ? (
                            <span className="rounded-full bg-[#1f6b36]/15 px-2.5 py-1 font-mono text-[10px] font-semibold text-[#1f6b36]">
                              Anchor PI
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setSelectedCoPiKey(m.key)}
                              className={`rounded-full px-3 py-1 font-mono text-[10px] font-semibold transition ${
                                isSelected
                                  ? "bg-[#171717] text-white"
                                  : "border border-black/10 bg-[#faf9f6] text-neutral-700 hover:bg-neutral-100"
                              }`}
                            >
                              Inspect →
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>

            {/* Right Dark Obsidian TOP CO-PI OVERLAP Inspector Card (Figma 163:4) */}
            <aside className="smoked-glass flex flex-col justify-between rounded-2xl p-5 text-[#f3f1ec]">
              {selectedCoPi ? (
                <div className="space-y-4">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-widest text-[#52c478]">
                      ● Top Co-PI Overlap ({selectedCoPi.shared_grants.length} Shared Grants)
                    </div>
                    <h3 className="mt-1 font-serif text-2xl font-medium text-white">
                      {selectedCoPi.display_name}
                    </h3>
                    <div className="text-xs text-neutral-400">{selectedCoPi.unit}</div>
                    <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[10px]">
                      <span className="rounded bg-[#52c478]/15 px-2 py-0.5 text-[#52c478]">
                        {selectedCoPi.shared_grants.length} w/ {s.display_name.split(" ")[0]}
                      </span>
                      <span className="rounded bg-[#64a6ff]/15 px-2 py-0.5 text-[#64a6ff]">
                        {selectedCoPi.ip_count} Skysong IP
                      </span>
                      <span className="rounded bg-white/10 px-2 py-0.5 text-neutral-300">
                        {selectedCoPi.pubs_count} Pubs · h={selectedCoPi.h_index}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 border-y border-white/10 py-3 font-mono tabular-nums">
                    <div>
                      <div className="text-[9px] uppercase text-neutral-400">Shared 1/N Overlap</div>
                      <div className="mt-0.5 text-xl font-semibold text-[#52c478]">
                        {formatUsd(selectedCoPi.shared_split_usd)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] uppercase text-neutral-400">Historical Grants</div>
                      <div className="mt-0.5 text-xl font-semibold text-white">
                        {formatUsd(selectedCoPi.historical_usd)}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-neutral-400">
                      Shared Grants with {s.display_name.split(" ")[0]}
                    </div>
                    {selectedCoPi.shared_grants.slice(0, 5).map((sg) => (
                      <Link
                        key={sg.grant_id}
                        href={`/grants/${sg.grant_id}`}
                        className="block rounded-xl border border-white/10 bg-white/[0.04] p-2.5 text-xs hover:border-[#52c478]/40"
                      >
                        <div className="line-clamp-1 font-medium text-white">{sg.grant_title}</div>
                        <div className="mt-1 flex justify-between font-mono text-[10px] text-neutral-400">
                          <span>{sg.team_size} PIs · {sg.bucket}</span>
                          <span className="text-[#52c478]">
                            1/{sg.team_size}: {formatUsd(sg.split_rem_usd)}
                          </span>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="text-xs text-neutral-400">
                  No multi-PI shared team overlap records found for this scholar.
                </div>
              )}

              {selectedCoPi?.slug ? (
                <div className="mt-5 space-y-2">
                  <Link
                    href={`/scholars/${selectedCoPi.slug}/funding`}
                    data-keep-light="true"
                    className="block w-full rounded-full bg-white py-2.5 text-center text-xs font-semibold text-neutral-950 transition hover:bg-neutral-200"
                  >
                    Open {selectedCoPi.display_name.split(" ")[0]} Funding Dossier →
                  </Link>
                  <Link
                    href={`/scholars/${selectedCoPi.slug}`}
                    className="block w-full rounded-full border border-white/15 py-2 text-center font-mono text-[11px] text-neutral-300 hover:bg-white/10"
                  >
                    Full 360° Profile ↗
                  </Link>
                </div>
              ) : null}
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ScholarFundingPage() {
  return (
    <Suspense fallback={<div className="p-8 font-mono text-xs text-neutral-500">Loading funding flow...</div>}>
      <ScholarFundingFlowInner />
    </Suspense>
  );
}
