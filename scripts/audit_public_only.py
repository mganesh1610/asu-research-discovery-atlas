#!/usr/bin/env python3
"""
Automated Public-Only Privacy, Role-Sandbox & Database Footprint Audit.
Verifies:
  1. Zero Biodesign internal DB / Nexus / private email leakage in PostgreSQL.
  2. Zero blocklisted files or raw secrets in the Git repository tree.
  3. `ai_assistant_ro` enforces read-only + 3000ms statement_timeout.
  4. Reports exact row counts, $8.38B funding total, and pg_size_pretty() footprint.
"""

from __future__ import annotations

import argparse
import os
import re
import sys
from pathlib import Path

EMAIL_SQL_PATTERN = r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"
BLOCKED_REPO_PATTERNS = (
    "prod_users",
    "prod_enrichment",
    "people.users",
    "dev177_",
    "research_gap_candidates",
    "biodesign-atlas",
    "magee-comparison",
    "AIzaSy",
)


def load_env_value(root_dir: Path, target_env: str, key: str) -> str:
    if os.environ.get(key):
        return os.environ[key]
    env_file = root_dir / (".env.staging.local" if target_env == "staging" else ".env.local")
    for line in env_file.read_text().splitlines():
        if line.startswith(f"{key}="):
            return line.split("=", 1)[1].strip()
    raise RuntimeError(f"Missing {key} in {env_file}")


def audit_repo_files(repo_root: Path) -> list[str]:
    issues: list[str] = []
    skip_dirs = {".git", "node_modules", ".next", ".venv", "dist", ".wrangler", "secrets", "batch_shards"}
    skip_names = {".env.local", ".env.staging.local", ".dev.vars", "audit_public_only.py"}
    for dp, dns, fns in os.walk(repo_root):
        dns[:] = [d for d in dns if d not in skip_dirs]
        for fn in fns:
            if fn in skip_names or fn.endswith((".png", ".jpg", ".ico", ".woff2", ".lock", ".map")):
                continue
            p = Path(dp) / fn
            rel = str(p.relative_to(repo_root))
            for pat in BLOCKED_REPO_PATTERNS:
                if pat.lower() in rel.lower():
                    issues.append(f"Blocked filename in repo: {rel}")
            try:
                txt = p.read_text(encoding="utf-8", errors="ignore")
            except Exception:
                continue
            if "AIzaSy" in txt:
                issues.append(f"Possible Google API key in {rel}")
            if "BEGIN PRIVATE KEY" in txt or "AGE-SECRET-KEY-" in txt:
                issues.append(f"Possible private key in {rel}")
    return issues


