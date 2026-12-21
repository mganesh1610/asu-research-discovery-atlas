"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, ExternalLink, Sparkles, Users } from "lucide-react";
import { useAtlasUi } from "@/components/atlas-shell";
import { cleanOrgLabel, formatDateShort, formatNumber, formatUsd, getInitials } from "@/lib/format";

interface TeamMember {
  member_order: number;
  person_id: string | null;
  slug: string | null;
  display_name: string;
  grant_role: string;
  primary_org_name: string;
  is_biodesign_unit: boolean;
  team_size: number;
  this_grant_award_usd: number;
  this_grant_remaining_usd: number;
  this_grant_split_rem_usd: number;
  this_grant_days_left: number;
  personal_active_grants: number;
  personal_sole_grants: number;
  personal_full_rem_usd: number;
  personal_split_rem_usd: number;
  personal_sole_rem_usd: number;
  personal_ended_usd: number;
  skysong_ip_count: number;
  fe_awards_count: number;
}

interface TeamPayload {
  elapsedMs: number;
  asOf: string;
  grant: {
    grant_id: string;
    title: string;
    grant_url: string | null;
    status: string;
    start_date: string;
    end_date: string;
    period_display: string | null;
    funding_total_usd: number;
    funders: string[];
    organisations: string[];
  };
  team: TeamMember[];
}

