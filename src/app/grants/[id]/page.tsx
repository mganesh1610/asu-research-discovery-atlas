"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, ExternalLink, Users } from "lucide-react";
import { formatDateShort, formatNumber, formatUsd, getInitials } from "@/lib/format";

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
  team: Array<{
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
  }>;
}

export default function SharedGrantTeamPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<TeamPayload | null>(null);

  useEffect(() => {
    if (!params?.id) return;
    fetch(`/api/grants/${encodeURIComponent(params.id)}/team`)
      .then((r) => r.json())
      .then(setData)
      .catch(() => {});
  }, [params?.id]);

  if (!data?.grant) {
    return <div className="p-8 font-mono text-xs text-neutral-500">Loading Shared Team Roster...</div>;
  }

  const g = data.grant;
  const first = data.team[0];

  return (
    <div className="mx-auto max-w-[1320px] space-y-6">
      <div className="flex items-center justify-between">
        <Link
          href="/funding"
          className="inline-flex items-center gap-1.5 font-mono text-xs text-neutral-600 hover:text-neutral-950"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Dynamic Funding Runway
        </Link>
        <span className="font-mono text-[10px] text-neutral-500">
          get_grant_shared_team_as_of(&apos;{data.asOf}&apos;) · {data.elapsedMs} ms
        </span>
      </div>

      {/* Grant Header */}
      <section className="rounded-2xl border border-black/10 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-widest text-[#0f52ba]">
              <Users className="h-3.5 w-3.5" />
              Glass Blueprint · 11 &amp; 13 Shared Team Roster &amp; Multi-PI Breakdown ({data.team.length} Investigators)
            </div>
            <h1 className="mt-1.5 font-serif text-2xl font-medium text-neutral-950">
              {g.title}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-neutral-600">
              <span>{g.funders.join(", ") || "External Sponsor"}</span>
              <span>· {formatDateShort(g.start_date)} → {formatDateShort(g.end_date)}</span>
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

          <div className="grid grid-cols-3 gap-4 rounded-xl border border-black/10 bg-[#faf9f6] p-4 text-right font-mono tabular-nums">
            <div>
              <div className="text-[10px] uppercase text-neutral-500">Award Ceiling</div>
              <div className="mt-1 text-lg font-semibold text-neutral-900">
                {formatUsd(g.funding_total_usd)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-neutral-500">Est. Remaining</div>
              <div className="mt-1 text-lg font-semibold text-[#1f6b36]">
                {formatUsd(first?.this_grant_remaining_usd ?? 0)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-neutral-500">1/N Equal Share</div>
              <div className="mt-1 text-lg font-semibold text-[#0f52ba]">
                {formatUsd(first?.this_grant_split_rem_usd ?? 0)}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Team Member Breakdown Table */}
      <section className="overflow-x-auto rounded-2xl border border-black/10 bg-white">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-black/10 bg-[#faf9f6] font-mono text-[10px] uppercase tracking-wider text-neutral-500">
              <th className="px-4 py-3">Investigator &amp; Role</th>
              <th className="px-4 py-3 text-right">This Grant (1/N Split)</th>
              <th className="px-4 py-3 text-right">Personal Active Grants</th>
              <th className="px-4 py-3 text-right">Personal 1/N Rem</th>
              <th className="px-4 py-3 text-right">Personal Sole Rem</th>
              <th className="px-4 py-3 text-right">Personal Ended</th>
              <th className="px-4 py-3 text-right">IP / Honors</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.06]">
            {data.team.map((m) => (
              <tr key={`${m.member_order}-${m.display_name}`} className="hover:bg-[#faf9f6]">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#171717] font-mono text-[11px] font-semibold text-white">
                      {getInitials(m.display_name)}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        {m.slug ? (
                          <Link
                            href={`/scholars/${m.slug}`}
                            className="font-semibold text-[#8c1d40] hover:underline"
                          >
                            {m.display_name}
                          </Link>
                        ) : (
                          <span className="font-semibold text-neutral-900">{m.display_name}</span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 font-mono text-[9px] font-semibold ${
                            m.grant_role === "PI"
                              ? "bg-[#8c1d40]/10 text-[#8c1d40]"
                              : "bg-neutral-100 text-neutral-600"
                          }`}
                        >
                          {m.grant_role}
                        </span>
                      </div>
                      <div className="text-[11px] text-neutral-500">{m.primary_org_name}</div>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#0f52ba]">
                  {formatUsd(m.this_grant_split_rem_usd)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">
                  {formatNumber(m.personal_active_grants)}{" "}
                  <span className="text-neutral-400">({m.personal_sole_grants} sole)</span>
                </td>
                <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#1f6b36]">
                  {formatUsd(m.personal_split_rem_usd)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-neutral-800">
                  {formatUsd(m.personal_sole_rem_usd)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-neutral-500">
                  {formatUsd(m.personal_ended_usd)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-neutral-700">
                  {m.skysong_ip_count} IP · {m.fe_awards_count} FE
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
