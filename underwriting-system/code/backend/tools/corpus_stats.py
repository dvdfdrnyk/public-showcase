#!/usr/bin/env python3
"""Batch-run the FULL SUS parse pipeline over a tree of test PDFs and report statistics.

This is the many-file companion to the one-at-a-time dev tool (`devserver.py` / `parse_pdf.py`).
Point it at a directory (nested by company is fine — it recurses), a single PDF, or a glob, and
it drives the PRODUCTION code path for every file (the same `tools/pipeline.run_pipeline`, no
mocks, no DB) and aggregates what you need to see where the parser needs work:

  - digital vs scanned classification (Tier-0)            -- how the corpus splits
  - parse latency (ms) and pages per statement            -- speed + size distribution
  - outcome per file: ok / ocr_gated / parse_error / normalize_error
  - NORMALIZE failures bucketed by reason AND by exactly which header field was missing
    (e.g. "missing: beginning_balance, ending_balance_stated") -- the header-vocab problem
  - reconciliation pass/fail + delta on the files that DID normalize
    (the strongest extraction-correctness proxy we have WITHOUT ground truth)
  - transaction count extracted (0 txns is a soft failure even when nothing raised)
  - bank_guess histogram (unrecognized banks => None; these correlate with header failures)
  - parser-stderr warnings

Transaction *values* are NOT expected to be accurate yet on realistic data — that needs ground
truth and is out of scope here. This tool answers "which files break, how, and how often" so you
can pick 3-5 representative failure cases to dramatize in the demo.

Outputs (besides the console summary):
  - corpus-stats.csv   one row per PDF (sortable/pivotable in a spreadsheet)
  - corpus-stats.json  the same rows + the aggregate summary (machine-readable)

> Synthetic / realistic-but-non-PII data only (Phase 10 decision D-23 / CISO 3.2). Do NOT point
> this at real customer statements. OCR/scanned is DISABLED by default (Phase-11-deferred): a
> scanned PDF is reported as `ocr_gated`, not parsed. Force the digital path with --digital if a
> file is mis-classified and you want to see how the digital extractor handles it.

Usage (from anywhere; `app` + the pipeline are self-resolved):
  cd "code/backend"
  export PATH="$HOME/.local/bin:$PATH"        # uv on PATH (Windows/this machine)
  # JAVA_HOME must point at a JDK (the digital opendataloader Java core); JDK 25 on this box.
  uv run python tools/corpus_stats.py /path/to/test-data            # recurse a nested tree
  uv run python tools/corpus_stats.py statement.pdf                 # a single file
  uv run python tools/corpus_stats.py "data/**/*.pdf"               # an explicit glob
  uv run python tools/corpus_stats.py data --digital --out reports  # force digital, custom out dir
"""
from __future__ import annotations

import argparse
import csv
import glob as globmod
import json
import statistics
import sys
import time
from collections import Counter
from datetime import datetime
from pathlib import Path

# Make `app` + sibling tools importable regardless of cwd (backend root is this file's grandparent).
_BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(_BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(_BACKEND_ROOT))

import pdfplumber  # noqa: E402  (already a worker dependency, used by tier0)

from tools.pipeline import run_pipeline  # noqa: E402


# ---------------------------------------------------------------------------
# FUTURE STATS — worth adding, but each needs more than a single unlabeled PDF gives:
#   - Per-field extraction ACCURACY (date / amount / balance / header fields) diffed
#     against a ground-truth JSON per statement (cf. tools/diff_corpus.py). The strongest
#     "is the extraction right" signal — but requires labeled fixtures, so it can't run on
#     unlabeled realistic data the way these structural stats do.
#   - Cross-statement MONTH COVERAGE per company: missing or duplicate statement months
#     across a deal (group a company's PDFs, check period_start runs contiguously).
#   - Running-BALANCE CONTINUITY within a statement (each txn's balance_after == prior
#     balance + amount) — a finer per-row correctness signal than the single end-of-month
#     reconciliation gate we record today.
#   - SCANNED-WITH-THIN-TEXT (Tier-0 Pitfall 6): a text layer is present but below the
#     transaction-like-line threshold — flag separately from a pure image scan.
#   - Bank-LAYOUT clustering of the (unrecognized) bucket so recurring unknown templates
#     surface as candidates for new fingerprints / header-vocab fixes.
# ---------------------------------------------------------------------------

