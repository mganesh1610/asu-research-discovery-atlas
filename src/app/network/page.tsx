"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Award, Network, PlayCircle, Search } from "lucide-react";
import { formatNumber, formatUsd } from "@/lib/format";

interface NetworkNode {
  org_id: string;
  canonical_name: string;
  short_code: string | null;
  is_biodesign_unit: boolean;
  affiliated_researchers: number;
  total_grant_funding_usd: number;
}

interface NetworkEdge {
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
}

interface HonorRow {
  honor_id: string;
  section_type: string;
  faculty_name_raw: string;
  award_title: string;
  award_subtitle: string | null;
  academic_units_raw: string | null;
  award_year: number | null;
  recognition_video_url: string | null;
  scholar_slug: string | null;
}

export default function DarkConstellationAndExcellencePage() {
  const [nodes, setNodes] = useState<NetworkNode[]>([]);
  const [edges, setEdges] = useState<NetworkEdge[]>([]);
  const [honors, setHonors] = useState<HonorRow[]>([]);
  const [honorsTotal, setHonorsTotal] = useState(0);
  const [q, setQ] = useState("");
  const [videosOnly, setVideosOnly] = useState(false);

  useEffect(() => {
    fetch("/api/network")
      .then((r) => r.json())
      .then((d) => {
        setNodes(d.nodes || []);
        setEdges(d.edges || []);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const sp = new URLSearchParams();
    if (q.trim()) sp.set("q", q.trim());
    if (videosOnly) sp.set("videosOnly", "true");
    sp.set("limit", "60");
    fetch(`/api/excellence?${sp.toString()}`)
      .then((r) => r.json())
      .then((d) => {
        setHonors(d.honors || []);
        setHonorsTotal(d.total || 0);
      })
      .catch(() => {});
  }, [q, videosOnly]);

  // Circular constellation layout for top 20 nodes
  const topNodes = nodes.slice(0, 20);
  const posMap = new Map<string, { x: number; y: number; n: NetworkNode }>();
  topNodes.forEach((n, idx) => {
    const angle = (idx / Math.max(1, topNodes.length)) * 2 * Math.PI - Math.PI / 2;
    const rx = n.is_biodesign_unit ? 175 : 275;
    const ry = n.is_biodesign_unit ? 125 : 175;
    posMap.set(n.org_id, { x: 400 + Math.cos(angle) * rx, y: 215 + Math.sin(angle) * ry, n });
  });

  const visibleEdges = edges.filter((e) => posMap.has(e.org_a_id) && posMap.has(e.org_b_id)).slice(0, 35);

  return (
    <div className="mx-auto max-w-[1320px] space-y-6">
      {/* Dark Constellation Canvas (matching Figma 77:4) */}
      <section className="smoked-glass rounded-2xl p-6 text-[#f3f1ec]">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-[#f06a93]">
              <Network className="h-3.5 w-3.5" />
              Glass Blueprint · 03 Dark Constellation &amp; Cross-Unit Corridors
            </div>
            <h1 className="mt-1 font-serif text-3xl font-medium text-white">
              ASU Cross-Unit Research Constellation
            </h1>
            <p className="mt-1 text-xs text-neutral-400">
              Inner emerald ring highlights Biodesign Institute centers; outer rose nodes represent
              ASU schools &amp; colleges connected by verified Pure co-authorships and co-PI grants.
            </p>
          </div>
          <div className="flex items-center gap-4 font-mono text-[11px] text-neutral-400">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#52c478]" /> Biodesign Center
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#f06a93]" /> ASU School / College
            </span>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
          <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0b0c0e] p-2">
            <svg viewBox="0 0 800 430" className="h-[360px] w-full">
              {visibleEdges.map((e, idx) => {
                const a = posMap.get(e.org_a_id)!;
                const b = posMap.get(e.org_b_id)!;
                const w = Math.max(0.8, Math.min(4.2, Math.log10(Math.max(10, e.corridor_weight))));
                return (
                  <line
                    key={idx}
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke={a.n.is_biodesign_unit || b.n.is_biodesign_unit ? "#52c478" : "#f06a93"}
                    strokeOpacity={0.28}
                    strokeWidth={w}
                  />
                );
              })}
              {topNodes.map((n) => {
                const p = posMap.get(n.org_id)!;
                const r = Math.max(7, Math.min(20, 6 + Math.sqrt(n.affiliated_researchers) * 1.1));
                const fill = n.is_biodesign_unit ? "#52c478" : "#f06a93";
                return (
                  <g key={n.org_id}>
                    <circle cx={p.x} cy={p.y} r={r + 4} fill={fill} fillOpacity={0.14} />
                    <circle cx={p.x} cy={p.y} r={r} fill={fill} stroke="#0b0c0e" strokeWidth={1.5} />
                    <text
                      x={p.x}
                      y={p.y - r - 5}
                      textAnchor="middle"
                      fill="#e5e5e5"
                      fontSize="9.5"
                      fontFamily="monospace"
                    >
                      {n.short_code || n.canonical_name.slice(0, 14)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="space-y-2 overflow-y-auto rounded-2xl border border-white/10 bg-white/[0.03] p-4 max-h-[378px]">
            <div className="font-mono text-[10px] uppercase tracking-wider text-neutral-400">
              Strongest Institutional Corridors
            </div>
            {edges.slice(0, 14).map((e, i) => (
              <div
                key={i}
                className="flex items-center justify-between gap-2 border-b border-white/5 pb-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-white">
                    {e.org_a_code || e.org_a_name.slice(0, 18)} ↔{" "}
                    {e.org_b_code || e.org_b_name.slice(0, 18)}
                  </div>
                  <div className="font-mono text-[10px] text-neutral-400">
                    {e.collaborator_pairs} pairs · {e.shared_grants} grants
                  </div>
                </div>
                <span className="shrink-0 font-mono text-xs font-semibold text-[#f06a93]">
                  {formatNumber(e.shared_publications)} pubs
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ASU Faculty Excellence Hall & Spotlight Videos */}
      <section id="excellence" className="rounded-2xl border border-black/10 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#1f6b36]">
              <Award className="h-3.5 w-3.5" />
              ASU Faculty Excellence Hall · Public Portal Capture (2026-12-02)
            </div>
            <h2 className="mt-1 font-serif text-2xl font-medium text-neutral-950">
              National Academies, Prestigious Honors &amp; Spotlight Videos
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-full border border-black/10 bg-[#faf9f6] px-3 py-1.5">
              <Search className="h-3.5 w-3.5 text-neutral-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search NSF CAREER, AAAS, NAE, scholar..."
                className="w-52 bg-transparent text-xs outline-none"
              />
            </div>
            <button
              onClick={() => setVideosOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-xs transition ${
                videosOnly
                  ? "border-[#8c1d40] bg-[#8c1d40] text-white"
                  : "border-black/10 bg-[#faf9f6] text-neutral-700"
              }`}
            >
              <PlayCircle className="h-3.5 w-3.5" />
              Videos Only ({videosOnly ? honorsTotal : "99"})
            </button>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {honors.slice(0, 36).map((h) => (
            <div
              key={h.honor_id}
              className="flex flex-col justify-between rounded-xl border border-black/[0.08] bg-[#faf9f6] p-3.5 text-xs"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  {h.scholar_slug ? (
                    <Link
                      href={`/scholars/${h.scholar_slug}`}
                      className="font-semibold text-[#8c1d40] hover:underline"
                    >
                      {h.faculty_name_raw}
                    </Link>
                  ) : (
                    <span className="font-semibold text-neutral-900">{h.faculty_name_raw}</span>
                  )}
                  <span className="shrink-0 font-mono text-[10px] text-neutral-500">
                    {h.award_year || "n.d."}
                  </span>
                </div>
                <div className="mt-1 font-medium text-neutral-800">{h.award_title}</div>
                {h.academic_units_raw ? (
                  <div className="mt-0.5 truncate text-[11px] text-neutral-500">
                    {h.academic_units_raw}
                  </div>
                ) : null}
              </div>
              {h.recognition_video_url ? (
                <a
                  href={h.recognition_video_url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2.5 inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-[#8c1d40] hover:underline"
                >
                  <PlayCircle className="h-3.5 w-3.5" />
                  Watch Spotlight Video →
                </a>
              ) : null}
            </div>
          ))}
        </div>

        {/* Unit summary strip */}
        <div className="border-t border-black/10 pt-3 font-mono text-[10px] text-neutral-500 flex justify-between">
          <span>Showing {honors.length} of {formatNumber(honorsTotal)} public awards</span>
          <span>Top unit funding: {nodes[0] ? `${nodes[0].canonical_name} (${formatUsd(nodes[0].total_grant_funding_usd)})` : ""}</span>
        </div>
      </section>
    </div>
  );
}
