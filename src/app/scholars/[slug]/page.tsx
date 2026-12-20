"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  ExternalLink,
  Sparkles,
  Users,
  PlayCircle,
  Shield,
  BookOpen,
} from "lucide-react";
import { useAtlasUi } from "@/components/atlas-shell";
import { SourcePill, StatusDot } from "@/components/blueprint-primitives";
import {
  formatCompact,
  formatDateShort,
  formatNumber,
  formatUsd,
  getInitials,
  matchStatusMeta,
} from "@/lib/format";

interface DossierPayload {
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
    pure_profile_url: string | null;
    scopus_url: string | null;
    bio_personal_text: string | null;
    bio_overview_text: string | null;
    display_citations: number;
    display_h_index: number;
    publications_count: number;
    grants_count: number;
    active_grants_count: number;
    total_grant_funding_usd: number;
    technologies_count: number;
    fe_awards_count: number;
  };
  fundingRunway: {
    total_awarded_usd: number;
    ended_awarded_usd: number;
    active_awarded_usd: number;
    active_elapsed_usd: number;
    est_remaining_usd: number;
    active_grants_count: number;
    ended_grants_count: number;
  } | null;
  fundingPortfolio: Array<{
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
  }>;
  publications: Array<{
    publication_id: string;
    title: string;
    pub_year: number | null;
    journal_name: string | null;
    doi: string | null;
    publication_url: string | null;
    scopus_citations: number | null;
    authors_display: string | null;
  }>;
  technologies: Array<{
    technology_id: string;
    case_id: string;
    title: string;
    published_date: string | null;
    source_url: string;
    licensing_officer: string | null;
    licensing_email: string | null;
    categories: string[];
    linked_pure_papers: number;
    match_status: string;
  }>;
  honors: Array<{
    honor_id: string;
    award_title: string;
    award_subtitle: string | null;
    award_year: number | null;
    recognition_video_url: string | null;
    match_status: string;
    source_page_url: string | null;
  }>;
  concepts: Array<{ term: string; category: string; weight_pct: number }>;
  collaborators: Array<{
    collaborator_id: string;
    slug: string;
    display_name: string;
    primary_org_name: string | null;
    co_publications: number;
    co_grants: number;
    co_technologies: number;
    is_cross_unit: boolean;
  }>;
  aiBriefs: Array<{
    audience: string;
    tldr_one_sentence: string;
    overview_100w: string;
    expanded_300w: string;
    model_name: string;
  }>;
  recommendedPartners: Array<{
    person_id: string;
    slug: string;
    display_name: string;
    primary_org_name: string | null;
    primary_org_code: string | null;
    semantic_affinity: number;
    shared_signals: string[];
  }>;
}

const AUDIENCE_LABELS: Record<string, string> = {
  scientists: "Scientists",
  students: "Students",
  industry_licensing: "Industry / IP",
  executive_brief: "Executive",
  general_public: "Public",
};

