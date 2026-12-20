#!/usr/bin/env python3
"""
Step 2 of Full Gemini Batch Embedding Pipeline:
Submits all prepared JSONL shards (~145K chunks) to Gemini Batch API
(`gemini-embedding-001:asyncBatchEmbedContent`) exclusively through our
Cloudflare Worker proxy (real GEMINI_API_KEY never touches this Mac).

Features:
  - Resumable state stored in `etl_ops.embedding_batches`
  - Resumable streaming upload via `/upload/v1beta/files`
  - L2-normalization of 768-dim Matryoshka vectors (supports lossless 256-dim slicing later)
  - Local ZSTD Parquet backup at ~/.local/share/asu-atlas-backups/embeddings_768.parquet (outside Git!)
  - Bulk PostgreSQL COPY into `ai_copilot.knowledge_chunks` (both dev & staging)
  - Post-load HNSW index creation (`idx_chunks_embedding_hnsw`) for max speed & compactness

Usage:
  uv run python run_gemini_batch_embed.py --submit          # Upload & launch all shards
  uv run python run_gemini_batch_embed.py --poll --load     # Wait until complete, save Parquet, load DBs & build HNSW
  uv run python run_gemini_batch_embed.py --load-parquet    # Reload directly from saved Parquet backup ($0)
"""

from __future__ import annotations

import argparse
import json
import math
import os
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import httpx
import numpy as np
import psycopg
import pyarrow as pa
import pyarrow.parquet as pq

UA = "asu-research-atlas/1.0"
BACKUP_DIR = Path.home() / ".local/share/asu-atlas-backups"
BACKUP_PARQUET = BACKUP_DIR / "embeddings_768.parquet"


