#!/usr/bin/env python3
"""
ASU Public Research Discovery Atlas — Strict Public-Only ETL Loader
====================================================================
Ingests EXCLUSIVELY the 3 allowlisted pure public website captures:
  1. ASU Pure Public Portal (https://asu.elsevierpure.com/, captured 2026-10-08)
  2. Skysong Innovations Public WP API (https://skysonginnovations.com/, captured 2026-12-02)
  3. ASU Faculty Excellence Public Portal (https://www.asu.edu/academics/faculty-excellence/, captured 2026-12-02)

STRICT PRIVACY GUARDRAILS:
  - ZERO Biodesign internal dev/prod `people` or `users` records, passwords, or UIDs.
  - ZERO Nexus Research Roster data or CV-roster-derived files.
  - Drops `profiles.emails`, `publications.source_page_text`, `document_links`,
    `citation_metadata` (which contains author emails), and `properties`.
  - Strips `skytech_inventors_email_address` and `skytech_inventors_phone_number`
    from Skysong inventor records (retaining only public @skysonginnovations.com licensing desk).

Usage:
  cd public-research-atlas/etl
  uv run python load_public_atlas.py --env dev
  uv run python load_public_atlas.py --env staging
"""

from __future__ import annotations

import argparse
import ast
import csv
import hashlib
import html
import io
import json
import os
import re
import sys
import time
import unicodedata
import uuid
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

import psycopg
from bs4 import BeautifulSoup

# Increase CSV field limit for large profiles/abstracts
csv.field_size_limit(10 * 1024 * 1024)

ATLAS_NS = uuid.UUID("7f4c9a12-4b11-4f88-a731-0f162c8d2026")

# Strict blocklist tokens — loader refuses to open any path containing these
BLOCKED_PATH_TOKENS = (
    "prod_users",
    "prod_enrichment",
    "mapping_pass1",
    "asu_search_prod_profiles",
    "identity_resolution_pass1",
    "extra_edited_uids",
    "CV Extract",
    "asu-cvs-",
    "asu-directory-",
    "dev177_",
    "comparison_",
    "biodesign-atlas",
    "magee-comparison-site",
)

DOI_RE = re.compile(r"\b(10\.\d{4,9}/[^\s<>\"'\]\);,]+)", re.IGNORECASE)
PMID_RE = re.compile(r"(?:pubmed\.ncbi\.nlm\.nih\.gov/|PMID[:\s]+)(\d{6,9})", re.IGNORECASE)
EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
SHORT_CODE_RE = re.compile(r"\(([A-Z0-9&-]{2,14})\)\s*$")
PURE_PERSON_SLUG_RE = re.compile(r"/persons/([^/?#]+)")


def assert_public_path(path: Path) -> Path:
    s = str(path)
    for bad in BLOCKED_PATH_TOKENS:
        if bad.lower() in s.lower():
            raise RuntimeError(f"PRIVACY BLOCK: Refusing to open blocklisted path: {path}")
    if not path.exists():
        raise FileNotFoundError(f"Allowlisted public export not found: {path}")
    return path


def det_uuid(kind: str, key: str) -> str:
    return str(uuid.uuid5(ATLAS_NS, f"{kind}:{key}"))


def clean_str(val: Any) -> str | None:
    if val is None:
        return None
    s = str(val).strip()
    if not s or s.lower() in ("none", "null", "nan", "n/a"):
        return None
    return s


def clean_int(val: Any) -> int | None:
    s = clean_str(val)
    if s is None:
        return None
    try:
        return int(float(s))
    except (ValueError, TypeError):
        return None


def clean_float(val: Any) -> float | None:
    s = clean_str(val)
    if s is None:
        return None
    try:
        return float(s)
    except (ValueError, TypeError):
        return None


def clean_bool(val: Any, default: bool = False) -> bool:
    if isinstance(val, bool):
        return val
    s = clean_str(val)
    if s is None:
        return default
    return s.lower() in ("true", "1", "yes", "t")


def normalize_name(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text)
    ascii_only = "".join(ch for ch in nfkd if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9]+", " ", ascii_only.lower()).strip()


def slugify(text: str, max_len: int = 96) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", normalize_name(text)).strip("-")
    return (s[:max_len].strip("-")) or "item"


def parse_list(val: Any) -> list[str]:
    if val is None:
        return []
    if isinstance(val, list):
        return [str(x).strip() for x in val if clean_str(x)]
    s = clean_str(val)
    if not s:
        return []
    if s.startswith("[") and s.endswith("]"):
        try:
            parsed = ast.literal_eval(s)
            if isinstance(parsed, list):
                return [str(x).strip() for x in parsed if clean_str(x)]
        except Exception:
            pass
    # Comma/semicolon separated fallback
    if ";" in s:
        return [p.strip() for p in s.split(";") if p.strip()]
    return [p.strip() for p in s.split(",") if p.strip()]


def parse_pure_date(raw: str | None) -> date | None:
    s = clean_str(raw)
    if not s:
        return None
    # Formats seen: '2023/05/31', '2023-05-31', '9/15/23', '9/15/2023'
    for fmt in ("%Y/%m/%d", "%Y-%m-%d", "%m/%d/%Y", "%b %d %Y", "%B %d %Y", "%d %b %Y"):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            continue
    # 2-digit year like '9/15/23' or '5/14/24'
    m = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{2})$", s)
    if m:
        mm, dd, yy = int(m.group(1)), int(m.group(2)), int(m.group(3))
        year = 1900 + yy if yy >= 70 else 2000 + yy
        try:
            return date(year, mm, dd)
        except ValueError:
            return None
    # Year/month or year only
    m2 = re.match(r"^(\d{4})[/-](\d{1,2})$", s)
    if m2:
        try:
            return date(int(m2.group(1)), int(m2.group(2)), 1)
        except ValueError:
            return None
    m3 = re.match(r"^(\d{4})$", s)
    if m3:
        y = int(m3.group(1))
        if 1800 <= y <= 2100:
            return date(y, 1, 1)
    return None


def parse_timestamp(raw: str | None, fallback: str = "2026-10-08T00:00:00+00:00") -> str:
    s = clean_str(raw)
    if not s:
        return fallback
    if s.isdigit():
        try:
            ts = int(s)
            if 946684800 <= ts <= 2524608000:
                return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()
        except Exception:
            pass
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt).replace(tzinfo=timezone.utc).isoformat()
        except ValueError:
            continue
    return s


def map_pub_category(raw_type: str | None) -> str:
    t = (raw_type or "").lower()
    if "review" in t:
        return "review_article"
    if "article" in t:
        return "journal_article"
    if "conference" in t or "proceeding" in t or "poster" in t or "abstract" in t:
        return "conference_paper"
    if "chapter" in t:
        return "book_chapter"
    if "book" in t or "monograph" in t or "anthology" in t:
        return "book_or_monograph"
    if "editorial" in t or "comment" in t or "foreword" in t:
        return "editorial_or_comment"
    if "letter" in t or "note" in t or "short survey" in t or "erratum" in t:
        return "letter_or_note"
    if "preprint" in t or "working paper" in t:
        return "preprint"
    if "patent" in t:
        return "patent_or_disclosure"
    if "report" in t or "thesis" in t or "dissertation" in t:
        return "report_or_thesis"
    return "other"


def map_grant_status(raw: str | None) -> str:
    s = (raw or "").lower()
    if "active" in s or "ongoing" in s or "running" in s:
        return "active"
    if "finish" in s or "complet" in s or "closed" in s or "ended" in s:
        return "finished"
    if "pend" in s or "upcoming" in s or "not started" in s:
        return "pending"
    return "unknown"


# Exact 16 public ASU Biodesign Institute research centers as published in ASU Pure
BIODESIGN_SHORT_CODES = {
    "ASD", "NDRC", "BSS", "BB", "BE", "EB", "FAM", "HTM",
    "CIVV", "IM", "ME", "MDB", "PD", "SMB", "SM3",
}
BIODESIGN_EXACT_NAMES = {
    "evolution and medicine, center for",
    "applied structural discovery, center for (asd)",
    "asu-banner neurodegenerative disease research center (ndrc)",
    "biocomputing, security and society, center for (bss)",
    "bioelectronics and biosensors, center for (bb)",
    "bioenergetics, center for (be)",
    "environmental biotechnology, swette center for (eb)",
    "fundamental and applied microbiomics, center for (fam)",
    "health through microbiomes, center for (htm)",
    "immunotherapy, vaccines and virotherapy, center for (civv)",
    "innovations in medicine, center for (im)",
    "mechanisms of evolution, center for (me)",
    "molecular design and biomimetics, center for (mdb)",
    "personalized diagnostics, virginia g. piper center for (pd)",
    "single molecule biophysics, center for (smb)",
    "sustainable macromolecular materials and manufacturing, center for (sm3)",
}

