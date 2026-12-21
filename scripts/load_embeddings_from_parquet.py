#!/usr/bin/env python3
"""
Bulk-loads all pre-computed 768-dim Gemini embeddings from the compacted local
Parquet backup (~/.local/share/asu-atlas-backups/embeddings_768.parquet) merged
with etl/batch_shards/chunks_manifest.parquet into any PostgreSQL + pgvector
target (local dev, staging, Azure PostgreSQL Flexible Server, or Cloud SQL)
at $0 re-embedding cost, then builds HNSW + GIN indexes cleanly.
"""

from __future__ import annotations

import argparse
import os
import time
from pathlib import Path

import psycopg
import pyarrow.parquet as pq

DEFAULT_PARQUET = Path.home() / ".local/share/asu-atlas-backups/embeddings_768.parquet"


def resolve_db_url(atlas_root: Path, env_name: str, explicit_url: str | None) -> str:
    if explicit_url:
        return explicit_url
    if os.environ.get("DATABASE_URL_ADMIN"):
        return os.environ["DATABASE_URL_ADMIN"]
    env_file = atlas_root / (".env.staging.local" if env_name == "staging" else ".env.local")
    for line in env_file.read_text(encoding="utf-8").splitlines():
        if line.startswith("DATABASE_URL_ADMIN="):
            return line.split("=", 1)[1].strip()
    raise RuntimeError(f"DATABASE_URL_ADMIN not found in {env_file}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--env", choices=["dev", "staging", "prod"], default="prod")
    parser.add_argument("--db-url", default=None, help="Explicit admin PostgreSQL URL")
    parser.add_argument("--parquet", type=Path, default=DEFAULT_PARQUET)
    parser.add_argument("--dim", type=int, default=768)
    parser.add_argument("--maintenance-work-mem", default="512MB")
    parser.add_argument("--skip-hnsw", action="store_true")
    args = parser.parse_args()

    atlas_root = Path(__file__).resolve().parents[1]
    manifest_path = atlas_root / "etl/batch_shards/chunks_manifest.parquet"
    if not args.parquet.exists():
        raise FileNotFoundError(f"Parquet backup not found: {args.parquet}")
    if not manifest_path.exists():
        raise FileNotFoundError(f"Manifest not found: {manifest_path}")

    t0 = time.perf_counter()
    print(f"Loading embeddings from {args.parquet} ...")
    emb_table = pq.read_table(args.parquet)
    keys = emb_table["chunk_key"].to_pylist()
    vecs = emb_table["embedding"].to_pylist()
    vec_map = dict(zip(keys, vecs))
    del emb_table, keys, vecs
    print(f"Loaded {len(vec_map):,} vectors in {time.perf_counter() - t0:.1f}s")

    man_rows = pq.read_table(manifest_path).to_pylist()
    db_url = resolve_db_url(atlas_root, args.env, args.db_url)

    t_copy = time.perf_counter()
    with psycopg.connect(
        db_url,
        autocommit=False,
        keepalives=1,
        keepalives_idle=30,
        keepalives_interval=10,
        keepalives_count=5,
    ) as conn, conn.cursor() as cur:
        cur.execute("SET statement_timeout = 0;")
        cur.execute("DROP INDEX IF EXISTS ai_copilot.idx_chunks_embedding_hnsw;")
        cur.execute("DROP INDEX IF EXISTS ai_copilot.idx_chunks_content_tsv;")
        cur.execute("TRUNCATE TABLE ai_copilot.knowledge_chunks RESTART IDENTITY;")

        loaded = 0
        with cur.copy("""
            COPY ai_copilot.knowledge_chunks (
              entity_type, entity_id, person_id, org_id, source_system,
              source_captured_at, source_url, pub_or_award_year, domain_tags,
              title, chunk_index, chunk_text, citation_label, embedding,
              embedding_model, content_sha256
            ) FROM STDIN
        """) as copy:
            for c in man_rows:
                v = vec_map.get(c["chunk_key"])
                if v is None:
                    continue
                vec_str = "[" + ",".join(f"{x:.6g}" for x in v) + "]"
                copy.write_row((
                    c["entity_type"], c["entity_id"], c["person_id"], c["org_id"],
                    c["source_system"], c["source_captured_at"], c["source_url"],
                    c["pub_or_award_year"], c["domain_tags"] or [], c["title"],
                    c["chunk_index"], c["chunk_text"], c["citation_label"],
                    vec_str, f"gemini-embedding-001@{args.dim}", c["content_sha256"],
                ))
                loaded += 1
                if loaded % 25_000 == 0:
                    print(f"  streamed {loaded:,} / {len(man_rows):,} chunks ({time.perf_counter() - t_copy:.1f}s)...", flush=True)

        conn.commit()
        print(f"COPY finished: {loaded:,} chunks committed in {time.perf_counter() - t_copy:.1f}s.", flush=True)

        t_idx = time.perf_counter()
        cur.execute(f"SET maintenance_work_mem = '{args.maintenance_work_mem}';")
        print(f"Building GIN FTS index (maintenance_work_mem={args.maintenance_work_mem})...", flush=True)
        cur.execute("""
            CREATE INDEX idx_chunks_content_tsv
              ON ai_copilot.knowledge_chunks USING gin (content_tsv);
        """)
        conn.commit()
        print(f"GIN index built in {time.perf_counter() - t_idx:.1f}s.", flush=True)

        if not args.skip_hnsw:
            t_hnsw = time.perf_counter()
            print(f"Building HNSW halfvec_cosine_ops index (maintenance_work_mem={args.maintenance_work_mem})...", flush=True)
            cur.execute("""
                CREATE INDEX idx_chunks_embedding_hnsw
                  ON ai_copilot.knowledge_chunks
                  USING hnsw (embedding halfvec_cosine_ops)
                  WITH (m = 16, ef_construction = 64);
            """)
            conn.commit()
            print(f"HNSW index built in {time.perf_counter() - t_hnsw:.1f}s.", flush=True)

        conn.autocommit = True
        cur.execute("ANALYZE ai_copilot.knowledge_chunks;")

    print(f"ALL DONE: {loaded:,} vectors indexed in {time.perf_counter() - t0:.1f}s total!")


if __name__ == "__main__":
    main()
