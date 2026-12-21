"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, Calendar, Download, Sparkles, Users } from "lucide-react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useAtlasUi } from "@/components/atlas-shell";
import { cleanOrgLabel, exportRowsToCsv, formatNumber, formatUsd } from "@/lib/format";

interface RunwayResponse {
  elapsedMs: number;
  asOf: string;
  summary: {
    total_grants_count: number;
    ended_grants_count: number;
    active_grants_count: number;
    total_awarded_usd: number;
    ended_awarded_usd: number;
    active_awarded_usd: number;
    active_elapsed_usd: number;
    est_remaining_usd: number;
    pct_active_remaining: number;
  };
  expiryCliff: Array<{
    expiry_year: number;
    active_grants: number;
    active_award_usd: number;
    est_remaining_usd: number;
  }>;
  biodesignSummary: {
    total_grants: number;
    active_grants: number;
    ended_usd: number;
    active_award_usd: number;
    active_elapsed_usd: number;
    est_remaining_usd: number;
  };
  biodesignTopScholars: Array<{
    person_id: string;
    full_name: string;
    primary_unit: string;
    active_grants_count: number;
    lead_pi_remaining_usd: number;
    ended_awarded_usd: number;
  }>;
  activeGrants: Array<{
    grant_id: string;
    title: string;
    primary_funder: string;
    lead_pi_name: string;
    team_size: number;
    is_biodesign: boolean;
    start_date: string;
    end_date: string;
    award_total_usd: number;
    days_left: number;
    remaining_pct: number;
    est_remaining_usd: number;
  }>;
}

interface LeaderboardScholar {
  rank_pos: number;
  person_id: string;
  slug: string | null;
  full_name: string;
  primary_unit: string;
  is_biodesign: boolean;
  active_grants_count: number;
  sole_active_count: number;
  shared_active_count: number;
  lead_pi_remaining_usd: number;
  equal_split_remaining_usd: number;
  sole_unshared_rem_usd: number;
  shared_split_rem_usd: number;
  full_credit_rem_usd: number;
  ended_awarded_usd: number;
  ranked_metric_usd: number;
}