# ---------------------------------------------------------------------------
# Discovery — accept a single PDF, a directory (recursed), or a glob pattern
# ---------------------------------------------------------------------------


def discover_pdfs(target: str) -> tuple[list[Path], Path]:
    """Resolve ``target`` into a sorted list of PDFs + the root they are measured relative to.

    - a file        -> [that file], root = its parent
    - a directory   -> every ``*.pdf`` beneath it (recursive), root = the directory
    - a glob string -> the matches, root = the longest non-magic prefix dir
    """
    p = Path(target)
    if p.is_file():
        return [p], p.parent
    if p.is_dir():
        pdfs = sorted(q for q in p.rglob("*.pdf") if q.is_file())
        return pdfs, p
    # Treat as a glob pattern (supports ** when recursive=True).
    matches = sorted(Path(m) for m in globmod.glob(target, recursive=True) if Path(m).is_file())
    # Root = the deepest directory that is a common ancestor of all matches (best-effort).
    root = Path(target.split("*")[0]).parent if "*" in target else Path(target).parent
    return matches, root


def _company_of(pdf: Path, root: Path) -> str:
    """The top-level subfolder under ``root`` (the test-company bucket), or '.' if flat."""
    try:
        rel = pdf.resolve().relative_to(root.resolve())
    except ValueError:
        return "."
    parts = rel.parts
    return parts[0] if len(parts) > 1 else "."


def page_count(pdf: Path) -> int | None:
    """Cheap page count via pdfplumber so even OCR-gated files report a page count."""
    try:
        with pdfplumber.open(str(pdf)) as doc:
            return len(doc.pages)
    except Exception:
        return None


# ---------------------------------------------------------------------------
# Per-file run — drive the production pipeline and flatten to one stat row
# ---------------------------------------------------------------------------


def base_row(*, company: str, file: str, name: str, size_kb, pages) -> dict:
    """A blank stat row with all CSV columns defaulted — shared by the CLI and the dev tool."""
    return {
        "company": company,
        "file": file,
        "name": name,
        "size_kb": size_kb,
        "pages": pages,
        "classification": "",
        "path_used": "",
        "bank_guess": "",
        "outcome": "",
        "parse_latency_ms": "",
        "wall_ms": "",
        "txn_count": "",
        "recon_passed": "",
        "recon_delta": "",
        "warnings": "",
        "failure_stage": "",
        "failure_reason": "",
        "failure_detail": "",
    }


def row_from_result(res: dict, base: dict, wall_ms: int) -> dict:
    """Flatten a ``run_pipeline`` result into one CSV-friendly stat row (on top of ``base``).

    The single source of truth for "what we record per file", used by BOTH the CLI batch run
    and the dev-tool Batch tab so the two can never drift.
    """
    row = dict(base)
    row["wall_ms"] = wall_ms

    cls = res.get("classify", {})
    row["classification"] = "scanned" if cls.get("is_scanned") else "digital"
    row["path_used"] = cls.get("path_used", "")
    row["bank_guess"] = cls.get("bank_guess") or ""

    if not res.get("ok"):
        if "gated" in res:
            row["outcome"] = "ocr_gated"
            row["failure_stage"] = "gate"
            row["failure_reason"] = res["gated"].get("reason", "ocr_disabled")
            return row
        err = res.get("error", {})
        stage = err.get("stage", "?")
        row["outcome"] = f"{stage}_error" if stage in ("parse", "normalize") else "error"
        row["failure_stage"] = stage
        row["failure_reason"] = (err.get("message") or "")[:200]
        row["failure_detail"] = (err.get("detail") or "")[:300]
        # Page count + latency may still be present if parse succeeded but normalize failed.
        parse = res.get("parse") or {}
        if parse.get("pages") is not None:
            row["pages"] = parse.get("pages")
        if parse.get("latency_ms") is not None:
            row["parse_latency_ms"] = parse["latency_ms"]
        return row

    # ok — full pipeline ran
    row["outcome"] = "ok"
    parse = res.get("parse", {})
    row["parse_latency_ms"] = parse.get("latency_ms", "")
    if parse.get("pages") is not None:
        row["pages"] = parse["pages"]
    row["warnings"] = ",".join(parse.get("warnings") or [])
    canonical = res.get("canonical", {})
    row["txn_count"] = len(canonical.get("transactions", []))
    recon = res.get("reconciliation", {})
    if "passed" in recon:
        row["recon_passed"] = bool(recon["passed"])
        row["recon_delta"] = recon.get("delta", "")
    return row


