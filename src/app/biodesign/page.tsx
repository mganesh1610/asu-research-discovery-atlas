"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Microscope, Sparkles } from "lucide-react";
import { useAtlasUi } from "@/components/atlas-shell";
import { formatCompact, formatNumber, formatUsd, getInitials } from "@/lib/format";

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
  scholars: Array<{
    person_id: string;
    slug: string;
    display_name: string;
    primary_title: string | null;
    primary_org_name: string | null;
    display_citations: number;
    display_h_index: number;
    grants_count: number;
    total_grant_funding_usd: number;
    technologies_count: number;
    fe_awards_count: number;
  }>;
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

  useEffect(() => {
    fetch("/api/biodesign")
      .then((r) => r.json())
      .then(setData)
      .catch(() => {});
  }, []);

  const totalFunding = (data?.centers || []).reduce((s, c) => s + Number(c.total_grant_funding_usd || 0), 0);

  return (
    <div className="mx-auto max-w-[1320px] space-y-6">
      {/* Header */}
      <section className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-[#1f6b36]/25 bg-gradient-to-r from-[#f4fbf6] via-white to-[#faf9f6] p-6">
        <div>
          <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#1f6b36]">
            <Microscope className="h-3.5 w-3.5" />
            Glass Blueprint · 05 &amp; 10 Biodesign Institute Public Hub (Pure + Skysong + Excellence Only)
          </div>
          <h1 className="mt-1 font-serif text-3xl font-medium text-neutral-950">
            Biodesign Institute Explorer
          </h1>
          <p className="mt-1 max-w-2xl text-xs text-neutral-600">
            Strictly public portal slice across all 16 ASU Biodesign research centers (zero internal
            Biodesign database user records or Nexus roster fields).
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right font-mono tabular-nums">
            <div className="text-xl font-semibold text-[#1f6b36]">{formatUsd(totalFunding)}</div>
            <div className="text-[10px] text-neutral-500">
              {data?.centers.length ?? 16} centers · {data?.scholars.length ?? 177} scholars
            </div>
          </div>
          <button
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
      </section>

      {/* 16 Biodesign Centers Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
            16 Public Biodesign Institute Centers
          </h2>
          <span className="font-mono text-[10px] text-neutral-500">Loaded in {data?.elapsedMs ?? "—"} ms</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(data?.centers || []).map((c) => (
            <div
              key={c.org_id}
              className="rounded-2xl border border-black/10 bg-white p-4 transition hover:border-[#1f6b36]/40"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-[#1f6b36]/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#1f6b36]">
                  {c.short_code || "BDI"}
                </span>
                <span className="font-mono text-[10px] text-neutral-500">
                  {c.affiliated_researchers} scholars
                </span>
              </div>
              <div className="mt-2 line-clamp-2 text-xs font-semibold text-neutral-900">
                {c.canonical_name}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-black/[0.06] pt-2.5 font-mono text-[11px] tabular-nums">
                <div>
                  <div className="font-semibold text-[#8c1d40]">{formatUsd(c.total_grant_funding_usd)}</div>
                  <div className="text-[9px] text-neutral-400">GRANT SUM</div>
                </div>
                <div className="text-right">
                  <div className="font-semibold text-[#0f52ba]">{c.inventor_tech_links_sum} IP</div>
                  <div className="text-[9px] text-neutral-400">{c.fe_awards_sum} HONORS</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Biodesign Remaining Leaderboard + Cross-Unit Bridges */}
      <section className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="rounded-2xl border border-black/10 bg-white">
          <div className="flex items-center justify-between border-b border-black/10 px-5 py-3.5">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#1f6b36]">
              Biodesign Remaining Funding Leaderboard (As of {data?.asOf || "Today"})
            </h2>
            <Link href="/funding?tab=leaderboard" className="font-mono text-[11px] text-[#8c1d40] hover:underline">
              Full 4-Lens View →
            </Link>
          </div>
          <div className="divide-y divide-black/[0.06]">
            {(data?.remainingLeaderboard || []).slice(0, 12).map((r) => (
              <Link
                key={r.person_id}
                href={r.slug ? `/scholars/${r.slug}` : `/scholars/${r.person_id}`}
                className="flex items-center justify-between gap-3 px-5 py-3 text-xs transition hover:bg-[#faf9f6]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="w-5 font-mono text-neutral-400">{r.rank_pos}</span>
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#171717] font-mono text-[11px] text-white">
                    {getInitials(r.full_name)}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-neutral-900">{r.full_name}</div>
                    <div className="truncate text-[11px] text-neutral-500">{r.primary_unit}</div>
                  </div>
                </div>
                <div className="shrink-0 text-right font-mono tabular-nums">
                  <div className="font-semibold text-[#1f6b36]">{formatUsd(r.lead_pi_remaining_usd)}</div>
                  <div className="text-[10px] text-neutral-400">
                    1/N: {formatUsd(r.equal_split_remaining_usd)} · {r.active_grants_count} active
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-black/10 bg-white p-5">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
            Biodesign Cross-Unit Corridors
          </h2>
          <p className="mb-3 text-xs text-neutral-500">
            Co-authorship &amp; co-PI bridges linking Biodesign centers across ASU
          </p>
          <div className="divide-y divide-black/[0.06]">
            {(data?.bridges || []).slice(0, 10).map((b, i) => (
              <div key={i} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-medium text-neutral-900">
                    {b.org_a_code || b.org_a_name.slice(0, 22)} ×{" "}
                    {b.org_b_code || b.org_b_name.slice(0, 22)}
                  </div>
                  <div className="font-mono text-[10px] text-neutral-500">
                    {b.collaborator_pairs} faculty pairs · {b.shared_grants} shared grants
                  </div>
                </div>
                <span className="shrink-0 font-mono font-semibold text-[#8c1d40]">
                  {formatNumber(b.shared_publications)} pubs
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Top Biodesign Scholars Roster */}
      <section className="rounded-2xl border border-black/10 bg-white p-5">
        <h2 className="mb-3 font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
          Biodesign Public Scholar Roster (Top by Grants &amp; Impact)
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(data?.scholars || []).slice(0, 18).map((s) => (
            <Link
              key={s.person_id}
              href={`/scholars/${s.slug}`}
              className="rounded-xl border border-black/[0.08] bg-[#faf9f6] p-3.5 transition hover:border-[#8c1d40]/35 hover:bg-white"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-[#8c1d40]">{s.display_name}</span>
                <span className="font-mono text-[10px] font-semibold text-neutral-800">
                  {formatUsd(s.total_grant_funding_usd)}
                </span>
              </div>
              <div className="mt-0.5 truncate text-[11px] text-neutral-500">{s.primary_org_name}</div>
              <div className="mt-2 flex items-center gap-3 font-mono text-[10px] text-neutral-500">
                <span>h={s.display_h_index}</span>
                <span>{formatCompact(s.display_citations)} cites</span>
                <span className="text-[#0f52ba]">{s.technologies_count} IP</span>
                <span className="text-[#1f6b36]">{s.fe_awards_count} FE</span>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
