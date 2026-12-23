"""Tests for the parse + normalize pipeline (req 5/7, D-09/D-10/D-12).

The heavy opendataloader/Java/docling/EasyOCR stack is exercised for REAL in the
@pytest.mark.integration tests (skipped by default; they run in the 10-19 worker image and
locally when ``-m integration`` is passed with Java on PATH). The default unit tests
MONKEYPATCH the subprocess parse with a RECORDED opendataloader element JSON (the exact
shape the real Java core emitted for a digital statement during this plan's authoring) and
assert that to_canonical reconstructs a schema-valid CanonicalStatement for both a digital
and a scanned recording — proving the normalize contract independent of the binary stack.

It also asserts the structured-failure path (req 7): zero-transaction elements raise a
NormalizationError (routed to Needs Attention), never a silent pass.
"""

from __future__ import annotations

import inspect
from decimal import Decimal

import pytest

from app.parsing import parse as parse_mod
from app.parsing.normalize import (
    NormalizationError,
    _reconstruct_by_geometry,
    to_canonical,
)
from app.parsing.parse import ParseOutput, parse_file
from app.parsing.tier0 import Tier0Result, classify
from app.schema.canonical import CanonicalStatement, ParseMetadata

# A RECORDED opendataloader element JSON — the real shape the bundled Java core produced for
# a digital statement (top-level metadata + a ``kids`` array of elements). Captured during
# 10-05 authoring from `python -m opendataloader_pdf <pdf> --format json`.
_RECORDED_DIGITAL_ELEMENTS = {
    "file name": "march.pdf",
    "number of pages": 1,
    "author": "anonymous",
    "title": "untitled",
    "kids": [
        {
            "type": "paragraph",
            "id": 1,
            "page number": 1,
            "content": (
                "SYNTHETIC NATIONAL BANK - Statement "
                "Account: XXXXXX4242 Period: 03/01/2026 - 03/31/2026 "
                "Beginning Balance: 38,412.20 Ending Balance: 40,626.62"
            ),
        },
        {
            "type": "table",
            "id": 2,
            "page number": 1,
            "kids": [
                {
                    "type": "table row",
                    "kids": [
                        {"type": "table cell", "content": "03/03/2026"},
                        {"type": "table cell", "content": "MOBILE DEPOSIT"},
                        {"type": "table cell", "content": "42,704.55"},
                        {"type": "table cell", "content": "81,116.75"},
                    ],
                },
                {
                    "type": "table row",
                    "kids": [
                        {"type": "table cell", "content": "03/08/2026"},
                        {"type": "table cell", "content": "ACH DEBIT LARKMOOR CAP"},
                        {"type": "table cell", "content": "-12,000.00"},
                        {"type": "table cell", "content": "69,116.75"},
                    ],
                },
                {
                    "type": "table row",
                    "kids": [
                        {"type": "table cell", "content": "03/15/2026"},
                        {"type": "table cell", "content": "CARD SETTLEMENT BATCH"},
                        {"type": "table cell", "content": "18,500.00"},
                        {"type": "table cell", "content": "87,616.75"},
                    ],
                },
                {
                    "type": "table row",
                    "kids": [
                        {"type": "table cell", "content": "03/18/2026"},
                        {"type": "table cell", "content": "NSF FEE"},
                        {"type": "table cell", "content": "-35.00"},
                        {"type": "table cell", "content": "87,581.75"},
                    ],
                },
                {
                    "type": "table row",
                    "kids": [
                        {"type": "table cell", "content": "03/24/2026"},
                        {"type": "table cell", "content": "VENDOR PAYMENT"},
                        {"type": "table cell", "content": "-46,955.13"},
                        {"type": "table cell", "content": "40,626.62"},
                    ],
                },
            ],
        },
    ],
}

# A scanned recording: same content, but emitted as a single OCR'd paragraph (the form the
# hybrid docling+EasyOCR path tends to yield for a low-DPI scan — no clean table structure),
# which exercises the line-based fallback in normalize.
_RECORDED_SCANNED_ELEMENTS = {
    "file name": "march_scanned.pdf",
    "number of pages": 1,
    "kids": [
        {
            "type": "paragraph",
            "id": 1,
            "page number": 1,
            "content": (
                "SYNTHETIC COMMUNITY BANK Account: XXXXXX4242 "
                "Period: 03/01/2026 - 03/31/2026 "
                "Beginning Balance: 38,412.20 Ending Balance: 40,626.62\n"
                "03/03/2026 MOBILE DEPOSIT 42,704.55 81,116.75\n"
                "03/08/2026 ACH DEBIT LARKMOOR CAP -12,000.00 69,116.75\n"
                "03/15/2026 CARD SETTLEMENT BATCH 18,500.00 87,616.75\n"
                "03/18/2026 NSF FEE -35.00 87,581.75\n"
                "03/24/2026 VENDOR PAYMENT -46,955.13 40,626.62"
            ),
        }
    ],
}


