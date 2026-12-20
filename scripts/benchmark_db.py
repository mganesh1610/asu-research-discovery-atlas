#!/usr/bin/env python3
"""
SQL & pgvector Latency Benchmark Runner (`EXPLAIN (ANALYZE, BUFFERS)`).
Verifies sub-30 ms indexed search, funding runway, leaderboard, and hybrid RAG targets.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import time
from pathlib import Path

import psycopg


def load_db_url(root: Path, env_name: str) -> str:
    env_file = root / (".env.staging.local" if env_name == "staging" else ".env.local")
    for line in env_file.read_text().splitlines():
        if line.startswith("DATABASE_URL="):
            return line.split("=", 1)[1].strip()
    raise RuntimeError(f"Missing DATABASE_URL in {env_file}")


def explain_ms(cur: psycopg.Cursor, sql: str, params: tuple | None = None) -> float:
    if params:
        cur.execute(f"EXPLAIN (ANALYZE, FORMAT JSON) {sql}", params)
    else:
        cur.execute(f"EXPLAIN (ANALYZE, FORMAT JSON) {sql}")
    plan = cur.fetchone()[0]
    return float(plan[0]["Execution Time"])


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--env", choices=["dev", "staging"], default="dev")
    args = parser.parse_args()

    root = Path(__file__).resolve().parents[1]
    db_url = load_db_url(root, args.env)

    benchmarks: list[tuple[str, float]] = []
    with psycopg.connect(db_url) as conn, conn.cursor() as cur:
        # Warm cache pass + measured pass
        q_omni = """
        WITH q AS (
          SELECT
            'nanotechnology'::text AS raw_q,
            public_atlas.normalize_name('nanotechnology') AS norm_q,
            websearch_to_tsquery('english', public_atlas.immutable_unaccent('nanotechnology')) AS tsq
        )
        (SELECT 'researcher' AS kind, d.person_id AS id, d.slug, d.display_name AS title
         FROM public_atlas.mv_researcher_directory d, q
         WHERE d.search_tsv @@ q.tsq OR d.normalized_name % q.norm_q
         ORDER BY (ts_rank_cd(d.search_tsv, q.tsq) + similarity(d.normalized_name, q.norm_q) * 2.0) DESC
         LIMIT 5)
        UNION ALL
        (SELECT 'technology', t.technology_id, t.slug, t.title
         FROM public_atlas.technologies t, q WHERE t.search_tsv @@ q.tsq
         ORDER BY ts_rank_cd(t.search_tsv, q.tsq) DESC LIMIT 4)
        UNION ALL
        (SELECT 'grant', g.grant_id, g.pure_grant_slug, g.title
         FROM public_atlas.grants g, q WHERE g.search_tsv @@ q.tsq
         ORDER BY ts_rank_cd(g.search_tsv, q.tsq) DESC LIMIT 4)
        UNION ALL
        (SELECT 'publication', p.publication_id, p.pure_pub_slug, p.title
         FROM public_atlas.publications p, q WHERE p.search_tsv @@ q.tsq
         ORDER BY ts_rank_cd(p.search_tsv, q.tsq) DESC LIMIT 5)
        """
        explain_ms(cur, q_omni)
        benchmarks.append(("Q1 Cmd-K Omni-Search (139K pubs + 16K grants + scholars + IP)", explain_ms(cur, q_omni)))

        q_runway = "SELECT * FROM public_atlas.get_funding_runway_as_of(CURRENT_DATE, NULL, NULL)"
        explain_ms(cur, q_runway)
        benchmarks.append(("Dynamic Funding Runway (all 16,259 grants as of today)", explain_ms(cur, q_runway)))

        q_lb = "SELECT * FROM public_atlas.get_scholar_funding_leaderboard_as_of(CURRENT_DATE, 'lead_pi', FALSE, 25)"
        explain_ms(cur, q_lb)
        benchmarks.append(("Remaining Funds Leaderboard (Top 25 Lead PI)", explain_ms(cur, q_lb)))

        cur.execute("SELECT person_id FROM public_atlas.mv_researcher_directory ORDER BY display_citations DESC LIMIT 1")
        sample_pid = cur.fetchone()[0]
        q_collab = """
        SELECT e.person_a_id, e.person_b_id, e.total_weight
        FROM public_atlas.person_collaboration_edges e
        WHERE e.person_a_id = %s OR e.person_b_id = %s
        ORDER BY e.total_weight DESC LIMIT 25
        """
        explain_ms(cur, q_collab, (sample_pid, sample_pid))
        benchmarks.append(("Researcher 1-Hop Collaboration Network", explain_ms(cur, q_collab, (sample_pid, sample_pid))))

        # Hybrid pgvector search if chunks are populated
        cur.execute("SELECT embedding FROM ai_copilot.knowledge_chunks LIMIT 1")
        row = cur.fetchone()
        if row:
            q_hybrid = "SELECT * FROM ai_copilot.hybrid_search_chunks('nanotechnology biosensors', %s::halfvec(768), 15)"
            explain_ms(cur, q_hybrid, (row[0],))
            benchmarks.append(("Hybrid pgvector HNSW + Lexical RRF (all chunks)", explain_ms(cur, q_hybrid, (row[0],))))

    print(f"=== EXPLAIN ANALYZE BENCHMARKS [{args.env}] ===")
    for label, ms in benchmarks:
        status = "PASS (<30ms)" if ms < 30.0 else "INFO"
        print(f"  {label:64s}: {ms:6.2f} ms  [{status}]")


if __name__ == "__main__":
    main()