def load_env_file(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not path.exists():
        return out
    for line in path.read_text().splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.strip().split("=", 1)
            out[k] = v
    return out


def load_batch_credentials(atlas_root: Path) -> tuple[str, str]:
    if os.environ.get("GEMINI_BATCH_PROXY_URL") and os.environ.get("GEMINI_BATCH_TOKEN"):
        return os.environ["GEMINI_BATCH_PROXY_URL"], os.environ["GEMINI_BATCH_TOKEN"]
    age_path = atlas_root / "secrets/batch.env.age"
    plain_path = atlas_root / "secrets/batch.env"
    if plain_path.exists():
        d = load_env_file(plain_path)
        return d["GEMINI_BATCH_PROXY_URL"], d["GEMINI_BATCH_TOKEN"]
    if age_path.exists():
        id_file = atlas_root / "secrets/yubikey-identities.txt"
        raw = subprocess.check_output(["age", "-d", "-i", str(id_file), str(age_path)], text=True)
        d = {}
        for line in raw.splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.strip().split("=", 1)
                d[k] = v
        return d["GEMINI_BATCH_PROXY_URL"], d["GEMINI_BATCH_TOKEN"]
    raise RuntimeError("Missing secrets/batch.env or secrets/batch.env.age")


def load_db_url(atlas_root: Path, env_name: str) -> str:
    env_file = atlas_root / (".env.staging.local" if env_name == "staging" else ".env.local")
    return load_env_file(env_file)["DATABASE_URL_ADMIN"]


def l2_normalize(vec: list[float]) -> list[float]:
    arr = np.asarray(vec, dtype=np.float32)
    norm = float(np.linalg.norm(arr))
    if norm > 0:
        arr = arr / norm
    return arr.astype(np.float16).astype(float).tolist()


def upload_shard_resumable(client: httpx.Client, proxy_url: str, token: str, shard_path: Path) -> str:
    file_size = shard_path.stat().st_size
    start_headers = {
        "Authorization": f"Bearer {token}",
        "User-Agent": UA,
        "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": str(file_size),
        "X-Goog-Upload-Header-Content-Type": "application/jsonl",
        "Content-Type": "application/json",
    }
    r1 = client.post(
        f"{proxy_url}/upload/v1beta/files",
        headers=start_headers,
        json={"file": {"display_name": shard_path.name}},
        timeout=60.0,
    )
    r1.raise_for_status()
    upload_url = r1.headers.get("x-goog-upload-url")
    if not upload_url:
        raise RuntimeError(f"Missing x-goog-upload-url header in upload start response: {r1.headers}")

    # Stream upload in single resumable finalize call (8MB chunked body streaming via httpx)
    def file_chunks():
        with shard_path.open("rb") as f:
            while True:
                b = f.read(1024 * 1024)
                if not b:
                    break
                yield b

    put_headers = {
        "Authorization": f"Bearer {token}",
        "User-Agent": UA,
        "Content-Length": str(file_size),
        "X-Goog-Upload-Offset": "0",
        "X-Goog-Upload-Command": "upload, finalize",
        "Content-Type": "application/jsonl",
    }
    r2 = client.post(upload_url, headers=put_headers, content=file_chunks(), timeout=600.0)
    r2.raise_for_status()
    payload = r2.json()
    file_name = (payload.get("file") or {}).get("name") or payload.get("name")
    if not file_name:
        raise RuntimeError(f"Unexpected upload response: {payload}")
    return file_name


def submit_batch_job(client: httpx.Client, proxy_url: str, token: str, file_name: str, display_name: str) -> str:
    r = client.post(
        f"{proxy_url}/v1beta/models/gemini-embedding-001:asyncBatchEmbedContent",
        headers={"Authorization": f"Bearer {token}", "User-Agent": UA, "Content-Type": "application/json"},
        json={
            "batch": {
                "model": "models/gemini-embedding-001",
                "displayName": display_name,
                "inputConfig": {"fileName": file_name},
            }
        },
        timeout=60.0,
    )
    r.raise_for_status()
    data = r.json()
    job_name = data.get("name")
    if not job_name:
        raise RuntimeError(f"Unexpected batch submit response: {data}")
    return job_name


def poll_batch_job(client: httpx.Client, proxy_url: str, token: str, job_name: str) -> dict[str, Any]:
    path = f"/v1beta/{job_name}" if not job_name.startswith("/") else job_name
    r = client.get(
        f"{proxy_url}{path}",
        headers={"Authorization": f"Bearer {token}", "User-Agent": UA},
        timeout=60.0,
    )
    r.raise_for_status()
    return r.json()


def download_batch_results(client: httpx.Client, proxy_url: str, token: str, output_file: str, dest: Path) -> None:
    clean_file = output_file.lstrip("/")
    url = f"{proxy_url}/download/v1beta/{clean_file}:download?alt=media"
    with client.stream("GET", url, headers={"Authorization": f"Bearer {token}", "User-Agent": UA}, timeout=600.0) as r:
        r.raise_for_status()
        with dest.open("wb") as f:
            for chunk in r.iter_bytes(chunk_size=1024 * 1024):
                f.write(chunk)


def load_vectors_into_db(atlas_root: Path, env_name: str, manifest_path: Path, embeddings_parquet: Path, dim: int) -> None:
    db_url = load_db_url(atlas_root, env_name)
    print(f"[{env_name}] Loading embeddings into ai_copilot.knowledge_chunks...")

    # Read Parquet map: chunk_key -> vector list
    emb_tbl = pq.read_table(embeddings_parquet)
    keys = emb_tbl.column("chunk_key").to_pylist()
    vecs = emb_tbl.column("embedding").to_pylist()
    vec_map = dict(zip(keys, vecs))

    man_tbl = pq.read_table(manifest_path)
    man_rows = man_tbl.to_pylist()

    with psycopg.connect(db_url, autocommit=False) as conn, conn.cursor() as cur:
        # Drop HNSW & GIN indexes during bulk COPY for massive speedup, rebuild cleanly after
        cur.execute("DROP INDEX IF EXISTS ai_copilot.idx_chunks_embedding_hnsw;")
        cur.execute("DROP INDEX IF EXISTS ai_copilot.idx_chunks_content_tsv;")
        cur.execute("TRUNCATE TABLE ai_copilot.knowledge_chunks RESTART IDENTITY;")

        loaded = 0
        missing = 0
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
                    missing += 1
                    continue
                vec_str = "[" + ",".join(f"{x:.6g}" for x in v) + "]"
                copy.write_row((
                    c["entity_type"],
                    c["entity_id"],
                    c["person_id"],
                    c["org_id"],
                    c["source_system"],
                    c["source_captured_at"],
                    c["source_url"],
                    c["pub_or_award_year"],
                    c["domain_tags"] or [],
                    c["title"],
                    c["chunk_index"],
                    c["chunk_text"],
                    c["citation_label"],
                    vec_str,
                    f"gemini-embedding-001@{dim}",
                    c["content_sha256"],
                ))
                loaded += 1

        print(f"[{env_name}] Bulk-copied {loaded:,} embedded chunks (missing={missing}). Building HNSW + GIN indexes...")
        t_idx = time.perf_counter()
        cur.execute("SET maintenance_work_mem = '4GB';")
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
        print(f"[{env_name}] HNSW + GIN indexes built in {time.perf_counter() - t_idx:.1f}s!")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--submit", action="store_true", help="Upload prepared shards & start Gemini Batch API jobs")
    parser.add_argument("--poll", action="store_true", help="Poll running Gemini Batch jobs until all succeed")
    parser.add_argument("--load", action="store_true", help="Download succeeded outputs, save Parquet backup, load dev & staging DBs")
    parser.add_argument("--load-parquet", action="store_true", help="Load directly from existing local Parquet backup")
    parser.add_argument("--envs", default="dev,staging", help="Comma-separated DB targets to load")
    parser.add_argument("--dim", type=int, default=768)
    parser.add_argument("--poll-interval", type=int, default=20)
    args = parser.parse_args()

    atlas_root = Path(__file__).resolve().parents[1]
    shards_dir = atlas_root / "etl" / "batch_shards"
    manifest_path = shards_dir / "chunks_manifest.parquet"
    model_tag = f"gemini-embedding-001@{args.dim}"
    dev_db = load_db_url(atlas_root, "dev")

    if args.load_parquet:
        if not BACKUP_PARQUET.exists():
            raise FileNotFoundError(f"Backup Parquet not found: {BACKUP_PARQUET}")
        for e in [x.strip() for x in args.envs.split(",") if x.strip()]:
            load_vectors_into_db(atlas_root, e, manifest_path, BACKUP_PARQUET, args.dim)
        return

    proxy_url, batch_token = load_batch_credentials(atlas_root)

    with httpx.Client() as client, psycopg.connect(dev_db, autocommit=True) as conn:
        with conn.cursor() as cur:
            if args.submit:
                cur.execute(
                    "SELECT shard_index, shard_file, status, uploaded_file_name, batch_job_name FROM etl_ops.embedding_batches WHERE embedding_model = %s ORDER BY shard_index",
                    (model_tag,),
                )
                rows = cur.fetchall()
                for sidx, sfile, status, up_name, job_name in rows:
                    if status in ("submitted", "running", "succeeded", "loaded") and job_name:
                        print(f"Shard {sidx:03d} already {status} ({job_name}), skipping submit.")
                        continue
                    sp = Path(sfile)
                    if not up_name:
                        print(f"Uploading shard {sidx:03d} ({sp.stat().st_size / 1e6:.1f} MB) via Cloudflare Worker...")
                        up_name = upload_shard_resumable(client, proxy_url, batch_token, sp)
                        cur.execute(
                            "UPDATE etl_ops.embedding_batches SET uploaded_file_name = %s, status = 'uploaded', updated_at = now() WHERE shard_index = %s AND embedding_model = %s",
                            (up_name, sidx, model_tag),
                        )
                        print(f"  -> Uploaded as {up_name}")
                    print(f"Submitting asyncBatchEmbedContent for shard {sidx:03d}...")
                    job_name = submit_batch_job(client, proxy_url, batch_token, up_name, f"asu-atlas-shard-{sidx:03d}")
                    cur.execute(
                        "UPDATE etl_ops.embedding_batches SET batch_job_name = %s, status = 'submitted', updated_at = now() WHERE shard_index = %s AND embedding_model = %s",
                        (job_name, sidx, model_tag),
                    )
                    print(f"  -> Batch job submitted: {job_name}")

            if args.poll:
                while True:
                    cur.execute(
                        "SELECT shard_index, batch_job_name, status FROM etl_ops.embedding_batches WHERE embedding_model = %s ORDER BY shard_index",
                        (model_tag,),
                    )
                    rows = cur.fetchall()
                    pending = 0
                    failed = 0
                    for sidx, job_name, status in rows:
                        if status in ("succeeded", "loaded"):
                            continue
                        if not job_name:
                            pending += 1
                            continue
                        info = poll_batch_job(client, proxy_url, batch_token, job_name)
                        meta = info.get("metadata") or info
                        state = meta.get("state") or info.get("state") or "UNKNOWN"
                        done = bool(info.get("done"))
                        out_file = (
                            (info.get("response") or {}).get("responsesFile")
                            or (meta.get("output") or {}).get("responsesFile")
                            or (info.get("dest") or {}).get("fileName")
                        )
                        print(f"  shard {sidx:03d} ({job_name}): state={state} done={done} out={out_file}")
                        if state in ("BATCH_STATE_SUCCEEDED", "JOB_STATE_SUCCEEDED") or (done and out_file):
                            cur.execute(
                                "UPDATE etl_ops.embedding_batches SET status = 'succeeded', output_file_name = %s, updated_at = now() WHERE shard_index = %s AND embedding_model = %s",
                                (out_file, sidx, model_tag),
                            )
                        elif state in ("BATCH_STATE_FAILED", "BATCH_STATE_CANCELLED", "BATCH_STATE_EXPIRED") or (done and info.get("error")):
                            err = json.dumps(info.get("error") or state)[:500]
                            cur.execute(
                                "UPDATE etl_ops.embedding_batches SET status = 'failed', error_message = %s, updated_at = now() WHERE shard_index = %s AND embedding_model = %s",
                                (err, sidx, model_tag),
                            )
                            failed += 1
                        else:
                            cur.execute(
                                "UPDATE etl_ops.embedding_batches SET status = 'running', updated_at = now() WHERE shard_index = %s AND embedding_model = %s",
                                (sidx, model_tag),
                            )
                            pending += 1
                    if failed > 0:
                        raise RuntimeError(f"{failed} batch shard(s) failed! Check etl_ops.embedding_batches.")
                    if pending == 0:
                        print("All Gemini Batch API embedding shards SUCCEEDED!")
                        break
                    print(f"{pending} shard(s) still running — sleeping {args.poll_interval}s...")
                    time.sleep(args.poll_interval)

            if args.load:
                BACKUP_DIR.mkdir(parents=True, exist_ok=True)
                cur.execute(
                    "SELECT shard_index, output_file_name FROM etl_ops.embedding_batches WHERE embedding_model = %s AND status IN ('succeeded','loaded') ORDER BY shard_index",
                    (model_tag,),
                )
                rows = cur.fetchall()
                if not rows:
                    raise RuntimeError("No succeeded batch shards ready to download/load.")

                all_keys: list[str] = []
                all_vecs: list[list[float]] = []
                for sidx, out_file in rows:
                    dest = shards_dir / f"output_{sidx:03d}.jsonl"
                    if not dest.exists():
                        print(f"Downloading shard {sidx:03d} results ({out_file})...")
                        download_batch_results(client, proxy_url, batch_token, out_file, dest)
                    with dest.open("r", encoding="utf-8") as f:
                        for line in f:
                            if not line.strip():
                                continue
                            obj = json.loads(line)
                            key = obj.get("key")
                            resp = obj.get("response") or {}
                            vals = (resp.get("embedding") or {}).get("values")
                            if key and vals:
                                all_keys.append(key)
                                all_vecs.append(l2_normalize(vals))

                print(f"Writing local Parquet backup ({len(all_keys):,} vectors) -> {BACKUP_PARQUET}")
                pa_tbl = pa.table({
                    "chunk_key": pa.array(all_keys, type=pa.string()),
                    "embedding": pa.array(all_vecs, type=pa.list_(pa.float32(), args.dim)),
                })
                pq.write_table(pa_tbl, BACKUP_PARQUET, compression="zstd")

                for e in [x.strip() for x in args.envs.split(",") if x.strip()]:
                    load_vectors_into_db(atlas_root, e, manifest_path, BACKUP_PARQUET, args.dim)

                cur.execute("UPDATE etl_ops.embedding_batches SET status = 'loaded', updated_at = now() WHERE embedding_model = %s", (model_tag,))
                print("Full Gemini Batch embedding load complete across target environments!")


if __name__ == "__main__":
    main()
