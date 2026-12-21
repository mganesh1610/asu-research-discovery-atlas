"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUp, Check, Copy, Sparkles } from "lucide-react";
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAtlasUi } from "@/components/atlas-shell";
import { GeistGauge, StatusDot } from "@/components/blueprint-primitives";
import { cleanOrgLabel, formatCompact, formatNumber, formatUsd, getInitials } from "@/lib/format";

interface OverviewData {
  elapsedMs: number;
  kpis: {
    scholars_count: number;
    orgs_count: number;
    biodesign_units_count: number;
    biodesign_scholars_count: number;
    triple_crown_count: number;
    publications_count: number;
    dois_count: number;
    total_citations: number;
    grants_count: number;
    total_grant_usd: number;
    technologies_count: number;
    patents_count: number;
    honors_count: number;
    videos_count: number;
    vector_chunks_count: number;
  };
  featuredScholars: Array<{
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
    total_grant_funding_usd: number;
    technologies_count: number;
    fe_awards_count: number;
    top_terms: string[];
  }>;
  topCorridors: Array<{
    org_a_id: string;
    org_b_id: string;
    org_a_name: string;
    org_a_code: string | null;
    org_b_name: string;
    org_b_code: string | null;
    collaborator_pairs: number;
    shared_publications: number;
    shared_grants: number;
    corridor_weight: number;
  }>;
  disciplines: Array<{
    category: string;
    unique_concepts: number;
    researcher_count: number;
    top_terms: string[];
  }>;
  annualTrends: Array<{
    year: number;
    publications_count: number;
    grants_started: number;
    funding_awarded_usd: number;
  }>;
}

