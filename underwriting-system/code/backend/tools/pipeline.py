#!/usr/bin/env python3
"""Drive the FULL SUS underwriting pipeline for one PDF and return every stage as plain data.

This is the engine behind the dev tool (`devserver.py`) and is import-safe for a CLI or a test.
It runs the PRODUCTION code path with NO mocks and NO database — every downstream stage has a
pure compute entrypoint, so a single statement can be taken end to end without a Session:

    1. tier0.classify          digital vs scanned (+ advisory bank guess)
    2. parse.parse_file        opendataloader element JSON + metering (latency / pages)        [Java]
    3. normalize.to_canonical  validated CanonicalStatement (header + signed-amount txns)
    4. reconcile_month         the $0.01 correctness gate (computed vs stated, with the math)
    5. scrub.metrics           true revenue (+ exclusions) / ADB / negative days / NSF / deposits
    6. obligations.classify    §8 fixed-obligation buckets + the DSCR proxy
    7. scrub.capacity          §12 generic supportable-advance band (reads capacity_config)
    8. fraud.signals           §10 statistical signals (Benford / rounding / impossible-sequence)
                               + the doc-metadata signals, as named flags

Everything returned is JSON-serializable (Decimal -> str, date -> ISO) via :func:`jsonable`.

> Synthetic data only (Phase 10 decision D-23 / CISO 3.2). Never point this at a real customer
> statement. OCR/scanned is DISABLED by default and deferred to Phase 11 (see tools/README.md);
> a scanned PDF returns a structured ``gated`` result rather than reaching for an OCR backend.
"""
from __future__ import annotations

import re
import sys
from dataclasses import asdict, dataclass
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path

# Make `app` importable regardless of cwd (backend root is this file's grandparent).
_BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(_BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(_BACKEND_ROOT))

from app.obligations.classify import classify_obligations, dscr_proxy  # noqa: E402
from app.parsing import tier0  # noqa: E402
from app.parsing.normalize import (  # noqa: E402
    NormalizationError,
    geometry_debug,
    to_canonical,
)
from app.parsing.parse import (  # noqa: E402
    SUS_PARSE_DEFAULTS,
    ParseError,
    ParseOptions,
    ocr_enabled,
    parse_file,
)
from app.reconciliation.reconcile import reconcile_month  # noqa: E402
from app.schema.canonical import ParseMetadata  # noqa: E402
from app.scrub import metrics  # noqa: E402
from app.scrub.capacity import holdback_capacity, supportable_advance  # noqa: E402
from app.fraud.signals import fraud_signals  # noqa: E402

# Default synthetic corpus (POC scratch fixtures; see tools/README.md). Override with a path arg.
CORPUS = _BACKEND_ROOT / "tools" / "corpus"

_PARSER_VERSION = "tools/pipeline"


# ---------------------------------------------------------------------------
# JSON serialization — Decimal stays exact as a string; dates render ISO
# ---------------------------------------------------------------------------


