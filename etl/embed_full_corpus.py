#!/usr/bin/env python3
"""
High-Throughput Resumable Full Corpus Embedder (`gemini-embedding-001`, 768-dim)
Routes 100% of calls through our Cloudflare Worker proxy (real GEMINI_API_KEY
never leaves Cloudflare Secrets Store).

Uses `batchEmbedContents` (100 chunks per HTTP call) with async concurrency,
automatic 429 exponential backoff, priority ordering (profiles -> grants ->
Skysong IP -> Faculty Excellence -> 122,915 publication abstracts), and
incremental checkpointing to local Parquet (~/.local/share/asu-atlas-backups/embeddings_768.parquet).

Also supports loading into both `dev` and `staging` PostgreSQL 18 + pgvector 1.0
and building the post-load HNSW index (`m=16, ef_construction=128`).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import time
from pathlib import Path
from typing import Any

import httpx
import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

from run_gemini_batch_embed import (
    BACKUP_DIR,
    BACKUP_PARQUET,
    UA,
    load_batch_credentials,
    load_vectors_into_db,
)

CHECKPOINT_JSONL = BACKUP_DIR / "embeddings_768_checkpoint.jsonl"
BATCH_SIZE = 100  # Gemini batchEmbedContents max 100 requests per call


def load_existing_checkpoint() -> dict[str, list[float]]:
    seen: dict[str, list[float]] = {}
    if BACKUP_PARQUET.exists():
        tbl = pq.read_table(BACKUP_PARQUET)
        for k, v in zip(tbl.column("chunk_key").to_pylist(), tbl.column("embedding").to_pylist()):
            seen[k] = v
    if CHECKPOINT_JSONL.exists():
        with CHECKPOINT_JSONL.open("r", encoding="utf-8") as f:
            for line in f:
                if not line.strip():
                    continue
                obj = json.loads(line)
                seen[obj["k"]] = obj["v"]
    return seen


def l2_norm_f16(vals: list[float]) -> list[float]:
    arr = np.asarray(vals, dtype=np.float32)
    n = float(np.linalg.norm(arr))
    if n > 0:
        arr = arr / n
    return np.round(arr.astype(np.float16).astype(np.float32), 6).tolist()


async def embed_batch_call(
    client: httpx.AsyncClient,
    proxy_url: str,
    token: str,
    dim: int,
    batch: list[dict[str, Any]],
    sem: asyncio.Semaphore,
) -> list[tuple[str, list[float]]]:
    payload = {
        "requests": [
            {
                "model": "models/gemini-embedding-001",
                "content": {"parts": [{"text": c["chunk_text"]}]},
                "taskType": "RETRIEVAL_DOCUMENT",
                "outputDimensionality": dim,
            }
            for c in batch
        ]
    }
    url = f"{proxy_url}/v1beta/models/gemini-embedding-001:batchEmbedContents"
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
        "User-Agent": UA,
    }

    async with sem:
        delay = 1.5
        for attempt in range(10):
            try:
                r = await client.post(url, headers=headers, json=payload, timeout=90.0)
                if r.status_code == 200:
                    embs = r.json().get("embeddings") or []
                    if len(embs) != len(batch):
                        raise RuntimeError(f"Expected {len(batch)} embeddings, got {len(embs)}")
                    return [
                        (c["chunk_key"], l2_norm_f16(e["values"]))
                        for c, e in zip(batch, embs)
                    ]
                if r.status_code == 429:
                    body = r.text
                    if "Daily request cap exceeded" in body:
                        raise RuntimeError(f"Cloudflare Worker daily cap reached: {body}")
                    await asyncio.sleep(delay)
                    delay = min(delay * 1.8, 30.0)
                    continue
                if r.status_code >= 500:
                    await asyncio.sleep(delay)
                    delay = min(delay * 1.6, 20.0)
                    continue
                raise RuntimeError(f"HTTP {r.status_code}: {r.text[:300]}")
            except httpx.RequestError:
                await asyncio.sleep(delay)
                delay = min(delay * 1.6, 20.0)
        raise RuntimeError("Exceeded max retries on batchEmbedContents")


async def run_embed(atlas_root: Path, dim: int, concurrency: int, max_chunks: int | None) -> int:
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    manifest_path = atlas_root / "etl/batch_shards/chunks_manifest.parquet"
    man_rows = pq.read_table(manifest_path).to_pylist()

    # Priority order: profiles -> grants -> skysong -> honors -> publication abstracts (newest first)
    prio = {
        "person_profile": 0,
        "grant_summary": 1,
        "skysong_technology": 2,
        "faculty_excellence_award": 3,
        "publication_abstract": 4,
    }
    man_rows.sort(key=lambda r: (prio.get(r["entity_type"], 9), -(r["pub_or_award_year"] or 0)))

    seen = load_existing_checkpoint()
    todo = [r for r in man_rows if r["chunk_key"] not in seen]
    if max_chunks is not None:
        todo = todo[:max_chunks]

    print(f"Manifest total: {len(man_rows):,} | Already embedded: {len(seen):,} | Remaining this run: {len(todo):,}")
    if not todo:
        return len(seen)

    proxy_url, batch_token = load_batch_credentials(atlas_root)
    batches = [todo[i : i + BATCH_SIZE] for i in range(0, len(todo), BATCH_SIZE)]
    sem = asyncio.Semaphore(concurrency)
    t0 = time.perf_counter()
    completed = 0

    # Process in waves of 20 batches so checkpoints flush cleanly every ~2,000 chunks
    async with httpx.AsyncClient() as client:
        with CHECKPOINT_JSONL.open("a", encoding="utf-8") as ckpt_f:
            wave_size = 20
            for wi in range(0, len(batches), wave_size):
                wave = batches[wi : wi + wave_size]
                tasks = [embed_batch_call(client, proxy_url, batch_token, dim, b, sem) for b in wave]
                results = await asyncio.gather(*tasks)
                for res_batch in results:
                    for k, v in res_batch:
                        seen[k] = v
                        ckpt_f.write(json.dumps({"k": k, "v": v}) + "\n")
                        completed += 1
                ckpt_f.flush()
                elapsed = time.perf_counter() - t0
                rate = completed / max(elapsed, 0.1)
                eta_min = (len(todo) - completed) / max(rate, 0.1) / 60.0
                print(
                    f"  Embedded {completed:,}/{len(todo):,} (total={len(seen):,}/{len(man_rows):,}) | "
                    f"{rate:.0f} chunks/s | ETA {eta_min:.1f}m",
                    flush=True,
                )

    # Compact into clean ZSTD Parquet backup
    print(f"Compacting {len(seen):,} vectors into ZSTD Parquet -> {BACKUP_PARQUET}")
    keys = list(seen.keys())
    vecs = [seen[k] for k in keys]
    pa_tbl = pa.table({
        "chunk_key": pa.array(keys, type=pa.string()),
        "embedding": pa.array(vecs, type=pa.list_(pa.float32(), dim)),
    })
    pq.write_table(pa_tbl, BACKUP_PARQUET, compression="zstd")
    return len(seen)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dim", type=int, default=768)
    parser.add_argument("--concurrency", type=int, default=6)
    parser.add_argument("--max-chunks", type=int, default=None)
    parser.add_argument("--envs", default="dev,staging")
    parser.add_argument("--skip-db-load", action="store_true")
    args = parser.parse_args()

    atlas_root = Path(__file__).resolve().parents[1]
    manifest_path = atlas_root / "etl/batch_shards/chunks_manifest.parquet"
    total = asyncio.run(run_embed(atlas_root, args.dim, args.concurrency, args.max_chunks))
    print(f"Total vectors ready in Parquet: {total:,}")

    if not args.skip_db_load and BACKUP_PARQUET.exists():
        for e in [x.strip() for x in args.envs.split(",") if x.strip()]:
            load_vectors_into_db(atlas_root, e, manifest_path, BACKUP_PARQUET, args.dim)


if __name__ == "__main__":
    main()