# A RECORDED multi-column, multi-page statement — the element-tree SHAPE the real Java core emits
# for a multi-column statement under `--table-method cluster` (confirmed from raw opendataloader
# output for a sanitized 20-page test PDF, 2026-06-24). It exercises the FULL multi-column fix:
#   - the ledger is a table whose header names DATE | Particulars | Deposits | Withdrawals | Balance,
#     and each data row keeps the empty Deposits OR Withdrawals cell BLANK (sign-by-column, Part B);
#   - a SUMMARY box and a DAILY ENDING BALANCE digest sit alongside it and must NOT be ingested as
#     transactions (Part C) — the digest packs several (date, balance) pairs into one row.
# Synthetic-only (D-23): no real PII; numbers are chosen to reconcile EXACTLY at the $0.01 gate so
# the committed test proves the sign fix end to end without a real statement in the repo.
def _cell(content: str) -> dict:
    return {"type": "table cell", "content": content}


def _row(cells: list[str]) -> dict:
    return {"type": "table row", "kids": [_cell(c) for c in cells]}


_RECORDED_MULTICOLUMN_ELEMENTS = {
    "file name": "multicolumn_sample.pdf",
    "number of pages": 2,
    "kids": [
        {
            "type": "paragraph",
            "id": 1,
            "page number": 1,
            "content": (
                "SAMPLE MULTI-COLUMN BANK - Statement "
                "Account: XXXXXX7788 Period: 03/01/2025 - 03/31/2025 "
                "Beginning Balance: 10,000.00 Ending Balance: 12,965.00"
            ),
        },
        # The real transaction ledger: DATE | Particulars | Deposits | Withdrawals | Balance.
        # Deposits credit (+), Withdrawals debit (-) — neither column carries a sign glyph, so the
        # POSITIONAL parser would read every withdrawal as positive. The fix reads sign by column.
        {
            "type": "table",
            "id": 2,
            "page number": 1,
            "kids": [
                _row(["DATE", "Particulars", "Deposits", "Withdrawals", "Balance"]),
                _row(["03-03-2025", "ACH DEPOSIT ABC CORP", "$5,000.00", "", "$15,000.00"]),
                _row(["03-08-2025", "CHECK #4900", "", "$1,500.00", "$13,500.00"]),
                _row(["03-15-2025", "CARD SETTLEMENT BATCH", "$2,500.00", "", "$16,000.00"]),
                _row(["03-20-2025", "VENDOR PAYMENT LARKMOOR", "", "$3,000.00", "$13,000.00"]),
                _row(["03-28-2025", "NSF FEE", "", "$35.00", "$12,965.00"]),
            ],
        },
        # A SUMMARY box (Part C — skipped; its rows carry no date and hit the header-keyword filter).
        {
            "type": "table",
            "id": 3,
            "page number": 2,
            "kids": [
                _row(["SUMMARY"]),
                _row(["Beginning Balance", "$10,000.00"]),
                _row(["Total Deposits", "$7,500.00"]),
                _row(["Total Withdrawals", "$4,535.00"]),
                _row(["Ending Balance", "$12,965.00"]),
            ],
        },
        # A DAILY ENDING BALANCE digest (Part C — multiple date+balance pairs per row). Without the
        # skip these rows are ingested as phantom transactions and reconciliation breaks.
        {
            "type": "table",
            "id": 4,
            "page number": 2,
            "kids": [
                _row(["DAILY ENDING BALANCE"]),
                _row(["03-03-2025", "$15,000.00", "03-08-2025", "$13,500.00", "03-15-2025", "$16,000.00"]),
                _row(["03-20-2025", "$13,000.00", "03-28-2025", "$12,965.00", "", ""]),
            ],
        },
    ],
}


def _metadata(path: str) -> ParseMetadata:
    return ParseMetadata(
        path=path,
        parser_version="opendataloader-pdf@2.4.7",
        latency_ms=240,
        resource_proxy={"pages": 1, "latency_ms": 240, "pages_x_ms": 240},
        warnings=[],
    )


def test_digital_elements_normalize_to_canonical() -> None:
    tier0 = Tier0Result(is_scanned=False, bank_guess="Synthetic National Bank")
    stmt = to_canonical(_RECORDED_DIGITAL_ELEMENTS, tier0, _metadata("synthetic/march.pdf"))
    assert isinstance(stmt, CanonicalStatement)
    assert stmt.is_scanned is False
    assert stmt.account == "XXXXXX4242"
    assert len(stmt.transactions) == 5
    # OFX sign convention preserved: deposits credit (+), ACH/fees debit (-).
    deposit = next(t for t in stmt.transactions if "MOBILE DEPOSIT" in t.raw_description)
    assert deposit.direction == "credit" and deposit.amount > 0
    debit = next(t for t in stmt.transactions if "LARKMOOR" in t.raw_description)
    assert debit.direction == "debit" and debit.amount < 0


def test_scanned_elements_normalize_to_canonical() -> None:
    tier0 = Tier0Result(is_scanned=True, bank_guess="Synthetic Community Bank")
    stmt = to_canonical(
        _RECORDED_SCANNED_ELEMENTS, tier0, _metadata("synthetic/march_scanned.pdf")
    )
    assert isinstance(stmt, CanonicalStatement)
    assert stmt.is_scanned is True
    assert len(stmt.transactions) == 5


