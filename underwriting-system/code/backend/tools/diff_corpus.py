#!/usr/bin/env python3
"""Parse every born-digital corpus statement and diff it against its ground truth.

Validates BOTH layers of the digital pipeline against ground truth:
  1. PARSE fidelity: runs the real parse path (tier0 -> parse_file), reads the opendataloader
     output directly (header text + the transaction table), and compares header + every
     transaction to the generator's `ground_truth/stmt_NN.json`.
  2. NORMALIZE: runs the worker's `normalize.to_canonical` and diffs the resulting
     CanonicalStatement (opening/closing balance + each transaction's date/amount/balance)
     against the same ground truth.

Exit code is non-zero if any statement mismatches on either layer (regression check). Both the
"opening/closing" header vocabulary and the structured-table "rows" traversal are handled, so a
clean run is 5/5 on parse AND normalize.

Usage (from anywhere; `app` + the corpus are self-resolved):
  cd "code/backend"
  export PATH="$HOME/.local/bin:$PATH"
  uv run python tools/diff_corpus.py [--corpus DIR] [--verbose]

Digital path only (born-digital PDFs); needs JAVA_HOME set (JDK 25 here). No DB/API/OCR server.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path

_BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(_BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(_BACKEND_ROOT))

from app.parsing.parse import parse_file, ParseError  # noqa: E402
from app.parsing.tier0 import classify  # noqa: E402
from app.parsing.normalize import to_canonical, NormalizationError  # noqa: E402
from app.schema.canonical import ParseMetadata  # noqa: E402

_CORPUS = _BACKEND_ROOT / "tools" / "corpus"
_MONEY_TOL = Decimal("0.01")

_ACCOUNT_RE = re.compile(r"account[:\s]*([0-9xX*]{4,})", re.I)
_PERIOD_RE = re.compile(r"period[:\s]*(\d{2}/\d{2}/\d{4})\s*-\s*(\d{2}/\d{2}/\d{4})", re.I)
_OPEN_RE = re.compile(r"opening balance[:\s]*([-(]?\$?\s?\d[\d,]*\.\d{2}\)?)", re.I)
_CLOSE_RE = re.compile(r"closing balance[:\s]*([-(]?\$?\s?\d[\d,]*\.\d{2}\)?)", re.I)


def _money(token: str) -> Decimal | None:
    t = token.strip().replace("$", "").replace(",", "").replace(" ", "")
    neg = t.startswith("(") and t.endswith(")")
    t = t.strip("()")
    try:
        v = Decimal(t)
    except (InvalidOperation, ValueError):
        return None
    return -v if neg else v


def _money_eq(a: Decimal | None, b: float) -> bool:
    return a is not None and abs(a - Decimal(str(b))) <= _MONEY_TOL


def _gt_date(s: str) -> date | None:
    try:
        return datetime.strptime(s.strip(), "%m/%d/%Y").date()
    except Exception:
        return None


def _all_text(node: dict, out: list[str]) -> None:
    for value in node.values():
        if isinstance(value, list):
            for item in value:
                if isinstance(item, dict):
                    c = item.get("content") or item.get("text")
                    if c:
                        out.append(str(c))
                    _all_text(item, out)


def _first_table(node: dict) -> dict | None:
    for value in node.values():
        if isinstance(value, list):
            for item in value:
                if isinstance(item, dict):
                    if item.get("type") == "table":
                        return item
                    found = _first_table(item)
                    if found:
                        return found
    return None


def _cell_text(cell: dict) -> str:
    parts: list[str] = []
    _all_text(cell, parts)
    return " ".join(" ".join(parts).split())


def _children_of_type(node: dict, typ: str) -> list[dict]:
    """All immediate child dicts of the given element type, under ANY list-valued key.

    opendataloader nests table rows under `rows` and cells under `kids`/`cells` depending on
    version, so we scan every list value rather than hardcoding a key name.
    """
    found: list[dict] = []
    for value in node.values():
        if isinstance(value, list):
            for item in value:
                if isinstance(item, dict) and item.get("type") == typ:
                    found.append(item)
    return found


def _table_rows(table: dict) -> list[list[str]]:
    rows: list[list[str]] = []
    for row in _children_of_type(table, "table row"):
        cells = [_cell_text(c) for c in _children_of_type(row, "table cell")]
        if cells:
            rows.append(cells)
    return rows


def diff_one(pdf: Path, gt_path: Path, *, verbose: bool) -> tuple[bool, list[str]]:
    notes: list[str] = []
    gt = json.loads(gt_path.read_text(encoding="utf-8"))

    verdict = classify(str(pdf))
    out = parse_file(str(pdf), is_scanned=False)

    text_parts: list[str] = []
    _all_text(out.elements, text_parts)
    text = " ".join(text_parts)

    ok = True

    # --- header fields from raw parse text ---
    m = _ACCOUNT_RE.search(text)
    got_account = m.group(1) if m else None
    if gt.get("account") and got_account != gt["account"]:
        ok = False
        notes.append(f"account: got {got_account!r} != gt {gt['account']!r}")

    m = _OPEN_RE.search(text)
    got_open = _money(m.group(1)) if m else None
    if not _money_eq(got_open, gt["opening_balance"]):
        ok = False
        notes.append(f"opening_balance: got {got_open} != gt {gt['opening_balance']}")
    m = _CLOSE_RE.search(text)
    got_close = _money(m.group(1)) if m else None
    if not _money_eq(got_close, gt["closing_balance"]):
        ok = False
        notes.append(f"closing_balance: got {got_close} != gt {gt['closing_balance']}")

    # --- transactions from the table ---
    table = _first_table(out.elements)
    rows = _table_rows(table) if table else []
    data_rows = rows[1:] if rows else []  # row 0 = header (Date/Description/Amount/Balance)
    gt_txns = gt.get("transactions", [])
    if len(data_rows) != len(gt_txns):
        ok = False
        notes.append(f"txn count: got {len(data_rows)} != gt {len(gt_txns)}")

    date_mm = amt_mm = bal_mm = 0
    examples: list[str] = []
    for i, gtx in enumerate(gt_txns):
        if i >= len(data_rows):
            break
        cells = data_rows[i]
        # columns: 0 date, 1 description, 2 amount, 3 balance
        got_date = _gt_date(cells[0]) if len(cells) > 0 else None
        got_amt = _money(cells[2]) if len(cells) > 2 else None
        got_bal = _money(cells[3]) if len(cells) > 3 else None
        gd = _gt_date(gtx["date"])
        if gd and got_date != gd:
            date_mm += 1
            if len(examples) < 6:
                examples.append(f"  row {i}: date got {got_date} != gt {gd}")
        if not _money_eq(got_amt, gtx["amount"]):
            amt_mm += 1
            if len(examples) < 6:
                examples.append(f"  row {i} ({gtx['description']}): amount got {got_amt} != gt {gtx['amount']}")
        if gtx.get("balance") is not None and not _money_eq(got_bal, gtx["balance"]):
            bal_mm += 1
            if len(examples) < 6:
                examples.append(f"  row {i}: balance got {got_bal} != gt {gtx['balance']}")

    if date_mm or amt_mm or bal_mm:
        ok = False
    if date_mm:
        notes.append(f"txn date mismatches: {date_mm}")
    if amt_mm:
        notes.append(f"txn amount mismatches: {amt_mm}")
    if bal_mm:
        notes.append(f"txn balance mismatches: {bal_mm}")
    if verbose and examples:
        notes.extend(examples)

    # --- normalize: parse -> CanonicalStatement, diffed against ground truth ---
    meta = ParseMetadata(
        path=str(pdf), parser_version="tools/diff_corpus",
        latency_ms=out.latency_ms, resource_proxy=out.resource_proxy, warnings=out.warnings,
    )
    try:
        canon = to_canonical(out.elements, verdict, meta)
    except NormalizationError as e:
        ok = False
        notes.append(f"normalize: FAIL - {e}")
        return ok, notes

    n_date = n_amt = n_bal = 0
    if not _money_eq(canon.beginning_balance, gt["opening_balance"]):
        ok = False
        notes.append(f"normalize opening: got {canon.beginning_balance} != gt {gt['opening_balance']}")
    if not _money_eq(canon.ending_balance_stated, gt["closing_balance"]):
        ok = False
        notes.append(f"normalize closing: got {canon.ending_balance_stated} != gt {gt['closing_balance']}")
    if len(canon.transactions) != len(gt_txns):
        ok = False
        notes.append(f"normalize txn count: got {len(canon.transactions)} != gt {len(gt_txns)}")
    for i, gtx in enumerate(gt_txns):
        if i >= len(canon.transactions):
            break
        c = canon.transactions[i]
        gd = _gt_date(gtx["date"])
        if gd and c.date != gd:
            n_date += 1
        if not _money_eq(c.amount, gtx["amount"]):
            n_amt += 1
        if gtx.get("balance") is not None and not _money_eq(c.balance_after, gtx["balance"]):
            n_bal += 1
    if n_date or n_amt or n_bal:
        ok = False
        notes.append(f"normalize txn diffs: date={n_date} amount={n_amt} balance={n_bal}")
    else:
        notes.append(f"normalize: OK ({len(canon.transactions)} canonical txns match GT date+amount+balance)")

    return ok, notes


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--corpus", default=str(_CORPUS), help="corpus dir (contains *.borndigital.pdf + ground_truth/)")
    ap.add_argument("--verbose", action="store_true", help="show example per-row mismatches")
    args = ap.parse_args()

    corpus = Path(args.corpus)
    gt_dir = corpus / "ground_truth"
    pdfs = sorted(corpus.glob("*.borndigital.pdf"))
    if not pdfs:
        print(f"ERROR: no *.borndigital.pdf under {corpus}", file=sys.stderr)
        return 2

    print(f"CORPUS  {corpus}")
    print(f"FOUND   {len(pdfs)} born-digital statements (parse-fidelity diff vs ground truth)\n")

    failures = 0
    for pdf in pdfs:
        stem = pdf.name.split(".")[0]
        gt_path = gt_dir / f"{stem}.json"
        if not gt_path.exists():
            print(f"[SKIP] {stem}: no ground truth at {gt_path}")
            continue
        try:
            ok, notes = diff_one(pdf, gt_path, verbose=args.verbose)
        except ParseError as e:
            print(f"[FAIL] {stem}: PARSE ERROR: {e}")
            failures += 1
            continue
        status = "PASS" if ok else "FAIL"
        if not ok:
            failures += 1
        print(f"[{status}] {stem}")
        for n in notes:
            print(f"        {n}")

    total = len(pdfs)
    print(f"\nRESULT  {total - failures}/{total} statements match ground truth on PARSE"
          + ("" if not failures else f"  ({failures} with diffs)"))
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
