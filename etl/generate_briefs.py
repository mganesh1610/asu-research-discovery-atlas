#!/usr/bin/env python3
"""
Precomputes 5-audience researcher briefs (`ai_copilot.person_ai_summaries`)
for top/featured ASU scholars via our Cloudflare Worker Gemini proxy
(real GEMINI_API_KEY never touches this Mac).
Enables <10 ms, $0 repeat renders on Scholar 360° Dossier pages.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import time
from pathlib import Path

import httpx
import psycopg

AUDIENCES = [
    ("scientists", "Technical scientific synthesis: core mechanisms, models, methods, key findings, and open limitations."),
    ("students", "Accessible for graduate/undergraduate students: clear definitions of key terms and why this lab's research matters."),
    ("industry_licensing", "Commercialization & partnership angle: translational readiness, Skysong IP, potential industry applications."),
    ("executive_brief", "Concise university leadership overview: strategic impact, cross-unit reach, funding trajectory, with clear scope caveats."),
    ("general_public", "Clear everyday language for community readers with zero jargon."),
]


def load_env(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in path.read_text().splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.strip().split("=", 1)
            out[k] = v
    return out


def generate_all_audiences(client: httpx.Client, proxy_url: str, token: str, model: str, dossier_text: str) -> list[dict]:
    prompt = f"""You are the ASU Public Research Discovery Atlas editorial synthesis engine.
Based STRICTLY on the public ASU Pure / Skysong / Faculty Excellence evidence below (never invent facts, numbers, or citations), return a valid JSON array of exactly 5 objects—one for each audience key:
  "scientists", "students", "industry_licensing", "executive_brief", "general_public".

Each object MUST have:
  - "audience": one of the 5 keys above
  - "tldr_one_sentence": 1 crisp sentence (max 30 words)
  - "overview_100w": ~80-110 words
  - "expanded_300w": ~220-300 words grounded in the listed papers/grants/technologies
  - "themes": array of 2-3 objects {{"theme": "...", "methods": "...", "findings": "..."}}