def test_multicolumn_signs_from_columns_and_reconciles() -> None:
    """Part B + C: Deposits/Withdrawals columns set the sign; pseudo-tables are skipped; recon PASSES.

    This is the regression guard for the multi-column statement fix. The ledger has no sign glyphs;
    the column-aware path must read the Withdrawals column as DEBITS (negative) so debits != 0 and
    the $0.01 reconciliation gate passes. The SUMMARY box and the DAILY ENDING BALANCE digest must
    NOT contribute transactions (else phantom rows break the count + the reconciliation).
    """
    from app.reconciliation.reconcile import reconcile_month

    tier0 = Tier0Result(is_scanned=False, bank_guess="Sample Multi-Column Bank")
    stmt = to_canonical(_RECORDED_MULTICOLUMN_ELEMENTS, tier0, _metadata("synthetic/multicolumn_sample.pdf"))

    # Exactly the 5 ledger rows — no phantoms from the SUMMARY / DAILY ENDING BALANCE tables.
    assert len(stmt.transactions) == 5

    credits = [t for t in stmt.transactions if t.direction == "credit"]
    debits = [t for t in stmt.transactions if t.direction == "debit"]
    # The sign fix: withdrawals come through as DEBITS (negative), not positive.
    assert len(credits) == 2 and len(debits) == 3
    assert all(t.amount > 0 for t in credits)
    assert all(t.amount < 0 for t in debits)
    assert sum(-t.amount for t in debits) == Decimal("4535.00")  # debits != 0 (the bug it fixes)
    assert sum(t.amount for t in credits) == Decimal("7500.00")

    # A specific row: CHECK #4900 sat ONLY in the Withdrawals column -> a $1,500 debit.
    check = next(t for t in stmt.transactions if "CHECK #4900" in t.raw_description)
    assert check.direction == "debit" and check.amount == Decimal("-1500.00")

    # The summary identity reconciles within $0.01: 10,000 + 7,500 - 4,535 = 12,965.
    recon = reconcile_month(
        stmt.beginning_balance, stmt.ending_balance_stated, stmt.transactions
    )
    assert recon["passed"] is True
    assert recon["computed_closing"] == Decimal("12965.00")


def test_header_cell_classification() -> None:
    """Header cells map to fields; the SIGN columns are distinguished from the generic amount."""
    from app.parsing.normalize import _classify_header_cell

    assert _classify_header_cell("DATE") == "date"
    assert _classify_header_cell("Particulars") == "description"
    assert _classify_header_cell("Deposits") == "credit"
    assert _classify_header_cell("Withdrawals") == "debit"
    assert _classify_header_cell("Running Balance") == "balance"
    assert _classify_header_cell("Amount") == "amount"
    # A date VALUE is NOT a header cell (so a data row can never be mistaken for the header).
    assert _classify_header_cell("03/03/2026") is None
    assert _classify_header_cell("") is None


def test_pseudo_table_detection() -> None:
    """Part C: summary / daily-ending-balance digests are flagged; a real ledger never is."""
    from app.parsing.normalize import _detect_column_map, _is_pseudo_table

    ledger = [
        ["DATE", "Particulars", "Deposits", "Withdrawals", "Balance"],
        ["03-03-2025", "ACH DEPOSIT", "$5,000.00", "", "$15,000.00"],
    ]
    has_header = _detect_column_map(ledger) is not None
    assert has_header is True
    assert _is_pseudo_table(ledger, has_txn_header=has_header) is False

    # Title match (no transaction header).
    digest = [
        ["DAILY ENDING BALANCE"],
        ["03-03-2025", "$15,000.00", "03-08-2025", "$13,500.00"],
    ]
    assert _is_pseudo_table(digest, has_txn_header=False) is True

    # Structural match (multiple dates per row) even without a recognizable title.
    untitled_digest = [
        ["03-03-2025", "$15,000.00", "03-08-2025", "$13,500.00", "03-15-2025", "$16,000.00"],
        ["03-20-2025", "$13,000.00", "03-28-2025", "$12,965.00", "", ""],
    ]
    assert _is_pseudo_table(untitled_digest, has_txn_header=False) is True


# --- Column-collapsed continuation tables (geometry + balance-delta sign recovery) ----------- #
# Mirrors the REAL multi-page statement shape (confirmed via the PII-safe geometry probe on a
# sanitized test PDF, 2026-06-25): a clean column-headed table on page 1, then borderless continuation
# pages where the Deposits/Withdrawals/Balance columns MERGE into one cell ("$amount $balance").
# The merged money token's left edge (x0) lands in the Deposits vs Withdrawals x-band -> the sign.
# Synthetic-only (D-23); numbers reconcile EXACTLY so the test proves the fix end to end.
def _txt(content: str, x0: float | None = None) -> dict:
    node = {"type": "paragraph", "content": content}
    if x0 is not None:
        node["bounding box"] = [x0, 700.0, x0 + 40.0, 712.0]
    return node


