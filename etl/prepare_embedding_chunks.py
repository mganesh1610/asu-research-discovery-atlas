#!/usr/bin/env python3
"""
Step 1 of Full Gemini Batch Embedding Pipeline:
Builds deterministic, deduplicated semantic chunks (~145K chunks) across all 5
public entity types and writes sharded Gemini Batch API JSONL files:
  - person_profile          (~2,433 chunks)
  - publication_abstract    (~122,897 chunks)
  - grant_summary           (~16,259 chunks)
  - skysong_technology      (~1,405 chunks)
  - faculty_excellence_award (~2,053 chunks)

Stores chunk metadata in `etl/batch_shards/chunks_manifest.parquet` and sharded
Batch JSONL payloads (`shard_000.jsonl`, ...) ready for `run_gemini_batch_embed.py`.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
from typing import Any

import psycopg
import pyarrow as pa
import pyarrow.parquet as pq

SHARD_SIZE = 20000  # ~20K requests/shard (~25-35 MB JSONL each, well below 2GB Files limit)
MAX_CHARS = 3200    # Keeps every chunk safely under gemini-embedding-001 2,048-token cap


def load_env_value(root_dir: Path, target_env: str, key: str) -> str:
    if os.environ.get(key):
        return os.environ[key]
    env_file = root_dir / (".env.staging.local" if target_env == "staging" else ".env.local")
    for line in env_file.read_text().splitlines():
        if line.startswith(f"{key}="):
            return line.split("=", 1)[1].strip()
    raise RuntimeError(f"Missing {key} in {env_file}")


def clip(text: str, limit: int = MAX_CHARS) -> str:
    t = " ".join(text.split())
    return t[:limit] if len(t) > limit else t


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--env", choices=["dev", "staging"], default="dev")
    parser.add_argument("--dim", type=int, default=768)
    args = parser.parse_args()

    atlas_root = Path(__file__).resolve().parents[1]
    out_dir = atlas_root / "etl" / "batch_shards"
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob("shard_*.jsonl"):
        old.unlink()

    db_url = load_env_value(atlas_root, args.env, "DATABASE_URL_ADMIN")
    chunks: list[dict[str, Any]] = []

    with psycopg.connect(db_url) as conn, conn.cursor() as cur:
        # 1. Person profiles (2,433)
        cur.execute("""
            SELECT
              d.person_id::text, d.primary_org_id::text, d.display_name, d.primary_title,
              d.primary_org_name, d.display_citations, d.display_h_index,
              d.publications_count, d.grants_count, d.total_grant_funding_usd,
              d.technologies_count, d.fe_awards_count,
              d.top_fingerprint_terms, d.top_disciplines,
              p.bio_personal_text, p.bio_overview_text, p.pure_profile_url, p.last_refreshed_at
            FROM public_atlas.mv_researcher_directory d
            JOIN public_atlas.people p ON p.person_id = d.person_id
            ORDER BY d.person_id
        """)
        for r in cur.fetchall():
            pid, oid, name, title, org, cit, hidx, pubs, grants, fund, techs, fe, terms, discs, bio1, bio2, url, cap = r
            bio = bio1 or bio2 or ""
            text = clip(
                f"Researcher: {name}. Title: {title or 'Faculty'}. Unit: {org or 'ASU'}. "
                f"Metrics: {pubs} publications, {cit} citations, h-index {hidx}, {grants} grants (${float(fund or 0):,.0f}), "
                f"{techs} Skysong technologies, {fe} Faculty Excellence honors. "
                f"Research topics: {', '.join(terms or [])}. Disciplines: {', '.join(discs or [])}. {bio}"
            )
            chunks.append({
                "chunk_key": f"person:{pid}:0",
                "entity_type": "person_profile",
                "entity_id": pid,
                "person_id": pid,
                "org_id": oid,
                "source_system": "asu_pure",
                "source_captured_at": cap.isoformat() if cap else "2026-10-08T22:00:00+00:00",
                "source_url": url or "",
                "pub_or_award_year": None,
                "domain_tags": list(discs or []),
                "title": f"{name} — {org or 'Arizona State University'}",
                "chunk_index": 0,
                "chunk_text": text,
                "citation_label": f"ASU Pure Profile · {name}",
            })

        # 2. Publications with abstracts (122,897)
        cur.execute("""
            WITH primary_author AS (
              SELECT DISTINCT ON (pp.publication_id)
                pp.publication_id, pp.person_id, p.primary_org_id
              FROM public_atlas.person_publications pp
              JOIN public_atlas.people p ON p.person_id = pp.person_id
              ORDER BY pp.publication_id, p.pure_citations_count DESC NULLS LAST
            )
            SELECT
              pub.publication_id::text, pa.person_id::text, pa.primary_org_id::text,
              pub.title, pub.abstract, pub.journal_name, pub.pub_year, pub.doi,
              pub.subject_areas, pub.authors_display, pub.publication_url, pub.captured_at
            FROM public_atlas.publications pub
            LEFT JOIN primary_author pa ON pa.publication_id = pub.publication_id
            WHERE pub.has_abstract
            ORDER BY pub.publication_id
        """)
        for r in cur.fetchall():
            pub_id, pid, oid, title, abst, journal, yr, doi, subjs, authors, url, cap = r
            venue = journal or "Scholarly Work"
            text = clip(
                f"Publication ({yr or 'n.d.'}): {title}. Venue: {venue}. "
                f"Authors: {authors or 'ASU Researchers'}. Subjects: {', '.join(subjs or [])}. "
                f"Abstract: {abst}"
            )
            cit_lbl = f"Pure Pub ({yr or 'n.d.'}) · {venue}" + (f" · DOI:{doi}" if doi else "")
            chunks.append({
                "chunk_key": f"pub:{pub_id}:0",
                "entity_type": "publication_abstract",
                "entity_id": pub_id,
                "person_id": pid,
                "org_id": oid,
                "source_system": "asu_pure",
                "source_captured_at": cap.isoformat() if cap else "2026-10-08T22:00:00+00:00",
                "source_url": url or (f"https://doi.org/{doi}" if doi else ""),
                "pub_or_award_year": yr if (yr and 1900 <= yr <= 2100) else None,
                "domain_tags": list((subjs or [])[:8]),
                "title": title[:300],
                "chunk_index": 0,
                "chunk_text": text,
                "citation_label": cit_lbl[:240],
            })

        # 3. Grants (16,259)
        cur.execute("""
            WITH lead_pi AS (
              SELECT DISTINCT ON (gi.grant_id)
                gi.grant_id, gi.person_id, p.primary_org_id
              FROM public_atlas.grant_investigators gi
              LEFT JOIN public_atlas.people p ON p.person_id = gi.person_id
              ORDER BY gi.grant_id, CASE WHEN upper(coalesce(gi.role,'')) = 'PI' THEN 0 ELSE 1 END, gi.grant_inv_id
            ),
            inv_agg AS (
              SELECT grant_id, string_agg(investigator_name || coalesce(' (' || role || ')', ''), '; ') AS invs
              FROM public_atlas.grant_investigators
              GROUP BY grant_id
            ),
            fund_agg AS (
              SELECT grant_id, string_agg(DISTINCT raw_funder_name, '; ') AS funders
              FROM public_atlas.grant_funding_tranches
              GROUP BY grant_id
            )
            SELECT
              g.grant_id::text, lp.person_id::text, lp.primary_org_id::text,
              g.title, g.status::text, g.start_year, g.end_year, g.period_display,
              g.funding_total_usd, g.organisations, g.description, g.grant_url, g.captured_at,
              ia.invs, fa.funders
            FROM public_atlas.grants g
            LEFT JOIN lead_pi lp ON lp.grant_id = g.grant_id
            LEFT JOIN inv_agg ia ON ia.grant_id = g.grant_id
            LEFT JOIN fund_agg fa ON fa.grant_id = g.grant_id
            ORDER BY g.grant_id
        """)
        for r in cur.fetchall():
            gid, pid, oid, title, status, syr, eyr, period, amt, orgs, desc, url, cap, invs, funders = r
            amt_str = f"${float(amt):,.0f}" if amt is not None else "Undisclosed"
            text = clip(
                f"Research Grant ({status}, {period or f'{syr}-{eyr}'}): {title}. "
                f"Funding: {amt_str}. Funders: {funders or 'External Sponsor'}. "
                f"Investigators: {invs or 'ASU Team'}. Units: {', '.join(orgs or [])}. {desc or ''}"
            )
            chunks.append({
                "chunk_key": f"grant:{gid}:0",
                "entity_type": "grant_summary",
                "entity_id": gid,
                "person_id": pid,
                "org_id": oid,
                "source_system": "asu_pure",
                "source_captured_at": cap.isoformat() if cap else "2026-10-08T22:00:00+00:00",
                "source_url": url or "",
                "pub_or_award_year": syr if (syr and 1900 <= syr <= 2100) else None,
                "domain_tags": list((orgs or [])[:6]),
                "title": title[:300],
                "chunk_index": 0,
                "chunk_text": text,
                "citation_label": f"Pure Grant ({period or syr or 'n.d.'}) · {amt_str} · {(funders or 'Sponsor')[:80]}",
            })

        # 4. Skysong public technologies (1,405)
        cur.execute("""
            WITH lead_inv AS (
              SELECT DISTINCT ON (ti.technology_id)
                ti.technology_id, ti.person_id, p.primary_org_id
              FROM public_atlas.technology_inventors ti
              LEFT JOIN public_atlas.people p ON p.person_id = ti.person_id
              ORDER BY ti.technology_id, (ti.person_id IS NULL), ti.inventor_order
            ),
            inv_names AS (
              SELECT technology_id, string_agg(inventor_full_name, ', ' ORDER BY inventor_order) AS names
              FROM public_atlas.technology_inventors
              GROUP BY technology_id
            ),
            cats AS (
              SELECT ttl.technology_id, array_agg(tt.label) AS labels
              FROM public_atlas.technology_taxonomy_links ttl
              JOIN public_atlas.technology_taxonomies tt ON tt.taxonomy_id = ttl.taxonomy_id
              GROUP BY ttl.technology_id
            )
            SELECT
              t.technology_id::text, li.person_id::text, li.primary_org_id::text,
              t.case_id, t.title, t.published_date, t.summary_text, t.applications_text,
              t.benefits_text, t.source_url, t.captured_at, inv.names, c.labels
            FROM public_atlas.technologies t
            LEFT JOIN lead_inv li ON li.technology_id = t.technology_id
            LEFT JOIN inv_names inv ON inv.technology_id = t.technology_id
            LEFT JOIN cats c ON c.technology_id = t.technology_id
            ORDER BY t.technology_id
        """)
        for r in cur.fetchall():
            tid, pid, oid, case_id, title, pdt, summ, apps, bens, url, cap, names, labels = r
            yr = pdt.year if pdt else None
            text = clip(
                f"Skysong Licensable Technology {case_id}: {title}. Inventors: {names or 'ASU Inventors'}. "
                f"Categories: {', '.join(labels or [])}. Overview: {summ or ''} "
                f"Applications: {apps or ''} Benefits: {bens or ''}"
            )
            chunks.append({
                "chunk_key": f"tech:{tid}:0",
                "entity_type": "skysong_technology",
                "entity_id": tid,
                "person_id": pid,
                "org_id": oid,
                "source_system": "skysong_innovations",
                "source_captured_at": cap.isoformat() if cap else "2026-12-02T20:29:00+00:00",
                "source_url": url or "",
                "pub_or_award_year": yr,
                "domain_tags": list((labels or [])[:8]),
                "title": f"{case_id} — {title[:260]}",
                "chunk_index": 0,
                "chunk_text": text,
                "citation_label": f"Skysong IP · {case_id} ({yr or 'Public'})",
            })

        # 5. ASU Faculty Excellence honors (2,053)
        cur.execute("""
            SELECT
              h.honor_id::text, h.person_id::text, p.primary_org_id::text,
              h.faculty_name_raw, h.award_title, h.award_subtitle, h.academic_units_raw,
              h.award_year, h.citation_or_bio, h.source_page_url, h.captured_at
            FROM public_atlas.person_honors_and_roles h
            LEFT JOIN public_atlas.people p ON p.person_id = h.person_id
            ORDER BY h.honor_id
        """)
        for r in cur.fetchall():
            hid, pid, oid, fname, atitle, sub, units, yr, bio, url, cap = r
            text = clip(
                f"ASU Faculty Excellence Award ({yr or 'n.d.'}): {fname} — {atitle}"
                + (f" ({sub})" if sub else "")
                + f". Academic Unit: {units or 'ASU'}. {bio or ''}"
            )
            chunks.append({
                "chunk_key": f"honor:{hid}:0",
                "entity_type": "faculty_excellence_award",
                "entity_id": hid,
                "person_id": pid,
                "org_id": oid,
                "source_system": "asu_faculty_excellence",
                "source_captured_at": cap.isoformat() if cap else "2026-12-02T23:21:00+00:00",
                "source_url": url or "",
                "pub_or_award_year": yr if (yr and 1900 <= yr <= 2100) else None,
                "domain_tags": [atitle] if atitle else [],
                "title": f"{fname} — {atitle}",
                "chunk_index": 0,
                "chunk_text": text,
                "citation_label": f"ASU Faculty Excellence ({yr or 'n.d.'}) · {atitle}",
            })

        # Compute deterministic SHA-256 content hashes
        for c in chunks:
            c["content_sha256"] = hashlib.sha256(
                f"{c['entity_type']}|{c['entity_id']}|{c['chunk_text']}".encode("utf-8")
            ).hexdigest()

        # Write Parquet manifest
        manifest_path = out_dir / "chunks_manifest.parquet"
        table = pa.Table.from_pylist(chunks)
        pq.write_table(table, manifest_path, compression="zstd")

        # Write sharded Gemini Batch API JSONL files and register in etl_ops.embedding_batches
        cur.execute("DELETE FROM etl_ops.embedding_batches WHERE embedding_model = %s", (f"gemini-embedding-001@{args.dim}",))
        total_shards = (len(chunks) + SHARD_SIZE - 1) // SHARD_SIZE
        for sidx in range(total_shards):
            part = chunks[sidx * SHARD_SIZE : (sidx + 1) * SHARD_SIZE]
            shard_path = out_dir / f"shard_{sidx:03d}.jsonl"
            with shard_path.open("w", encoding="utf-8") as f:
                for c in part:
                    req_obj = {
                        "key": c["chunk_key"],
                        "request": {
                            "model": "models/gemini-embedding-001",
                            "content": {"parts": [{"text": c["chunk_text"]}]},
                            "taskType": "RETRIEVAL_DOCUMENT",
                            "outputDimensionality": args.dim,
                        },
                    }
                    f.write(json.dumps(req_obj, ensure_ascii=False) + "\n")
            cur.execute(
                """
                INSERT INTO etl_ops.embedding_batches (shard_index, shard_file, chunk_count, embedding_model, status)
                VALUES (%s, %s, %s, %s, 'prepared')
                """,
                (sidx, str(shard_path), len(part), f"gemini-embedding-001@{args.dim}"),
            )
            sz_mb = shard_path.stat().st_size / 1e6
            print(f"Prepared {shard_path.name}: {len(part):,} chunks ({sz_mb:.1f} MB)")

        conn.commit()

    by_type: dict[str, int] = {}
    for c in chunks:
        by_type[c["entity_type"]] = by_type.get(c["entity_type"], 0) + 1
    print(f"\nTotal chunks prepared: {len(chunks):,} across {total_shards} shards")
    for k, v in sorted(by_type.items()):
        print(f"  {k:28s}: {v:,}")


if __name__ == "__main__":
    main()