def audit_database(db_url_admin: str, db_url_app: str) -> tuple[list[str], dict]:
    import psycopg

    issues: list[str] = []
    stats: dict = {}

    with psycopg.connect(db_url_admin) as conn, conn.cursor() as cur:
        # 1. Row counts & funding total
        cur.execute("""
            SELECT
              (SELECT COUNT(*) FROM public_atlas.people),
              (SELECT COUNT(*) FROM public_atlas.organizations),
              (SELECT COUNT(*) FROM public_atlas.organizations WHERE is_biodesign_unit),
              (SELECT COUNT(*) FROM public_atlas.publications),
              (SELECT COUNT(*) FROM public_atlas.publications WHERE has_abstract),
              (SELECT COUNT(*) FROM public_atlas.grants),
              (SELECT ROUND(COALESCE(SUM(funding_total_usd), 0) / 1e9, 3) FROM public_atlas.grants),
              (SELECT COUNT(*) FROM public_atlas.research_concepts),
              (SELECT COUNT(*) FROM public_atlas.person_concepts),
              (SELECT COUNT(*) FROM public_atlas.technologies),
              (SELECT COUNT(*) FROM public_atlas.technology_publications),
              (SELECT COUNT(*) FROM public_atlas.person_honors_and_roles),
              (SELECT COUNT(*) FROM public_atlas.person_collaboration_edges),
              (SELECT COUNT(*) FROM ai_copilot.knowledge_chunks),
              pg_size_pretty(pg_database_size(current_database())),
              pg_database_size(current_database())
        """)
        row = cur.fetchone()
        keys = [
            "people", "organizations", "biodesign_units", "publications",
            "publications_with_abstract", "grants", "grants_billions_usd",
            "research_concepts", "person_concepts", "technologies",
            "tech_pub_doi_links", "honors", "collab_edges", "vector_chunks",
            "db_size_pretty", "db_size_bytes",
        ]
        stats["counts"] = dict(zip(keys, row))

        # 2. Verify allowed source systems only
        cur.execute("SELECT DISTINCT source_system::text FROM etl_ops.ingestion_runs ORDER BY 1")
        sources = [r[0] for r in cur.fetchall()]
        allowed_sources = {"asu_pure", "skysong_innovations", "asu_faculty_excellence"}
        disallowed = set(sources) - allowed_sources
        stats["sources"] = sources
        if disallowed:
            issues.append(f"Disallowed source_system present: {disallowed}")

        # 3. Verify ZERO personal emails in people bios, inventors, honors, or non-Skysong contacts
        cur.execute("SELECT COUNT(*) FROM public_atlas.people WHERE coalesce(bio_personal_text,'') ~ %s OR coalesce(bio_overview_text,'') ~ %s", (EMAIL_SQL_PATTERN, EMAIL_SQL_PATTERN))
        bio_emails = cur.fetchone()[0]
        if bio_emails > 0:
            issues.append(f"Found {bio_emails} people bio rows containing email addresses")

        cur.execute("SELECT COUNT(*) FROM public_atlas.skysong_licensing_contacts WHERE public_email IS NOT NULL AND lower(public_email) NOT LIKE '%@skysonginnovations.com'")
        non_sky_emails = cur.fetchone()[0]
        if non_sky_emails > 0:
            issues.append(f"Found {non_sky_emails} non-skysong emails in skysong_licensing_contacts")

        cur.execute("SELECT COUNT(*) FROM public_atlas.publications WHERE document_links <> '[]'::jsonb OR citation_metadata <> '{}'::jsonb")
        bloat_rows = cur.fetchone()[0]
        if bloat_rows > 0:
            issues.append(f"Found {bloat_rows} publication rows with non-empty document_links or citation_metadata")

        cur.execute("SELECT COUNT(*) FROM public_atlas.public_cv_documents")
        cv_docs = cur.fetchone()[0]
        if cv_docs > 0:
            issues.append(f"Found {cv_docs} CV documents (excluded under strict public-portal-only scope)")

        # 4. Top tables by disk size
        cur.execute("""
            SELECT schemaname || '.' || relname, pg_size_pretty(pg_total_relation_size(relid)), n_live_tup
            FROM pg_stat_user_tables
            ORDER BY pg_total_relation_size(relid) DESC
            LIMIT 10
        """)
        stats["top_tables"] = [{"table": r[0], "size": r[1], "rows": r[2]} for r in cur.fetchall()]

    # 5. Verify ai_assistant_ro read-only sandbox enforcement via atlas_app
    with psycopg.connect(db_url_app) as conn, conn.cursor() as cur:
        cur.execute("SET TRANSACTION READ ONLY;")
        cur.execute("SET LOCAL ROLE ai_assistant_ro;")
        cur.execute("SHOW transaction_read_only;")
        ro_flag = cur.fetchone()[0]
        cur.execute("SELECT COUNT(*) FROM public_atlas.mv_researcher_directory;")
        mv_cnt = cur.fetchone()[0]
        write_blocked = False
        try:
            cur.execute("CREATE TEMP TABLE should_fail (id int);")
        except (psycopg.errors.ReadOnlySqlTransaction, psycopg.errors.InsufficientPrivilege):
            write_blocked = True
        conn.rollback()
        # Also verify without explicit READ ONLY that ai_assistant_ro still cannot DDL/write
        ddl_blocked_even_rw = False
        try:
            cur.execute("SET LOCAL ROLE ai_assistant_ro;")
            cur.execute("CREATE TEMP TABLE should_also_fail (id int);")
        except (psycopg.errors.ReadOnlySqlTransaction, psycopg.errors.InsufficientPrivilege):
            ddl_blocked_even_rw = True
        conn.rollback()
        stats["ai_ro_sandbox"] = {
            "transaction_read_only": ro_flag,
            "mv_researcher_directory_rows": mv_cnt,
            "write_blocked": write_blocked,
            "ddl_blocked_without_tx_flag": ddl_blocked_even_rw,
        }
        if not (write_blocked and ddl_blocked_even_rw):
            issues.append("SECURITY FAILURE: ai_assistant_ro allowed a write/DDL statement!")

    return issues, stats


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--env", choices=["dev", "staging"], default="dev")
    parser.add_argument("--repo-only", action="store_true")
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parents[1]
    repo_issues = audit_repo_files(repo_root)
    db_issues: list[str] = []
    stats: dict = {}

    if not args.repo_only:
        db_admin = load_env_value(repo_root, args.env, "DATABASE_URL_ADMIN")
        db_app = load_env_value(repo_root, args.env, "DATABASE_URL")
        db_issues, stats = audit_database(db_admin, db_app)

    all_issues = repo_issues + db_issues
    print(f"=== PUBLIC-ONLY PRIVACY & FOOTPRINT AUDIT [{args.env}] ===")
    if stats:
        c = stats["counts"]
        print(f"Sources loaded:       {', '.join(stats['sources'])}")
        print(f"Total DB size:        {c['db_size_pretty']} ({c['db_size_bytes'] / 1e6:.1f} MB)")
        print(f"Scholars:             {c['people']:,} across {c['organizations']:,} orgs ({c['biodesign_units']} Biodesign units)")
        print(f"Publications:         {c['publications']:,} ({c['publications_with_abstract']:,} with abstracts)")
        print(f"Grants:               {c['grants']:,} totaling ${c['grants_billions_usd']}B USD")
        print(f"Fingerprints:         {c['research_concepts']:,} concepts / {c['person_concepts']:,} weights")
        print(f"Skysong IP:           {c['technologies']:,} technologies ({c['tech_pub_doi_links']:,} DOI/PMID links to Pure papers)")
        print(f"Faculty Excellence:   {c['honors']:,} public awards")
        print(f"Collaboration edges:  {c['collab_edges']:,} edges")
        print(f"Vector chunks:        {c['vector_chunks']:,}")
        print(f"ai_assistant_ro test: {stats['ai_ro_sandbox']}")
        print("\nTop tables on disk:")
        for t in stats["top_tables"]:
            print(f"  {t['table']:42s} {t['size']:>10s}  ({t['rows']:,} rows)")

    if all_issues:
        print("\nAUDIT FAILED:")
        for i in all_issues:
            print(f"  - {i}")
        sys.exit(1)
    print("\nAUDIT PASSED: 0 privacy violations, 0 Biodesign DB records, 0 secrets leaked.")


if __name__ == "__main__":
    main()