def _gcell(content: str, *, tok_x0: float | None = None, cell_x: tuple[float, float] | None = None) -> dict:
    cell = {"type": "table cell", "kids": [_txt(content, tok_x0)]}
    if cell_x is not None:
        cell["bounding box"] = [cell_x[0], 700.0, cell_x[1], 712.0]
    return cell


def _grow(cells: list[dict]) -> dict:
    return {"type": "table row", "kids": cells}


# A clean column-headed table whose CELL bboxes give the Deposits|Withdrawals boundary (x=407).
def _clean_boundary_table() -> dict:
    return {"type": "table", "page number": 1, "kids": [
        _grow([
            _gcell("DATE", cell_x=(28, 85)),
            _gcell("Particulars", cell_x=(85, 328)),
            _gcell("Deposits", cell_x=(328, 407)),
            _gcell("Withdrawals", cell_x=(407, 479)),
            _gcell("Balance", cell_x=(479, 546)),
        ]),
    ]}


# The collapsed continuation table: 2 cells/row, the money cell a single "$amount $balance" token.
# Deposit tokens sit at x0=373 (< 407 boundary -> credit); withdrawals at x0=445 (> 407 -> debit).
# Balances chain newest-first to the 10,000 opening so the balance-delta fallback also resolves them.
_COLLAPSED_SPECS = [
    ("02-20-2025 CHECK #102", "$1,500.00 $13,000.00", 445.0),   # withdrawal -> debit  -1500
    ("02-15-2025 ACH DEPOSIT ABC", "$5,000.00 $14,500.00", 373.0),  # deposit -> credit +5000
    ("02-10-2025 CHECK #101", "$500.00 $9,500.00", 445.0),       # withdrawal -> debit  -500
]


def _collapsed_table(*, with_bbox: bool) -> dict:
    rows = []
    for desc, money, x0 in _COLLAPSED_SPECS:
        rows.append(_grow([
            _gcell(desc, cell_x=(32, 345)),
            _gcell(money, tok_x0=(x0 if with_bbox else None), cell_x=(345, 546)),
        ]))
    return {"type": "table", "page number": 2, "kids": rows}


def _collapsed_fixture(*, with_bbox: bool, include_clean_table: bool) -> dict:
    kids = [{
        "type": "paragraph",
        "content": ("BORDERLESS BANK Account: XXXX1234 Period: 02/01/2025 - 03/31/2025 "
                    "Beginning Balance: 10,000.00 Ending Balance: 13,000.00"),
    }]
    if include_clean_table:
        kids.append(_clean_boundary_table())
    kids.append(_collapsed_table(with_bbox=with_bbox))
    return {"file name": "collapsed.pdf", "number of pages": 2, "kids": kids}


def test_collapsed_table_sign_from_token_x_position() -> None:
    """Tier 2: a merged Deposits/Withdrawals/Balance cell is signed by the money token's x0 vs the
    boundary learned from a clean table. Withdrawals -> debit, deposit -> credit, recon PASSES."""
    from app.reconciliation.reconcile import reconcile_month

    tier0 = Tier0Result(is_scanned=False, bank_guess="Borderless Bank")
    stmt = to_canonical(
        _collapsed_fixture(with_bbox=True, include_clean_table=True),
        tier0, _metadata("synthetic/collapsed.pdf"),
    )
    assert len(stmt.transactions) == 3
    by = {t.raw_description: t for t in stmt.transactions}
    assert by["CHECK #102"].amount == Decimal("-1500.00") and by["CHECK #102"].direction == "debit"
    assert by["CHECK #101"].amount == Decimal("-500.00") and by["CHECK #101"].direction == "debit"
    assert by["ACH DEPOSIT ABC"].amount == Decimal("5000.00") and by["ACH DEPOSIT ABC"].direction == "credit"
    recon = reconcile_month(stmt.beginning_balance, stmt.ending_balance_stated, stmt.transactions)
    assert recon["passed"] is True and recon["computed_closing"] == Decimal("13000.00")


def test_collapsed_table_sign_from_balance_delta_fallback() -> None:
    """Tier 3: with NO coordinates and no learnable boundary, the sign falls back to running-balance
    movement (the OCR/scanned-statement case). Same signs recovered, recon PASSES."""
    from app.reconciliation.reconcile import reconcile_month

    tier0 = Tier0Result(is_scanned=False, bank_guess="Borderless Bank")
    stmt = to_canonical(
        _collapsed_fixture(with_bbox=False, include_clean_table=False),
        tier0, _metadata("synthetic/collapsed_nobbox.pdf"),
    )
    assert len(stmt.transactions) == 3
    by = {t.raw_description: t for t in stmt.transactions}
    assert by["CHECK #102"].amount == Decimal("-1500.00")
    assert by["CHECK #101"].amount == Decimal("-500.00")
    assert by["ACH DEPOSIT ABC"].amount == Decimal("5000.00")
    recon = reconcile_month(stmt.beginning_balance, stmt.ending_balance_stated, stmt.transactions)
    assert recon["passed"] is True