PUBLIC EVIDENCE:
{dossier_text}
"""
    r = client.post(
        f"{proxy_url}/v1beta/models/{model}:generateContent",
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "User-Agent": "asu-research-atlas/1.0",
        },
        json={
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {
                "temperature": 0.2,
                "responseMimeType": "application/json",
            },
        },
        timeout=90.0,
    )
    r.raise_for_status()
    data = r.json()
    raw = data["candidates"][0]["content"]["parts"][0]["text"]
    parsed = json.loads(raw)
    if isinstance(parsed, dict) and "summaries" in parsed:
        parsed = parsed["summaries"]
    return parsed


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--env", choices=["dev", "staging"], default="dev")
    parser.add_argument("--limit", type=int, default=12, help="Number of featured/top scholars to precompute")
    args = parser.parse_args()

    atlas_root = Path(__file__).resolve().parents[1]
    env_file = atlas_root / (".env.staging.local" if args.env == "staging" else ".env.local")
    cfg = load_env(env_file)
    db_url = cfg["DATABASE_URL_ADMIN"]
    proxy_url = cfg["GEMINI_PROXY_URL"]
    token = cfg["GEMINI_PROXY_TOKEN"]
    model = cfg.get("GEMINI_CHAT_MODEL", "gemini-3.5-flash")

    with psycopg.connect(db_url) as conn, conn.cursor() as cur, httpx.Client() as client:
        # Prioritize featured Biodesign & top-funded / top-cited scholars (including Vel Murugan, Hao Yan, Jeffrey Kordower, etc.)
        cur.execute(
            """
            SELECT d.person_id::text, d.slug, d.display_name, d.primary_title, d.primary_org_name,
                   d.display_citations, d.display_h_index, d.publications_count, d.grants_count,
                   d.total_grant_funding_usd, d.technologies_count, d.fe_awards_count,
                   d.top_fingerprint_terms, p.bio_personal_text, p.bio_overview_text
            FROM public_atlas.mv_researcher_directory d
            JOIN public_atlas.people p ON p.person_id = d.person_id
            ORDER BY
              CASE WHEN d.slug IN ('vel-murugan', 'hao-yan', 'jeffrey-kordower', 'joshua-labaer', 'stephen-johnston') THEN 0 ELSE 1 END,
              (d.is_biodesign_unit AND d.technologies_count > 0) DESC,
              d.total_grant_funding_usd DESC,
              d.display_citations DESC
            LIMIT %s
            """,
            (args.limit,),
        )
        scholars = cur.fetchall()
        print(f"[{args.env}] Generating 5-audience AI briefs for {len(scholars)} featured scholars using {model}...")

        for row in scholars:
            pid, slug, name, title, org, cit, hidx, pubs, grants, fund, techs, fe, terms, bio1, bio2 = row

            # Pull top recent papers, grants, and Skysong techs for grounding
            cur.execute(
                """
                SELECT p.pub_year, p.title, p.journal_name, LEFT(COALESCE(p.abstract,''), 260)
                FROM public_atlas.person_publications pp
                JOIN public_atlas.publications p ON p.publication_id = pp.publication_id
                WHERE pp.person_id = %s AND NOT p.is_anomalous_year
                ORDER BY p.pub_year DESC NULLS LAST, p.scopus_citations DESC NULLS LAST
                LIMIT 6
                """,
                (pid,),
            )
            top_pubs = cur.fetchall()

            cur.execute(
                """
                SELECT g.status::text, g.period_display, g.funding_total_usd, g.title
                FROM public_atlas.grant_investigators gi
                JOIN public_atlas.grants g ON g.grant_id = gi.grant_id
                WHERE gi.person_id = %s
                ORDER BY g.funding_total_usd DESC NULLS LAST
                LIMIT 5
                """,
                (pid,),
            )
            top_grants = cur.fetchall()

            cur.execute(
                """
                SELECT t.case_id, t.title, LEFT(COALESCE(t.summary_text,''), 220)
                FROM public_atlas.technology_inventors ti
                JOIN public_atlas.technologies t ON t.technology_id = ti.technology_id
                WHERE ti.person_id = %s
                LIMIT 4
                """,
                (pid,),
            )
            top_techs = cur.fetchall()

            dossier = (
                f"Scholar: {name} | Title: {title} | Unit: {org}\n"
                f"Public Pure Metrics: {pubs} pubs, {cit} citations, h-index {hidx}, {grants} grants (${float(fund or 0):,.0f}), "
                f"{techs} Skysong technologies, {fe} Faculty Excellence honors.\n"
                f"Core Research Concepts: {', '.join(terms or [])}\n"
                f"Public Bio: {(bio1 or bio2 or '')[:700]}\n"
                f"Recent/Top Publications:\n" + "\n".join(f"- ({y}) {t} [{j}]: {a}" for y, t, j, a in top_pubs) + "\n"
                f"Major Grants:\n" + "\n".join(f"- [{st} {per}] ${float(amt or 0):,.0f}: {t}" for st, per, amt, t in top_grants) + "\n"
                f"Skysong Technologies:\n" + "\n".join(f"- {cid}: {t} — {s}" for cid, t, s in top_techs)
            )
            corpus_hash = hashlib.sha256(dossier.encode("utf-8")).hexdigest()[:32]

            cur.execute(
                "SELECT COUNT(*) FROM ai_copilot.person_ai_summaries WHERE person_id = %s AND source_corpus_hash = %s",
                (pid, corpus_hash),
            )
            if cur.fetchone()[0] >= 5:
                print(f"  [skip] {name} already up to date.")
                continue

            try:
                items = generate_all_audiences(client, proxy_url, token, model, dossier)
                for item in items:
                    aud = item.get("audience")
                    if aud not in {a[0] for a in AUDIENCES}:
                        continue
                    cur.execute(
                        """
                        INSERT INTO ai_copilot.person_ai_summaries
                          (person_id, audience, window_label, tldr_one_sentence, overview_100w, expanded_300w, themes_json, source_corpus_hash, model_name)
                        VALUES (%s, %s, 'last_5_years', %s, %s, %s, %s::jsonb, %s, %s)
                        ON CONFLICT (person_id, audience, window_label) DO UPDATE SET
                          tldr_one_sentence = EXCLUDED.tldr_one_sentence,
                          overview_100w = EXCLUDED.overview_100w,
                          expanded_300w = EXCLUDED.expanded_300w,
                          themes_json = EXCLUDED.themes_json,
                          source_corpus_hash = EXCLUDED.source_corpus_hash,
                          model_name = EXCLUDED.model_name,
                          generated_at = now()
                        """,
                        (
                            pid, aud,
                            item.get("tldr_one_sentence", ""),
                            item.get("overview_100w", ""),
                            item.get("expanded_300w", ""),
                            json.dumps(item.get("themes", [])),
                            corpus_hash,
                            model,
                        ),
                    )
                conn.commit()
                print(f"  [ok] {name} ({slug}) — 5 audience briefs saved")
                time.sleep(0.4)
            except Exception as exc:
                conn.rollback()
                print(f"  [warn] {name} failed: {exc}")


if __name__ == "__main__":
    main()
