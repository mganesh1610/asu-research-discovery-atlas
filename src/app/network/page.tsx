"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Award, Check, Copy, Network, PlayCircle, Search, Sparkles } from "lucide-react";
import { useAtlasUi } from "@/components/atlas-shell";
import { cleanOrgLabel, formatNumber, formatUsd } from "@/lib/format";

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
  const { openAiDrawer } = useAtlasUi();
  const [nodes, setNodes] = useState<NetworkNode[]>([]);
  const [edges, setEdges] = useState<NetworkEdge[]>([]);
  const [selectedEdgeIdx, setSelectedEdgeIdx] = useState(0);
  const [copiedSql, setCopiedSql] = useState(false);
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

  // Balanced dual-ring constellation: top 7 Biodesign centers (inner ring) + top 13 ASU schools (outer ring)
  const bioNodes = nodes.filter((n) => n.is_biodesign_unit).slice(0, 7);
  const nonBioNodes = nodes.filter((n) => !n.is_biodesign_unit).slice(0, 13);
  const posMap = new Map<string, { x: number; y: number; n: NetworkNode }>();

  bioNodes.forEach((n, idx) => {
    const angle = (idx / Math.max(1, bioNodes.length)) * 2 * Math.PI - Math.PI / 2;
    posMap.set(n.org_id, {
      x: 400 + Math.cos(angle) * 145,
      y: 215 + Math.sin(angle) * 100,
      n,
    });
  });

  nonBioNodes.forEach((n, idx) => {
    const angle = (idx / Math.max(1, nonBioNodes.length)) * 2 * Math.PI - Math.PI / 2;
    posMap.set(n.org_id, {
      x: 400 + Math.cos(angle) * 290,
      y: 215 + Math.sin(angle) * 172,
      n,
    });
  });

  const constellationNodes = [...bioNodes, ...nonBioNodes];
  const visibleEdges = edges
    .filter((e) => posMap.has(e.org_a_id) && posMap.has(e.org_b_id))
    .slice(0, 32);

  const activeEdge = edges[selectedEdgeIdx] || edges[0] || null;
  const activeSql = activeEdge
    ? `SELECT * FROM public_atlas.mv_unit_collaboration_edges WHERE shared_publications = ${activeEdge.shared_publications} LIMIT 5;`
    : "SELECT * FROM public_atlas.mv_unit_collaboration_edges ORDER BY shared_publications DESC LIMIT 10;";
  const spotlightHonor = honors.find((h) => Boolean(h.recognition_video_url)) || null;

  return (
    <div className="mx-auto max-w-[1320px] space-y-6">
      {/* Dark Constellation Canvas (matching Figma 77:4) */}
      <section className="smoked-glass rounded-2xl p-6 text-[#f3f1ec]">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-[#f06a93]">
              <Network className="h-3.5 w-3.5" />
              322 ASU Units · Verified Elsevier Pure Co-Authorship &amp; Co-PI Chords (2026-10-08)
            </div>
            <h1 className="mt-1 font-serif text-3xl font-medium text-white">
              Cross-Unit Research Constellation
            </h1>
            <p className="mt-1 text-xs text-neutral-400">
              Every curved chord represents verified cross-unit co-publications and shared grants.
              Select any corridor on the right to inspect SQL metrics or analyze in Atlas AI.
            </p>
          </div>
          <div className="flex items-center gap-4 font-mono text-[11px] text-neutral-400">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#52c478]" /> Biodesign Center ({bioNodes.length} shown)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#f06a93]" /> ASU School / Institute
            </span>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
          <div className="space-y-4">
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0b0c0e] p-2">
              <svg viewBox="0 0 800 430" className="h-[360px] w-full">
                {/* Subtle orbital guide rings */}
                <ellipse
                  cx={400}
                  cy={215}
                  rx={145}
                  ry={100}
                  fill="none"
                  stroke="rgba(82,196,120,0.12)"
                  strokeDasharray="3 4"
                />
                <ellipse
                  cx={400}
                  cy={215}
                  rx={290}
                  ry={172}
                  fill="none"
                  stroke="rgba(255,255,255,0.07)"
                />

                {/* Quadratic Bezier Chords */}
                {visibleEdges.map((e, idx) => {
                  const a = posMap.get(e.org_a_id)!;
                  const b = posMap.get(e.org_b_id)!;
                  const isHighlighted =
                    activeEdge &&
                    e.org_a_id === activeEdge.org_a_id &&
                    e.org_b_id === activeEdge.org_b_id;
                  const w = isHighlighted
                    ? 3.8
                    : Math.max(0.9, Math.min(3.2, Math.log10(Math.max(10, e.corridor_weight))));
                  const stroke =
                    a.n.is_biodesign_unit || b.n.is_biodesign_unit ? "#52c478" : "#f06a93";
                  return (
                    <path
                      key={idx}
                      d={`M ${a.x} ${a.y} Q 400 215 ${b.x} ${b.y}`}
                      fill="none"
                      stroke={stroke}
                      strokeOpacity={isHighlighted ? 0.9 : 0.28}
                      strokeWidth={w}
                    />
                  );
                })}

                {/* Constellation Nodes */}
                {constellationNodes.map((n) => {
                  const p = posMap.get(n.org_id)!;
                  const r = Math.max(
                    6.5,
                    Math.min(17, 5.5 + Math.sqrt(n.affiliated_researchers) * 0.95)
                  );
                  const fill = n.is_biodesign_unit ? "#52c478" : "#f06a93";
                  return (
                    <g key={n.org_id}>
                      <circle cx={p.x} cy={p.y} r={r + 4} fill={fill} fillOpacity={0.16} />
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={r}
                        fill={fill}
                        stroke="#0b0c0e"
                        strokeWidth={1.5}
                      />
                      <text
                        x={p.x}
                        y={p.y - r - 5}
                        textAnchor="middle"
                        fill="#ebe8e0"
                        fontSize="9.5"
                        fontFamily="monospace"
                      >
                        {cleanOrgLabel(n.canonical_name, n.short_code, 16)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Active Corridor Inspector Card (matching Figma 77:4 bottom-left) */}
            {activeEdge ? (
              <div className="rounded-2xl border border-white/12 bg-white/[0.04] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-mono text-[10px] uppercase tracking-wider text-[#f06a93]">
                      Active Corridor · Selected Institutional Bridge
                    </div>
                    <div className="mt-0.5 text-sm font-semibold text-white">
                      {cleanOrgLabel(activeEdge.org_a_name, activeEdge.org_a_code, 30)} ×{" "}
                      {cleanOrgLabel(activeEdge.org_b_name, activeEdge.org_b_code, 30)}
                    </div>
                    <div className="mt-0.5 text-xs text-neutral-400">
                      {formatNumber(activeEdge.shared_publications)} verified co-publications across{" "}
                      {formatNumber(activeEdge.collaborator_pairs)} faculty pairs ·{" "}
                      {formatNumber(activeEdge.shared_grants)} shared grants
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      openAiDrawer({
                        prompt: `Identify top collaborating PIs, shared federal grants, and joint Skysong IP between "${activeEdge.org_a_name}" and "${activeEdge.org_b_name}".`,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#f06a93] px-4 py-2 text-xs font-semibold text-[#111214] transition hover:bg-[#ff85aa]"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Analyze in AI →
                  </button>
                </div>

                <div className="mt-3 flex items-center justify-between rounded-lg border border-white/10 bg-black/55 px-3 py-1.5 font-mono text-[10.5px] text-[#52c478]">
                  <span className="truncate">{activeSql}</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(activeSql);
                      setCopiedSql(true);
                      setTimeout(() => setCopiedSql(false), 1500);
                    }}
                    className="ml-2 inline-flex shrink-0 items-center gap-1 text-[10px] uppercase text-neutral-300 hover:text-white"
                  >
                    {copiedSql ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedSql ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
            ) : null}
          </div>

          <div className="space-y-1.5 overflow-y-auto rounded-2xl border border-white/10 bg-white/[0.03] p-4 max-h-[505px]">
            <div className="mb-2 font-mono text-[10px] uppercase tracking-wider text-neutral-400">
              Strongest Institutional Corridors (Click to Inspect)
            </div>
            {edges.slice(0, 16).map((e, i) => {
              const selected = i === selectedEdgeIdx;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => setSelectedEdgeIdx(i)}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                    selected
                      ? "border-[#f06a93]/50 bg-[#f06a93]/12"
                      : "border-transparent border-b-white/5 hover:bg-white/[0.05]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-white">
                      {cleanOrgLabel(e.org_a_name, e.org_a_code, 20)} ↔{" "}
                      {cleanOrgLabel(e.org_b_name, e.org_b_code, 20)}
                    </div>
                    <div className="font-mono text-[10px] text-neutral-400">
                      {e.collaborator_pairs} pairs · {e.shared_grants} grants
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-semibold text-[#f06a93]">
                    {formatNumber(e.shared_publications)} pubs
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ASU Faculty Excellence Hall & Spotlight Video Hero (matching Figma 77:4 right pane) */}
      <section id="excellence" className="rounded-2xl border border-black/10 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#1f6b36]">
              <Award className="h-3.5 w-3.5" />
              ASU Faculty Excellence Hall · Public Portal Capture (2026-12-02)
            </div>
            <h2 className="mt-1 font-serif text-2xl font-medium text-neutral-950">
              National Academies, Prestigious Honors &amp; 99 Spotlight Videos
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-full border border-black/10 bg-[#faf9f6] px-3.5 py-1.5">
              <Search className="h-3.5 w-3.5 text-neutral-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search NSF CAREER, AAAS, NAE, scholar..."
                className="w-60 bg-transparent text-xs outline-none"
              />
            </div>
            <button
              type="button"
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

        {/* Spotlight Video Feature Banner (Figma 77:4) */}
        {spotlightHonor ? (
          <div className="smoked-glass flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5 text-[#f3f1ec]">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#f06a93]">
                <PlayCircle className="h-3 w-3" /> Spotlight Recognition Video
              </span>
              <div className="font-serif text-xl font-medium text-white">
                {spotlightHonor.faculty_name_raw} · {spotlightHonor.award_title}
              </div>
              <div className="text-xs text-neutral-400">
                {spotlightHonor.academic_units_raw || "Arizona State University"}{" "}
                {spotlightHonor.award_year ? `· ${spotlightHonor.award_year}` : ""}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {spotlightHonor.scholar_slug ? (
                <Link
                  href={`/scholars/${spotlightHonor.scholar_slug}`}
                  className="rounded-full border border-white/15 px-3.5 py-2 font-mono text-xs text-neutral-200 hover:bg-white/10"
                >
                  Open 360° Dossier
                </Link>
              ) : null}
              <a
                href={spotlightHonor.recognition_video_url!}
                target="_blank"
                rel="noreferrer"
                data-keep-light="true"
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-neutral-950 hover:bg-neutral-200"
              >
                <PlayCircle className="h-4 w-4 text-[#8c1d40]" />
                Watch Recognition Video ↗
              </a>
            </div>
          </div>
        ) : null}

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

        <div className="flex justify-between border-t border-black/10 pt-3 font-mono text-[10px] text-neutral-500">
          <span>Showing {honors.length} of {formatNumber(honorsTotal)} public awards</span>
          <span>
            Top unit funding:{" "}
            {nodes[0]
              ? `${cleanOrgLabel(nodes[0].canonical_name, nodes[0].short_code, 34)} (${formatUsd(nodes[0].total_grant_funding_usd)})`
              : ""}
          </span>
        </div>
      </section>
    </div>
  );
}