# --- Geometry-based reconstruction (capture ALL pages from raw positioned tokens) ------------ #
# Reproduces the REAL failure shape (confirmed on a sanitized test PDF, 2026-06-25): opendataloader tables
# only SOME pages and emits the borderless continuation pages as LOOSE positioned text. Here page 1
# is a tabled ledger and page 2 is loose paragraphs — the geometry pass must capture BOTH uniformly,
# sign by column (Deposits +, Withdrawals -), skip digest/header rows, attach a wrapped continuation
# line to its row, and reconcile EXACTLY. Synthetic-only (D-23): leaf tokens carry only geometry +
# synthetic values. Column centers: DATE 50 | Particulars 180 | Deposits 370 | Withdrawals 445 |
# Balance 510 -> learned boundaries put each amount in its column.
def _ptok(text: str, cx: float, y: float, *, hw: float = 22.0, h: float = 10.0) -> dict:
    """A leaf text token centered at x=cx, top=y, carrying a bounding box (the geometry signal)."""
    return {"type": "text", "content": text, "bounding box": [cx - hw, y, cx + hw, y + h]}


def _page(page_no: int, tokens: list[dict]) -> dict:
    return {"type": "page", "page number": page_no, "kids": tokens}


# Page 1 — a tabled ledger (header row + 2 txns). Page 2 — the SAME columns as LOOSE positioned text.
_GEO_FIXTURE = {
    "file name": "geo_mixed.pdf",
    "number of pages": 2,
    "kids": [
        _page(1, [
            # header row (y=100): names DATE / Deposits / Withdrawals / Balance -> learns the bands
            _ptok("DATE", 50, 100), _ptok("Particulars", 180, 100),
            _ptok("Deposits", 370, 100), _ptok("Withdrawals", 445, 100), _ptok("Balance", 510, 100),
            # 03-03 deposit 5,000 -> 15,000
            _ptok("03-03-2025", 50, 120), _ptok("ACH DEPOSIT ABC", 180, 120),
            _ptok("$5,000.00", 370, 120), _ptok("$15,000.00", 510, 120),
            # 03-08 withdrawal 1,500 -> 13,500
            _ptok("03-08-2025", 50, 140), _ptok("CHECK #4900", 180, 140),
            _ptok("$1,500.00", 445, 140), _ptok("$13,500.00", 510, 140),
        ]),
        _page(2, [
            # 03-15 deposit 2,500 -> 16,000  (LOOSE — no table element on this page)
            _ptok("03-15-2025", 50, 100), _ptok("CARD SETTLEMENT BATCH", 180, 100),
            _ptok("$2,500.00", 370, 100), _ptok("$16,000.00", 510, 100),
            # 03-20 withdrawal 3,000 -> 13,000, with a wrapped continuation line below (no date)
            _ptok("03-20-2025", 50, 120), _ptok("VENDOR PAYMENT LARKMOOR", 180, 120),
            _ptok("$3,000.00", 445, 120), _ptok("$13,000.00", 510, 120),
            _ptok("ACH CORP DEBIT REF 88421", 180, 134),   # continuation -> appended to 03-20 desc
            # 03-28 fee 35 -> 12,965
            _ptok("03-28-2025", 50, 154), _ptok("NSF FEE", 180, 154),
            _ptok("$35.00", 445, 154), _ptok("$12,965.00", 510, 154),
            # a DAILY ENDING BALANCE digest row (two dates) -> skipped, never a phantom txn
            _ptok("03-15-2025", 50, 174), _ptok("$16,000.00", 180, 174),
            _ptok("03-20-2025", 370, 174), _ptok("$13,000.00", 510, 174),
            # a header-keyword line -> skipped
            _ptok("Ending Balance", 180, 194), _ptok("$12,965.00", 510, 194),
        ]),
    ],
}


def test_geometry_reconstructs_tabled_and_loose_pages() -> None:
    """All 5 txns captured across a tabled page AND a loose page; signs by column; recon EXACT."""
    from app.reconciliation.reconcile import reconcile_month

    txns = _reconstruct_by_geometry(_GEO_FIXTURE, fallback_year=2025)
    assert len(txns) == 5  # digest row + ending-balance line skipped; continuation merged, not a txn

    by = {t.raw_description.split(" REF")[0].strip(): t for t in txns}
    assert by["ACH DEPOSIT ABC"].amount == Decimal("5000.00") and by["ACH DEPOSIT ABC"].direction == "credit"
    assert by["CHECK #4900"].amount == Decimal("-1500.00") and by["CHECK #4900"].direction == "debit"
    assert by["CARD SETTLEMENT BATCH"].amount == Decimal("2500.00")
    assert by["NSF FEE"].amount == Decimal("-35.00") and by["NSF FEE"].direction == "debit"

    # the wrapped continuation line attached to the 03-20 row (not a separate phantom transaction)
    vendor = next(t for t in txns if t.date.day == 20)
    assert vendor.amount == Decimal("-3000.00")
    assert "VENDOR PAYMENT LARKMOOR" in vendor.raw_description and "ACH CORP DEBIT" in vendor.raw_description

    # amount (its column) and balance (the balance column) are independent -> reconciliation is real
    recon = reconcile_month(Decimal("10000.00"), Decimal("12965.00"), txns)
    assert recon["passed"] is True and recon["computed_closing"] == Decimal("12965.00")

    # dates are continuous across the page seam (the bug was a date jump when loose pages were dropped)
    days = [t.date.day for t in txns]
    assert days == sorted(days) and days == [3, 8, 15, 20, 28]