export default function DiscoveryHomePage() {
  const { openAiDrawer } = useAtlasUi();
  const [data, setData] = useState<OverviewData | null>(null);
  const [copied, setCopied] = useState(false);
  const [quickPrompt, setQuickPrompt] = useState("");

  useEffect(() => {
    fetch("/api/overview")
      .then((r) => r.json())
      .then(setData)
      .catch(() => {});
  }, []);

  const k = data?.kpis;
  const topCorridor = data?.topCorridors?.[0];
  const topScholar = data?.featuredScholars?.[0];
  const maxSharedPubs = Math.max(1, ...(data?.topCorridors || []).map((c) => c.shared_publications));

  const cliSnippet = topCorridor
    ? `$ atlas bridge --a "${cleanOrgLabel(topCorridor.org_a_name, topCorridor.org_a_code, 16)}" --b "${cleanOrgLabel(topCorridor.org_b_name, topCorridor.org_b_code, 16)}"`
    : "$ atlas bridge --a SOLS --b BIODESIGN";

  return (
    <div className="mx-auto max-w-[1320px] space-y-6">
      {/* Editorial Hero — Glass × Geist (matching Figma 75:11) */}
      <section className="relative overflow-hidden rounded-2xl border border-black/15 bg-gradient-to-br from-[#231b18] via-[#2c1f1d] to-[#17181c] p-6 text-white shadow-lg lg:p-8">
        <div
          className="pointer-events-none absolute inset-0 opacity-25"
          style={{
            backgroundImage:
              "radial-gradient(circle at 20% 25%, rgba(140,29,64,0.65), transparent 52%), radial-gradient(circle at 82% 70%, rgba(15,82,186,0.45), transparent 48%)",
          }}
        />
        <div className="relative grid gap-6 lg:grid-cols-[1fr_390px] lg:items-center">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/35 px-3 py-1 font-mono text-[10px] uppercase tracking-widest text-neutral-200 backdrop-blur-md">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {k ? `${k.orgs_count} ASU UNITS · ${k.triple_crown_count} TRIPLE-CROWN SCHOLARS` : "LOADING PUBLIC ATLAS..."}
            </div>
            <h1 className="font-serif text-3xl font-medium tracking-tight text-white lg:text-[42px] lg:leading-[1.08]">
              Public Research Discovery Atlas
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-neutral-300">
              Unified public scholarship across Elsevier Pure, Skysong Innovations IP, and ASU
              Faculty Excellence—backed by read-only PostgreSQL 18 +{" "}
              <code className="font-mono text-xs text-[#f06a93]">pgvector</code> and Gemini via a
              rate-capped Cloudflare Worker proxy.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href={topScholar ? `/scholars/${topScholar.slug}` : "/scholars"}
                data-keep-light="true"
                className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-[#171717] shadow-sm transition hover:bg-neutral-100"
              >
                {topScholar ? `Open ${topScholar.display_name} Dossier` : "Explore Scholars"}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/network"
                className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-2 text-xs font-medium text-white backdrop-blur-md transition hover:bg-white/20"
              >
                Inspect {k?.orgs_count ?? 322}-Unit Network
              </Link>
              <Link
                href="/funding"
                className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-4 py-2 text-xs font-medium text-emerald-200 backdrop-blur-md transition hover:bg-emerald-500/25"
              >
                Dynamic Funding Runway →
              </Link>
            </div>
          </div>

          {/* Right Smoked Glass Corridor Gauge Card */}
          <div className="rounded-2xl border border-white/15 bg-black/55 p-4 backdrop-blur-xl">
            <div className="mb-3 flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-neutral-400">
              <span>Top Cross-Unit Corridor</span>
              <span>PURE 2026-10-08</span>
            </div>
            <div className="flex items-center gap-4">
              <GeistGauge
                value={topCorridor?.shared_publications ?? 0}
                max={Math.max(100, (topCorridor?.shared_publications ?? 100) * 1.15)}
                label={formatNumber(topCorridor?.shared_publications ?? 0)}
                sublabel="CO-PUBS"
                size={84}
                accent="#f06a93"
              />
              <div className="min-w-0 space-y-1">
                <div className="text-sm font-semibold text-white">
                  {topCorridor
                    ? `${cleanOrgLabel(topCorridor.org_a_name, topCorridor.org_a_code, 22)} × ${cleanOrgLabel(topCorridor.org_b_name, topCorridor.org_b_code, 22)}`
                    : "Cross-Unit Bridge"}
                </div>
                <p className="text-xs leading-snug text-neutral-300">
                  {topCorridor
                    ? `${formatNumber(topCorridor.collaborator_pairs)} faculty pairs · ${formatNumber(topCorridor.shared_grants)} shared grants across ${k?.orgs_count ?? 322} ASU units.`
                    : "Verified co-authorship and co-PI collaboration corridor."}
                </p>
              </div>
            </div>
            <div className="mt-3.5 flex items-center justify-between rounded-lg border border-white/10 bg-black/60 px-3 py-1.5 font-mono text-[11px] text-neutral-300">
              <span className="truncate">{cliSnippet}</span>
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(cliSnippet);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="ml-2 inline-flex items-center gap-1 text-[10px] uppercase text-[#f06a93] hover:text-white"
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4-Column Blueprint Crosshair KPI Strip */}
      <section className="grid grid-cols-2 border-y border-black/10 bg-white lg:grid-cols-4">
        <div className="blueprint-cell border-b border-r border-black/10 p-5 lg:border-b-0">
          <div className="font-mono text-[10px] uppercase tracking-widest text-neutral-500">
            Sponsored Grants
          </div>
          <div className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-[#8c1d40]">
            {k ? formatUsd(k.total_grant_usd) : "$8.38B"}
          </div>
          <div className="mt-1 text-xs text-neutral-500">
            {k ? `${formatNumber(k.grants_count)} public Pure awards` : "16,259 public awards"}
          </div>
        </div>

        <div className="blueprint-cell border-b border-black/10 p-5 lg:border-b-0 lg:border-r">
          <div className="font-mono text-[10px] uppercase tracking-widest text-neutral-500">
            Publications
          </div>
          <div className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-[#171717]">
            {k ? formatNumber(k.publications_count) : "139,149"}
          </div>
          <div className="mt-1 text-xs text-neutral-500">
            {k
              ? `${formatCompact(k.total_citations)} Scopus cites · ${formatNumber(k.dois_count)} DOIs`
              : "7.6M+ Scopus cites"}
          </div>
        </div>

        <div className="blueprint-cell border-r border-black/10 p-5">
          <div className="font-mono text-[10px] uppercase tracking-widest text-neutral-500">
            Skysong IP &amp; Patents
          </div>
          <div className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-[#0f52ba]">
            {k ? formatNumber(k.technologies_count) : "1,405"}
          </div>
          <div className="mt-1 text-xs text-neutral-500">
            {k ? `${k.patents_count} public patents · inventor emails scrubbed` : "Licensable ASU technologies"}
          </div>
        </div>

        <div className="blueprint-cell p-5">
          <div className="font-mono text-[10px] uppercase tracking-widest text-neutral-500">
            Excellence &amp; Vectors
          </div>
          <div className="mt-1.5 font-mono text-3xl font-semibold tabular-nums text-[#1f6b36]">
            {k ? formatNumber(k.honors_count) : "2,053"}
          </div>
          <div className="mt-1 text-xs text-neutral-500">
            {k
              ? `${k.videos_count} videos · ${formatCompact(k.vector_chunks_count)} pgvector chunks`
              : "68 awarding institutes"}
          </div>
        </div>
      </section>

      {/* Main Blueprint 2-Column Split: Triple-Crown Scholars + Cross-Unit Corridors */}
      <section className="grid gap-6 lg:grid-cols-[1.55fr_1fr]">
        {/* Triple-Crown Public Scholars Table */}
        <div className="rounded-2xl border border-black/10 bg-white">
          <div className="flex items-center justify-between border-b border-black/10 px-5 py-3.5">
            <div>
              <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
                Triple-Crown Public Scholars
              </h2>
              <p className="mt-0.5 text-xs text-neutral-500">
                Verified across Elsevier Pure · Skysong Innovations · ASU Faculty Excellence
              </p>
            </div>
            <Link
              href="/scholars"
              className="font-mono text-xs font-medium text-[#8c1d40] hover:underline"
            >
              All {formatNumber(k?.scholars_count ?? 2433)} →
            </Link>
          </div>
          <div className="divide-y divide-black/[0.06]">
            {(data?.featuredScholars || []).slice(0, 8).map((s) => (
              <Link
                key={s.person_id}
                href={`/scholars/${s.slug}`}
                data-slot="scholar-entity-row"
                className="ledger-row flex items-center justify-between gap-4 px-5 py-3 transition hover:bg-[#f8f7f4]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#171717] font-mono text-xs font-semibold text-white">
                    {getInitials(s.display_name)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-[#8c1d40]">
                        {s.display_name}
                      </span>
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#1f6b36]"
                        title="Confirmed public portal record"
                      />
                      {s.is_biodesign_unit ? (
                        <span className="rounded-full bg-[#1f6b36]/10 px-2 py-0.5 font-mono text-[9px] font-semibold uppercase text-[#1f6b36]">
                          Biodesign
                        </span>
                      ) : null}
                    </div>
                    <div className="truncate text-xs text-neutral-500">
                      {s.primary_title || "Faculty"} · {s.primary_org_name || "Arizona State University"}
                    </div>
                  </div>
                </div>
                <div className="grid shrink-0 grid-cols-3 gap-5 text-right font-mono text-xs tabular-nums">
                  <div>
                    <div className="font-semibold text-neutral-900">
                      {formatUsd(s.total_grant_funding_usd)}
                    </div>
                    <div className="text-[10px] text-neutral-400">{s.grants_count} grants</div>
                  </div>
                  <div>
                    <div className="font-semibold text-[#0f52ba]">{s.technologies_count} IP</div>
                    <div className="text-[10px] text-neutral-400">{s.fe_awards_count} honors</div>
                  </div>
                  <div>
                    <div className="font-semibold text-neutral-900">h={s.display_h_index}</div>
                    <div className="text-[10px] text-neutral-400">
                      {formatCompact(s.display_citations)} cites
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
          <div className="flex items-center justify-between border-t border-black/10 bg-[#faf9f6] px-5 py-2.5 font-mono text-[10px] text-neutral-500">
            <span>Select any row for full 360° public dossier + Smoked Glass AI</span>
            <StatusDot tone="confirmed" label={`Loaded in ${data?.elapsedMs ?? "—"} ms`} />
          </div>
        </div>

        {/* Right Column: Cross-Unit Corridors + Quick AI Capsule */}
        <div className="flex flex-col justify-between gap-5">
          <div className="rounded-2xl border border-black/10 bg-white p-5">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
                  Cross-Unit Corridors
                </h2>
                <p className="text-xs text-neutral-500">
                  Top verified Pure co-authorship &amp; co-PI bridges
                </p>
              </div>
              <Link href="/network" className="font-mono text-[11px] text-[#8c1d40] hover:underline">
                Graph →
              </Link>
            </div>
            <div className="space-y-3">
              {(data?.topCorridors || []).slice(0, 7).map((c) => {
                const pct = Math.max(8, Math.round((c.shared_publications / maxSharedPubs) * 100));
                return (
                  <div key={`${c.org_a_id}-${c.org_b_id}`} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-neutral-800">
                        {cleanOrgLabel(c.org_a_name, c.org_a_code, 22)} ×{" "}
                        {cleanOrgLabel(c.org_b_name, c.org_b_code, 22)}
                      </span>
                      <span className="shrink-0 font-mono font-semibold tabular-nums text-[#8c1d40]">
                        {formatNumber(c.shared_publications)}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-neutral-100">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#8c1d40] to-[#d4507a]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Apple 27 × Geist Quick AI Capsule (matching Figma 75:11 bottom-right) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              openAiDrawer({
                prompt:
                  quickPrompt.trim() ||
                  "Which ASU scholars combine >$5M in grants with licensable Skysong IP and Faculty Excellence honors?",
              });
              setQuickPrompt("");
            }}
            className="liquid-glass rounded-2xl border border-[#8c1d40]/20 p-4"
          >
            <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#8c1d40]">
              <Sparkles className="h-3.5 w-3.5" />
              Atlas AI · Hybrid pgvector + Read-Only SQL
            </div>
            <div className="mt-2 flex items-center gap-2">
              <input
                value={quickPrompt}
                onChange={(e) => setQuickPrompt(e.target.value)}
                placeholder="Which Biodesign PIs hold licensable IP and active federal runway?"
                className="flex-1 bg-transparent text-xs text-neutral-900 placeholder-neutral-500 outline-none"
              />
              <button
                type="submit"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#171717] text-white transition hover:bg-[#8c1d40]"
                aria-label="Launch Atlas AI"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* Annual Research Output & Discipline Galaxy */}
      <section className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <div className="rounded-2xl border border-black/10 bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
                Annual Public Research Trajectory (2005–2026)
              </h2>
              <p className="text-xs text-neutral-500">
                Annual scholarly works indexed across 2,433 ASU Pure profiles
              </p>
            </div>
            <Link href="/publications" className="font-mono text-[11px] text-[#8c1d40] hover:underline">
              Explore 139.1K →
            </Link>
          </div>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data?.annualTrends || []}>
                <defs>
                  <linearGradient id="maroonFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#8c1d40" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#8c1d40" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="year" tick={{ fontSize: 11, fill: "#76746e" }} />
                <YAxis tick={{ fontSize: 11, fill: "#76746e" }} width={46} />
                <Tooltip
                  contentStyle={{
                    borderRadius: 12,
                    border: "1px solid rgba(0,0,0,0.12)",
                    fontSize: 12,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="publications_count"
                  name="Publications"
                  stroke="#8c1d40"
                  strokeWidth={2}
                  fill="url(#maroonFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-black/10 bg-white p-5">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
            Elsevier Fingerprint Disciplines
          </h2>
          <p className="mb-3 text-xs text-neutral-500">
            96,878 unique semantic concepts weighted across public scholar profiles
          </p>
          <div className="grid grid-cols-2 gap-2">
            {(data?.disciplines || []).slice(0, 8).map((d) => (
              <Link
                key={d.category}
                href={`/scholars?q=${encodeURIComponent(d.top_terms?.[0] || d.category)}`}
                className="rounded-xl border border-black/[0.08] bg-[#faf9f6] p-3 transition hover:border-[#8c1d40]/35 hover:bg-white"
              >
                <div className="truncate text-xs font-semibold text-neutral-900">{d.category}</div>
                <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-neutral-500">
                  <span>{formatNumber(d.researcher_count)} scholars</span>
                  <span>{formatCompact(d.unique_concepts)} terms</span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