def measure_one(pdf: Path, root: Path, force: str | None) -> dict:
    """Run the full pipeline on one on-disk PDF and return a flat, CSV-friendly stat row."""
    base = base_row(
        company=_company_of(pdf, root),
        file=str(pdf),
        name=pdf.name,
        size_kb=round(pdf.stat().st_size / 1024, 1) if pdf.exists() else None,
        pages=page_count(pdf),
    )
    started = time.monotonic()
    try:
        res = run_pipeline(str(pdf), force=force)
    except Exception as exc:  # a bad PDF must never abort the batch
        row = dict(base)
        row["wall_ms"] = int((time.monotonic() - started) * 1000)
        row["outcome"] = "crash"
        row["failure_stage"] = "pipeline"
        row["failure_reason"] = type(exc).__name__
        row["failure_detail"] = str(exc)[:300]
        return row
    return row_from_result(res, base, int((time.monotonic() - started) * 1000))


# ---------------------------------------------------------------------------
# Aggregation + reporting
# ---------------------------------------------------------------------------


def _num(values: list[float]) -> dict:
    """min / median / p95 / max for a list of numbers (empty -> all None)."""
    if not values:
        return {"min": None, "median": None, "p95": None, "max": None}
    s = sorted(values)
    p95 = s[min(len(s) - 1, int(round(0.95 * (len(s) - 1))))]
    return {
        "min": s[0],
        "median": round(statistics.median(s), 1),
        "p95": p95,
        "max": s[-1],
    }