def test_geometry_noops_without_positioned_tokens() -> None:
    """Self-guard: a tree whose leaves carry NO bbox yields nothing -> caller keeps the table path."""
    assert _reconstruct_by_geometry(_RECORDED_DIGITAL_ELEMENTS, fallback_year=2026) == []
    assert _reconstruct_by_geometry(_RECORDED_MULTICOLUMN_ELEMENTS, fallback_year=2025) == []


def test_geometry_noops_without_learnable_header() -> None:
    """Positioned tokens but no DATE/Deposits/Withdrawals/Balance header -> no bands -> [] (fall back)."""
    no_header = _page(1, [
        _ptok("03-03-2025", 50, 120), _ptok("SOME PAYMENT", 180, 120), _ptok("$5,000.00", 370, 120),
    ])
    no_header["file name"] = "no_header.pdf"
    assert _reconstruct_by_geometry(no_header, fallback_year=2025) == []


# Full-pipeline wiring: the same mixed tabled/loose pages reached THROUGH `to_canonical`, with a
# header paragraph (account/period/balances) the parser would carry. Because the loose page's rows
# are invisible to the table strategy, geometry recovers MORE rows and is preferred -> a complete,
# reconciling CanonicalStatement. This is the end-to-end proof of the Strategy-0 guard.
_GEO_FIXTURE_FULL = {
    "file name": "geo_mixed_full.pdf",
    "number of pages": 2,
    "kids": [
        {
            "type": "paragraph",
            "page number": 1,
            "content": (
                "GEOMETRY BANK - Statement Account: XXXX7788 "
                "Period: 03/01/2025 - 03/31/2025 "
                "Beginning Balance: 10,000.00 Ending Balance: 12,965.00"
            ),
        },
        *_GEO_FIXTURE["kids"],
    ],
}


def test_geometry_wired_into_to_canonical_full_statement() -> None:
    """`to_canonical` prefers the geometry result when it captures the dropped loose-page rows."""
    from app.reconciliation.reconcile import reconcile_month

    tier0 = Tier0Result(is_scanned=False, bank_guess="Geometry Bank")
    stmt = to_canonical(_GEO_FIXTURE_FULL, tier0, _metadata("synthetic/geo_mixed_full.pdf"))
    assert stmt.account == "XXXX7788"
    assert stmt.beginning_balance == Decimal("10000.00")
    assert stmt.ending_balance_stated == Decimal("12965.00")
    assert len(stmt.transactions) == 5  # all 5 across both pages; digest + ending-balance line skipped
    credits = [t for t in stmt.transactions if t.direction == "credit"]
    debits = [t for t in stmt.transactions if t.direction == "debit"]
    assert len(credits) == 2 and len(debits) == 3
    assert sum((t.amount for t in stmt.transactions), Decimal("0")) == Decimal("2965.00")
    recon = reconcile_month(stmt.beginning_balance, stmt.ending_balance_stated, stmt.transactions)
    assert recon["passed"] is True and recon["computed_closing"] == Decimal("12965.00")


def test_monkeypatched_parse_file_feeds_normalize(monkeypatch) -> None:
    """parse_file is the subprocess seam; monkeypatch it and run the normalize contract."""

    def fake_parse_file(pdf_path: str, is_scanned: bool) -> ParseOutput:
        elements = _RECORDED_SCANNED_ELEMENTS if is_scanned else _RECORDED_DIGITAL_ELEMENTS
        return ParseOutput(
            elements=elements,
            latency_ms=200,
            resource_proxy={"pages": 1, "latency_ms": 200, "pages_x_ms": 200},
            warnings=[],
        )

    monkeypatch.setattr(parse_mod, "parse_file", fake_parse_file)
    out = parse_mod.parse_file("synthetic/march.pdf", False)
    tier0 = Tier0Result(is_scanned=False, bank_guess="Synthetic National Bank")
    stmt = to_canonical(out.elements, tier0, _metadata("synthetic/march.pdf"))
    assert len(stmt.transactions) == 5


def test_zero_transactions_raises_normalization_error() -> None:
    """A parse that yields no transactions is a STRUCTURED failure (req 7), not a pass."""
    empty = {
        "file name": "blank.pdf",
        "number of pages": 1,
        "kids": [
            {
                "type": "paragraph",
                "content": (
                    "Account: XXXXXX4242 Period: 03/01/2026 - 03/31/2026 "
                    "Beginning Balance: 0.00 Ending Balance: 0.00 Thank you for banking."
                ),
            }
        ],
    }
    tier0 = Tier0Result(is_scanned=True, bank_guess=None)
    with pytest.raises(NormalizationError):
        to_canonical(empty, tier0, _metadata("synthetic/blank.pdf"))