def jsonable(obj):
    """Recursively convert Decimals to strings and dates to ISO so the result is JSON-safe."""
    if isinstance(obj, Decimal):
        return str(obj)
    if isinstance(obj, (date, datetime)):
        return obj.isoformat()
    if isinstance(obj, dict):
        return {k: jsonable(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [jsonable(v) for v in obj]
    return obj


# ---------------------------------------------------------------------------
# Element-tree flattening (the raw opendataloader output, readably)
# ---------------------------------------------------------------------------


def _child_elements(node: dict):
    """Yield every nested element dict under any list-valued key (kids, cells, rows, ...)."""
    for value in node.values():
        if isinstance(value, list):
            for item in value:
                if isinstance(item, dict) and ("type" in item or "kids" in item or "content" in item):
                    yield item


def flatten_tree(node: dict, depth: int = 0, out: list[dict] | None = None) -> list[dict]:
    """Walk the opendataloader element tree into ``[{depth, type, content}]`` rows."""
    if out is None:
        out = []
    for el in _child_elements(node):
        etype = el.get("type", "?")
        content = el.get("content") or el.get("text") or ""
        content = " ".join(str(content).split())
        out.append({"depth": depth, "type": etype, "content": content[:240]})
        flatten_tree(el, depth + 1, out)
    return out


# ---------------------------------------------------------------------------
# Geometry probe — PII-SAFE inspection of table column structure
# ---------------------------------------------------------------------------
# Some statements (borderless continuation pages) come out of the cluster parser with the
# Deposits/Withdrawals/Balance columns MERGED into one table cell, losing the column identity
# needed to sign a transaction. The columns are still recoverable IFF each value is a separate
# positioned token (its own bounding box). This probe answers exactly that question — WITHOUT
# emitting any statement text: it reports, per table cell, only token GEOMETRY (x-positions) and a
# coarse kind (money / date / other). Coordinates + a money/date boolean carry no PII, so the probe
# is safe to run on a real statement the AI must not read (D-23).

_PROBE_MONEY = re.compile(r"[-(]?\$?\s?\d[\d,]*\.\d{2}\)?")
_PROBE_DATE = re.compile(r"\b(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2})\b")


def _probe_children(node: dict):
    """Yield every child element dict under any list-valued key."""
    for value in node.values():
        if isinstance(value, list):
            for item in value:
                if isinstance(item, dict):
                    yield item


def _probe_bbox(node: dict) -> list[float] | None:
    """Return ``[x0, y0, x1, y1]`` from whatever bbox key/shape opendataloader uses, else None."""
    for key in ("bounding box", "bbox", "bounding_box", "boundingBox"):
        v = node.get(key)
        if isinstance(v, list) and len(v) >= 4 and all(isinstance(x, (int, float)) for x in v[:4]):
            return [round(float(x), 1) for x in v[:4]]
        if isinstance(v, dict):
            low = {str(k).lower(): val for k, val in v.items()}
            if {"left", "top", "right", "bottom"} <= low.keys():
                return [round(float(low["left"]), 1), round(float(low["top"]), 1),
                        round(float(low["right"]), 1), round(float(low["bottom"]), 1)]
            if {"x", "y", "w", "h"} <= low.keys():
                return [round(float(low["x"]), 1), round(float(low["y"]), 1),
                        round(float(low["x"] + low["w"]), 1), round(float(low["y"] + low["h"]), 1)]
    return None


def _probe_token_kind(text: str) -> str:
    """Coarse, PII-safe classification of a token (no value/text leaves the probe)."""
    if _PROBE_MONEY.search(text):
        return "money"
    if _PROBE_DATE.search(text):
        return "date"
    return "other"


def _probe_leaf_tokens(node: dict, out: list[dict]) -> None:
    """Collect leaf text tokens as {x0, x1, kind} only (NO raw text) — recursive, PII-safe."""
    txt = node.get("content")
    if not isinstance(txt, str):
        txt = node.get("text")
    if isinstance(txt, str) and txt.strip():
        bb = _probe_bbox(node)
        out.append({
            "x0": bb[0] if bb else None,
            "x1": bb[2] if bb else None,
            "kind": _probe_token_kind(txt),
        })
    for child in _probe_children(node):
        _probe_leaf_tokens(child, out)


def _probe_tables(node: dict, out: list[dict]) -> None:
    """Collect every table element (recursive)."""
    if node.get("type") in ("table", "table_table"):
        out.append(node)
    for child in _probe_children(node):
        _probe_tables(child, out)


def _probe_typed(node: dict, types: tuple[str, ...]) -> list[dict]:
    return [c for c in _probe_children(node) if c.get("type") in types]


def _probe_cell_text(cell: dict) -> str:
    """Concatenated leaf text of a cell — used INTERNALLY to COUNT money values; never returned.

    PII note: this text is consumed only to compute money/date COUNTS for row-shape diagnostics;
    no statement text ever leaves the probe.
    """
    parts: list[str] = []

    def walk(n: dict) -> None:
        for k in ("content", "text"):
            v = n.get(k)
            if isinstance(v, str) and v.strip():
                parts.append(v.strip())
                break
        for c in _probe_children(n):
            walk(c)

    walk(cell)
    return " ".join(parts)


def _word_extract_summary(pdf_path: str) -> dict:
    """PII-SAFE per-WORD (pdfplumber) reconstruction summary: reconciliation + the key scrub aggregates,
    lined up against the statement's printed summary box. Numbers only — no transaction text/value leaves
    the probe (D-23). This is the per-word path's proof: does column-based extraction reconcile a statement
    the opendataloader (fused-blob) path cannot?

    GUARDRAIL: reads pdfplumber's text layer only (extract_text / extract_words via reconstruct_from_pdf) —
    never `.to_image()`/render (the sole path to the bundled native PDFium); OCR disabled; local, no egress.
    """
    import pdfplumber  # lazy

    from app.parsing.normalize import (
        _chain_consistency,
        _extract_header,
        reconstruct_from_pdf,
        word_geometry_debug,
    )

    parts: list[str] = []
    with pdfplumber.open(pdf_path) as pdf:
        for pg in pdf.pages:
            parts.append(pg.extract_text() or "")
    hdr = _extract_header("\n".join(parts))
    opening = hdr.get("beginning_balance")
    ending = hdr.get("ending_balance_stated")
    ps, pe = hdr.get("period_start"), hdr.get("period_end")
    fy = ps.year if isinstance(ps, date) else datetime.now().year

    txns = reconstruct_from_pdf(pdf_path, fallback_year=fy, opening=opening)
    if not txns:
        return {"ok": False, "reason": "no text layer or no learnable column header"}

    recon = (reconcile_month(opening, ending, txns)
             if (opening is not None and ending is not None) else None)
    dep, _ = metrics.deposit_count(txns)
    nsf, _ = metrics.nsf_count(txns)
    adb = neg = None
    if opening is not None and isinstance(ps, date) and isinstance(pe, date):
        adbv, _ = metrics.average_daily_balance(opening, txns, ps, pe)
        adb = adbv.quantize(Decimal("0.01"))
        neg, _ = metrics.negative_days(opening, txns, ps, pe)
    dates = sorted(t.date for t in txns)

    # PII-safe directional chain-consistency: forward = oldest-first, reverse = newest-first. A clean
    # ledger chains ~100% in exactly ONE direction (the statement's print order); both low = mis-assembled.
    def _chain_dir(rev: bool):
        ok = pr = 0
        for i in range(1, len(txns)):
            b, bp = txns[i].balance_after, txns[i - 1].balance_after
            if b is None or bp is None:
                continue
            pr += 1
            amt = abs(txns[i - 1].amount) if rev else abs(txns[i].amount)
            if abs(abs(b - bp) - amt) <= Decimal("0.01"):
                ok += 1
        return round(1000 * ok / pr) / 10 if pr else None

    return jsonable({
        "ok": True,
        "n_txns": len(txns),
        "credit_count": sum(1 for t in txns if t.amount > 0),
        "debit_count": sum(1 for t in txns if t.amount < 0),
        "deposit_count": dep,
        "nsf_count": nsf,
        "avg_daily_balance": adb,
        "negative_days": neg,
        "opening": opening,
        "ending_stated": ending,
        "period": {"start": ps if isinstance(ps, date) else None,
                   "end": pe if isinstance(pe, date) else None},
        "date_span": {"min": dates[0], "max": dates[-1]} if dates else None,
        "reconciliation": ({"credits": recon["inputs"]["credits"], "debits": recon["inputs"]["debits"],
                            "computed_closing": recon["computed_closing"], "delta": recon["delta"],
                            "passed": recon["passed"]} if recon else None),
        "chain_pct": round(_chain_consistency(txns) * 1000) / 10,
        "diagnostics": {
            "chain_fwd_pct": _chain_dir(False),
            "chain_rev_pct": _chain_dir(True),
            "row_classes": word_geometry_debug(pdf_path, fallback_year=fy),
        },
        "note": "per-word (pdfplumber) column-based reconstruction — PII-safe aggregates only.",
    })


def geometry_probe(
    pdf_path: str,
    force: str | None = None,
    *,
    parse_options: ParseOptions | None = None,
    max_tables: int = 12,
    max_rows: int = 6,
) -> dict:
    """PII-SAFE column-geometry probe: are per-token x-positions available to rebuild columns?

    Runs Tier-0 + parse (cluster by default, the config that produces the collapse) and returns,
    per table, a SAMPLE of rows with each cell's token geometry (x0/x1 + money/date/other) — NO
    statement text. ``bbox_available`` is the headline: if true, the merged Deposits/Withdrawals/
    Balance columns can be reconstructed from token x-positions (the faithful fix); if false, the
    cells are single merged text runs and column identity cannot be recovered positionally.
    """
    path = Path(pdf_path)
    if not path.exists():
        return {"ok": False, "error": {"stage": "input", "message": f"no such file: {pdf_path}"}}

    verdict = tier0.classify(str(path))
    is_scanned = verdict.is_scanned
    if force == "scanned":
        is_scanned = True
    elif force == "digital":
        is_scanned = False
    if is_scanned and not ocr_enabled():
        return {"ok": False, "gated": {"reason": "ocr_disabled",
                "message": "Scanned/OCR is Phase-11-deferred; probe a born-digital PDF."}}

    effective = parse_options if parse_options is not None else SUS_PARSE_DEFAULTS
    try:
        parsed = parse_file(str(path), is_scanned=is_scanned, options=effective)
    except ParseError as exc:
        return {"ok": False, "error": {"stage": "parse", "message": str(exc), "detail": (exc.detail or "")[:500]}}

    all_tables: list[dict] = []
    _probe_tables(parsed.elements, all_tables)

    table_reports: list[dict] = []
    any_token_x = False
    for ti, t in enumerate(all_tables[:max_tables]):
        rows = _probe_typed(t, ("table row", "table_row"))
        # modal cell count across ALL rows (the structure signal)
        counts: dict[int, int] = {}
        for r in rows:
            n = len(_probe_typed(r, ("table cell", "table_cell")))
            counts[n] = counts.get(n, 0) + 1
        modal = max(counts.items(), key=lambda kv: kv[1])[0] if counts else 0

        # Row-shape classification over ALL rows (PII-safe COUNTS only) — finds dropped/mis-stitched
        # rows: a txn row whose last cell does NOT hold 2 money values (amount + balance) is dropped
        # by the collapsed extractor, so these counts pinpoint why a multi-page table loses rows.
        shapes: dict[str, int] = {}
        cand = extractable = dropped = nodate = 0
        for r in rows:
            cells = _probe_typed(r, ("table cell", "table_cell"))
            money_per_cell = [len(_PROBE_MONEY.findall(_probe_cell_text(c))) for c in cells]
            total_money = sum(money_per_cell)
            last_money = money_per_cell[-1] if money_per_cell else 0
            has_date = bool(cells and _PROBE_DATE.search(_probe_cell_text(cells[0])))
            shapes[f"{len(cells)}c/{total_money}m/last{last_money}"] = (
                shapes.get(f"{len(cells)}c/{total_money}m/last{last_money}", 0) + 1
            )
            if has_date:
                cand += 1
                extractable += 1 if last_money >= 2 else 0
                dropped += 0 if last_money >= 2 else 1
            else:
                nodate += 1
        top_shapes = dict(sorted(shapes.items(), key=lambda kv: -kv[1])[:8])

        # Sample the FIRST 3 and LAST 3 rows (the seam boundaries) with full token geometry.
        idxs = sorted(set(list(range(min(3, len(rows)))) + list(range(max(0, len(rows) - 3), len(rows)))))
        sample_rows: list[dict] = []
        for ri in idxs:
            cells = _probe_typed(rows[ri], ("table cell", "table_cell"))
            cell_reports = []
            for c in cells:
                cbb = _probe_bbox(c)
                toks: list[dict] = []
                _probe_leaf_tokens(c, toks)
                if any(tk["x0"] is not None for tk in toks):
                    any_token_x = True
                cell_reports.append({
                    "cell_x": [cbb[0], cbb[2]] if cbb else None,
                    "money_values": len(_PROBE_MONEY.findall(_probe_cell_text(c))),
                    "tokens": toks,
                })
            sample_rows.append({"row": ri, "n_cells": len(cells), "cells": cell_reports})

        table_reports.append({
            "table": ti,
            "page": t.get("page number") or t.get("page_number"),
            "n_rows": len(rows),
            "modal_cells": modal,
            "row_classes": {
                "candidate_txn_rows": cand,
                "extractable_2money_last": extractable,
                "DROPPED_date_but_lt2money_last": dropped,
                "no_date_rows": nodate,
            },
            "top_row_shapes": top_shapes,
            "sample_rows": sample_rows,
        })

    return jsonable({
        "ok": True,
        "note": "PII-safe geometry probe — token x-positions + kind (money/date/other) ONLY; no statement text.",
        "classify": {"is_scanned": verdict.is_scanned,
                     "path_used": "scanned" if is_scanned else "digital"},
        "parse_options": asdict(effective),
        "bbox_available": any_token_x,
        "n_tables": len(all_tables),
        "tables": table_reports,
        # PII-safe geometry-RECONSTRUCTION diagnostics (learned bands + per-row column/kind shape) —
        # surfaces WHY a real statement's reconstructed amount/balance fail to chain. Numbers only.
        "reconstruction": geometry_debug(parsed.elements),
        # PII-safe per-WORD (pdfplumber) reconstruction summary — the per-word path's recon proof vs the
        # statement's printed summary box (aggregates only). This is the fix for fused-blob statements.
        "word_extract": _word_extract_summary(str(path)),
    })


# ---------------------------------------------------------------------------
# Option sweep — PII-SAFE comparison of opendataloader levers on one upload
# ---------------------------------------------------------------------------
# The geometry probe showed a real statement comes out of opendataloader with date+description (and
# often amount+balance) FUSED into single tokens, starving column-by-x reconstruction. Before
# committing to an adaptive-parser rewrite, this sweep parses the SAME pdf under several local
# opendataloader option combos (keep-line-breaks / use-struct-tree / include-header-footer over the
# cluster table method) and reports, per config, ONLY PII-safe metrics: token/row counts, the
# date-fusion ratio, the geometry row-classification counts, AND the actual reconciliation verdict
# (pass/fail + delta — aggregates). It answers "does any parser option de-fuse the tokens (or make
# the statement reconcile) without a rewrite?" No statement text or per-transaction value is returned.

# Configs chosen to test the MERGE hypothesis: do different runs capture DIFFERENT clean rows? Only
# levers that change FUSION/coverage matter — table_method (border vs cluster) and reading-order — plus
# keep-line-breaks (kept so we can read the \n-line shapes inside the fused blocks).
_SWEEP_CONFIGS = [
    {"label": "cluster (baseline)", "table_method": "cluster"},
    {"label": "border (default)", "table_method": "default"},
    {"label": "cluster + reading-order=off", "table_method": "cluster", "reading_order": "off"},
    {"label": "cluster + use-struct-tree", "table_method": "cluster", "use_struct_tree": True},
    {"label": "cluster + keep-line-breaks", "table_method": "cluster", "keep_line_breaks": True},
]


def _chain_and_keys(txns) -> tuple[float | None, set]:
    """(chain_pct, keys of txns that chain with a neighbor). Key = (date, |amount|, |balance|).

    Direction-agnostic: a txn chains if |Δrunning-balance| to a neighbor equals |its amount| OR
    |the neighbor's amount| (covers newest-first vs oldest-first). The key set is used to MERGE the
    reliably-parsed transactions across parse configs and measure the deduped union.
    """
    n = len(txns)
    if n == 0:
        return None, set()
    tol = Decimal("0.01")
    keys: set = set()
    chained = 0
    for i, t in enumerate(txns):
        b = t.balance_after
        ok = False
        if b is not None:
            for j in (i - 1, i + 1):
                if 0 <= j < n and txns[j].balance_after is not None:
                    d = abs(b - txns[j].balance_after)
                    if abs(d - abs(t.amount)) <= tol or abs(d - abs(txns[j].amount)) <= tol:
                        ok = True
                        break
        if ok:
            chained += 1
            keys.add((t.date.isoformat(), str(abs(t.amount)), str(abs(b)) if b is not None else ""))
    return round(1000 * chained / n) / 10, keys


def _newline_shapes(elements: dict) -> dict:
    """PII-SAFE \\n-line shape histogram inside FUSED (multi-line) tokens: per line, (has-date /
    money-count / has-letters) — NO text. Tests whether splitting on \\n yields clean transaction
    lines ("D/2m/L" + memo-only "-/0m/L") or scrambled fragments (date and money on separate lines)."""
    texts: list[str] = []

    def walk(n: dict) -> None:
        for k in ("content", "text"):
            v = n.get(k)
            if isinstance(v, str) and v.strip():
                texts.append(v)
                break
        for c in _probe_children(n):
            walk(c)

    walk(elements)
    hist: dict[str, int] = {}
    total = 0
    for t in texts:
        if "\n" not in t:
            continue  # only the fused multi-line tokens carry embedded newlines
        for ln in t.split("\n"):
            ln = ln.strip()
            if not ln:
                continue
            total += 1
            shape = (f"{'D' if _PROBE_DATE.search(ln) else '-'}"
                     f"/{len(_PROBE_MONEY.findall(ln))}m"
                     f"/{'L' if re.search(r'[A-Za-z]', ln) else '-'}")
            hist[shape] = hist.get(shape, 0) + 1
    return {"lines_in_fused_tokens": total,
            "shape_histogram": dict(sorted(hist.items(), key=lambda kv: -kv[1])[:16]),
            "legend": "D=has date, Nm=money-value count, L=has letters; a clean txn line is D/2m/L"}


def geometry_sweep(pdf_path: str, force: str | None = None) -> dict:
    """PII-SAFE: parse one PDF under several opendataloader option combos; compare structure + recon.

    Returns one row per config with token/row counts, the date-fusion ratio, geometry row-class
    counts, and the real reconciliation verdict (pass/fail + delta). All numeric/boolean — no text.
    """
    path = Path(pdf_path)
    if not path.exists():
        return {"ok": False, "error": {"stage": "input", "message": f"no such file: {pdf_path}"}}

    verdict = tier0.classify(str(path))
    is_scanned = verdict.is_scanned
    if force == "scanned":
        is_scanned = True
    elif force == "digital":
        is_scanned = False
    if is_scanned and not ocr_enabled():
        return {"ok": False, "gated": {"reason": "ocr_disabled",
                "message": "Scanned/OCR is Phase-11-deferred; sweep a born-digital PDF."}}

    rows: list[dict] = []
    union_keys: set = set()           # MERGE: deduped chaining-txn keys across all configs
    per_config_keys: dict[str, set] = {}
    newline_shapes: dict | None = None
    for spec in _SWEEP_CONFIGS:
        label = spec["label"]
        opts = ParseOptions(**{k: v for k, v in spec.items() if k != "label"})
        row: dict = {"config": label, "options": asdict(opts)}
        try:
            parsed = parse_file(str(path), is_scanned=is_scanned, options=opts)
        except ParseError as exc:
            row["error"] = {"stage": "parse", "message": str(exc)[:300]}
            rows.append(row)
            continue
        row["parse"] = {"latency_ms": parsed.latency_ms, "pages": parsed.resource_proxy.get("pages")}
        if opts.keep_line_breaks and newline_shapes is None:
            newline_shapes = _newline_shapes(parsed.elements)
        # actual normalize + reconcile (aggregates only) — does this config make it reconcile?
        meta = ParseMetadata(path=str(path), parser_version=_PARSER_VERSION,
                             latency_ms=parsed.latency_ms, resource_proxy=parsed.resource_proxy,
                             warnings=parsed.warnings)
        try:
            canonical = to_canonical(parsed.elements, verdict, meta)
        except NormalizationError as exc:
            row["normalize"] = {"ok": False, "message": str(exc)[:200]}
            rows.append(row)
            continue
        recon = reconcile_month(canonical.beginning_balance, canonical.ending_balance_stated,
                                canonical.transactions)
        chain_pct, keys = _chain_and_keys(canonical.transactions)
        per_config_keys[label] = keys
        union_keys |= keys
        row["normalize"] = {"ok": True, "txn_count": len(canonical.transactions)}
        row["chain"] = {"chaining_txns": len(keys), "chain_pct": chain_pct}
        row["reconciliation"] = {"passed": recon["passed"], "delta": recon["delta"],
                                 "computed_closing": recon["computed_closing"],
                                 "stated_closing": recon["stated_closing"]}
        rows.append(row)

    # MERGE verdict: does combining configs' reliable (chaining) rows beat the best single config?
    best_single = max((len(k) for k in per_config_keys.values()), default=0)
    # a config's UNIQUE contribution = chaining rows it captured that NO other config did
    unique_contrib = {
        lbl: len(keys - set().union(*(v for l2, v in per_config_keys.items() if l2 != lbl), set()))
        for lbl, keys in per_config_keys.items()
    }

    return jsonable({
        "ok": True,
        "note": "PII-safe option sweep + MERGE test — per-config chaining-txn counts, recon verdict, "
                "deduped union of chaining rows across configs, and \\n-line shapes. No statement text.",
        "classify": {"is_scanned": verdict.is_scanned, "path_used": "scanned" if is_scanned else "digital"},
        "configs": rows,
        "merge": {"best_single_config_chaining": best_single,
                  "union_chaining_across_configs": len(union_keys),
                  "merge_gain_over_best": len(union_keys) - best_single,
                  "unique_chaining_rows_per_config": unique_contrib,
                  "note": "merge_gain_over_best > 0 means combining configs recovers rows no single "
                          "config got; ~0 means every config captures the same reliable rows (merge won't help)"},
        "newline_shapes": newline_shapes,
    })


# ---------------------------------------------------------------------------
# Stage computations (each pure; each carries its explanation inputs, req 13)
# ---------------------------------------------------------------------------


def _scrub_stage(canonical) -> dict:
    """Per-statement scrub metrics from the canonical txns (the cross-month series needs a deal)."""
    txns = list(canonical.transactions)
    rev, rev_inputs = metrics.true_revenue(txns)
    adb, adb_inputs = metrics.average_daily_balance(
        canonical.beginning_balance, txns, canonical.period_start, canonical.period_end
    )
    # ADB is an exact Decimal division (long tail); round to cents for the dev-tool display.
    adb = adb.quantize(Decimal("0.01"))
    neg, neg_inputs = metrics.negative_days(
        canonical.beginning_balance, txns, canonical.period_start, canonical.period_end
    )
    nsf, nsf_inputs = metrics.nsf_count(txns)
    dep, dep_inputs = metrics.deposit_count(txns)
    return {
        "true_revenue": {"value": rev, "inputs": rev_inputs},
        "average_daily_balance": {"value": adb, "inputs": adb_inputs},
        "negative_days": {"value": neg, "inputs": neg_inputs},
        "nsf_count": {"value": nsf, "inputs": nsf_inputs},
        "deposit_count": {"value": dep, "inputs": dep_inputs},
        "note": "deposit_consistency + month-over-month trend are cross-month and need a full deal "
        "(3 statements); this is a single-statement preview.",
    }


def _obligations_stage(canonical, true_rev: Decimal) -> dict:
    """§8 fixed-obligation buckets + the DSCR proxy over this statement's true revenue."""
    debits = [t for t in canonical.transactions if t.amount < 0]
    buckets = classify_obligations(debits)
    # Fixed obligations = magnitude of every classified (descriptor-matched) debit.
    fixed = sum((-c["amount"] for c in buckets["classified"]), Decimal("0"))
    ratio, dscr_inputs = dscr_proxy(fixed, true_rev)
    return {
        "fixed_obligations": fixed,
        "dscr_proxy": {"value": ratio, "inputs": dscr_inputs},
        "classified": buckets["classified"],
        "unclassified": buckets["unclassified"],
    }


def _capacity_stage(true_rev: Decimal) -> dict:
    """§12 generic supportable-advance band (house default, reads capacity_config) + holdback."""
    (low, high), band_inputs = supportable_advance(true_rev)
    hb, hb_inputs = holdback_capacity(None)  # single-statement: card volume not isolable
    return {
        "supportable_advance": {"low": low, "high": high, "inputs": band_inputs},
        "holdback_capacity": {"value": hb, "inputs": hb_inputs},
    }


def _fraud_stage(canonical, recon: dict) -> dict:
    """Named fraud flags. §10 statistical signals run off the txns; doc-metadata signals off meta."""
    meta = canonical.parse_metadata.model_dump(mode="json")
    flags = fraud_signals(
        statement_months=[canonical.period_start],
        recon_results=[{"passed": recon["passed"], "delta": recon["delta"]}],
        parse_metadata=meta,
        transactions=list(canonical.transactions),
        opening=canonical.beginning_balance,
    )
    return {
        "flags": flags,
        "note": "Document-metadata signals (producer / font / modified-date) and cross-month "
        "signals (template-reuse / missing-month) need richer metadata or a full deal; the §10 "
        "Benford / rounding / impossible-sequence signals run on this single statement.",
    }


# ---------------------------------------------------------------------------
# The pipeline
# ---------------------------------------------------------------------------


@dataclass
class _Verdict:
    is_scanned: bool
    bank_guess: str | None


def run_pipeline(
    pdf_path: str, force: str | None = None, *, parse_options: ParseOptions | None = None
) -> dict:
    """Run the full pipeline for one PDF; return a JSON-serializable dict of every stage.

    Args:
        pdf_path: path to the PDF (a corpus statement or any synthetic PDF).
        force: ``None`` to honor the Tier-0 verdict, or ``"digital"`` / ``"scanned"`` to override.
        parse_options: local opendataloader layout/table levers (table-method, struct-tree,
            keep-line-breaks, ...). ``None`` == the SUS production parse config (SUS_PARSE_DEFAULTS,
            cluster table method — what the worker runs), so the dev tool / Batch tab default
            mirror production; pass an explicit ParseOptions to compare a different config.

    Returns a dict with ``ok`` plus the per-stage results. On a scanned doc with OCR disabled it
    returns ``{"ok": False, "gated": {...}}``; on a parse/normalize failure ``{"ok": False,
    "error": {...}}`` (the structured failure the worker would route to Needs Attention).
    """
    path = Path(pdf_path)
    if not path.exists():
        return jsonable({"ok": False, "error": {"stage": "input", "message": f"no such file: {pdf_path}"}})

    verdict = tier0.classify(str(path))
    is_scanned = verdict.is_scanned
    if force == "scanned":
        is_scanned = True
    elif force == "digital":
        is_scanned = False

    result: dict = {
        "ok": True,
        "file": str(path),
        "classify": {
            "is_scanned": verdict.is_scanned,
            "bank_guess": verdict.bank_guess,
            "path_used": "scanned" if is_scanned else "digital",
            "forced": force,
        },
    }

    # OCR gate (default off, Phase-11-deferred): never reach for the OCR backend here.
    if is_scanned and not ocr_enabled():
        result["ok"] = False
        result["gated"] = {
            "reason": "ocr_disabled",
            "message": (
                "Scanned / image statements are not supported until the Phase 11 security "
                "buildout. OCR is off by default (SUS_OCR_ENABLED). On an unprovisioned box the "
                "hybrid server would fetch model weights at runtime (network egress on an "
                "untrusted-PDF surface, the SR-01 concern behind the deferral). Use a born-digital "
                "PDF, or force the digital path."
            ),
        }
        return jsonable(result)

    # Stage 2: parse (Java subprocess for the digital path; OCR backend on the scanned path).
    # No explicit options == the SUS production parse config (cluster), so the dev tool/Batch
    # default match the worker; an explicit ParseOptions (the dev-tool toggles) overrides it.
    effective_options = parse_options if parse_options is not None else SUS_PARSE_DEFAULTS
    try:
        parsed = parse_file(str(path), is_scanned=is_scanned, options=effective_options)
    except ParseError as exc:
        result["ok"] = False
        result["error"] = {"stage": "parse", "message": str(exc), "detail": (exc.detail or "")[:2000]}
        return jsonable(result)

    result["parse"] = {
        "latency_ms": parsed.latency_ms,
        "pages": parsed.resource_proxy.get("pages"),
        "resource_proxy": parsed.resource_proxy,
        "warnings": parsed.warnings,
        # Echo the parser config used, so the dev tool shows which levers produced this tree.
        "options": asdict(effective_options),
        "element_tree": flatten_tree(parsed.elements),
    }

    # Stage 3: normalize -> CanonicalStatement.
    meta = ParseMetadata(
        path=str(path),
        parser_version=_PARSER_VERSION,
        latency_ms=parsed.latency_ms,
        resource_proxy=parsed.resource_proxy,
        warnings=parsed.warnings,
    )
    try:
        canonical = to_canonical(parsed.elements, verdict, meta)
    except NormalizationError as exc:
        result["ok"] = False
        # Carry the structured detail (e.g. "missing: beginning_balance, ending_balance_stated")
        # so the dev tool — and the corpus stats tool — can bucket header-reconstruction failures
        # by exactly which field the normalizer could not find. Mirrors the parse-error branch.
        result["error"] = {"stage": "normalize", "message": str(exc), "detail": (exc.detail or "")[:2000]}
        return jsonable(result)

    result["canonical"] = {
        "account": canonical.account,
        "period_start": canonical.period_start,
        "period_end": canonical.period_end,
        "beginning_balance": canonical.beginning_balance,
        "ending_balance_stated": canonical.ending_balance_stated,
        "bank_guess": canonical.bank_guess,
        "holder_name": canonical.holder_name,
        "holder_address": canonical.holder_address,
        "ein": canonical.ein,
        "is_scanned": canonical.is_scanned,
        "transactions": [
            {
                "date": t.date,
                "type": t.type,
                "raw_description": t.raw_description,
                "amount": t.amount,
                "direction": t.direction,
                "balance_after": t.balance_after,
                "ach_company_id": t.ach_company_id,
            }
            for t in canonical.transactions
        ],
    }

    # Stage 4: reconciliation (the correctness gate, D-09).
    recon = reconcile_month(
        canonical.beginning_balance, canonical.ending_balance_stated, canonical.transactions
    )
    result["reconciliation"] = recon

    # Stages 5-8: scrub / §8 obligations / §12 capacity / §10 fraud (all pure, single-statement).
    scrub = _scrub_stage(canonical)
    result["scrub"] = scrub
    true_rev = scrub["true_revenue"]["value"]
    result["obligations"] = _obligations_stage(canonical, true_rev)
    result["capacity"] = _capacity_stage(true_rev)
    result["fraud"] = _fraud_stage(canonical, recon)

    return jsonable(result)


if __name__ == "__main__":  # quick CLI smoke: `uv run python tools/pipeline.py [PDF]`
    import argparse
    import json

    ap = argparse.ArgumentParser(description="Run the full SUS pipeline for one PDF (JSON out).")
    ap.add_argument("pdf", nargs="?", default=str(CORPUS / "stmt_01.borndigital.pdf"))
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--scanned", action="store_true")
    g.add_argument("--digital", action="store_true")
    args = ap.parse_args()
    force = "scanned" if args.scanned else "digital" if args.digital else None
    print(json.dumps(run_pipeline(args.pdf, force), indent=2))