function addMonthsIso(base: string, months: number): string {
  const d = new Date(`${base}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

const DATE_STOPS = [
  "2024-06-01",
  "2025-06-01",
  "2026-06-01",
  "2026-12-20",
  "2027-06-20",
  "2027-12-20",
  "2028-12-20",
  "2030-01-01",
];

function FundingSuiteInner() {
  const sp = useSearchParams();
  const { openAiDrawer } = useAtlasUi();
  const todayIso = "2026-12-20";
  const [asOf, setAsOf] = useState(todayIso);
  const [tab, setTab] = useState<"runway" | "leaderboard">(
    sp.get("tab") === "leaderboard" ? "leaderboard" : "runway"
  );
  const [biodesignOnly, setBiodesignOnly] = useState(sp.get("biodesign") === "true");
  const [mode, setMode] = useState<"lead_pi" | "equal_split" | "sole_unshared" | "full_credit">(
    "lead_pi"
  );
  const [runway, setRunway] = useState<RunwayResponse | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardScholar[]>([]);
  const [lbMs, setLbMs] = useState<number | null>(null);

  useEffect(() => {
    fetch(`/api/funding/runway?asOf=${asOf}&biodesignOnly=${biodesignOnly}`)
      .then((r) => r.json())
      .then(setRunway)
      .catch(() => {});
  }, [asOf, biodesignOnly]);

  useEffect(() => {
    fetch(`/api/funding/leaderboard?asOf=${asOf}&mode=${mode}&biodesignOnly=${biodesignOnly}&limit=60`)
      .then((r) => r.json())
      .then((d) => {
        setLeaderboard(d.scholars || []);
        setLbMs(d.elapsedMs ?? null);
      })
      .catch(() => {});
  }, [asOf, mode, biodesignOnly]);

  const s = runway?.summary;
  const bio = runway?.biodesignSummary;
  const sliderIndex = Math.max(
    0,
    DATE_STOPS.findIndex((d) => d >= asOf)
  );

  return (
    <div className="mx-auto max-w-[1320px] space-y-5">
      {/* Header + Date Controls (matching Figma 94:4) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/10 bg-white px-5 py-4">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-widest text-neutral-500">
            Glass Blueprint · 08–10 Dynamic Funding Runway &amp; Shared vs. Unshared Attribution
          </div>
          <h1 className="mt-0.5 font-serif text-2xl font-medium text-neutral-950">
            Live Grant Runway Calculator
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1f6b36]/25 bg-[#1f6b36]/10 px-3 py-1 font-mono text-xs font-semibold text-[#1f6b36]">
            <Calendar className="h-3.5 w-3.5" />
            As of: {asOf}
          </span>
          {[
            { label: "Today", val: todayIso },
            { label: "+6 Mo", val: addMonthsIso(todayIso, 6) },
            { label: "+1 Yr", val: addMonthsIso(todayIso, 12) },
            { label: "2028", val: "2028-06-01" },
          ].map((b) => (
            <button
              key={b.label}
              onClick={() => setAsOf(b.val)}
              className={`rounded-full px-3 py-1 font-mono text-xs transition ${
                asOf === b.val
                  ? "bg-[#171717] text-white"
                  : "border border-black/10 bg-[#faf9f6] text-neutral-700 hover:bg-neutral-100"
              }`}
            >
              {b.label}
            </button>
          ))}
          <input
            type="date"
            value={asOf}
            onChange={(e) => e.target.value && setAsOf(e.target.value)}
            className="rounded-full border border-black/10 bg-[#faf9f6] px-3 py-1 font-mono text-xs outline-none"
          />
        </div>
      </div>

      {/* Dynamic Date Scrubber Bar */}
      <div className="rounded-2xl border border-black/10 bg-white px-5 py-3">
        <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] text-neutral-500">
          <span>DYNAMIC DATE SCRUBBER · RECOMPUTES ENDED VS. REMAINING IN &lt;25MS</span>
          <span className="text-[#1f6b36]">
            get_funding_runway_as_of(&apos;{asOf}&apos;) · {runway?.elapsedMs ?? "—"} ms
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={DATE_STOPS.length - 1}
          value={sliderIndex === -1 ? DATE_STOPS.length - 1 : sliderIndex}
          onChange={(e) => setAsOf(DATE_STOPS[Number(e.target.value)])}
          className="w-full accent-[#1f6b36]"
        />
        <div className="mt-1 flex justify-between font-mono text-[10px] text-neutral-400">
          {DATE_STOPS.map((d) => (
            <span key={d}>{d.slice(0, 7)}</span>
          ))}
        </div>
      </div>

      {/* View Switcher + Biodesign Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full border border-black/10 bg-white p-1 text-xs font-medium">
          <button
            onClick={() => setTab("runway")}
            className={`rounded-full px-4 py-1.5 transition ${
              tab === "runway" ? "bg-[#171717] text-white" : "text-neutral-600"
            }`}
          >
            Dynamic Funding Runway
          </button>
          <button
            onClick={() => setTab("leaderboard")}
            className={`rounded-full px-4 py-1.5 transition ${
              tab === "leaderboard" ? "bg-[#171717] text-white" : "text-neutral-600"
            }`}
          >
            Remaining Funds Leaderboard (Shared vs. Unshared)
          </button>
        </div>
        <button
          onClick={() => setBiodesignOnly((v) => !v)}
          className={`rounded-full border px-3.5 py-1.5 font-mono text-xs font-medium transition ${
            biodesignOnly
              ? "border-[#1f6b36] bg-[#1f6b36] text-white"
              : "border-black/10 bg-white text-neutral-700 hover:bg-neutral-50"
          }`}
        >
          {biodesignOnly ? "✓ Biodesign Institute Only (16 Centers)" : "Filter: Biodesign Institute Only"}
        </button>
      </div>

      {tab === "runway" ? (
        <div className="grid gap-5 lg:grid-cols-[1.7fr_360px]">
          {/* Left Blueprint Area */}
          <div className="space-y-5">
            {/* 4-Column KPI Strip */}
            <div className="grid grid-cols-2 rounded-2xl border border-black/10 bg-white sm:grid-cols-4">
              <div className="blueprint-cell border-b border-r border-black/10 p-4 sm:border-b-0">
                <div className="font-mono text-[10px] uppercase text-neutral-500">Ended (Exact)</div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-neutral-900">
                  {s ? formatUsd(s.ended_awarded_usd) : "—"}
                </div>
                <div className="mt-0.5 text-[11px] text-neutral-500">
                  {s ? `${formatNumber(s.ended_grants_count)} finished` : ""}
                </div>
              </div>
              <div className="blueprint-cell border-b border-black/10 p-4 sm:border-b-0 sm:border-r">
                <div className="font-mono text-[10px] uppercase text-neutral-500">Active Commitment</div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-neutral-900">
                  {s ? formatUsd(s.active_awarded_usd) : "—"}
                </div>
                <div className="mt-0.5 text-[11px] text-neutral-500">
                  {s ? `${formatNumber(s.active_grants_count)} ongoing` : ""}
                </div>
              </div>
              <div className="blueprint-cell border-r border-black/10 p-4">
                <div className="whitespace-nowrap font-mono text-[10px] uppercase text-neutral-500">Est. Elapsed</div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#8c1d40]">
                  {s ? formatUsd(s.active_elapsed_usd) : "—"}
                </div>
                <div className="mt-0.5 text-[11px] text-neutral-500">
                  {s ? `${(100 - Number(s.pct_active_remaining)).toFixed(1)}% elapsed` : ""}
                </div>
              </div>
              <div className="blueprint-cell p-4">
                <div className="font-mono text-[10px] uppercase text-neutral-500">Est. Remaining</div>
                <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#1f6b36]">
                  {s ? formatUsd(s.est_remaining_usd) : "—"}
                </div>
                <div className="mt-0.5 text-[11px] text-[#1f6b36]">
                  {s ? `${Number(s.pct_active_remaining).toFixed(1)}% runway left` : ""}
                </div>
              </div>
            </div>

            {/* Portfolio Status Decomposition + Expiration Cliff Chart (matching Figma 94:4) */}
            <div className="grid gap-5 md:grid-cols-2">
              <div className="rounded-2xl border border-black/10 bg-white p-5 space-y-4">
                <div className="font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
                  Portfolio Status Decomposition ({s ? formatUsd(s.total_awarded_usd) : "$8.38B"})
                </div>
                {s ? (
                  <>
                    <div className="space-y-1.5">
                      <div className="flex justify-between font-mono text-[11px]">
                        <span className="font-medium text-neutral-800">
                          All Public Awards ({formatNumber(s.total_grants_count)})
                        </span>
                        <span className="text-neutral-500">{formatUsd(s.total_awarded_usd)}</span>
                      </div>
                      <div className="flex h-3 overflow-hidden rounded-full bg-neutral-100">
                        <div
                          className="bg-neutral-400"
                          style={{
                            width: `${Math.round((s.ended_awarded_usd / Math.max(1, s.total_awarded_usd)) * 100)}%`,
                          }}
                        />
                        <div
                          className="bg-[#8c1d40]"
                          style={{
                            width: `${Math.round((s.active_elapsed_usd / Math.max(1, s.total_awarded_usd)) * 100)}%`,
                          }}
                        />
                        <div
                          className="bg-[#1f6b36]"
                          style={{
                            width: `${Math.max(2, Math.round((s.est_remaining_usd / Math.max(1, s.total_awarded_usd)) * 100))}%`,
                          }}
                        />
                      </div>
                      <div className="flex justify-between font-mono text-[10px] text-neutral-500">
                        <span>Ended {formatUsd(s.ended_awarded_usd)}</span>
                        <span>Elapsed {formatUsd(s.active_elapsed_usd)}</span>
                        <span className="font-semibold text-[#1f6b36]">
                          Rem {formatUsd(s.est_remaining_usd)}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5 border-t border-black/[0.06] pt-3">
                      <div className="flex justify-between font-mono text-[11px]">
                        <span className="font-medium text-neutral-800">
                          Active Ongoing Zoom ({formatNumber(s.active_grants_count)} grants)
                        </span>
                        <span className="font-semibold text-neutral-900">
                          {formatUsd(s.active_awarded_usd)}
                        </span>
                      </div>
                      <div className="flex h-3 overflow-hidden rounded-full bg-neutral-100">
                        <div
                          className="bg-[#171717]"
                          style={{
                            width: `${Math.max(0, 100 - Number(s.pct_active_remaining))}%`,
                          }}
                        />
                        <div
                          className="bg-[#1f6b36]"
                          style={{ width: `${Number(s.pct_active_remaining)}%` }}
                        />
                      </div>
                      <div className="font-mono text-[10px] text-[#1f6b36]">
                        Est. Remaining: {formatUsd(s.est_remaining_usd)} (
                        {Number(s.pct_active_remaining).toFixed(1)}% runway left)
                      </div>
                    </div>

                    {(runway?.activeGrants || []).some((g) => g.days_left <= 90) ? (
                      <div className="flex items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 font-mono text-[10.5px] text-amber-700">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {
                            (runway?.activeGrants || []).filter((g) => g.days_left <= 90)
                              .length
                          }{" "}
                          top active grants expire within 90 days of {asOf}
                        </span>
                      </div>
                    ) : null}
                  </>
                ) : null}
              </div>

              {/* Expiration Cliff Chart */}
              <div className="rounded-2xl border border-black/10 bg-white p-5">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
                    Remaining Funds by Expiration Year
                  </h2>
                  <span className="font-mono text-[11px] text-[#1f6b36]">
                    {s ? formatUsd(s.est_remaining_usd) : ""}
                  </span>
                </div>
                <div className="h-[190px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={runway?.expiryCliff || []}>
                      <XAxis dataKey="expiry_year" tick={{ fontSize: 11, fill: "#76746e" }} />
                      <YAxis
                        tickFormatter={(v) => formatUsd(v)}
                        tick={{ fontSize: 11, fill: "#76746e" }}
                        width={60}
                      />
                      <Tooltip
                        formatter={(val: unknown) => formatUsd(Number(val))}
                        contentStyle={{ borderRadius: 12, fontSize: 12 }}
                      />
                      <Bar dataKey="est_remaining_usd" name="Est. Remaining" radius={[6, 6, 0, 0]}>
                        {(runway?.expiryCliff || []).map((entry, idx) => (
                          <Cell
                            key={entry.expiry_year}
                            fill={idx === 0 ? "#d97706" : idx === 1 ? "#1f6b36" : "#0f52ba"}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Active Grants Runway Table */}
            <div className="rounded-2xl border border-black/10 bg-white">
              <div className="flex items-center justify-between border-b border-black/10 px-5 py-3">
                <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
                  Active Grants — Live Elapsed vs. Remaining Runway
                </h2>
                <span className="font-mono text-[10px] text-neutral-500">
                  Click any multi-PI grant for Shared Team Roster
                </span>
              </div>
              <div className="divide-y divide-black/[0.06]">
                {(runway?.activeGrants || []).slice(0, 25).map((g) => (
                  <Link
                    key={g.grant_id}
                    href={`/grants/${g.grant_id}`}
                    className="grid grid-cols-[1fr_140px_110px] items-center gap-4 px-5 py-3 text-xs transition hover:bg-[#faf9f6]"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-neutral-900">{g.title}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-neutral-500">
                        <span>{g.primary_funder}</span>
                        <span>· {g.lead_pi_name}</span>
                        {g.team_size > 1 ? (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#0f52ba]">
                            <Users className="h-3 w-3" /> {g.team_size} PIs
                          </span>
                        ) : null}
                        {g.is_biodesign ? (
                          <span className="font-mono text-[9px] font-semibold uppercase text-[#1f6b36]">
                            BIODESIGN
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <div>
                      <div className="h-2 overflow-hidden rounded-full bg-neutral-200">
                        <div
                          className="h-full rounded-full bg-[#1f6b36]"
                          style={{ width: `${Math.max(2, Math.min(100, g.remaining_pct))}%` }}
                        />
                      </div>
                      <div className="mt-1 flex justify-between font-mono text-[10px] text-neutral-500">
                        <span>{g.remaining_pct}% left</span>
                        <span>{formatNumber(g.days_left)}d</span>
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="font-semibold text-[#1f6b36]">
                        {formatUsd(g.est_remaining_usd)}
                      </div>
                      <div className="text-[10px] text-neutral-400">
                        of {formatUsd(g.award_total_usd)}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </div>

          {/* Right Smoked Glass Biodesign & Methodology Panel (matching Figma 94:4) */}
          <aside className="smoked-glass flex flex-col justify-between rounded-2xl p-5 text-[#f3f1ec]">
            <div className="space-y-5">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-widest text-neutral-400">
                  Biodesign Institute (As of {asOf})
                </div>
                <div className="mt-1.5 font-mono text-4xl font-semibold tabular-nums text-[#52c478]">
                  {bio ? formatUsd(bio.est_remaining_usd) : "—"}
                </div>
                <div className="mt-1 text-xs text-neutral-400">
                  Est. remaining across {bio?.active_grants ?? 0} active Biodesign grants
                </div>
                <div className="mt-4 space-y-2 border-t border-white/10 pt-3 font-mono text-xs tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-neutral-400">Ended Biodesign (Exact)</span>
                    <span>{bio ? formatUsd(bio.ended_usd) : "—"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-400">Active Commitment</span>
                    <span>{bio ? formatUsd(bio.active_award_usd) : "—"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-400">Active Est. Elapsed</span>
                    <span className="text-[#f06a93]">{bio ? formatUsd(bio.active_elapsed_usd) : "—"}</span>
                  </div>
                </div>
              </div>

              <div className="space-y-2 border-t border-white/10 pt-4">
                <div className="font-mono text-[10px] uppercase tracking-widest text-neutral-400">
                  Biodesign Top Remaining PIs
                </div>
                {(runway?.biodesignTopScholars || []).slice(0, 6).map((p) => (
                  <div key={p.person_id} className="flex items-center justify-between text-xs">
                    <div className="min-w-0 pr-2">
                      <div className="truncate font-medium text-white">{p.full_name}</div>
                      <div className="truncate text-[10px] text-neutral-400">
                        {p.active_grants_count} active · End {formatUsd(p.ended_awarded_usd)}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono font-semibold text-[#52c478]">
                      {formatUsd(p.lead_pi_remaining_usd)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-white/10 bg-black/45 p-3.5 font-mono text-[10px] leading-relaxed text-neutral-300">
                <div className="mb-1.5 text-[#f06a93]">DYNAMIC PRORATION FORMULA &amp; CAVEAT</div>
                <pre className="whitespace-pre-wrap text-neutral-300">
{`remaining_ratio = clamp(
  (end_date - as_of_date) /
  (end_date - start_date), 0, 1
);
est_remaining = award_usd * remaining_ratio;`}
                </pre>
                <p className="mt-2 font-sans text-[11px] text-neutral-400">
                  Provenance Note: Elsevier Pure publishes award ceilings and period dates, not ERP
                  general-ledger spend. Ended totals are exact; active remaining balances are
                  straight-line time-prorated estimates.
                </p>
              </div>
            </div>

            <button
              onClick={() =>
                openAiDrawer({
                  scope: { asOfDate: asOf, biodesignOnly },
                  prompt: `Analyze active ASU & Biodesign grant expirations and remaining funding runway as of ${asOf}.`,
                })
              }
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#1f6b36] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#278544]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Ask Atlas AI: Runway Cliff Analysis →
            </button>
          </aside>
        </div>
      ) : (
        /* Remaining Funds Leaderboard — Shared vs. Unshared (Figma 98:5 & 102:4) */
        <div className="space-y-4">
          {/* 4-Column Attribution Pool KPI Strip (Figma 98:5 & 102:4) */}
          <div className="grid grid-cols-2 rounded-2xl border border-black/10 bg-white sm:grid-cols-4">
            <div className="blueprint-cell border-b border-r border-black/10 p-4 sm:border-b-0">
              <div className="font-mono text-[10px] uppercase text-neutral-500">
                {biodesignOnly ? "Biodesign Est. Remaining" : "Total Est. Remaining"}
              </div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#1f6b36]">
                {biodesignOnly
                  ? bio
                    ? formatUsd(bio.est_remaining_usd)
                    : "—"
                  : s
                    ? formatUsd(s.est_remaining_usd)
                    : "—"}
              </div>
              <div className="mt-0.5 text-[11px] text-neutral-500">
                {biodesignOnly
                  ? `${bio?.active_grants ?? 0} active Biodesign awards`
                  : `${s?.active_grants_count ?? 0} active ASU awards`}
              </div>
            </div>

            <div className="blueprint-cell border-b border-black/10 p-4 sm:border-b-0 sm:border-r">
              <div className="font-mono text-[10px] uppercase text-neutral-500">
                Unshared / Sole-PI Pool
              </div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#8c1d40]">
                {formatUsd(
                  leaderboard.reduce((acc, r) => acc + Number(r.sole_unshared_rem_usd || 0), 0)
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-neutral-500">
                100% single-PI awards (top-60 cohort)
              </div>
            </div>

            <div className="blueprint-cell border-r border-black/10 p-4">
              <div className="font-mono text-[10px] uppercase text-neutral-500">
                Shared Multi-PI Split Pool
              </div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0f52ba]">
                {formatUsd(
                  leaderboard.reduce((acc, r) => acc + Number(r.shared_split_rem_usd || 0), 0)
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-neutral-500">
                1/N fractional team share (top-60 cohort)
              </div>
            </div>

            <div className="blueprint-cell p-4">
              <div className="font-mono text-[10px] uppercase text-neutral-500">
                Biodesign Active Runway
              </div>
              <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-neutral-900">
                {bio ? formatUsd(bio.est_remaining_usd) : "—"}
              </div>
              <div className="mt-0.5 text-[11px] text-neutral-500">
                Across 16 public Biodesign centers
              </div>
            </div>
          </div>

          {/* 3-Leader Podium Strip (Figma 98:5 & 102:4) */}
          {leaderboard.length >= 3 ? (
            <div className="grid rounded-2xl border border-black/10 bg-white md:grid-cols-3">
              {leaderboard.slice(0, 3).map((p, idx) => (
                <Link
                  key={p.person_id}
                  href={p.slug ? `/scholars/${p.slug}/funding` : `/scholars`}
                  className={`blueprint-cell p-4 transition hover:bg-[#faf9f6] ${
                    idx < 2 ? "border-b border-black/10 md:border-b-0 md:border-r" : ""
                  }`}
                >
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-neutral-500">
                    #0{idx + 1} {mode.replace("_", " ")} LEADER
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-2">
                    <span className="truncate font-serif text-xl font-medium text-neutral-950">
                      {p.full_name}
                    </span>
                    <span
                      className={`shrink-0 font-mono text-xl font-semibold tabular-nums ${
                        idx === 0
                          ? "text-[#1f6b36]"
                          : idx === 1
                            ? "text-[#0f52ba]"
                            : "text-[#8c1d40]"
                      }`}
                    >
                      {formatUsd(p.ranked_metric_usd ?? p.lead_pi_remaining_usd)}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-neutral-500">
                    {cleanOrgLabel(p.primary_unit, null, 34)}
                  </div>
                  <div className="mt-1.5 font-mono text-[10.5px] text-neutral-500">
                    1/N Split: {formatUsd(p.equal_split_remaining_usd)} · Sole:{" "}
                    {formatUsd(p.sole_unshared_rem_usd)} · {p.active_grants_count} active
                  </div>
                </Link>
              ))}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-black/10 bg-white px-4 py-3">
            <div className="flex flex-wrap gap-1.5 text-xs">
              {(
                [
                  { id: "lead_pi", label: "Lead PI Only (Zero Co-I Double Count)" },
                  { id: "equal_split", label: "Equal Split (1/N Share)" },
                  { id: "sole_unshared", label: "Sole Unshared (1 PI Only)" },
                  { id: "full_credit", label: "Full Credit (All PI + Co-I)" },
                ] as const
              ).map((lens) => (
                <button
                  key={lens.id}
                  type="button"
                  onClick={() => setMode(lens.id)}
                  className={`rounded-full px-3 py-1 font-medium transition ${
                    mode === lens.id
                      ? "bg-[#8c1d40] text-white"
                      : "bg-[#faf9f6] text-neutral-700 hover:bg-neutral-100"
                  }`}
                >
                  {lens.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-[10px] text-neutral-500">
                Live SQL RPC: {lbMs ?? "—"} ms
              </span>
              <button
                type="button"
                onClick={() =>
                  exportRowsToCsv(`asu-remaining-funds-${mode}-${asOf}.csv`, leaderboard as unknown as Record<string, unknown>[])
                }
                className="inline-flex items-center gap-1 rounded-full border border-black/10 bg-[#faf9f6] px-3 py-1 font-mono text-[11px] font-medium text-neutral-700 hover:bg-neutral-100"
              >
                <Download className="h-3 w-3" />
                Export CSV ↗
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-black/10 bg-white">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-black/10 bg-[#faf9f6] font-mono text-[10px] uppercase tracking-wider text-neutral-500">
                  <th className="px-4 py-3">Rk</th>
                  <th className="px-4 py-3">Lead Researcher · Unit</th>
                  <th className="px-4 py-3 text-right">Lead PI Rem</th>
                  <th className="px-4 py-3 text-right">Split (1/N)</th>
                  <th className="px-4 py-3 text-right">Sole Unsh.</th>
                  <th className="px-4 py-3 text-right">Ended Exact</th>
                  <th className="w-44 px-4 py-3 text-right">Unshared vs. Shared Mix</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.06]">
                {leaderboard.map((row) => {
                  const totalSplitBase = Math.max(
                    0.01,
                    Number(row.equal_split_remaining_usd || 0)
                  );
                  const solePct = Math.min(
                    100,
                    Math.round((Number(row.sole_unshared_rem_usd || 0) / totalSplitBase) * 100)
                  );
                  const sharedPct = Math.max(0, 100 - solePct);
                  return (
                    <tr key={row.person_id} className="ledger-row hover:bg-[#faf9f6]">
                      <td className="px-4 py-3 font-mono text-neutral-400">
                        #{String(row.rank_pos).padStart(2, "0")}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link
                            href={
                              row.slug
                                ? `/scholars/${row.slug}/funding`
                                : `/scholars/${row.person_id}`
                            }
                            className="font-semibold text-[#8c1d40] hover:underline"
                          >
                            {row.full_name}
                          </Link>
                          {row.is_biodesign ? (
                            <span className="rounded bg-[#1f6b36]/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#1f6b36]">
                              BIODESIGN
                            </span>
                          ) : null}
                          {row.sole_active_count > 0 && row.shared_active_count === 0 ? (
                            <span className="rounded bg-[#8c1d40]/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#8c1d40]">
                              100% SOLO
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[11px] text-neutral-500">
                          {cleanOrgLabel(row.primary_unit, null, 38)} · {row.active_grants_count}{" "}
                          active ({row.sole_active_count}s / {row.shared_active_count}m)
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#1f6b36]">
                        {formatUsd(row.lead_pi_remaining_usd)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#0f52ba]">
                        {formatUsd(row.equal_split_remaining_usd)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#8c1d40]">
                        {formatUsd(row.sole_unshared_rem_usd)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-neutral-500">
                        {formatUsd(row.ended_awarded_usd)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex h-2 w-full overflow-hidden rounded-full bg-neutral-200">
                          {solePct > 0 ? (
                            <div className="bg-[#8c1d40]" style={{ width: `${solePct}%` }} />
                          ) : null}
                          {sharedPct > 0 ? (
                            <div className="bg-[#0f52ba]" style={{ width: `${sharedPct}%` }} />
                          ) : null}
                        </div>
                        <div className="mt-1 text-right font-mono text-[9.5px] text-neutral-500">
                          {solePct === 100
                            ? "100% Unshared"
                            : solePct === 0
                              ? "100% Shared Team"
                              : `${solePct}% Solo · ${sharedPct}% Shared`}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default function FundingPage() {
  return (
    <Suspense fallback={<div className="p-8 font-mono text-xs text-neutral-500">Computing live funding runway...</div>}>
      <FundingSuiteInner />
    </Suspense>
  );
}