def test_missing_header_raises_normalization_error() -> None:
    """No reconstructable header balances -> structured failure routed to Needs Attention."""
    no_header = {
        "file name": "x.pdf",
        "number of pages": 1,
        "kids": [
            {"type": "paragraph", "content": "03/03/2026 MOBILE DEPOSIT 100.00 100.00"}
        ],
    }
    tier0 = Tier0Result(is_scanned=False, bank_guess=None)
    with pytest.raises(NormalizationError):
        to_canonical(no_header, tier0, _metadata("synthetic/x.pdf"))


def test_parse_file_uses_subprocess_no_cloud() -> None:
    """Functional guard on the built argv: no SmolVLM, scanned uses local docling-fast.

    Inspects the actual command parse.py builds (not its prose) so the docstring's mention
    of the forbidden flag does not give a false pass.
    """
    # parse.py shells a subprocess (Pattern 3 isolation) — verify the call site exists.
    assert "subprocess.run" in inspect.getsource(parse_mod.parse_file)

    digital_cmd = parse_mod._build_command("x.pdf", "/out", is_scanned=False)
    scanned_cmd = parse_mod._build_command("x.pdf", "/out", is_scanned=True)

    for cmd in (digital_cmd, scanned_cmd):
        # SmolVLM picture-description enrichment must never be enabled (Pitfall 1).
        assert "--enrich-picture-description" not in cmd
        # No cloud/HTTP OCR/LLM endpoint — only the LOCAL on-machine hybrid (localhost) is allowed.
        for tok in cmd:
            if tok.startswith("http"):
                assert "localhost" in tok or "127.0.0.1" in tok

    # The scanned path engages the LOCAL docling+EasyOCR hybrid backend (D-12); digital does not.
    assert "docling-fast" in scanned_cmd
    assert "--hybrid" in scanned_cmd
    assert "docling-fast" not in digital_cmd


def test_build_command_parse_options_flags() -> None:
    """ParseOptions appends the right LOCAL opendataloader flags; defaults change nothing.

    The dev tool drives these levers per request; the worker passes no options, so the default
    command must stay byte-identical to before (this guards the production parse path).
    """
    from app.parsing.parse import ParseOptions

    base = parse_mod._build_command("x.pdf", "/out", is_scanned=False)
    # Default options == no flags == today's exact command (worker path unchanged).
    assert parse_mod._build_command("x.pdf", "/out", is_scanned=False, options=ParseOptions()) == base
    assert ParseOptions().to_cli_flags() == []

    cmd = parse_mod._build_command(
        "x.pdf", "/out", is_scanned=False,
        options=ParseOptions(table_method="cluster", use_struct_tree=True,
                             keep_line_breaks=True, include_header_footer=True, reading_order="off"),
    )
    assert cmd[: len(base)] == base  # levers are appended after the base argv
    assert cmd[cmd.index("--table-method") + 1] == "cluster"
    assert "--use-struct-tree" in cmd
    assert "--keep-line-breaks" in cmd
    assert "--include-header-footer" in cmd
    assert cmd[cmd.index("--reading-order") + 1] == "off"
    # The no-op defaults (table_method="default", reading_order="xycut") emit nothing.
    assert "--table-method" not in parse_mod._build_command(
        "x.pdf", "/out", is_scanned=False, options=ParseOptions(table_method="default"))
    assert "--reading-order" not in parse_mod._build_command(
        "x.pdf", "/out", is_scanned=False, options=ParseOptions(reading_order="xycut"))


def test_ocr_disabled_by_default(monkeypatch, tmp_path) -> None:
    """OCR is off by default (deferred to Phase 11): a scanned parse raises a structured failure.

    The digital path is unaffected; only the scanned/OCR path is gated by SUS_OCR_ENABLED. This
    locks the default-off contract so OCR can't silently become reachable before the security
    buildout. A real (tiny) PDF is written so the guard — not a missing-file error — is what fires.
    """
    monkeypatch.delenv("SUS_OCR_ENABLED", raising=False)
    assert parse_mod.ocr_enabled() is False

    from reportlab.pdfgen import canvas

    pdf = str(tmp_path / "anything.pdf")
    canvas.Canvas(pdf).save()

    with pytest.raises(parse_mod.ParseError) as exc:
        parse_mod.parse_file(pdf, is_scanned=True)
    assert exc.value.detail == "ocr_disabled"

    # Flipping the toggle on lifts the guard (the parse then proceeds past it).
    monkeypatch.setenv("SUS_OCR_ENABLED", "1")
    assert parse_mod.ocr_enabled() is True


