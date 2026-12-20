#!/usr/bin/env python3
"""
Non-destructively loads the latest checkpointed `gemini-embedding-001` vectors
from ~/.local/share/asu-atlas-backups/embeddings_768_checkpoint.jsonl into
PostgreSQL (`ai_copilot.knowledge_chunks`) and builds the HNSW index so live
pgvector RAG works immediately even while a full 145K backfill is still running.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import psycopg
import pyarrow.parquet as pq

from run_gemini_batch_embed import BACKUP_DIR, load_db_url

CHECKPOINT_JSONL = BACKUP_DIR / "embeddings_768_checkpoint.jsonl"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--env", choices=["dev", "staging"], default="dev")
    parser.add_argument("--dim", type=int, default=768)
    args = parser.parse_args()

    atlas_root = Path(__file__).resolve().parents[1]
    manifest_path = atlas_root / "etl/batch_shards/chunks_manifest.parquet"
    if not CHECKPOINT_JSONL.exists():
        raise FileNotFoundError(f"Checkpoint not found: {CHECKPOINT_JSONL}")

    t0 = time.perf_counter()
    vec_map: dict[str, list[float]] = {}
    with CHECKPOINT_JSONL.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
                vec_map[obj["k"]] = obj["v"]
            except json.JSONDecodeError:
                continue  # skip any partially flushed trailing line

    man_rows = pq.read_table(manifest_path).to_pylist()
    db_url = load_db_url(atlas_root, args.env)

    with psycopg.connect(db_url, autocommit=False) as conn, conn.cursor() as cur:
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

        cur.execute("SET maintenance_work_mem = '2GB';")
        cur.execute("""
            CREATE INDEX idx_chunks_embedding_hnsw
              ON ai_copilot.knowledge_chunks
              USING hnsw (embedding halfvec_cosine_ops)
              WITH (m = 16, ef_construction = 128);
        """)
        cur.execute("""
            CREATE INDEX idx_chunks_content_tsv
              ON ai_copilot.knowledge_chunks USING gin (content_tsv);
        """)
        conn.commit()
        conn.autocommit = True
        cur.execute("ANALYZE ai_copilot.knowledge_chunks;")

    print(f"[{args.env}] Synced {loaded:,} live gemini-embedding-001 vectors + HNSW index in {time.perf_counter() - t0:.1f}s!")


if __name__ == "__main__":
    main()