def is_biodesign_org(org_name: str, short_code: str | None) -> bool:
    low = org_name.strip().lower()
    return ("biodesign" in low) or (low in BIODESIGN_EXACT_NAMES) or (short_code in BIODESIGN_SHORT_CODES)

def classify_org_type(name: str) -> str:
    low = name.lower()
    if "college" in low:
        return "college"
    if "school" in low:
        return "school"
    if "institute" in low or "biodesign" in low:
        return "institute"
    if "center" in low or "centre" in low:
        return "center"
    if "lab" in low:
        return "lab"
    if "initiative" in low:
        return "initiative"
    if "department" in low:
        return "department"
    return "unit"


def classify_funder_sector(name: str) -> tuple[str, str | None]:
    low = name.lower()
    short = None
    m = SHORT_CODE_RE.search(name)
    if m:
        short = m.group(1)
    if any(k in low for k in (
        "national science foundation", "national institutes of health", "(nih)", "(nsf)",
        "department of defense", "department of energy", "nasa", "national aeronautics",
        "darpa", "office of naval research", "air force", "army research", "u.s. department",
        "united states", "federal", "centers for disease control", "environmental protection agency",
        "veterans affairs", "national institute of", "national cancer", "national heart",
        "national endowment", "usgs", "noaa", "usda", "arpa-e", "barDA".lower()
    )):
        return "federal", short
    if any(k in low for k in ("arizona state university", "asu ", "biodesign")):
        return "internal_asu", short
    if any(k in low for k in ("state of arizona", "arizona department", "city of ", "maricopa", "arizona biomedical")):
        return "state_local", short
    if any(k in low for k in ("foundation", "trust", "charity", "society", "association", "simons", "gates", "sloan", "moore", "keck", "wellcome", "american heart", "american cancer", "alzheimer")):
        return "foundation", short
    if any(k in low for k in ("inc", "corp", "llc", "ltd", "gmbh", "technologies", "intel", "google", "microsoft", "pfizer", "boeing", "honeywell", "lockheed", "nvidia", "meta", "ibm")):
        return "industry", short
    if any(k in low for k in ("european", "united kingdom", "canada", "international", "world health")):
        return "international", short
    return "other", short


def normalize_doi(raw: str | None) -> str | None:
    s = clean_str(raw)
    if not s:
        return None
    s = re.sub(r"^https?://(dx\.)?doi\.org/", "", s, flags=re.IGNORECASE).strip()
    s = s.rstrip(".,;)")
    return s.lower() if s else None


def normalize_academic_rank(title: str | None) -> str | None:
    t = (title or "").lower()
    if not t:
        return None
    if "regents" in t:
        return "Regents Professor"
    if "president" in t and "professor" in t:
        return "President's Professor"
    if "assistant" in t and "professor" in t:
        return "Assistant Professor"
    if "associate" in t and "professor" in t:
        return "Associate Professor"
    if "clinical" in t:
        return "Clinical Faculty"
    if "research" in t and ("professor" in t or "scientist" in t):
        return "Research Faculty"
    if "professor" in t:
        return "Professor"
    if "lecturer" in t or "instructor" in t:
        return "Teaching Faculty"
    if "director" in t or "dean" in t or "chair" in t:
        return "Academic Leadership"
    return "Scholar / Fellow"


def parse_skysong_html(desc_html: str) -> dict[str, Any]:
    if not desc_html:
        return {
            "summary": None,
            "applications": None,
            "benefits": None,
            "references": None,
            "plain": None,
            "pdfs": [],
            "images": [],
            "dois": [],
            "pmids": [],
        }
    soup = BeautifulSoup(desc_html, "html.parser")
    pdfs: list[str] = []
    images: list[str] = []
    for a in soup.find_all("a", href=True):
        href = str(a["href"]).strip()
        if href.lower().endswith(".pdf") or ".pdf?" in href.lower():
            if href not in pdfs:
                pdfs.append(href)
    for img in soup.find_all("img", src=True):
        src = str(img["src"]).strip()
        if src.startswith("http") and src not in images:
            images.append(src)

    plain = re.sub(r"\n{3,}", "\n\n", soup.get_text("\n")).strip()
    # Scrub any accidental email addresses in description text outside skysonginnovations.com
    def scrub_non_skysong_email(m: re.Match[str]) -> str:
        addr = m.group(0)
        return addr if addr.lower().endswith("@skysonginnovations.com") else "[redacted]"

    plain = EMAIL_RE.sub(scrub_non_skysong_email, plain)

    dois = sorted({normalize_doi(m.group(1)) for m in DOI_RE.finditer(desc_html) if normalize_doi(m.group(1))})
    pmids = sorted({m.group(1) for m in PMID_RE.finditer(desc_html)})

    # Split common Skysong sections
    sec_re = re.compile(
        r"(?:^|\n)\s*(Potential Applications|Benefits and Advantages|Benefits|Advantages|More Information|References|Related Publications)\s*:?\s*\n",
        re.IGNORECASE,
    )
    parts = sec_re.split(plain)
    summary = parts[0].strip() if parts else plain
    apps_parts: list[str] = []
    ben_parts: list[str] = []
    ref_parts: list[str] = []
    for i in range(1, len(parts) - 1, 2):
        hdr = parts[i].lower()
        body = parts[i + 1].strip()
        if "application" in hdr:
            apps_parts.append(body)
        elif "benefit" in hdr or "advantage" in hdr:
            ben_parts.append(body)
        else:
            ref_parts.append(body)

    return {
        "summary": summary or None,
        "applications": "\n\n".join(apps_parts) or None,
        "benefits": "\n\n".join(ben_parts) or None,
        "references": "\n\n".join(ref_parts) or None,
        "plain": plain or None,
        "pdfs": pdfs,
        "images": images,
        "dois": dois,
        "pmids": pmids,
    }


def load_env_db_url(root_dir: Path, target_env: str) -> str:
    if os.environ.get("DATABASE_URL_ADMIN"):
        return os.environ["DATABASE_URL_ADMIN"]
    env_file = root_dir / (".env.staging.local" if target_env == "staging" else ".env.local")
    if not env_file.exists():
        raise FileNotFoundError(f"Missing {env_file}")
    for line in env_file.read_text().splitlines():
        if line.startswith("DATABASE_URL_ADMIN="):
            return line.split("=", 1)[1].strip()
    raise RuntimeError(f"DATABASE_URL_ADMIN not found in {env_file}")


def copy_rows(cur: psycopg.Cursor, table: str, cols: list[str], rows: list[tuple[Any, ...]]) -> None:
    if not rows:
        return
    col_sql = ", ".join(cols)
    with cur.copy(f"COPY {table} ({col_sql}) FROM STDIN") as copy:
        for row in rows:
            copy.write_row(row)