export default function SharedGrantTeamPage() {
  const params = useParams<{ id: string }>();
  const { openAiDrawer } = useAtlasUi();
  const [data, setData] = useState<TeamPayload | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<number | null>(null);

  useEffect(() => {
    if (!params?.id) return;
    fetch(`/api/grants/${encodeURIComponent(params.id)}/team`)
      .then((r) => r.json())
      .then((d: TeamPayload) => {
        setData(d);
        if (d.team && d.team.length > 0) {
          const interesting = d.team.find((m) => m.personal_active_grants > 1) || d.team[0];
          setSelectedOrder(interesting.member_order);
        }
      })
      .catch(() => {});
  }, [params?.id]);

  if (!data?.grant) {
    return <div className="p-8 font-mono text-xs text-neutral-500">Loading Shared Team Roster...</div>;
  }

  const g = data.grant;
  const first = data.team[0];
  const selected =
    data.team.find((m) => m.member_order === selectedOrder) || data.team[0] || null;
  const uniqueUnits = new Set(data.team.map((m) => m.primary_org_name).filter(Boolean)).size;
  const combinedSplitPool = data.team.reduce(
    (sum, m) => sum + Number(m.personal_split_rem_usd || 0),
    0
  );

  return (
    <div className="mx-auto max-w-[1320px] space-y-5">
      {/* Top Breadcrumb + SQL Telemetry + AI Button (Figma 107:4) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/funding"
          className="inline-flex items-center gap-1.5 font-mono text-xs text-neutral-600 hover:text-neutral-950"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Dynamic Funding Runway
        </Link>
        <div className="flex items-center gap-3">
          <span className="font-mono text-[10px] text-neutral-500">
            get_grant_shared_team_as_of(&apos;{data.asOf}&apos;) · {data.elapsedMs} ms
          </span>
          <button
            type="button"
            onClick={() =>
              openAiDrawer({
                prompt: `Analyze the multi-PI team composition, cross-unit reach, and shared vs. solo active funding overlap for "${g.title}".`,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-full bg-[#111214] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#8c1d40]"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#f06a93]" />
            Ask AI: Team Overlap ⌘J
          </button>
        </div>
      </div>

      {/* Grant Header + 4-Column Crosshair KPI Strip (Figma 107:4) */}
      <section className="rounded-2xl border border-black/10 bg-white">
        <div className="border-b border-black/10 p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="max-w-3xl">
              <div className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-widest text-[#0f52ba]">
                <Users className="h-3.5 w-3.5" />
                Glass Blueprint · 11 Shared Team Roster &amp; Multi-PI Breakdown ({data.team.length}{" "}
                Investigators)
              </div>
              <h1 className="mt-1.5 font-serif text-2xl font-medium text-neutral-950">{g.title}</h1>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-neutral-600">
                <span>{g.funders.join(", ") || "External Sponsor"}</span>
                <span>
                  · {formatDateShort(g.start_date)} → {formatDateShort(g.end_date)}
                </span>
                {first ? <span>· {formatNumber(first.this_grant_days_left)}d left</span> : null}
                {g.grant_url ? (
                  <a
                    href={g.grant_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[11px] text-[#8c1d40] hover:underline"
                  >
                    Pure Record <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-full border border-[#0f52ba]/25 bg-[#0f52ba]/10 px-3 py-1 font-mono text-[10px] font-semibold text-[#0f52ba]">
                SHARED · {data.team.length} MEMBERS
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4">
          <div className="blueprint-cell border-b border-r border-black/10 p-4 sm:border-b-0">
            <div className="font-mono text-[10px] uppercase text-neutral-500">
              Shared Grant Remaining
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#1f6b36]">
              {formatUsd(first?.this_grant_remaining_usd ?? 0)}
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-500">
              of {formatUsd(g.funding_total_usd)} award ceiling
            </div>
          </div>

          <div className="blueprint-cell border-b border-black/10 p-4 sm:border-b-0 sm:border-r">
            <div className="font-mono text-[10px] uppercase text-neutral-500">
              Equal Split Per Member
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#0f52ba]">
              {formatUsd(first?.this_grant_split_rem_usd ?? 0)}
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-500">
              1/{Math.max(1, data.team.length)} fractional share
            </div>
          </div>

          <div className="blueprint-cell border-r border-black/10 p-4">
            <div className="font-mono text-[10px] uppercase text-neutral-500">Cross-Unit Reach</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-neutral-900">
              {uniqueUnits} {uniqueUnits === 1 ? "Unit" : "Units"}
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-500">
              {data.team.filter((m) => m.is_biodesign_unit).length} Biodesign ·{" "}
              {data.team.filter((m) => !m.is_biodesign_unit).length} ASU units
            </div>
          </div>

          <div className="blueprint-cell p-4">
            <div className="font-mono text-[10px] uppercase text-neutral-500">
              Combined Team 1/N Pool
            </div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#8c1d40]">
              {formatUsd(combinedSplitPool)}
            </div>
            <div className="mt-0.5 text-[11px] text-neutral-500">
              {data.team.filter((m) => m.personal_sole_grants > 0).length} members also hold solo
              awards
            </div>
          </div>
        </div>
      </section>

      {/* Main 2-Column Layout: Roster Table + Dark Selected Member Live Funding Preview (Figma 107:4) */}
      <div className="grid gap-5 lg:grid-cols-[1.58fr_370px]">
        <section className="overflow-x-auto rounded-2xl border border-black/10 bg-white">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-black/10 bg-[#faf9f6] font-mono text-[10px] uppercase tracking-wider text-neutral-500">
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Team Member &amp; Home Unit</th>
                <th className="px-4 py-3 text-right">This 1/N</th>
                <th className="px-4 py-3 text-right">Pers. Active</th>
                <th className="px-4 py-3 text-right">Ended Hist.</th>
                <th className="px-4 py-3 text-right">Individual</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.06]">
              {data.team.map((m) => {
                const isSelected = selected?.member_order === m.member_order;
                return (
                  <tr
                    key={`${m.member_order}-${m.display_name}`}
                    className={`ledger-row transition ${
                      isSelected ? "bg-[#0f52ba]/[0.06]" : "hover:bg-[#faf9f6]"
                    }`}
                  >
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold ${
                          m.grant_role === "PI"
                            ? "bg-[#8c1d40]/10 text-[#8c1d40]"
                            : "bg-[#0f52ba]/10 text-[#0f52ba]"
                        }`}
                      >
                        {m.grant_role}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#171717] font-mono text-[10px] font-semibold text-white">
                          {getInitials(m.display_name)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {m.slug ? (
                              <Link
                                href={`/scholars/${m.slug}`}
                                className="font-semibold text-neutral-900 hover:text-[#8c1d40] hover:underline"
                              >
                                {m.display_name}
                              </Link>
                            ) : (
                              <span className="font-semibold text-neutral-900">
                                {m.display_name}
                              </span>
                            )}
                            {m.is_biodesign_unit ? (
                              <span className="rounded bg-[#1f6b36]/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#1f6b36]">
                                BDI
                              </span>
                            ) : null}
                            {m.personal_sole_grants > 0 ? (
                              <span className="rounded bg-[#8c1d40]/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[#8c1d40]">
                                +{m.personal_sole_grants} SOLO
                              </span>
                            ) : null}
                          </div>
                          <div className="truncate text-[11px] text-neutral-500">
                            {cleanOrgLabel(m.primary_org_name, null, 34)}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#0f52ba]">
                      {formatUsd(m.this_grant_split_rem_usd)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#1f6b36]">
                      {formatUsd(m.personal_full_rem_usd)} ({m.personal_active_grants})
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-neutral-500">
                      {formatUsd(m.personal_ended_usd)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedOrder(m.member_order)}
                        className={`rounded-full px-3 py-1 font-mono text-[10px] font-semibold transition ${
                          isSelected
                            ? "bg-[#171717] text-white"
                            : "border border-black/10 bg-[#faf9f6] text-neutral-700 hover:bg-neutral-100"
                        }`}
                      >
                        {isSelected ? "Inspecting" : "Inspect →"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        {/* Right Dark Obsidian SELECTED MEMBER · LIVE FUNDING PREVIEW (Figma 107:4) */}
        <aside className="smoked-glass flex flex-col justify-between rounded-2xl p-5 text-[#f3f1ec]">
          {selected ? (
            <div className="space-y-4">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-widest text-[#52c478]">
                  ● Selected Member · Live Funding Preview
                </div>
                <h2 className="mt-1 font-serif text-2xl font-medium text-white">
                  {selected.display_name}
                </h2>
                <div className="text-xs text-neutral-400">{selected.primary_org_name}</div>
                <div className="mt-2.5 flex flex-wrap gap-1.5 font-mono text-[10px]">
                  <span className="rounded bg-[#64a6ff]/15 px-2 py-0.5 text-[#64a6ff]">
                    Role: {selected.grant_role}
                  </span>
                  <span className="rounded bg-[#f06a93]/15 px-2 py-0.5 text-[#f06a93]">
                    {selected.fe_awards_count} Excellence
                  </span>
                  <span className="rounded bg-white/10 px-2 py-0.5 text-neutral-300">
                    {selected.skysong_ip_count} Skysong IP
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 border-y border-white/10 py-3.5 font-mono tabular-nums">
                <div>
                  <div className="text-[9px] uppercase text-neutral-400">Equal Split (1/N)</div>
                  <div className="mt-0.5 text-xl font-semibold text-[#52c478]">
                    {formatUsd(selected.personal_split_rem_usd)}
                  </div>
                  <div className="text-[10px] text-neutral-500">
                    Across {selected.personal_active_grants} active grants
                  </div>
                </div>
                <div>
                  <div className="text-[9px] uppercase text-neutral-400">Sole / Unshared</div>
                  <div className="mt-0.5 text-xl font-semibold text-[#f06a93]">
                    {formatUsd(selected.personal_sole_rem_usd)}
                  </div>
                  <div className="text-[10px] text-neutral-500">
                    {selected.personal_sole_grants} solo awards
                  </div>
                </div>
                <div>
                  <div className="text-[9px] uppercase text-neutral-400">Full Portfolio Rem</div>
                  <div className="mt-0.5 text-lg font-semibold text-[#64a6ff]">
                    {formatUsd(selected.personal_full_rem_usd)}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] uppercase text-neutral-400">Ended Historical</div>
                  <div className="mt-0.5 text-lg font-semibold text-white">
                    {formatUsd(selected.personal_ended_usd)}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-xs">
                <div className="font-mono text-[10px] uppercase text-[#f5b041]">
                  Grant Allocation Breakdown
                </div>
                <p className="mt-1 leading-relaxed text-neutral-300">
                  This grant contributes{" "}
                  <strong className="font-mono text-white">
                    {formatUsd(selected.this_grant_split_rem_usd)}
                  </strong>{" "}
                  (1/{selected.team_size} share) toward {selected.display_name.split(" ")[0]}
                  &apos;s{" "}
                  <strong className="font-mono text-[#52c478]">
                    {formatUsd(selected.personal_split_rem_usd)}
                  </strong>{" "}
                  total equal-split active runway.
                </p>
              </div>
            </div>
          ) : null}

          <div className="mt-5 space-y-2">
            {selected?.slug ? (
              <>
                <Link
                  href={`/scholars/${selected.slug}/funding`}
                  data-keep-light="true"
                  className="block w-full rounded-full bg-white py-2.5 text-center text-xs font-semibold text-neutral-950 transition hover:bg-neutral-200"
                >
                  Open Individual Funding Dossier →
                </Link>
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    href={`/scholars/${selected.slug}`}
                    className="rounded-full border border-white/15 py-2 text-center font-mono text-[11px] text-neutral-300 hover:bg-white/10"
                  >
                    Full 360° Profile ↗
                  </Link>
                  <button
                    type="button"
                    onClick={() =>
                      openAiDrawer({
                        scope: { personSlug: selected.slug || undefined, personName: selected.display_name },
                        prompt: `Compare ${selected.display_name}'s shared consortium awards versus solo PI awards.`,
                      })
                    }
                    className="rounded-full border border-white/15 py-2 text-center font-mono text-[11px] text-[#f06a93] hover:bg-white/10"
                  >
                    ✦ Ask AI
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </aside>
      </div>
    </div>
  );
}