def summarize(rows: list[dict]) -> dict:
    """Build the aggregate summary from the per-file rows."""
    total = len(rows)
    outcomes = Counter(r["outcome"] for r in rows)
    classes = Counter(r["classification"] for r in rows if r["classification"])
    banks = Counter((r["bank_guess"] or "(unrecognized)") for r in rows)

    # Normalize failures bucketed by the missing-field set (the header-vocab problem).
    norm_fail = [r for r in rows if r["outcome"] == "normalize_error"]
    norm_by_detail = Counter(r["failure_detail"] or r["failure_reason"] for r in norm_fail)
    norm_by_reason = Counter(r["failure_reason"] for r in norm_fail)

    parse_fail = [r for r in rows if r["outcome"] == "parse_error"]
    parse_by_reason = Counter(r["failure_reason"] for r in parse_fail)

    ok_rows = [r for r in rows if r["outcome"] == "ok"]
    latencies = [float(r["parse_latency_ms"]) for r in rows if str(r["parse_latency_ms"]).strip() != ""]
    pages = [float(r["pages"]) for r in rows if r["pages"] is not None]
    txns = [float(r["txn_count"]) for r in ok_rows if str(r["txn_count"]).strip() != ""]

    normalized = [r for r in rows if str(r["recon_passed"]).strip() != ""]
    recon_pass = sum(1 for r in normalized if r["recon_passed"] is True)
    zero_txn = sum(1 for r in ok_rows if r["txn_count"] == 0)

    # Per-company outcome rollup + processing time (sum of per-file wall_ms — files run
    # sequentially, so this is each company's batch processing time).
    by_company: dict = {}
    company_timing: dict = {}
    for r in rows:
        c = r.get("company", "?")
        by_company.setdefault(c, Counter())[r.get("outcome", "?")] += 1
        try:
            w = float(r.get("wall_ms") or 0)
        except (TypeError, ValueError):
            w = 0.0
        t = company_timing.setdefault(c, {"files": 0, "total_wall_ms": 0.0})
        t["files"] += 1
        t["total_wall_ms"] += w
    for t in company_timing.values():
        t["total_wall_ms"] = round(t["total_wall_ms"])
        t["avg_wall_ms"] = round(t["total_wall_ms"] / t["files"]) if t["files"] else 0

    return {
        "total_files": total,
        "outcomes": dict(outcomes),
        "classification": dict(classes),
        "ocr_gated_scanned": outcomes.get("ocr_gated", 0),
        "latency_ms": _num(latencies),
        "pages": _num(pages),
        "txn_count_on_ok": _num(txns),
        "ok_with_zero_txns": zero_txn,
        "reconciliation": {
            "normalized_files": len(normalized),
            "passed": recon_pass,
            "failed": len(normalized) - recon_pass,
            "pass_rate_pct": round(100 * recon_pass / len(normalized), 1) if normalized else None,
        },
        "normalize_failures_by_missing_fields": norm_by_detail.most_common(),
        "normalize_failures_by_reason": norm_by_reason.most_common(),
        "parse_failures_by_reason": parse_by_reason.most_common(),
        "bank_guess": banks.most_common(),
        "by_company": {c: dict(v) for c, v in sorted(by_company.items())},
        "company_timing": {c: company_timing[c] for c in sorted(company_timing)},
    }


def _bar(n: int, total: int, width: int = 24) -> str:
    # ASCII-only bar so the summary prints on a Windows cp1252 console too.
    if not total:
        return ""
    filled = int(round(width * n / total))
    return "#" * filled + "." * (width - filled)


def print_summary(s: dict, root: Path) -> None:
    t = s["total_files"]
    print("\n" + "=" * 72)
    print(f"  SUS CORPUS STATS  -  {t} PDF(s)  under  {root}")
    print("=" * 72)

    print("\nCLASSIFICATION (Tier-0)")
    for k in ("digital", "scanned"):
        n = s["classification"].get(k, 0)
        print(f"  {k:<10} {n:>4}  {_bar(n, t)}  {100*n//t if t else 0}%")

    print("\nOUTCOME")
    order = ["ok", "ocr_gated", "normalize_error", "parse_error", "crash", "error"]
    seen = set()
    for k in order + [k for k in s["outcomes"] if k not in order]:
        if k in seen or k not in s["outcomes"]:
            continue
        seen.add(k)
        n = s["outcomes"][k]
        print(f"  {k:<16} {n:>4}  {_bar(n, t)}  {100*n//t if t else 0}%")

    lat, pg, tx = s["latency_ms"], s["pages"], s["txn_count_on_ok"]
    print("\nPARSE LATENCY (ms)   min/median/p95/max:"
          f"  {lat['min']}/{lat['median']}/{lat['p95']}/{lat['max']}")
    print(f"PAGES                min/median/p95/max:  {pg['min']}/{pg['median']}/{pg['p95']}/{pg['max']}")
    print(f"TXNS EXTRACTED (ok)  min/median/p95/max:  {tx['min']}/{tx['median']}/{tx['p95']}/{tx['max']}"
          f"   ({s['ok_with_zero_txns']} ok-but-zero-txn)")

    rc = s["reconciliation"]
    print(f"\nRECONCILIATION (on {rc['normalized_files']} normalized files):"
          f"  {rc['passed']} pass / {rc['failed']} fail"
          + (f"   pass-rate {rc['pass_rate_pct']}%" if rc["pass_rate_pct"] is not None else ""))

    if s["normalize_failures_by_missing_fields"]:
        print("\nNORMALIZE FAILURES - by missing header field(s)  <-- the header-vocab problem")
        for detail, n in s["normalize_failures_by_missing_fields"]:
            print(f"  {n:>4}  {detail or '(no detail)'}")
    if s["parse_failures_by_reason"]:
        print("\nPARSE FAILURES - by reason")
        for reason, n in s["parse_failures_by_reason"]:
            print(f"  {n:>4}  {reason}")

    print("\nBANK GUESS (advisory; (unrecognized) = no fingerprint matched)")
    for bank, n in s["bank_guess"]:
        print(f"  {n:>4}  {bank}")

    if len(s["by_company"]) > 1:
        print("\nPER-COMPANY OUTCOMES + PROCESSING TIME")
        timing = s.get("company_timing", {})
        for c, oc in s["by_company"].items():
            parts = ", ".join(f"{k}={v}" for k, v in sorted(oc.items()))
            t = timing.get(c, {})
            tstr = f"{t.get('total_wall_ms', 0) / 1000:.1f}s ({t.get('avg_wall_ms', 0)} ms/file)"
            print(f"  {c:<28} {tstr:<22} {parts}")
    print("=" * 72)