def main() -> None:
    parser = argparse.ArgumentParser(description="Load strict public-only ASU research data into PostgreSQL 18")
    parser.add_argument("--env", choices=["dev", "staging"], default="dev")
    parser.add_argument(
        "--workspace-root",
        default=str(Path(__file__).resolve().parents[2]),
        help="Path to Elsevierpure workspace containing output/playwright/...",
    )
    args = parser.parse_args()

    t0 = time.perf_counter()
    atlas_root = Path(__file__).resolve().parents[1]
    ws_root = Path(args.workspace_root).resolve()

    pure_dir = ws_root / "output/playwright/asu_all_2433_20261008/exports"
    skysong_dir = ws_root / "output/playwright/skysong_20261202"
    fe_dir = ws_root / "output/playwright/asu_faculty_excellence_20261202"

    # Assert allowlisted public files exist and are clean
    f_profiles = assert_public_path(pure_dir / "profiles.csv")
    f_affiliations = assert_public_path(pure_dir / "affiliations.csv")
    f_images = assert_public_path(pure_dir / "image_links.csv")
    f_pubs = assert_public_path(pure_dir / "publications.jsonl")
    f_person_pubs = assert_public_path(pure_dir / "person_publications.csv")
    f_grants = assert_public_path(pure_dir / "grants.jsonl")
    f_grant_funding = assert_public_path(pure_dir / "grant_funding.csv")
    f_grant_inv = assert_public_path(pure_dir / "grant_investigators.csv")
    f_fingerprints = assert_public_path(pure_dir / "fingerprints.csv")
    f_annual_chart = assert_public_path(pure_dir / "annual_chart_counts.csv")
    f_annual_all = assert_public_path(pure_dir / "annual_all_publications.csv")
    f_skysong_raw = assert_public_path(skysong_dir / "wp_technologies_raw.json")
    f_skysong_tax = assert_public_path(skysong_dir / "taxonomy_labels.json")
    f_fe_raw = assert_public_path(fe_dir / "faculty_excellence_raw.json")

    db_url = load_env_db_url(atlas_root, args.env)
    print(f"[{args.env}] Connecting to PostgreSQL...")

    with psycopg.connect(db_url, autocommit=False) as conn:
        with conn.cursor() as cur:
            # Clean existing public_atlas & etl_ops rows for deterministic reload
            print(f"[{args.env}] Truncating public_atlas tables for clean public reload...")
            cur.execute("""
                TRUNCATE TABLE
                  public_atlas.person_collaboration_edges,
                  public_atlas.person_career_education,
                  public_atlas.person_cv_sections,
                  public_atlas.public_cv_documents,
                  public_atlas.person_honors_and_roles,
                  public_atlas.awarding_institutes,
                  public_atlas.technology_publications,
                  public_atlas.technology_patents,
                  public_atlas.technology_inventors,
                  public_atlas.technology_taxonomy_links,
                  public_atlas.technology_taxonomies,
                  public_atlas.technologies,
                  public_atlas.skysong_licensing_contacts,
                  public_atlas.person_annual_metrics,
                  public_atlas.person_concepts,
                  public_atlas.research_concepts,
                  public_atlas.grant_investigators,
                  public_atlas.grant_funding_tranches,
                  public_atlas.grants,
                  public_atlas.funders,
                  public_atlas.person_publications,
                  public_atlas.publications,
                  public_atlas.person_media,
                  public_atlas.person_affiliations,
                  public_atlas.person_source_links,
                  public_atlas.people,
                  public_atlas.organization_aliases,
                  public_atlas.organizations,
                  etl_ops.ingestion_runs
                CASCADE;
            """)

            # Disable FTS triggers during bulk COPY for 10x faster load (rebuilt in bulk SQL after)
            for tbl in ("people", "publications", "grants", "technologies", "person_honors_and_roles"):
                cur.execute(f"ALTER TABLE public_atlas.{tbl} DISABLE TRIGGER USER;")

            # Create provenance ingestion runs
            run_pure = det_uuid("run", "asu_pure:2026-10-08")
            run_sky = det_uuid("run", "skysong_innovations:2026-12-02")
            run_fe = det_uuid("run", "asu_faculty_excellence:2026-12-02")
            cur.execute(
                """
                INSERT INTO etl_ops.ingestion_runs (run_id, source_system, snapshot_label, captured_at, status, notes)
                VALUES
                  (%s, 'asu_pure', 'asu_all_2433_20261008', '2026-10-08T22:00:00+00:00', 'running', 'Public ASU Pure portal export only; emails & raw HTML excluded'),
                  (%s, 'skysong_innovations', 'skysong_public_20261202', '2026-12-02T20:29:00+00:00', 'running', 'Public Skysong WP API only; hidden inventor emails/phones scrubbed'),
                  (%s, 'asu_faculty_excellence', 'asu_fe_public_20261202', '2026-12-02T23:21:00+00:00', 'running', 'Public ASU Faculty Excellence portal only')
                """,
                (run_pure, run_sky, run_fe),
            )

            # ------------------------------------------------------------------
            # 1. ORGANIZATIONS (from affiliations.csv)
            # ------------------------------------------------------------------
            print(f"[{args.env}] Loading organizations & affiliations...")
            orgs_by_norm: dict[str, tuple[str, str, str | None, str, str | None, bool]] = {}
            org_slug_seen: set[str] = set()
            affil_rows_raw: list[dict[str, str]] = []
            with f_affiliations.open(encoding="utf-8-sig", newline="") as f:
                for row in csv.DictReader(f):
                    affil_rows_raw.append(row)
                    org_name = clean_str(row.get("organisation"))
                    if not org_name:
                        continue
                    norm = normalize_name(org_name)
                    if norm not in orgs_by_norm:
                        oid = det_uuid("org", norm)
                        base_slug = slugify(org_name)
                        oslug = base_slug
                        idx = 2
                        while oslug in org_slug_seen:
                            oslug = f"{base_slug}-{idx}"
                            idx += 1
                        org_slug_seen.add(oslug)
                        m = SHORT_CODE_RE.search(org_name)
                        short_code = m.group(1) if m else None
                        org_type = classify_org_type(org_name)
                        is_bio = is_biodesign_org(org_name, short_code)
                        orgs_by_norm[norm] = (oid, oslug, org_name, short_code, org_type, clean_str(row.get("url")), is_bio)

            org_copy = [
                (oid, oslug, cname, scode, otype, ourl, is_bio)
                for (oid, oslug, cname, scode, otype, ourl, is_bio) in orgs_by_norm.values()
            ]
            copy_rows(
                cur,
                "public_atlas.organizations",
                ["org_id", "slug", "canonical_name", "short_code", "org_type", "pure_org_url", "is_biodesign_unit"],
                org_copy,
            )

            # Primary org per Pure person (first affiliation order=1, prioritizing Biodesign if also listed? Keep Pure order=1 as primary, plus check Biodesign flag via affiliations)
            primary_org_by_pure_slug: dict[str, str] = {}
            person_orgs_norm: dict[str, set[str]] = {}
            for row in affil_rows_raw:
                pslug = clean_str(row.get("person_id"))
                org_name = clean_str(row.get("organisation"))
                if not pslug or not org_name:
                    continue
                norm = normalize_name(org_name)
                oid = orgs_by_norm[norm][0]
                person_orgs_norm.setdefault(pslug, set()).add(norm)
                order_val = clean_int(row.get("order")) or 99
                if pslug not in primary_org_by_pure_slug or order_val == 1:
                    primary_org_by_pure_slug[pslug] = oid

            # ------------------------------------------------------------------
            # 2. PEOPLE (2,433 Public Pure Profiles — ZERO emails!)
            # ------------------------------------------------------------------
            print(f"[{args.env}] Loading 2,433 public ASU Pure profiles...")
            pure_slug_to_uuid: dict[str, str] = {}
            norm_name_to_uuids: dict[str, list[str]] = {}
            uuid_to_org_norms: dict[str, set[str]] = {}
            people_copy: list[tuple[Any, ...]] = []
            source_links_copy: list[tuple[Any, ...]] = []

            with f_profiles.open(encoding="utf-8-sig", newline="") as f:
                for row in csv.DictReader(f):
                    pslug = clean_str(row.get("person_id"))
                    name = clean_str(row.get("name"))
                    if not pslug or not name:
                        continue
                    pid = det_uuid("person", f"pure:{pslug}")
                    pure_slug_to_uuid[pslug] = pid
                    nname = normalize_name(name)
                    norm_name_to_uuids.setdefault(nname, []).append(pid)
                    uuid_to_org_norms[pid] = person_orgs_norm.get(pslug, set())

                    parts = name.split()
                    first_name = parts[0] if parts else None
                    last_name = parts[-1] if len(parts) > 1 else None
                    middle_name = " ".join(parts[1:-1]) if len(parts) > 2 else None

                    title = clean_str(row.get("title"))
                    rank = normalize_academic_rank(title)
                    scopus_url = clean_str(row.get("scopus_url"))
                    scopus_id = None
                    if scopus_url:
                        sm = re.search(r"authorId=(\d+)", scopus_url)
                        if sm:
                            scopus_id = sm.group(1)

                    bio_personal = clean_str(row.get("personal_profile_text"))
                    bio_overview = clean_str(row.get("profile_overview_text"))
                    # Scrub any incidental emails from overview text
                    if bio_personal:
                        bio_personal = EMAIL_RE.sub("[redacted]", bio_personal)
                    if bio_overview:
                        bio_overview = EMAIL_RE.sub("[redacted]", bio_overview)

                    captured_at = parse_timestamp(row.get("captured_at"))
                    people_copy.append((
                        pid,
                        pslug,
                        name,
                        first_name,
                        middle_name,
                        last_name,
                        title,
                        rank,
                        primary_org_by_pure_slug.get(pslug),
                        clean_str(row.get("image_url")),
                        clean_bool(row.get("image_is_placeholder"), True),
                        bio_personal,
                        bio_overview,
                        pslug,
                        clean_str(row.get("profile_url")),
                        scopus_id,
                        scopus_url,
                        clean_int(row.get("citations")),
                        clean_int(row.get("h_index")),
                        clean_int(row.get("publications_count")) or 0,
                        clean_int(row.get("grants_count")) or 0,
                        clean_int(row.get("fingerprint_count")) or 0,
                        "asu_pure",
                        True,
                        captured_at,
                    ))
                    source_links_copy.append((
                        pid,
                        "asu_pure",
                        pslug,
                        clean_str(row.get("profile_url")),
                        "source_native",
                        "pure_public_profile_slug",
                        1.0,
                        json.dumps({"capture_date": "2026-10-08"}),
                        captured_at,
                        run_pure,
                    ))

            copy_rows(
                cur,
                "public_atlas.people",
                [
                    "person_id", "slug", "display_name", "first_name", "middle_name", "last_name",
                    "primary_title", "academic_rank", "primary_org_id", "portrait_url",
                    "portrait_is_placeholder", "bio_personal_text", "bio_overview_text",
                    "pure_person_slug", "pure_profile_url", "scopus_author_id", "scopus_url",
                    "pure_citations_count", "pure_h_index", "pure_publications_count",
                    "pure_grants_count", "pure_fingerprints_count", "primary_source",
                    "has_pure_profile", "last_refreshed_at",
                ],
                people_copy,
            )
            copy_rows(
                cur,
                "public_atlas.person_source_links",
                [
                    "person_id", "source_system", "source_record_key", "source_url",
                    "match_status", "match_rule", "confidence_score", "evidence_json",
                    "captured_at", "ingestion_run_id",
                ],
                source_links_copy,
            )

            # Person affiliations
            affil_copy: list[tuple[Any, ...]] = []
            for row in affil_rows_raw:
                pslug = clean_str(row.get("person_id"))
                org_name = clean_str(row.get("organisation"))
                pid = pure_slug_to_uuid.get(pslug or "")
                if not pid or not org_name:
                    continue
                oid = orgs_by_norm[normalize_name(org_name)][0]
                order_val = clean_int(row.get("order")) or 1
                affil_copy.append((
                    pid, oid, org_name, clean_str(row.get("role")), clean_str(row.get("text")),
                    order_val, order_val == 1, "asu_pure", clean_str(row.get("url")),
                    "2026-10-08T22:00:00+00:00",
                ))
            copy_rows(
                cur,
                "public_atlas.person_affiliations",
                [
                    "person_id", "org_id", "raw_org_name", "role_title", "display_text",
                    "display_order", "is_primary", "source_system", "source_url", "captured_at",
                ],
                affil_copy,
            )

            # Person media
            media_copy: list[tuple[Any, ...]] = []
            seen_media: set[tuple[str, str]] = set()
            with f_images.open(encoding="utf-8-sig", newline="") as f:
                for row in csv.DictReader(f):
                    pid = pure_slug_to_uuid.get(clean_str(row.get("person_id")) or "")
                    img_url = clean_str(row.get("image_url"))
                    if not pid or not img_url or (pid, img_url) in seen_media:
                        continue
                    seen_media.add((pid, img_url))
                    media_copy.append((
                        pid, img_url, clean_str(row.get("variant")),
                        clean_bool(row.get("is_placeholder"), False),
                        "asu_pure", clean_str(row.get("source_url")),
                    ))
            copy_rows(
                cur,
                "public_atlas.person_media",
                ["person_id", "image_url", "variant", "is_placeholder", "source_system", "source_url"],
                media_copy,
            )

            # ------------------------------------------------------------------
            # 3. PUBLICATIONS (139,149 public works — zero source_page_text/document_links/citation_metadata)
            # ------------------------------------------------------------------
            print(f"[{args.env}] Streaming 139,149 public publications via COPY...")
            pub_slug_to_uuid: dict[str, str] = {}
            doi_to_pub_uuid: dict[str, str] = {}
            pmid_to_pub_uuid: dict[str, str] = {}
            pub_count = 0

            with cur.copy("""
                COPY public_atlas.publications (
                  publication_id, pure_pub_slug, title, abstract, pub_year, pub_date,
                  date_display, is_anomalous_year, doi, pmid, publication_url,
                  pub_category, raw_type, publication_status, journal_name, publisher,
                  volume, issue, pages, article_number, language, subject_areas,
                  authors_full_names, authors_display, bibliography_text,
                  scopus_citations, scopus_citations_url, source_system,
                  captured_at, ingestion_run_id
                ) FROM STDIN
            """) as copy:
                with f_pubs.open(encoding="utf-8") as f:
                    for line in f:
                        obj = json.loads(line)
                        pslug = clean_str(obj.get("publication_id"))
                        title = clean_str(obj.get("title")) or "(Untitled publication)"
                        if not pslug or pslug in pub_slug_to_uuid:
                            continue
                        pub_id = det_uuid("pub", pslug)
                        pub_slug_to_uuid[pslug] = pub_id

                        yr = clean_int(obj.get("year"))
                        is_anom = bool(yr is not None and yr < 1900)
                        pdate = parse_pure_date(obj.get("publication_date")) or parse_pure_date(obj.get("date_display"))
                        doi = normalize_doi(obj.get("doi"))
                        pmid = clean_str(obj.get("pmid"))
                        if doi and doi not in doi_to_pub_uuid:
                            doi_to_pub_uuid[doi] = pub_id
                        if pmid and pmid not in pmid_to_pub_uuid:
                            pmid_to_pub_uuid[pmid] = pub_id

                        raw_type = clean_str(obj.get("type"))
                        cat = map_pub_category(raw_type)
                        subj = parse_list(obj.get("subject_areas"))
                        authors = parse_list(obj.get("authors_full_names"))

                        copy.write_row((
                            pub_id, pslug, title, clean_str(obj.get("abstract")),
                            yr, pdate, clean_str(obj.get("date_display")), is_anom,
                            doi, pmid, clean_str(obj.get("publication_url")),
                            cat, raw_type, clean_str(obj.get("publication_status")),
                            clean_str(obj.get("journal")), clean_str(obj.get("publisher")),
                            clean_str(obj.get("volume")), clean_str(obj.get("issue")),
                            clean_str(obj.get("pages")), clean_str(obj.get("article_number")),
                            clean_str(obj.get("language")), subj, authors,
                            clean_str(obj.get("authors_from_listing")),
                            clean_str(obj.get("bibliography_text")),
                            clean_int(obj.get("scopus_citations")),
                            clean_str(obj.get("scopus_citations_url")),
                            "asu_pure",
                            parse_timestamp(obj.get("captured_at")),
                            run_pure,
                        ))
                        pub_count += 1
            print(f"[{args.env}] Loaded {pub_count:,} publications.")

            # Person <-> Publications (158,278 links)
            print(f"[{args.env}] Loading person_publications...")
            seen_pp: set[tuple[str, str]] = set()
            pp_count = 0
            with cur.copy("""
                COPY public_atlas.person_publications (
                  person_id, publication_id, match_status, source_system, source_page
                ) FROM STDIN
            """) as copy:
                with f_person_pubs.open(encoding="utf-8-sig", newline="") as f:
                    for row in csv.DictReader(f):
                        pid = pure_slug_to_uuid.get(clean_str(row.get("person_id")) or "")
                        pub_id = pub_slug_to_uuid.get(clean_str(row.get("publication_id")) or "")
                        if not pid or not pub_id or (pid, pub_id) in seen_pp:
                            continue
                        seen_pp.add((pid, pub_id))
                        copy.write_row((pid, pub_id, "source_native", "asu_pure", clean_str(row.get("source_page"))))
                        pp_count += 1
            print(f"[{args.env}] Loaded {pp_count:,} person_publications.")

            # ------------------------------------------------------------------
            # 4. GRANTS, FUNDERS, TRANCHES & INVESTIGATORS (16,259 grants / $8.38B)
            # ------------------------------------------------------------------
            print(f"[{args.env}] Loading 16,259 grants, funders, and investigators...")
            grant_slug_to_uuid: dict[str, str] = {}
            grant_count = 0
            with cur.copy("""
                COPY public_atlas.grants (
                  grant_id, pure_grant_slug, title, grant_url, status, grant_type,
                  start_date, end_date, start_year, end_year, period_display,
                  funding_total_usd, description, organisations, properties_json,
                  source_system, captured_at, ingestion_run_id
                ) FROM STDIN
            """) as copy:
                with f_grants.open(encoding="utf-8") as f:
                    for line in f:
                        obj = json.loads(line)
                        gslug = clean_str(obj.get("grant_id"))
                        title = clean_str(obj.get("title")) or "(Untitled grant)"
                        if not gslug or gslug in grant_slug_to_uuid:
                            continue
                        gid = det_uuid("grant", gslug)
                        grant_slug_to_uuid[gslug] = gid

                        sdate = parse_pure_date(obj.get("start_date_display"))
                        edate = parse_pure_date(obj.get("end_date_display"))
                        # Fix 2-digit year wrap if end < start by 100 yrs
                        if sdate and edate and edate < sdate and (sdate.year - edate.year) > 50:
                            sdate = date(sdate.year - 100, sdate.month, sdate.day)

                        orgs = parse_list(obj.get("organisations"))
                        amt = clean_float(obj.get("funding_total_numeric"))
                        props_raw = clean_str(obj.get("properties"))
                        props_obj: dict[str, Any] = {}
                        if props_raw and props_raw.startswith("{"):
                            try:
                                p_eval = ast.literal_eval(props_raw)
                                if isinstance(p_eval, dict):
                                    props_obj = p_eval
                            except Exception:
                                pass

                        copy.write_row((
                            gid, gslug, title, clean_str(obj.get("grant_url")),
                            map_grant_status(obj.get("status")), clean_str(obj.get("type")),
                            sdate, edate,
                            sdate.year if sdate else None,
                            edate.year if edate else None,
                            clean_str(obj.get("period_display")),
                            round(amt, 2) if amt is not None else None,
                            clean_str(obj.get("description")),
                            orgs,
                            json.dumps(props_obj),
                            "asu_pure",
                            parse_timestamp(obj.get("captured_at")),
                            run_pure,
                        ))
                        grant_count += 1

            # Funders & tranches
            funders_by_name: dict[str, tuple[str, str, str, str | None]] = {}
            tranche_rows: list[tuple[Any, ...]] = []
            with f_grant_funding.open(encoding="utf-8-sig", newline="") as f:
                for row in csv.DictReader(f):
                    gid = grant_slug_to_uuid.get(clean_str(row.get("grant_id")) or "")
                    fname = clean_str(row.get("funder"))
                    if not gid or not fname:
                        continue
                    if fname not in funders_by_name:
                        fid = det_uuid("funder", fname.lower())
                        sector, scode = classify_funder_sector(fname)
                        funders_by_name[fname] = (fid, fname, sector, scode)
                    fid = funders_by_name[fname][0]
                    amt = clean_float(row.get("amount_numeric"))
                    tranche_rows.append((
                        gid, fid, fname,
                        round(amt, 2) if amt is not None else None,
                        clean_str(row.get("amount_display")),
                        clean_str(row.get("currency_symbol")) or "$",
                        clean_str(row.get("source_url")),
                    ))

            copy_rows(
                cur,
                "public_atlas.funders",
                ["funder_id", "canonical_name", "funder_sector", "short_code"],
                list(funders_by_name.values()),
            )
            copy_rows(
                cur,
                "public_atlas.grant_funding_tranches",
                ["grant_id", "funder_id", "raw_funder_name", "amount_numeric", "amount_display", "currency_symbol", "source_url"],
                tranche_rows,
            )

            # Grant investigators
            inv_rows: list[tuple[Any, ...]] = []
            with f_grant_inv.open(encoding="utf-8-sig", newline="") as f:
                for row in csv.DictReader(f):
                    gid = grant_slug_to_uuid.get(clean_str(row.get("grant_id")) or "")
                    inv_name = clean_str(row.get("name"))
                    if not gid or not inv_name:
                        continue
                    purl = clean_str(row.get("person_url"))
                    pid = None
                    mstatus = "source_native"
                    if purl:
                        m = PURE_PERSON_SLUG_RE.search(purl)
                        if m and m.group(1) in pure_slug_to_uuid:
                            pid = pure_slug_to_uuid[m.group(1)]
                            mstatus = "confirmed_match"
                    if not pid:
                        # Handle 'Last, First' -> 'First Last'
                        if "," in inv_name:
                            p1, p2 = [x.strip() for x in inv_name.split(",", 1)]
                            cands = norm_name_to_uuids.get(normalize_name(f"{p2} {p1}"), [])
                        else:
                            cands = norm_name_to_uuids.get(normalize_name(inv_name), [])
                        if len(cands) == 1:
                            pid = cands[0]
                            mstatus = "possible_match"
                    inv_rows.append((
                        gid, pid, inv_name, clean_str(row.get("role")),
                        purl, clean_str(row.get("text")), mstatus, clean_str(row.get("source_url")),
                    ))
            copy_rows(
                cur,
                "public_atlas.grant_investigators",
                ["grant_id", "person_id", "investigator_name", "role", "pure_person_url", "display_text", "match_status", "source_url"],
                inv_rows,
            )
            print(f"[{args.env}] Loaded {grant_count:,} grants, {len(funders_by_name):,} funders, {len(inv_rows):,} investigators.")

            # ------------------------------------------------------------------
            # 5. RESEARCH CONCEPTS / FINGERPRINTS (208,627 rows) & ANNUAL METRICS
            # ------------------------------------------------------------------
            print(f"[{args.env}] Loading Elsevier fingerprints & annual metrics...")
            concepts_by_key: dict[str, tuple[str, str | None, str, str, int | None]] = {}
            pc_rows: list[tuple[Any, ...]] = []
            seen_pc: set[tuple[str, str]] = set()
            with f_fingerprints.open(encoding="utf-8-sig", newline="") as f:
                for row in csv.DictReader(f):
                    pid = pure_slug_to_uuid.get(clean_str(row.get("person_id")) or "")
                    term = clean_str(row.get("term"))
                    cat = clean_str(row.get("category")) or "Keyphrases"
                    if not pid or not term:
                        continue
                    cuuid = clean_str(row.get("concept_uuid"))
                    ckey = cuuid or f"{cat}:{normalize_name(term)}"
                    if ckey not in concepts_by_key:
                        cid = det_uuid("concept", ckey)
                        concepts_by_key[ckey] = (cid, cuuid, term, cat, clean_int(row.get("category_order")))
                    cid = concepts_by_key[ckey][0]
                    if (pid, cid) in seen_pc:
                        continue
                    seen_pc.add((pid, cid))
                    pc_rows.append((
                        pid, cid, clean_int(row.get("rank_in_category")),
                        clean_float(row.get("weight")),
                        clean_float(row.get("percentage_display_numeric")),
                        clean_str(row.get("source_url")),
                    ))

            copy_rows(
                cur,
                "public_atlas.research_concepts",
                ["concept_id", "pure_concept_uuid", "term", "category", "category_order"],
                list(concepts_by_key.values()),
            )
            copy_rows(
                cur,
                "public_atlas.person_concepts",
                ["person_id", "concept_id", "rank_in_category", "weight", "weight_percentage", "source_url"],
                pc_rows,
            )

            # Annual metrics (merge chart_counts + annual_all_publications)
            annual_map: dict[tuple[str, int], dict[str, Any]] = {}
            with f_annual_chart.open(encoding="utf-8-sig", newline="") as f:
                for row in csv.DictReader(f):
                    pid = pure_slug_to_uuid.get(clean_str(row.get("person_id")) or "")
                    yr = clean_int(row.get("year"))
                    if not pid or yr is None:
                        continue
                    annual_map[(pid, yr)] = {
                        "scholarly_works": clean_int(row.get("scholarly_works")) or 0,
                        "grants_count": clean_int(row.get("grants")) or 0,
                        "all_pubs_count": None,
                        "chart_matches_list": None,
                        "is_anomalous_year": yr < 1900,
                    }
            with f_annual_all.open(encoding="utf-8-sig", newline="") as f:
                for row in csv.DictReader(f):
                    pid = pure_slug_to_uuid.get(clean_str(row.get("person_id")) or "")
                    yr = clean_int(row.get("year"))
                    if not pid or yr is None:
                        continue
                    rec = annual_map.setdefault((pid, yr), {
                        "scholarly_works": clean_int(row.get("chart_scholarly_works_count")) or 0,
                        "grants_count": 0,
                        "all_pubs_count": None,
                        "chart_matches_list": None,
                        "is_anomalous_year": yr < 1900,
                    })
                    rec["all_pubs_count"] = clean_int(row.get("publication_count"))
                    rec["chart_matches_list"] = clean_bool(row.get("matches_chart"), False)
                    if clean_bool(row.get("source_year_before_1900"), False):
                        rec["is_anomalous_year"] = True

            annual_copy = [
                (pid, yr, v["scholarly_works"], v["grants_count"], v["all_pubs_count"], v["chart_matches_list"], v["is_anomalous_year"], "asu_pure")
                for (pid, yr), v in annual_map.items()
            ]
            copy_rows(
                cur,
                "public_atlas.person_annual_metrics",
                ["person_id", "year", "scholarly_works", "grants_count", "all_pubs_count", "chart_matches_list", "is_anomalous_year", "source_system"],
                annual_copy,
            )

            # ------------------------------------------------------------------
            # 6. SKYSONG INNOVATIONS PUBLIC TECHNOLOGIES (1,405 techs — INVENTOR EMAILS SCRUBBED!)
            # ------------------------------------------------------------------
            print(f"[{args.env}] Loading 1,405 public Skysong technologies (scrubbing hidden inventor emails)...")
            tax_labels = json.loads(f_skysong_tax.read_text(encoding="utf-8"))
            tax_id_map: dict[tuple[str, str], int] = {}
            for ttype_key, db_type in (("technology_category", "category"), ("technology_keyword", "keyword")):
                entries = tax_labels.get(ttype_key, {})
                if isinstance(entries, dict):
                    for slug, label in entries.items():
                        cur.execute(
                            """
                            INSERT INTO public_atlas.technology_taxonomies (taxonomy_type, slug, label)
                            VALUES (%s, %s, %s)
                            ON CONFLICT (taxonomy_type, slug) DO UPDATE SET label = EXCLUDED.label
                            RETURNING taxonomy_id
                            """,
                            (db_type, slug, html.unescape(str(label))),
                        )
                        tax_id_map[(db_type, slug)] = cur.fetchone()[0]

            sky_raw = json.loads(f_skysong_raw.read_text(encoding="utf-8"))
            contacts_by_name: dict[str, str] = {}
            tech_rows: list[tuple[Any, ...]] = []
            tech_tax_links: set[tuple[str, int]] = set()
            tech_inv_rows: list[tuple[Any, ...]] = []
            tech_patent_rows: list[tuple[Any, ...]] = []
            tech_pub_links: set[tuple[str, str, str]] = set()
            matched_skysong_people: set[str] = set()
            seen_case_ids: set[str] = set()
            seen_tech_slugs: set[str] = set()

            for item in sky_raw:
                wp_id = clean_int(item.get("id"))
                acf = item.get("acf") or {}
                if not isinstance(acf, dict):
                    acf = {}
                case_id = clean_str(acf.get("skytech_case_id")) or f"WP-{wp_id}"
                if case_id in seen_case_ids:
                    case_id = f"{case_id}-{wp_id}"
                seen_case_ids.add(case_id)

                tslug = clean_str(item.get("slug")) or slugify(case_id)
                if tslug in seen_tech_slugs:
                    tslug = f"{tslug}-{wp_id}"
                seen_tech_slugs.add(tslug)

                title_obj = item.get("title")
                title_raw = title_obj.get("rendered") if isinstance(title_obj, dict) else title_obj
                title = html.unescape(clean_str(title_raw) or case_id)
                source_url = clean_str(item.get("link")) or f"https://skysonginnovations.com/technology/{tslug}/"
                tid = det_uuid("tech", case_id)

                # Licensing contact (PUBLIC Skysong staff only)
                lic_contact_id = None
                lic_list = acf.get("skytech_licensing_contacts") or []
                if isinstance(lic_list, list) and lic_list:
                    lc = lic_list[0] if isinstance(lic_list[0], dict) else {}
                    fn = clean_str(lc.get("skytech_licensing_contacts_first_name")) or ""
                    ln = clean_str(lc.get("skytech_licensing_contacts_last_name")) or ""
                    full = f"{fn} {ln}".strip() or clean_str(lc.get("skytech_licensing_contacts_department"))
                    if full:
                        if full not in contacts_by_name:
                            cid = det_uuid("skysong_contact", full.lower())
                            email = clean_str(lc.get("skytech_licensing_contacts_email_address"))
                            # Allow ONLY public @skysonginnovations.com licensing desk emails
                            if email and not email.lower().endswith("@skysonginnovations.com"):
                                email = None
                            cur.execute(
                                """
                                INSERT INTO public_atlas.skysong_licensing_contacts
                                  (contact_id, full_name, first_name, last_name, title, public_email, public_phone)
                                VALUES (%s, %s, %s, %s, %s, %s, %s)
                                ON CONFLICT (full_name) DO NOTHING
                                """,
                                (
                                    cid, full, clean_str(fn), clean_str(ln),
                                    clean_str(lc.get("skytech_licensing_contacts_title")),
                                    email,
                                    clean_str(lc.get("skytech_licensing_contacts_phone_number")),
                                ),
                            )
                            contacts_by_name[full] = cid
                        lic_contact_id = contacts_by_name[full]

                parsed_html = parse_skysong_html(clean_str(acf.get("skytech_description")) or "")
                pub_dt = parse_pure_date((clean_str(acf.get("skytech_published_date")) or "")[:10]) or parse_pure_date((clean_str(item.get("date")) or "")[:10])
                mod_dt = parse_pure_date((clean_str(item.get("modified")) or "")[:10])

                tech_rows.append((
                    tid, wp_id, case_id, tslug, title, source_url,
                    clean_bool(acf.get("skytech_is_featured"), False),
                    pub_dt, mod_dt,
                    parsed_html["summary"], parsed_html["applications"],
                    parsed_html["benefits"], parsed_html["references"], parsed_html["plain"],
                    parsed_html["pdfs"], parsed_html["images"],
                    parsed_html["dois"], parsed_html["pmids"],
                    lic_contact_id, "skysong_innovations",
                    "2026-12-02T20:29:00+00:00", run_sky,
                ))

                # Taxonomy links from WP class_list
                for cls in item.get("class_list") or []:
                    if not isinstance(cls, str):
                        continue
                    if cls.startswith("technology_category-"):
                        s = cls[len("technology_category-"):]
                        if ("category", s) in tax_id_map:
                            tech_tax_links.add((tid, tax_id_map[("category", s)]))
                    elif cls.startswith("technology_keyword-"):
                        s = cls[len("technology_keyword-"):]
                        if ("keyword", s) in tax_id_map:
                            tech_tax_links.add((tid, tax_id_map[("keyword", s)]))

                # DOI & PMID cross-links to Pure publications!
                for d in parsed_html["dois"]:
                    if d in doi_to_pub_uuid:
                        tech_pub_links.add((tid, doi_to_pub_uuid[d], "exact_doi"))
                for pm in parsed_html["pmids"]:
                    if pm in pmid_to_pub_uuid:
                        tech_pub_links.add((tid, pmid_to_pub_uuid[pm], "exact_pmid"))

                # Inventors — EXPLICITLY OMIT skytech_inventors_email_address & phone_number!
                inv_list = acf.get("skytech_inventors") or []
                if isinstance(inv_list, list):
                    for idx_i, inv in enumerate(inv_list, start=1):
                        if not isinstance(inv, dict):
                            continue
                        full_name = clean_str(inv.get("skytech_inventors_full_name"))
                        if not full_name:
                            fn = clean_str(inv.get("skytech_inventors_first_name")) or ""
                            ln = clean_str(inv.get("skytech_inventors_last_name")) or ""
                            full_name = f"{fn} {ln}".strip()
                        if not full_name:
                            continue
                        raw_dept = clean_str(inv.get("skytech_inventors_department"))
                        inv_title = clean_str(inv.get("skytech_inventors_title"))

                        # Match strictly against public Pure people by unique normalized name
                        cands = norm_name_to_uuids.get(normalize_name(full_name), [])
                        pid = None
                        mstatus = "source_native"
                        if len(cands) == 1:
                            pid = cands[0]
                            mstatus = "confirmed_match"
                            matched_skysong_people.add(pid)
                        elif len(cands) > 1 and raw_dept:
                            # Disambiguate using public dept text overlap if unique
                            dept_norm = normalize_name(raw_dept)
                            hits = [c for c in cands if any(dept_norm in o or o in dept_norm for o in uuid_to_org_norms.get(c, ()))]
                            if len(hits) == 1:
                                pid = hits[0]
                                mstatus = "possible_match"
                                matched_skysong_people.add(pid)

                        oid = orgs_by_norm.get(normalize_name(raw_dept))[0] if raw_dept and normalize_name(raw_dept) in orgs_by_norm else None
                        tech_inv_rows.append((
                            tid, pid, idx_i, full_name, inv_title, raw_dept, oid, None, mstatus
                        ))

                # Public patents
                pat_list = acf.get("skytech_patents") or []
                if isinstance(pat_list, list):
                    for pat_idx, pat in enumerate(pat_list):
                        if not isinstance(pat, dict):
                            continue
                        ptitle = clean_str(pat.get("skytech_patents_title") or pat.get("title")) or title
                        tech_patent_rows.append((
                            det_uuid("patent", f"{case_id}:{pat_idx}:{ptitle}:{pat.get('skytech_patents_patent_number')}"),
                            tid, ptitle,
                            clean_str(pat.get("skytech_patents_application_type")),
                            clean_str(pat.get("skytech_patents_country_code")),
                            clean_str(pat.get("skytech_patents_patent_number")),
                            clean_str(pat.get("skytech_patents_serial_number")),
                            parse_pure_date(clean_str(pat.get("skytech_patents_file_date"))),
                            parse_pure_date(clean_str(pat.get("skytech_patents_issue_date"))),
                            parse_pure_date(clean_str(pat.get("skytech_patents_expire_date"))),
                        ))

            copy_rows(
                cur,
                "public_atlas.technologies",
                [
                    "technology_id", "wp_post_id", "case_id", "slug", "title", "source_url",
                    "is_featured", "published_date", "modified_date",
                    "summary_text", "applications_text", "benefits_text", "references_text", "full_plain_text",
                    "pdf_links", "embedded_image_urls", "referenced_dois", "referenced_pmids",
                    "licensing_contact_id", "source_system", "captured_at", "ingestion_run_id",
                ],
                tech_rows,
            )
            copy_rows(cur, "public_atlas.technology_taxonomy_links", ["technology_id", "taxonomy_id"], list(tech_tax_links))
            copy_rows(
                cur,
                "public_atlas.technology_inventors",
                ["technology_id", "person_id", "inventor_order", "inventor_full_name", "inventor_title", "raw_department", "org_id", "public_asu_profile_url", "match_status"],
                tech_inv_rows,
            )
            copy_rows(
                cur,
                "public_atlas.technology_patents",
                ["patent_id", "technology_id", "patent_title", "application_type", "country_code", "patent_number", "serial_number", "file_date", "issued_date", "expire_date"],
                tech_patent_rows,
            )
            # Deduplicate technology_publications on PK (technology_id, publication_id)
            tp_dedup: dict[tuple[str, str], str] = {}
            for tid, pub_id, method in tech_pub_links:
                if (tid, pub_id) not in tp_dedup or method == "exact_doi":
                    tp_dedup[(tid, pub_id)] = method
            copy_rows(
                cur,
                "public_atlas.technology_publications",
                ["technology_id", "publication_id", "link_method"],
                [(k[0], k[1], v) for k, v in tp_dedup.items()],
            )
            if matched_skysong_people:
                cur.execute(
                    "UPDATE public_atlas.people SET has_skysong_ip = TRUE WHERE person_id = ANY(%s::uuid[])",
                    (list(matched_skysong_people),),
                )
            print(f"[{args.env}] Loaded {len(tech_rows):,} Skysong techs, {len(tech_inv_rows):,} inventors (emails scrubbed), {len(tp_dedup):,} tech↔paper DOI links.")

            # ------------------------------------------------------------------
            # 7. ASU FACULTY EXCELLENCE PUBLIC HONORS (2,053 records, 68 institutes)
            # ------------------------------------------------------------------
            print(f"[{args.env}] Loading 2,053 public ASU Faculty Excellence awards...")
            fe_raw = json.loads(f_fe_raw.read_text(encoding="utf-8"))
            inst_by_name: dict[str, str] = {}
            inst_rows: list[tuple[Any, ...]] = []
            inst_slug_seen: set[str] = set()
            for im in fe_raw.get("institute_metadata", []):
                iname = clean_str(im.get("institute_name"))
                if not iname or iname in inst_by_name:
                    continue
                iid = det_uuid("fe_inst", iname.lower())
                islug = slugify(iname)
                idx = 2
                while islug in inst_slug_seen:
                    islug = f"{slugify(iname)}-{idx}"
                    idx += 1
                inst_slug_seen.add(islug)
                sec = clean_str(im.get("section_key")) or "distinguished_memberships_honors"
                inst_by_name[iname] = iid
                inst_rows.append((iid, islug, iname, sec, clean_str(im.get("description")), clean_str(im.get("page_url"))))

            # Also add Regents/President's professors pseudo-institutes if present in records
            for rec in fe_raw.get("records", []):
                iname = clean_str(rec.get("awarding_institute"))
                if iname and iname not in inst_by_name:
                    iid = det_uuid("fe_inst", iname.lower())
                    islug = slugify(iname)
                    idx = 2
                    while islug in inst_slug_seen:
                        islug = f"{slugify(iname)}-{idx}"
                        idx += 1
                    inst_slug_seen.add(islug)
                    sec = clean_str(rec.get("source_section_key")) or "distinguished_memberships_honors"
                    inst_by_name[iname] = iid
                    inst_rows.append((iid, islug, iname, sec, clean_str(rec.get("institute_description")), clean_str(rec.get("source_page_url"))))

            copy_rows(
                cur,
                "public_atlas.awarding_institutes",
                ["institute_id", "slug", "name", "section_type", "description", "source_page_url"],
                inst_rows,
            )

            honor_rows: list[tuple[Any, ...]] = []
            matched_fe_people: set[str] = set()
            for rec in fe_raw.get("records", []):
                rid = clean_str(rec.get("record_id")) or str(uuid.uuid4())
                fname = clean_str(rec.get("faculty_name"))
                if not fname:
                    continue
                iname = clean_str(rec.get("awarding_institute"))
                sec = clean_str(rec.get("source_section_key")) or "distinguished_memberships_honors"
                units_raw = clean_str(rec.get("academic_units"))

                cands = norm_name_to_uuids.get(normalize_name(fname), [])
                pid = None
                mstatus = "source_native"
                if len(cands) == 1:
                    pid = cands[0]
                    mstatus = "confirmed_match"
                    matched_fe_people.add(pid)
                elif len(cands) > 1 and units_raw:
                    unorm = normalize_name(units_raw)
                    hits = [c for c in cands if any(unorm in o or o in unorm for o in uuid_to_org_norms.get(c, ()))]
                    if len(hits) == 1:
                        pid = hits[0]
                        mstatus = "possible_match"
                        matched_fe_people.add(pid)

                bio_cit = clean_str(rec.get("bio_or_citation"))
                if bio_cit:
                    bio_cit = EMAIL_RE.sub("[redacted]", bio_cit)

                honor_rows.append((
                    det_uuid("honor", rid),
                    pid,
                    rid,
                    sec,
                    inst_by_name.get(iname) if iname else None,
                    fname,
                    clean_str(rec.get("asu_profile_eid")),
                    iname or clean_str(rec.get("source_section_label")) or "ASU Faculty Excellence",
                    clean_str(rec.get("award_subtitle")),
                    units_raw,
                    clean_int(rec.get("year")),
                    clean_str(rec.get("year_raw")),
                    bio_cit,
                    clean_str(rec.get("recognition_video_url")),
                    False,
                    mstatus,
                    "asu_faculty_excellence",
                    clean_str(rec.get("source_page_url")),
                    "2026-12-02T23:21:00+00:00",
                    run_fe,
                ))

            copy_rows(
                cur,
                "public_atlas.person_honors_and_roles",
                [
                    "honor_id", "person_id", "source_record_id", "section_type", "institute_id",
                    "faculty_name_raw", "asu_profile_eid", "award_title", "award_subtitle",
                    "academic_units_raw", "award_year", "year_raw", "citation_or_bio",
                    "recognition_video_url", "is_placeholder_entry", "match_status",
                    "source_system", "source_page_url", "captured_at", "ingestion_run_id",
                ],
                honor_rows,
            )
            if matched_fe_people:
                cur.execute(
                    "UPDATE public_atlas.people SET has_faculty_excellence = TRUE WHERE person_id = ANY(%s::uuid[])",
                    (list(matched_fe_people),),
                )
            print(f"[{args.env}] Loaded {len(honor_rows):,} Faculty Excellence honors ({len(matched_fe_people):,} matched to public Pure profiles).")

            # ------------------------------------------------------------------
            # 8. BUILD COLLABORATION GRAPH + BULK FTS VECTORS + REFRESH MVs
            # ------------------------------------------------------------------
            print(f"[{args.env}] Computing co-author, co-PI, and co-inventor collaboration edges...")
            cur.execute("""
                WITH pub_pairs AS (
                  SELECT
                    LEAST(a.person_id, b.person_id) AS person_a_id,
                    GREATEST(a.person_id, b.person_id) AS person_b_id,
                    COUNT(DISTINCT a.publication_id) AS co_pubs,
                    MIN(p.pub_year) FILTER (WHERE NOT p.is_anomalous_year) AS min_yr,
                    MAX(p.pub_year) FILTER (WHERE NOT p.is_anomalous_year) AS max_yr
                  FROM public_atlas.person_publications a
                  JOIN public_atlas.person_publications b
                    ON a.publication_id = b.publication_id AND a.person_id < b.person_id
                  JOIN public_atlas.publications p ON p.publication_id = a.publication_id
                  GROUP BY 1, 2
                ),
                grant_pairs AS (
                  SELECT
                    LEAST(a.person_id, b.person_id) AS person_a_id,
                    GREATEST(a.person_id, b.person_id) AS person_b_id,
                    COUNT(DISTINCT a.grant_id) AS co_grants,
                    MIN(g.start_year) AS min_yr,
                    MAX(COALESCE(g.end_year, g.start_year)) AS max_yr
                  FROM public_atlas.grant_investigators a
                  JOIN public_atlas.grant_investigators b
                    ON a.grant_id = b.grant_id AND a.person_id < b.person_id
                  JOIN public_atlas.grants g ON g.grant_id = a.grant_id
                  WHERE a.person_id IS NOT NULL AND b.person_id IS NOT NULL
                  GROUP BY 1, 2
                ),
                tech_pairs AS (
                  SELECT
                    LEAST(a.person_id, b.person_id) AS person_a_id,
                    GREATEST(a.person_id, b.person_id) AS person_b_id,
                    COUNT(DISTINCT a.technology_id) AS co_techs,
                    MIN(EXTRACT(YEAR FROM t.published_date)::smallint) AS min_yr,
                    MAX(EXTRACT(YEAR FROM t.published_date)::smallint) AS max_yr
                  FROM public_atlas.technology_inventors a
                  JOIN public_atlas.technology_inventors b
                    ON a.technology_id = b.technology_id AND a.person_id < b.person_id
                  JOIN public_atlas.technologies t ON t.technology_id = a.technology_id
                  WHERE a.person_id IS NOT NULL AND b.person_id IS NOT NULL
                  GROUP BY 1, 2
                ),
                all_pairs AS (
                  SELECT person_a_id, person_b_id, co_pubs, 0::bigint AS co_grants, 0::bigint AS co_techs, min_yr, max_yr FROM pub_pairs
                  UNION ALL
                  SELECT person_a_id, person_b_id, 0, co_grants, 0, min_yr, max_yr FROM grant_pairs
                  UNION ALL
                  SELECT person_a_id, person_b_id, 0, 0, co_techs, min_yr, max_yr FROM tech_pairs
                ),
                agg AS (
                  SELECT
                    person_a_id,
                    person_b_id,
                    SUM(co_pubs)::int AS co_publications,
                    SUM(co_grants)::int AS co_grants,
                    SUM(co_techs)::int AS co_technologies,
                    MIN(min_yr)::smallint AS first_collab_year,
                    MAX(max_yr)::smallint AS latest_collab_year
                  FROM all_pairs
                  GROUP BY 1, 2
                )
                INSERT INTO public_atlas.person_collaboration_edges
                  (person_a_id, person_b_id, co_publications, co_grants, co_technologies, first_collab_year, latest_collab_year, is_cross_unit)
                SELECT
                  a.person_a_id,
                  a.person_b_id,
                  a.co_publications,
                  a.co_grants,
                  a.co_technologies,
                  a.first_collab_year,
                  a.latest_collab_year,
                  (pa.primary_org_id IS DISTINCT FROM pb.primary_org_id) AS is_cross_unit
                FROM agg a
                JOIN public_atlas.people pa ON pa.person_id = a.person_a_id
                JOIN public_atlas.people pb ON pb.person_id = a.person_b_id;
            """)

            print(f"[{args.env}] Populating weighted search_tsv across all tables & re-enabling triggers...")
            cur.execute("""
                UPDATE public_atlas.people SET search_tsv =
                  setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(display_name, ''))), 'A') ||
                  setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(primary_title, ''))), 'B') ||
                  setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(bio_personal_text, ''))), 'C') ||
                  setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(bio_overview_text, ''))), 'D');

                UPDATE public_atlas.publications SET search_tsv =
                  setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(title, ''))), 'A') ||
                  setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(journal_name, '') || ' ' || array_to_string(subject_areas, ' '))), 'B') ||
                  setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(abstract, ''))), 'C') ||
                  setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(authors_display, ''))), 'D');

                UPDATE public_atlas.grants SET search_tsv =
                  setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(title, ''))), 'A') ||
                  setweight(to_tsvector('english', public_atlas.immutable_unaccent(array_to_string(organisations, ' '))), 'B') ||
                  setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(description, ''))), 'C');

                UPDATE public_atlas.technologies SET search_tsv =
                  setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(case_id, '') || ' ' || coalesce(title, ''))), 'A') ||
                  setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(summary_text, ''))), 'B') ||
                  setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(applications_text, '') || ' ' || coalesce(benefits_text, ''))), 'C') ||
                  setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(full_plain_text, ''))), 'D');

                UPDATE public_atlas.person_honors_and_roles SET search_tsv =
                  setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(award_title, '') || ' ' || coalesce(award_subtitle, ''))), 'A') ||
                  setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(faculty_name_raw, '') || ' ' || coalesce(academic_units_raw, ''))), 'B') ||
                  setweight(to_tsvector('english', public_atlas.immutable_unaccent(coalesce(citation_or_bio, ''))), 'C');
            """)

            for tbl in ("people", "publications", "grants", "technologies", "person_honors_and_roles"):
                cur.execute(f"ALTER TABLE public_atlas.{tbl} ENABLE TRIGGER USER;")

            # Mark ingestion runs published
            cur.execute("UPDATE etl_ops.ingestion_runs SET status = 'published', completed_at = now(), records_loaded = %s WHERE run_id = %s", (pub_count + grant_count + len(people_copy), run_pure))
            cur.execute("UPDATE etl_ops.ingestion_runs SET status = 'published', completed_at = now(), records_loaded = %s WHERE run_id = %s", (len(tech_rows), run_sky))
            cur.execute("UPDATE etl_ops.ingestion_runs SET status = 'published', completed_at = now(), records_loaded = %s WHERE run_id = %s", (len(honor_rows), run_fe))

            print(f"[{args.env}] Refreshing all 5 materialized views...")
            for mv in (
                "public_atlas.mv_researcher_directory",
                "public_atlas.mv_organization_metrics",
                "public_atlas.mv_discipline_landscape",
                "public_atlas.mv_annual_institution_trends",
                "public_atlas.mv_unit_collaboration_edges",
            ):
                cur.execute(f"REFRESH MATERIALIZED VIEW {mv};")

        conn.commit()
        # ANALYZE outside transaction for planner stats
        conn.autocommit = True
        with conn.cursor() as cur:
            cur.execute("ANALYZE;")

    elapsed = time.perf_counter() - t0
    print(f"[{args.env}] Public-only ETL completed in {elapsed:.1f}s!")


if __name__ == "__main__":
    main()