export default function ScholarDossierPage() {
  const params = useParams<{ slug: string }>();
  const { openAiDrawer } = useAtlasUi();
  const [data, setData] = useState<DossierPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [audience, setAudience] = useState("scientists");

  useEffect(() => {
    if (!params?.slug) return;
    fetch(`/api/researchers/${encodeURIComponent(params.slug)}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Not found");
        setData(d);
      })
      .catch((e) => setError(e.message));
  }, [params?.slug]);

  if (error) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-black/10 bg-white p-8 text-center">
        <p className="text-sm text-neutral-600">{error}</p>
        <Link href="/scholars" className="mt-3 inline-block font-mono text-xs text-[#8c1d40] underline">
          ← Back to Scholars
        </Link>
      </div>
    );
  }

  if (!data) {
    return <div className="p-8 font-mono text-xs text-neutral-500">Loading Scholar 360° Public Dossier...</div>;
  }

  const s = data.scholar;
  const r = data.fundingRunway;
  const activeBrief = data.aiBriefs.find((b) => b.audience === audience) || data.aiBriefs[0];

  return (
    <div className="mx-auto max-w-[1320px] space-y-6">
      {/* Top breadcrumb + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/scholars"
          className="inline-flex items-center gap-1.5 font-mono text-xs text-neutral-600 hover:text-neutral-950"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Scholars Directory
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10px] text-neutral-400">
            Dossier query: {data.elapsedMs} ms
          </span>
          <button
            onClick={() =>
              openAiDrawer({
                scope: {
                  personId: s.person_id,
                  personSlug: s.slug,
                  personName: s.display_name,
                  asOfDate: data.asOf,
                },
                prompt: `Summarize ${s.display_name}'s active federal funding runway, licensable Skysong IP, and top research themes using public records.`,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-full bg-[#111214] px-4 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-[#8c1d40]"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#f06a93]" />
            Ask Smoked Glass AI about {s.display_name.split(" ")[0]}
          </button>
        </div>
      </div>

      {/* Scholar Dossier Header Card (matching Figma 76:4) */}
      <section className="rounded-2xl border border-black/10 bg-white">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-black/10 p-6">
          <div className="flex items-start gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[#171717] font-mono text-xl font-semibold text-white">
              {getInitials(s.display_name)}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-serif text-3xl font-medium tracking-tight text-neutral-950">
                  {s.display_name}
                </h1>
                {s.is_biodesign_unit ? (
                  <span className="rounded-full bg-[#1f6b36]/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#1f6b36]">
                    Biodesign Institute
                  </span>
                ) : null}
              </div>
              <p className="mt-1 text-sm text-neutral-600">
                {s.primary_title || "ASU Faculty"} · {s.primary_org_name || "Arizona State University"}
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <SourcePill source="asu_pure" captured="2026-10-08" />
                {s.technologies_count > 0 ? (
                  <SourcePill source="skysong_innovations" captured="2026-12-02" />
                ) : null}
                {s.fe_awards_count > 0 ? (
                  <SourcePill source="asu_faculty_excellence" captured="2026-12-02" />
                ) : null}
                {s.pure_profile_url ? (
                  <a
                    href={s.pure_profile_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[10px] text-neutral-500 hover:text-[#8c1d40]"
                  >
                    Pure Profile <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {/* 5-Column KPI Strip */}
        <div className="grid grid-cols-2 border-b border-black/10 md:grid-cols-5">
          <div className="blueprint-cell border-b border-r border-black/10 p-4 md:border-b-0">
            <div className="font-mono text-2xl font-semibold tabular-nums text-[#8c1d40]">
              {formatUsd(s.total_grant_funding_usd)}
            </div>
            <div className="mt-0.5 font-mono text-[10px] uppercase text-neutral-500">
              {s.grants_count} Pure Grants
            </div>
          </div>
          <div className="blueprint-cell border-b border-r border-black/10 p-4 md:border-b-0">
            <div className="font-mono text-2xl font-semibold tabular-nums text-[#1f6b36]">
              {formatUsd(r?.est_remaining_usd ?? 0)}
            </div>
            <div className="mt-0.5 font-mono text-[10px] uppercase text-neutral-500">
              Est. Remaining ({r?.active_grants_count ?? 0} Active)
            </div>
          </div>
          <div className="blueprint-cell border-r border-black/10 p-4">
            <div className="font-mono text-2xl font-semibold tabular-nums text-[#0f52ba]">
              {s.technologies_count}
            </div>
            <div className="mt-0.5 font-mono text-[10px] uppercase text-neutral-500">
              Skysong IP Cases
            </div>
          </div>
          <div className="blueprint-cell border-r border-black/10 p-4">
            <div className="font-mono text-2xl font-semibold tabular-nums text-neutral-900">
              {formatNumber(s.publications_count)}
            </div>
            <div className="mt-0.5 font-mono text-[10px] uppercase text-neutral-500">
              {formatCompact(s.display_citations)} Cites · h={s.display_h_index}
            </div>
          </div>
          <div className="blueprint-cell p-4">
            <div className="font-mono text-2xl font-semibold tabular-nums text-[#1f6b36]">
              {s.fe_awards_count}
            </div>
            <div className="mt-0.5 font-mono text-[10px] uppercase text-neutral-500">
              Excellence Honors
            </div>
          </div>
        </div>

        {/* Audience-Adaptive AI Research Brief (Precomputed <10ms or Live Trigger) */}
        {data.aiBriefs.length > 0 && activeBrief ? (
          <div className="border-b border-black/10 bg-[#faf9f6] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#8c1d40]">
                <Sparkles className="h-3.5 w-3.5" />
                Precomputed Audience-Adaptive AI Brief · {activeBrief.model_name}
              </div>
              <div className="flex flex-wrap gap-1">
                {Object.entries(AUDIENCE_LABELS).map(([k, lbl]) => (
                  <button
                    key={k}
                    onClick={() => setAudience(k)}
                    className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] transition ${
                      audience === k
                        ? "bg-[#171717] text-white"
                        : "bg-white text-neutral-600 hover:bg-neutral-200"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
            <p className="mt-2.5 text-sm font-medium text-neutral-900">
              {activeBrief.tldr_one_sentence}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-neutral-600">
              {activeBrief.overview_100w}
            </p>
          </div>
        ) : null}

        {/* 01 — Sponsored Funding & Active Federal Grants (with Shared Team Drill-down!) */}
        <div className="border-b border-black/10 p-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#8c1d40]">
              01 · Sponsored Funding &amp; Dynamic Runway (As of {data.asOf})
            </h2>
            {r ? (
              <div className="font-mono text-[11px] tabular-nums text-neutral-600">
                Ended {formatUsd(r.ended_awarded_usd)} ({r.ended_grants_count}) · Active{" "}
                {formatUsd(r.active_awarded_usd)} ·{" "}
                <span className="font-semibold text-[#1f6b36]">
                  Est. Rem {formatUsd(r.est_remaining_usd)}
                </span>
              </div>
            ) : null}
          </div>

          <div className="divide-y divide-black/[0.06]">
            {data.fundingPortfolio.slice(0, 12).map((g) => (
              <div
                key={g.grant_id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/grants/${g.grant_id}`}
                      className="font-medium text-neutral-900 hover:text-[#8c1d40] hover:underline"
                    >
                      {g.grant_title}
                    </Link>
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[9px] uppercase ${
                        g.funding_bucket === "active"
                          ? "bg-[#1f6b36]/10 text-[#1f6b36]"
                          : "bg-neutral-100 text-neutral-500"
                      }`}
                    >
                      {g.funding_bucket}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-neutral-500">
                    <span>{g.primary_funder}</span>
                    <span>· Role: {g.scholar_role}</span>
                    <span>
                      · {formatDateShort(g.start_date)} → {formatDateShort(g.end_date)}
                    </span>
                    {g.team_size > 1 ? (
                      <Link
                        href={`/grants/${g.grant_id}`}
                        className="inline-flex items-center gap-1 rounded-full border border-[#0f52ba]/25 bg-[#0f52ba]/[0.06] px-2 py-0.5 font-mono text-[10px] font-medium text-[#0f52ba] hover:bg-[#0f52ba]/15"
                      >
                        <Users className="h-3 w-3" />
                        Shared Team ({g.team_size} PIs) →
                      </Link>
                    ) : (
                      <span className="font-mono text-[10px] text-neutral-400">Sole PI</span>
                    )}
                  </div>
                </div>
                <div className="shrink-0 text-right font-mono tabular-nums">
                  <div className="font-semibold text-neutral-900">
                    {formatUsd(g.award_total_usd)}
                  </div>
                  {g.funding_bucket === "active" ? (
                    <div className="text-[10px] text-[#1f6b36]">
                      Rem {formatUsd(g.est_remaining_usd)} ({g.remaining_pct}%)
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
            {data.fundingPortfolio.length === 0 ? (
              <p className="py-3 text-xs text-neutral-500">No dated Pure grant awards on record.</p>
            ) : null}
          </div>
        </div>

        {/* 02 Skysong IP & 03 Faculty Excellence Honors (2-Column Grid) */}
        <div className="grid border-b border-black/10 lg:grid-cols-2">
          <div className="blueprint-cell border-b border-black/10 p-6 lg:border-b-0 lg:border-r">
            <h2 className="mb-3 flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-widest text-[#0f52ba]">
              <Shield className="h-3.5 w-3.5" />
              02 · Skysong Innovations IP ({data.technologies.length})
            </h2>
            <div className="space-y-3">
              {data.technologies.slice(0, 8).map((t) => {
                const ms = matchStatusMeta(t.match_status);
                return (
                  <div key={t.technology_id} className="space-y-1 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <a
                        href={t.source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-neutral-900 hover:text-[#0f52ba] hover:underline"
                      >
                        <span className="mr-2 font-mono text-[11px] font-semibold text-[#0f52ba]">
                          {t.case_id}
                        </span>
                        {t.title}
                      </a>
                      <span className="shrink-0 font-mono text-[10px] text-[#1f6b36]">
                        LICENSABLE
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-neutral-500">
                      <StatusDot tone={ms.tone} label={ms.label} />
                      {t.licensing_officer ? <span>· Licensing: {t.licensing_officer}</span> : null}
                      {t.linked_pure_papers > 0 ? (
                        <span>· {t.linked_pure_papers} linked Pure papers</span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
              {data.technologies.length === 0 ? (
                <p className="text-xs text-neutral-500">No public Skysong IP disclosures matched.</p>
              ) : null}
            </div>
          </div>

          <div className="blueprint-cell p-6">
            <h2 className="mb-3 font-mono text-xs font-semibold uppercase tracking-widest text-[#1f6b36]">
              03 · Academies &amp; Faculty Excellence Honors ({data.honors.length})
            </h2>
            <div className="space-y-3">
              {data.honors.slice(0, 8).map((h) => (
                <div key={h.honor_id} className="flex items-start justify-between gap-2 text-xs">
                  <div>
                    <div className="font-medium text-neutral-900">{h.award_title}</div>
                    <div className="text-[11px] text-neutral-500">
                      {h.award_year || "n.d."} {h.award_subtitle ? `· ${h.award_subtitle}` : ""}
                    </div>
                  </div>
                  {h.recognition_video_url ? (
                    <a
                      href={h.recognition_video_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#8c1d40]/10 px-2.5 py-0.5 font-mono text-[10px] font-medium text-[#8c1d40] hover:bg-[#8c1d40]/20"
                    >
                      <PlayCircle className="h-3 w-3" /> Video
                    </a>
                  ) : null}
                </div>
              ))}
              {data.honors.length === 0 ? (
                <p className="text-xs text-neutral-500">No ASU Faculty Excellence portal records matched.</p>
              ) : null}
            </div>
          </div>
        </div>

        {/* 04 Collaborators + Semantic Partner Recommendations + Fingerprints */}
        <div className="grid border-b border-black/10 lg:grid-cols-2">
          <div className="blueprint-cell border-b border-black/10 p-6 lg:border-b-0 lg:border-r">
            <h2 className="mb-3 font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
              04 · Co-Author &amp; Co-PI Ego-Network ({data.collaborators.length})
            </h2>
            <div className="flex flex-wrap gap-2">
              {data.collaborators.slice(0, 14).map((c) => (
                <Link
                  key={c.collaborator_id}
                  href={`/scholars/${c.slug}`}
                  className="inline-flex items-center gap-2 rounded-full border border-black/10 bg-[#faf9f6] px-3 py-1.5 text-xs transition hover:border-[#8c1d40]/40 hover:bg-white"
                >
                  <span className="font-medium text-neutral-900">{c.display_name}</span>
                  <span className="font-mono text-[10px] text-[#8c1d40]">
                    {c.co_publications}p · {c.co_grants}g
                  </span>
                </Link>
              ))}
            </div>
            {data.recommendedPartners.length > 0 ? (
              <div className="mt-4 border-t border-black/[0.06] pt-4">
                <div className="mb-2 font-mono text-[10px] uppercase tracking-wider text-[#0f52ba]">
                  Untapped Cross-Unit Semantic Partners (pgvector cosine)
                </div>
                <div className="space-y-1.5">
                  {data.recommendedPartners.slice(0, 4).map((rp) => (
                    <Link
                      key={rp.person_id}
                      href={`/scholars/${rp.slug}`}
                      className="flex items-center justify-between text-xs hover:text-[#8c1d40]"
                    >
                      <span className="truncate font-medium">
                        {rp.display_name}{" "}
                        <span className="font-normal text-neutral-500">
                          · {rp.primary_org_code || rp.primary_org_name}
                        </span>
                      </span>
                      <span className="font-mono text-[10px] text-[#1f6b36]">
                        {Math.round(rp.semantic_affinity * 100)}% fit
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <div className="blueprint-cell p-6">
            <h2 className="mb-3 font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
              05 · Elsevier Fingerprint Concepts
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {data.concepts.map((c, idx) => (
                <span
                  key={`${c.term}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-[#faf9f6] px-2.5 py-1 text-[11px] text-neutral-800"
                >
                  <span>{c.term}</span>
                  <span className="font-mono text-[9px] text-neutral-400">
                    {Math.round(c.weight_pct || 0)}%
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* 06 Top Cited Public Works */}
        <div className="p-6">
          <h2 className="mb-3 flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-widest text-neutral-800">
            <BookOpen className="h-3.5 w-3.5 text-[#8c1d40]" />
            06 · Top Cited Public Works ({formatNumber(s.publications_count)} Pure)
          </h2>
          <div className="divide-y divide-black/[0.06]">
            {data.publications.slice(0, 12).map((p) => (
              <div
                key={p.publication_id}
                className="flex items-start justify-between gap-4 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <a
                    href={p.doi ? `https://doi.org/${p.doi}` : p.publication_url || "#"}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-neutral-900 hover:text-[#8c1d40] hover:underline"
                  >
                    {p.title}
                  </a>
                  <div className="mt-0.5 text-[11px] text-neutral-500">
                    {p.journal_name || "Scholarly Work"} ({p.pub_year || "n.d."})
                    {p.doi ? <span className="ml-2 font-mono text-[10px]">doi:{p.doi}</span> : null}
                  </div>
                </div>
                <span className="shrink-0 font-mono font-semibold tabular-nums text-neutral-800">
                  {p.scopus_citations !== null ? `${formatNumber(p.scopus_citations)} cites` : "—"}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