@pytest.mark.integration
def test_real_opendataloader_digital_parse(tmp_path) -> None:
    """REAL-STACK: parse a generated digital PDF through the bundled Java core (needs Java).

    Skipped by default (only runs with ``-m integration``). Proves parse_file -> to_canonical
    end to end against the actual opendataloader-pdf binary, not a recording.
    """
    from reportlab.lib.pagesizes import letter
    from reportlab.pdfgen import canvas

    pdf = str(tmp_path / "real_digital.pdf")
    c = canvas.Canvas(pdf, pagesize=letter)
    y = 720
    for line in [
        "SYNTHETIC NATIONAL BANK - Statement",
        "Account: XXXXXX4242   Period: 03/01/2026 - 03/31/2026",
        "Beginning Balance: 38,412.20    Ending Balance: 40,626.62",
        "03/03/2026  MOBILE DEPOSIT             42,704.55   81,116.75",
        "03/08/2026  ACH DEBIT LARKMOOR CAP    -12,000.00   69,116.75",
        "03/15/2026  CARD SETTLEMENT BATCH      18,500.00   87,616.75",
        "03/18/2026  NSF FEE                       -35.00   87,581.75",
        "03/24/2026  VENDOR PAYMENT            -46,955.13   40,626.62",
    ]:
        c.drawString(54, y, line)
        y -= 22
    c.showPage()
    c.save()

    out = parse_file(pdf, is_scanned=False)
    assert out.elements.get("number of pages") == 1
    tier0 = Tier0Result(is_scanned=False, bank_guess="Synthetic National Bank")
    stmt = to_canonical(out.elements, tier0, _metadata(pdf))
    assert isinstance(stmt, CanonicalStatement)
    assert len(stmt.transactions) >= 1


@pytest.mark.integration
def test_real_opendataloader_scanned_ocr_parse(tmp_path, monkeypatch) -> None:
    """REAL-STACK SCANNED/OCR: rasterize a statement to an image-only PDF, OCR via hybrid.

    Skipped by default. OCR is DISABLED by default (SUS_OCR_ENABLED, deferred to Phase 11), so
    this test — which exercises the OCR path — opts in explicitly below. It additionally requires
    Java on PATH AND a running opendataloader-pdf-hybrid server (docling + EasyOCR) at
    SUS_HYBRID_URL (default http://localhost:5002), in a PROVISIONED/model-prefetched environment
    (the 10-19 docker worker image). Proves the LOCAL hybrid OCR path (D-12): Tier-0 routes the
    image-only PDF to scanned, parse_file forces the OCR backend (--hybrid-mode full), and
    to_canonical reconstructs the transactions.
    """
    # OCR is off by default; this integration test runs only in a provisioned env and enables it.
    monkeypatch.setenv("SUS_OCR_ENABLED", "1")

    from PIL import Image, ImageDraw, ImageFont

    # Render at a higher resolution + a larger, well-spaced font. EasyOCR (docling) has a real
    # accuracy ceiling on low-DPI synthetic renders (RESEARCH Pitfall 7) — a cramped 150-DPI
    # bitmap produces character noise ("Period"->"Feriad", commas->dots) that defeats the header
    # regexes. A 200-DPI render at a ~34px scalable font keeps the synthetic statement legible
    # enough for the real OCR path to reconstruct the header + rows (the point of this test is
    # proving the LOCAL hybrid OCR stack works end to end, not stress-testing OCR on bad scans —
    # graceful failure on a degraded scan is covered by the failure-ladder unit tests).
    img = Image.new("RGB", (1654, 2339), "white")  # ~A4 at 200 DPI
    draw = ImageDraw.Draw(img)
    font = None
    for candidate in ("DejaVuSans.ttf", "arial.ttf"):
        try:
            font = ImageFont.truetype(candidate, 34)
            break
        except OSError:
            continue
    if font is None:
        font = ImageFont.load_default()
    y = 160
    for line in [
        "SYNTHETIC COMMUNITY BANK",
        "Account: XXXXXX4242   Period: 03/01/2026 - 03/31/2026",
        "Beginning Balance: 38,412.20    Ending Balance: 40,626.62",
        "03/03/2026  MOBILE DEPOSIT          42,704.55   81,116.75",
        "03/08/2026  ACH DEBIT LARKMOOR CAP  -12,000.00  69,116.75",
        "03/15/2026  CARD SETTLEMENT BATCH    18,500.00  87,616.75",
        "03/18/2026  NSF FEE                    -35.00   87,581.75",
        "03/24/2026  VENDOR PAYMENT          -46,955.13  40,626.62",
    ]:
        draw.text((110, y), line, fill="black", font=font)
        y += 95
    pdf = str(tmp_path / "scanned.pdf")
    img.save(pdf, "PDF", resolution=200.0)

    tier0 = classify(pdf)
    assert tier0.is_scanned is True  # image-only -> scanned (route to OCR)
    out = parse_file(pdf, is_scanned=True)
    stmt = to_canonical(out.elements, tier0, _metadata(pdf))
    assert isinstance(stmt, CanonicalStatement)
    assert stmt.is_scanned is True
    assert len(stmt.transactions) >= 3  # OCR reconstructed the transaction rows