CSV_COLUMNS = [
    "company", "name", "classification", "path_used", "outcome",
    "pages", "size_kb", "parse_latency_ms", "wall_ms", "txn_count",
    "recon_passed", "recon_delta", "bank_guess", "warnings",
    "failure_stage", "failure_reason", "failure_detail", "file",
]


def main() -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("target", help="a PDF, a directory (recursed), or a glob pattern")
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--scanned", action="store_true", help="force the OCR/hybrid path (needs :5002)")
    g.add_argument("--digital", action="store_true", help="force the fast digital path on every file")
    ap.add_argument("--out", default=".", help="directory for corpus-stats.{csv,json} (default: cwd)")
    ap.add_argument("--quiet", action="store_true", help="suppress the per-file progress line")
    args = ap.parse_args()

    # Make the console robust on a Windows cp1252 terminal (no crash on stray non-ASCII).
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

    force = "scanned" if args.scanned else "digital" if args.digital else None

    pdfs, root = discover_pdfs(args.target)
    if not pdfs:
        print(f"ERROR: no PDFs found at {args.target!r}", file=sys.stderr)
        return 2

    print(f"Found {len(pdfs)} PDF(s) under {root}. Running the full pipeline"
          + (f" (forced {force})" if force else "") + " ...", file=sys.stderr)

    rows: list[dict] = []
    for i, pdf in enumerate(pdfs, 1):
        if not args.quiet:
            print(f"  [{i}/{len(pdfs)}] {pdf.name} ...", file=sys.stderr, flush=True)
        row = measure_one(pdf, root, force)
        rows.append(row)
        if not args.quiet:
            tail = row["outcome"]
            if row["outcome"] == "ok":
                tail += f"  ({row['txn_count']} txns, {row['parse_latency_ms']}ms, recon={row['recon_passed']})"
            elif row["failure_detail"]:
                tail += f"  — {row['failure_detail'][:80]}"
            print(f"        -> {row['classification']}/{row['path_used'] or '-'}  {tail}",
                  file=sys.stderr, flush=True)

    summary = summarize(rows)

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    csv_path = out_dir / "corpus-stats.csv"
    json_path = out_dir / "corpus-stats.json"

    with csv_path.open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=CSV_COLUMNS, extrasaction="ignore")
        w.writeheader()
        for r in rows:
            w.writerow(r)

    report = {
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "root": str(root),
        "force": force,
        "summary": summary,
        "files": rows,
    }
    json_path.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print_summary(summary, root)
    print(f"\nWrote:\n  {csv_path.resolve()}\n  {json_path.resolve()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
