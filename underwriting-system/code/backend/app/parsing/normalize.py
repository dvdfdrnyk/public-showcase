"""Normalize opendataloader element JSON -> a validated CanonicalStatement (req 5).

opendataloader emits a tree: a top-level dict with statement metadata and a ``kids`` array
of elements (``table`` with rows/cells, ``paragraph``/``text`` with ``content``). Reading
order (XY-Cut++) is already applied by the parser, so we walk the elements in order and
reconstruct the transaction rows.

Two extraction strategies, in priority order:
  1. TABLE elements. Non-transaction tables (a SUMMARY box or a DAILY ENDING BALANCE digest)
     are skipped so their rows are not ingested as phantom transactions. For each real ledger
     table: (a) COLUMN-AWARE when the table names its columns (DATE | Deposits | Withdrawals |
     Balance, ...) — each value's sign comes from the COLUMN it sits in, so a withdrawal reads
     negative even with no minus glyph; (b) COLLAPSED — a borderless continuation page whose
     Deposits/Withdrawals/Balance columns merged into one cell is signed by the money token's
     x-position vs a boundary learned from a clean table, or (no coordinates) by running-balance
     movement; (c) POSITIONAL fallback when no header is recognized — join the cells and parse a
     date + signed money per row (the legacy path).
  2. Line-based fallback — when a statement collapsed into paragraph text (no detected
     table), split into lines and match a date + a trailing signed money amount per line.

The OFX sign convention is applied (debit negative, credit positive): in the column-aware path
the sign is fixed by the column; otherwise a parenthesized or explicitly-negative money token is
a debit and the column position / keyword decides.
The header (account, period, beginning/ending balance) is read from the statement text.

A normalization that cannot produce a schema-valid CanonicalStatement raises
NormalizationError (a STRUCTURED failure, req 7) — the runner routes it to Needs Attention
rather than persisting a half-built record. Reconciliation (10-07) is the correctness gate
on the records that DO validate (D-09 — no per-element confidence here).
"""

from __future__ import annotations

import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from pydantic import ValidationError

from app.parsing.tier0 import Tier0Result
from app.schema.canonical import (
    CanonicalStatement,
    CanonicalTransaction,
    ParseMetadata,
)

_DATE_TOKEN = re.compile(r"(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?|(\d{4})-(\d{2})-(\d{2})")
# A money token: optional sign / leading paren, optional $, then the number, 2 decimals, and
# an optional trailing paren (accounting-negative). The number is EITHER comma-grouped
# thousands (1,234,567) OR a plain digit run (1234567) — many statements omit separators.
# A comma-only pattern (\d{1,3}(?:,\d{3})*) silently captured just the last <=3 integer digits
# of an unseparated amount (6838.59 -> 838.59), corrupting balances + transaction amounts.
_MONEY_TOKEN = re.compile(
    r"(?P<neg>[-(])?\$?\s?(?P<num>\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2})(?P<close>\))?"
)
_ACCOUNT_RE = re.compile(r"account[^0-9xX*]*([0-9xX*]{4,})", re.I)
# Period: two dates separated by -, to, through, or just whitespace (OCR often drops the
# dash, e.g. "Period: 03/01/2026 03/31/2026"), so the separator is optional.
_PERIOD_RE = re.compile(
    r"period[^0-9]*(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\s*(?:-|to|through)?\s*(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})",
    re.I,
)
# Balance labels vary by bank: "beginning/ending balance" and "opening/closing balance" are
# both common and mean the same period endpoints, so both vocabularies are accepted.
_BEGIN_RE = re.compile(r"(?:beginning|opening) balance[^0-9-]*([-(]?\$?\s?\d[\d,]*\.\d{2}\)?)", re.I)
_END_RE = re.compile(r"(?:ending|closing) balance[^0-9-]*([-(]?\$?\s?\d[\d,]*\.\d{2}\)?)", re.I)

# §1 account-holder identity (REQ-1, D-14). Each capture reads the value the statement PRINTS
# after its label, stopping before the next labelled field so labels never bleed into a value.
# A field the statement does NOT print yields no match -> we write ``None`` (NEVER fabricated;
# RESEARCH Anti-Pattern "Fabricated §1 identity values"). The labels accept common synonyms.
_IDENTITY_STOP = (
    r"account holder|account|address|ein|tax id|period|beginning balance|"
    r"ending balance|statement|page "
)
_HOLDER_NAME_RE = re.compile(
    rf"(?:account holder|holder name|customer name)\s*:?\s*(?P<v>.+?)\s*(?=\b(?:{_IDENTITY_STOP})\b|$)",
    re.I,
)
_HOLDER_ADDRESS_RE = re.compile(
    rf"(?:mailing address|address)\s*:?\s*(?P<v>.+?)\s*(?=\b(?:{_IDENTITY_STOP})\b|$)",
    re.I,
)
# EIN: a 9-digit US tax id, conventionally printed XX-XXXXXXX. Match either form after the label.
_EIN_RE = re.compile(
    r"(?:ein|tax\s*id(?:\s*number)?|federal\s*tax\s*id)\s*:?\s*(?P<v>\d{2}-?\d{7})",
    re.I,
)

# Description keywords that indicate a credit even before sign is known (line-based fallback).
_CREDIT_KEYWORDS = ("deposit", "settlement", "credit", "interest", "refund", "transfer in")

# Header/summary keywords: a line carrying any of these is statement metadata (account,
# period, balance totals), NOT a transaction — even though it may contain a date + a money
# amount. Skipping them prevents the header line from being mis-parsed as a transaction
# (the "0.00 ending balance, no real txns" case must still raise, req 7).
_HEADER_LINE_KEYWORDS = (
    "beginning balance",
    "ending balance",
    "period",
    "account",
    "statement",
    "page ",
    "total deposits",
    "total withdrawals",
    "balance forward",
)


class NormalizationError(RuntimeError):
    """A structured normalization failure (req 7) routed to Needs Attention."""

    def __init__(self, message: str, *, path: str, detail: str = "") -> None:
        super().__init__(message)
        self.path = path
        self.detail = detail


def _parse_money(token: str) -> Decimal | None:
    """Parse a money token to a SIGNED Decimal (parens / leading '-' => negative)."""
    m = _MONEY_TOKEN.search(token)
    if not m:
        return None
    try:
        value = Decimal(m.group("num").replace(",", ""))
    except InvalidOperation:
        return None
    if m.group("neg") or m.group("close"):
        value = -value
    return value


def _parse_date(token: str, *, fallback_year: int) -> date | None:
    """Parse a date token (m/d, m/d/yy, m/d/yyyy, or yyyy-mm-dd)."""
    m = _DATE_TOKEN.search(token)
    if not m:
        return None
    if m.group(4):  # yyyy-mm-dd
        return date(int(m.group(4)), int(m.group(5)), int(m.group(6)))
    month, day = int(m.group(1)), int(m.group(2))
    year_raw = m.group(3)
    if year_raw is None:
        year = fallback_year
    else:
        year = int(year_raw)
        if year < 100:
            year += 2000
    try:
        return date(year, month, day)
    except ValueError:
        return None


def _child_dicts(node: dict):
    """Yield every child element dict, under ANY list-valued key (``kids``, ``rows``, ...).

    opendataloader nests children under different keys by element type: block-level elements
    use ``kids``, while a structured table nests its rows under ``rows`` (and a row its cells
    under its own list). Walking every list value — not just ``kids`` — keeps the tree walkers
    shape-agnostic so a real table's rows/cells are not silently skipped (a recorded fixture
    that puts rows under ``kids`` and live opendataloader output that uses ``rows`` both work).
    Non-dict list items (e.g. a ``bounding box`` of floats) are ignored.
    """
    for value in node.values():
        if isinstance(value, list):
            for item in value:
                if isinstance(item, dict):
                    yield item


def _collect_text(node: dict, out: list[str]) -> None:
    """Depth-first collect the textual content of every element (for the header scan)."""
    for key in ("content", "text"):
        val = node.get(key)
        if isinstance(val, str) and val.strip():
            out.append(val)
    for kid in _child_dicts(node):
        _collect_text(kid, out)


def _iter_tables(node: dict):
    """Yield every table element in reading order."""
    if node.get("type") == "table":
        yield node
    for kid in _child_dicts(node):
        yield from _iter_tables(kid)


def _table_rows(table: dict) -> list[list[str]]:
    """Flatten a table element into rows of cell text (best-effort across element shapes).

    Rows and cells are matched by element TYPE (``table row`` / ``table cell``) under whatever
    list key holds them, so both the recorded ``kids`` shape and live opendataloader's ``rows``
    shape reconstruct identically.
    """
    rows: list[list[str]] = []
    for row in _child_dicts(table):
        if row.get("type") not in ("table row", "table_row"):
            continue
        cells: list[str] = []
        for cell in _child_dicts(row):
            if cell.get("type") not in ("table cell", "table_cell"):
                continue
            texts: list[str] = []
            _collect_text(cell, texts)
            cells.append(" ".join(texts).strip())
        if cells:
            rows.append(cells)
    return rows


# --------------------------------------------------------------------------- #
# Column-aware table extraction (Part B) + non-transaction-table skip (Part C)  #
# --------------------------------------------------------------------------- #
#
# A real multi-column statement prints credits and debits in SEPARATE columns
# (DATE | Particulars | Deposits | Withdrawals | Balance). Flattening the row to one string and
# guessing the sign from keywords reads every withdrawal as POSITIVE (debits sum to 0), so
# reconciliation fails and revenue is inflated. The cascade below instead detects the column
# HEADER, maps each column to a field, and takes the SIGN FROM THE COLUMN a value sits in. When no
# header is recognized (a data-only table) it falls back to the positional `_line_to_txn` path, so
# formats that already parsed keep parsing unchanged.

# Column-header vocabulary. A header cell is classified by matching its normalized text (lowercased,
# punctuation -> spaces) against these field vocabularies, most-specific first, so "Deposits" maps
# to the credit column rather than the generic amount column. Matching is whole-word (see
# `_phrase_in`) so "credit" does not spuriously match "credits" (each has its own entry).
_COL_DATE = ("date", "posting date", "post date", "transaction date", "trans date",
             "value date", "effective date")
_COL_DESC = ("description", "particulars", "memo", "details", "payee", "narration",
             "transaction", "reference", "type")
_COL_CREDIT = ("deposits", "deposit", "credits", "credit", "deposits credits", "credit amount",
               "amount credited", "money in", "paid in")
_COL_DEBIT = ("withdrawals", "withdrawal", "debits", "debit", "withdrawals debits", "checks debits",
              "debit amount", "amount debited", "money out", "paid out")
_COL_AMOUNT = ("amount", "transaction amount", "txn amount")
_COL_BALANCE = ("balance", "running balance", "ending balance", "available balance",
                "balance amount", "closing balance")

# Pseudo-table titles (Part C): a non-ledger digest — a daily-ending-balance block or a totals
# summary — whose date+amount rows would otherwise be ingested as phantom transactions. A table
# whose leading cells name one of these (and that has no recognized transaction header) is skipped.
_PSEUDO_TABLE_TITLES = (
    "daily ending balance",
    "daily balance summary",
    "daily balance",
    "balance summary",
    "account summary",
)


def _norm_header(cell: str) -> str:
    """Lowercase a header cell and reduce punctuation to single spaces (for vocab matching)."""
    return " ".join(re.sub(r"[^a-z0-9]+", " ", cell.lower()).split())


def _phrase_in(phrase: str, text: str) -> bool:
    """Whole-word phrase containment (so 'credit' does not match 'credits')."""
    return f" {phrase} " in f" {text} "


def _classify_header_cell(cell: str) -> str | None:
    """Map a header cell to a field name (date/description/credit/debit/amount/balance) or None.

    Checked most-specific first: a separate credit/debit column wins over the generic amount
    column, and the generic description vocabulary is the last resort.
    """
    t = _norm_header(cell)
    if not t:
        return None

    def hit(vocab: tuple[str, ...]) -> bool:
        return any(_phrase_in(v, t) for v in vocab)

    if hit(_COL_CREDIT) and not hit(_COL_DEBIT):
        return "credit"
    if hit(_COL_DEBIT):
        return "debit"
    if hit(_COL_BALANCE):
        return "balance"
    if hit(_COL_DATE):
        return "date"
    if hit(_COL_AMOUNT):
        return "amount"
    if hit(_COL_DESC):
        return "description"
    return None


def _detect_column_map(rows: list[list[str]]) -> tuple[int, dict[str, int]] | None:
    """Find a header row + a field -> column-index map, or None when there is no usable header.

    A row qualifies as the header when its cells name a DATE column, a BALANCE column, and at
    least one money column (credit / debit / amount). Returns the header row index and the field
    map; the caller reads the rows BELOW it by that map (Part B). A table with no recognizable
    header returns None -> the positional fallback keeps existing formats parsing unchanged.
    """
    for i, row in enumerate(rows[:5]):
        field_to_idx: dict[str, int] = {}
        for idx, cell in enumerate(row):
            field = _classify_header_cell(cell)
            if field and field not in field_to_idx:
                field_to_idx[field] = idx
        has_money = any(f in field_to_idx for f in ("credit", "debit", "amount"))
        if "date" in field_to_idx and "balance" in field_to_idx and has_money:
            return i, field_to_idx
    return None


def _looks_like_balance_digest(rows: list[list[str]]) -> bool:
    """True when rows are repeated date+amount pairs (multiple dates per row) — a balance digest.

    A DAILY ENDING BALANCE block packs several (date, balance) pairs into one row, so a data row
    carries two or more date tokens; a real transaction row carries exactly one. This is a strong
    structural discriminator that catches the digest even when its title sits outside the table.
    """
    data = [r for r in rows if any(_DATE_TOKEN.search(c) for c in r)]
    if len(data) < 2:
        return False
    multi_date = sum(
        1 for r in data if sum(1 for c in r if _DATE_TOKEN.search(c)) >= 2
    )
    return multi_date >= max(2, len(data) // 2)


def _is_pseudo_table(rows: list[list[str]], *, has_txn_header: bool) -> bool:
    """True if a table is a non-transaction digest (summary / daily-ending-balance) — Part C.

    A table with a recognized transaction header is NEVER pseudo. Otherwise it is skipped when its
    leading cells name a pseudo-table title OR its rows have the balance-digest shape (so the
    phantom daily-balance rows never reach the transaction list). The existing row-level keyword
    filter in `_line_to_txn` already drops "total deposits / total withdrawals" summary lines; this
    additionally catches the DAILY ENDING BALANCE table, whose rows carry no such keyword.
    """
    if has_txn_header:
        return False
    head_text = " ".join(_norm_header(c) for row in rows[:2] for c in row)
    if any(_phrase_in(title, head_text) for title in _PSEUDO_TABLE_TITLES):
        return True
    return _looks_like_balance_digest(rows)


def _row_to_txn_columnar(
    row: list[str], col_map: dict[str, int], *, fallback_year: int
) -> CanonicalTransaction | None:
    """Build one transaction from a table row using the detected column map (Part B).

    The SIGN comes from the COLUMN: a value in the Deposits/Credit column is a credit (+), a value
    in the Withdrawals/Debit column is a debit (-). A single signed Amount column is honored as
    printed (sign / parens). Blank money cells are skipped (the empty Deposits OR Withdrawals cell
    on a row that is the other kind). Returns None for a row with no date or no money value (a
    header repeat, a sub-total, or a carried-forward line).
    """
    def cell(field: str) -> str:
        idx = col_map.get(field, -1)
        return row[idx] if 0 <= idx < len(row) else ""

    txn_date = _parse_date(cell("date"), fallback_year=fallback_year)
    if txn_date is None:
        return None

    credit_raw, debit_raw = cell("credit"), cell("debit")
    credit_val = _parse_money(credit_raw) if credit_raw.strip() else None
    debit_val = _parse_money(debit_raw) if debit_raw.strip() else None

    amount: Decimal | None
    if credit_val is not None and credit_val != 0:
        amount = abs(credit_val)               # Deposits column -> credit (+), regardless of glyphs
    elif debit_val is not None and debit_val != 0:
        amount = -abs(debit_val)               # Withdrawals column -> debit (-)
    else:
        amt_raw = cell("amount")               # single signed Amount column: sign as printed
        amount = _parse_money(amt_raw) if amt_raw.strip() else None
    if amount is None or amount == 0:
        return None

    balance_raw = cell("balance")
    balance_after = _parse_money(balance_raw) if balance_raw.strip() else None
    desc = cell("description").strip(" \t-$")
    direction = "credit" if amount > 0 else "debit"
    return CanonicalTransaction(
        date=txn_date,
        type="CREDIT" if direction == "credit" else "DEBIT",
        raw_description=desc[:500],
        amount=amount,
        direction=direction,
        balance_after=balance_after,
    )


# --------------------------------------------------------------------------- #
# Column-collapsed continuation tables — geometry / balance-delta sign recovery #
# --------------------------------------------------------------------------- #
#
# A borderless continuation page can come out of the parser with the Deposits/Withdrawals/Balance
# columns MERGED into one cell ("$amount $balance"), so the empty column that encoded the sign is
# gone and the positional reader sees every value as positive. The sign is still recoverable, in
# priority order: (1) the merged money token's LEFT EDGE (x0) sits in either the Deposits or the
# Withdrawals x-band, learned from a clean column-headed table elsewhere in the same statement
# (faithful — the value's printed column); (2) failing that — no coordinates, e.g. an OCR'd page —
# the running-balance movement (balance[i] vs its neighbour) gives the sign. Amount magnitude and
# balance are always parsed from the cell TEXT, so reconciliation stays an independent check.

_BBOX_KEYS = ("bounding box", "bbox", "bounding_box", "boundingBox")


def _node_bbox(node: dict) -> tuple[float, float, float, float] | None:
    """Full bounding box ``(x0, y0, x1, y1)`` from an element, across bbox shapes; else None.

    opendataloader emits the box as a 4-float list ``[x0, y0, x1, y1]`` or a dict
    (``{left, top, right, bottom}`` or ``{x, y, w, h}``). The y axis is top-down (``top < bottom``
    in observed output), so a smaller y is higher on the page / earlier in reading order.
    """
    for key in _BBOX_KEYS:
        v = node.get(key)
        if isinstance(v, list) and len(v) >= 4 and all(isinstance(x, (int, float)) for x in v[:4]):
            return float(v[0]), float(v[1]), float(v[2]), float(v[3])
        if isinstance(v, dict):
            low = {str(k).lower(): val for k, val in v.items()}
            if {"left", "top", "right", "bottom"} <= low.keys():
                return float(low["left"]), float(low["top"]), float(low["right"]), float(low["bottom"])
            if {"x", "y", "w", "h"} <= low.keys():
                return (float(low["x"]), float(low["y"]),
                        float(low["x"]) + float(low["w"]), float(low["y"]) + float(low["h"]))
    return None


def _node_x_extent(node: dict) -> tuple[float, float] | None:
    """Horizontal extent (x0, x1) from an element's bounding box, across bbox shapes; else None."""
    bb = _node_bbox(node)
    return (bb[0], bb[2]) if bb is not None else None


def _leaf_text_positions(node: dict, out: list[tuple[str, float | None]]) -> None:
    """Collect (text, x0) for every leaf text element under ``node`` (depth-first)."""
    for key in ("content", "text"):
        val = node.get(key)
        if isinstance(val, str) and val.strip():
            ext = _node_x_extent(node)
            out.append((val.strip(), ext[0] if ext else None))
            break
    for child in _child_dicts(node):
        _leaf_text_positions(child, out)


def _table_cells_geo(table: dict) -> list[list[dict]]:
    """Like :func:`_table_rows` but each cell carries geometry: ``{text, x0, x1, money_x0}``.

    ``money_x0`` is the left edge of the FIRST money-looking token in the cell — the signal that
    places a merged ``$amount $balance`` value in the Deposits vs the Withdrawals column.
    """
    rows: list[list[dict]] = []
    for row in _child_dicts(table):
        if row.get("type") not in ("table row", "table_row"):
            continue
        cells: list[dict] = []
        for cell in _child_dicts(row):
            if cell.get("type") not in ("table cell", "table_cell"):
                continue
            toks: list[tuple[str, float | None]] = []
            _leaf_text_positions(cell, toks)
            text = " ".join(t for t, _ in toks).strip()
            ext = _node_x_extent(cell)
            money_x0 = next(
                (x for (t, x) in toks if x is not None and _MONEY_TOKEN.search(t)), None
            )
            cells.append({
                "text": text,
                "x0": ext[0] if ext else None,
                "x1": ext[1] if ext else None,
                "money_x0": money_x0,
            })
        if cells:
            rows.append(cells)
    return rows


def _learn_credit_debit_boundary(
    table: dict, header_idx: int, col_map: dict[str, int]
) -> float | None:
    """The x that separates the Deposits/credit column from the Withdrawals/debit column, read from
    a clean column-headed table — used to sign merged cells on later collapsed pages. None if N/A."""
    if "credit" not in col_map or "debit" not in col_map:
        return None
    geo = _table_cells_geo(table)
    if header_idx >= len(geo):
        return None
    hdr = geo[header_idx]
    ci, di = col_map["credit"], col_map["debit"]
    cx1 = hdr[ci]["x1"] if ci < len(hdr) else None
    dx0 = hdr[di]["x0"] if di < len(hdr) else None
    if cx1 is not None and dx0 is not None:
        return (cx1 + dx0) / 2.0
    return cx1


def _is_collapsed_money_table(rows: list[list[str]]) -> bool:
    """A ledger whose Deposits/Withdrawals/Balance columns collapsed into one cell: most data rows
    are (a date in the first cell) + (a last cell holding TWO money values = amount + balance)."""
    data = hits = 0
    for r in rows:
        if not r:
            continue
        if _DATE_TOKEN.search(r[0]):
            data += 1
            if len(list(_MONEY_TOKEN.finditer(r[-1]))) >= 2:
                hits += 1
    return data >= 2 and hits >= max(2, data // 2)


def _sign_by_balance(raw: list[dict], opening: Decimal | None) -> None:
    """FALLBACK sign source (no usable x-positions): derive each row's sign from the running-balance
    movement. Mutates ``raw`` in place. Used when coordinates are absent (e.g. an OCR'd statement).
    """
    bals = [r["balance"] for r in raw]
    n = len(raw)
    if n == 0:
        return
    # Statement order: newest-first when the opening balance is nearer the LAST row than the first.
    newest_first = True
    if opening is not None and bals[0] is not None and bals[-1] is not None:
        newest_first = abs(bals[-1] - opening) <= abs(bals[0] - opening)
    for i, r in enumerate(raw):
        if newest_first:
            prev = bals[i + 1] if i + 1 < n else opening
        else:
            prev = bals[i - 1] if i - 1 >= 0 else opening
        delta = (r["balance"] - prev) if (r["balance"] is not None and prev is not None) else None
        # Default to debit when the chain can't decide (most txns are debits; recon catches errors).
        r["sign"] = 1 if (delta is not None and delta > 0) else -1


def _extract_collapsed_table(
    geo: list[list[dict]], *, fallback_year: int, boundary_x: float | None, opening: Decimal | None
) -> list[CanonicalTransaction]:
    """Reconstruct transactions from a column-collapsed table (the 3-tier sign cascade).

    Sign source, in priority: the merged money token's left edge (x0) vs the learned Deposits/
    Withdrawals boundary (faithful), else the running-balance movement. Amount magnitude + balance
    are parsed from the cell text, so reconciliation stays an independent check.
    """
    raw: list[dict] = []
    for cells in geo:
        if not cells:
            continue
        first, last = cells[0], cells[-1]
        txn_date = _parse_date(first["text"], fallback_year=fallback_year)
        if txn_date is None:
            continue
        monies = list(_MONEY_TOKEN.finditer(last["text"]))
        if len(monies) < 2:  # need amount + balance to disambiguate the merged cell
            continue
        mag = _parse_money(monies[0].group(0))
        balance = _parse_money(monies[-1].group(0))
        if mag is None or mag == 0:
            continue
        date_m = _DATE_TOKEN.search(first["text"])
        desc = first["text"][date_m.end():].strip(" \t-$") if date_m else ""
        raw.append({
            "date": txn_date,
            "desc": desc[:500],
            "mag": abs(mag),
            "balance": balance,
            "x0": last["money_x0"],
        })

    # Tier 2: token x-position vs the learned column boundary. Tier 3: running-balance movement.
    if boundary_x is not None and raw and all(r["x0"] is not None for r in raw):
        for r in raw:
            r["sign"] = 1 if r["x0"] < boundary_x else -1
    else:
        _sign_by_balance(raw, opening)

    out: list[CanonicalTransaction] = []
    for r in raw:
        amount = r["sign"] * r["mag"]
        direction = "credit" if amount > 0 else "debit"
        out.append(CanonicalTransaction(
            date=r["date"],
            type="CREDIT" if direction == "credit" else "DEBIT",
            raw_description=r["desc"],
            amount=amount,
            direction=direction,
            balance_after=r["balance"],
        ))
    return out


# --------------------------------------------------------------------------- #
# Geometry-based reconstruction — capture EVERY page from raw positioned tokens #
# --------------------------------------------------------------------------- #
#
# opendataloader (`--table-method cluster`) structures a multi-page statement INCONSISTENTLY: some
# pages become `table` elements, while borderless continuation pages are emitted as loose
# `paragraph`/`list` text. A table-only extractor therefore SKIPS ~2/3 of a real statement's
# transactions (the loose pages) — the dates jump and reconciliation fails (confirmed on a
# sanitized 20-page test statement, 2026-06-25). The data IS present; it just isn't structured.
#
# This pass bypasses opendataloader's table/paragraph grouping and rebuilds rows+columns from the
# RAW positioned text tokens, so capture is UNIFORM across every page regardless of whether the
# parser tabled it:
#   1. collect every leaf text token with its bbox (x0,x1,y0,y1) + page (propagated from ancestors);
#   2. group tokens into rows by y within a page (a y-tolerance band), sorted (page, y, x);
#   3. learn the column x-bands ONCE from a header row (DATE | Deposits | Withdrawals | Balance ...),
#      reusing the Part-B header vocab, and apply the SAME bands to every page (continuation pages
#      share the headed page's columns);
#   4. assign each row's tokens to columns by x — SIGN comes from the column the amount sits in
#      (Deposits -> credit +, Withdrawals -> debit -), magnitude from that column, balance from the
#      balance column. Amount and balance are read from DIFFERENT columns, so reconciliation (10-07)
#      stays an independent check.
# Non-transaction rows (headers, SUMMARY, DAILY ENDING BALANCE, page furniture) are skipped reusing
# the Part-C signals; a wrapped continuation line (description, no date) is attached to the prior row.
#
# Activation is self-guarding: a tree whose leaf tokens carry NO bbox (every synthetic fixture, where
# only cells carry geometry) yields no positioned tokens, and a tree with no learnable column header
# yields no bands -> `_reconstruct_by_geometry` returns [] and the caller falls back to the existing
# table / line / segmentation strategies. So this only engages on real positioned statements.

# Field set assignable from a learned header (matches `_classify_header_cell` outputs).
_GEO_FIELDS = ("date", "description", "credit", "debit", "amount", "balance")


def _collect_positioned_tokens(node: dict, out: list[dict], *, page: int | None = None) -> None:
    """Collect every leaf text token as ``{text, x0, x1, y0, y1, page}`` (depth-first).

    ``page`` is propagated from the nearest ancestor that declares ``page number`` (leaf tokens do
    not always carry it). A token with no bounding box is skipped — geometry reconstruction needs a
    position to place it (the header text scan reads such text separately).
    """
    page = node.get("page number") or node.get("page_number") or page
    for key in ("content", "text"):
        val = node.get(key)
        if isinstance(val, str) and val.strip():
            bb = _node_bbox(node)
            if bb is not None:
                out.append({
                    "text": val.strip(),
                    "x0": bb[0], "y0": bb[1], "x1": bb[2], "y1": bb[3],
                    "page": page,
                })
            break
    for child in _child_dicts(node):
        _collect_positioned_tokens(child, out, page=page)


def _group_into_rows(tokens: list[dict]) -> list[dict]:
    """Cluster positioned tokens into visual rows: same page + y within a tolerance band.

    Tokens are ordered (page, y-center, x0); a new row starts when the y-center leaves the current
    row's band or the page changes. The band is derived from the median token height so it adapts to
    the statement's font size. Returns rows ``{page, y, tokens}`` with tokens sorted left-to-right.
    """
    if not tokens:
        return []
    heights = [t["y1"] - t["y0"] for t in tokens if t["y1"] > t["y0"]]
    med_h = sorted(heights)[len(heights) // 2] if heights else 10.0
    tol = max(2.0, 0.6 * med_h)

    def yc(t: dict) -> float:
        return (t["y0"] + t["y1"]) / 2.0

    ordered = sorted(tokens, key=lambda t: (t["page"] or 0, yc(t), t["x0"]))
    rows: list[dict] = []
    cur: list[dict] = []
    cur_page: int | None = None
    cur_y: float | None = None
    for t in ordered:
        p = t["page"] or 0
        y = yc(t)
        if cur and p == cur_page and cur_y is not None and abs(y - cur_y) <= tol:
            cur.append(t)
        else:
            if cur:
                rows.append({"page": cur_page, "y": cur_y, "tokens": sorted(cur, key=lambda z: z["x0"])})
            cur, cur_page, cur_y = [t], p, y
    if cur:
        rows.append({"page": cur_page, "y": cur_y, "tokens": sorted(cur, key=lambda z: z["x0"])})
    return rows


def _bands_from_header(header_tokens: list[tuple[str, float]]) -> dict[str, tuple[float, float]]:
    """Turn classified header tokens ``[(field, center_x)]`` into per-field x-bands.

    Columns are split at the MIDPOINT between adjacent header-token centers; the leftmost band runs
    to -inf and the rightmost to +inf so a token slightly outside a header label still lands in its
    column. First occurrence of each field wins (a repeated label is ignored).
    """
    seen: dict[str, float] = {}
    for field, cx in header_tokens:
        if field not in seen:
            seen[field] = cx
    items = sorted(seen.items(), key=lambda kv: kv[1])  # (field, center_x) sorted left-to-right
    centers = [cx for _, cx in items]
    bands: dict[str, tuple[float, float]] = {}
    for i, (field, _cx) in enumerate(items):
        lo = float("-inf") if i == 0 else (centers[i - 1] + centers[i]) / 2.0
        hi = float("inf") if i == len(items) - 1 else (centers[i] + centers[i + 1]) / 2.0
        bands[field] = (lo, hi)
    return bands


def _learn_geo_bands(rows: list[dict]) -> dict[str, tuple[float, float]] | None:
    """Find the first header row and derive column x-bands, or None when no header is present.

    A row qualifies as the header when its tokens name a DATE column, a BALANCE column, and at least
    one money column (credit / debit / amount) — the same signal as the table-based `_detect_column_map`.
    """
    for row in rows[:80]:
        classified: list[tuple[str, float]] = []
        for t in row["tokens"]:
            field = _classify_header_cell(t["text"])
            if field:
                classified.append((field, (t["x0"] + t["x1"]) / 2.0))
        kinds = {f for f, _ in classified}
        if "date" in kinds and "balance" in kinds and (kinds & {"credit", "debit", "amount"}):
            return _bands_from_header(classified)
    return None


def _field_for_x(cx: float, bands: dict[str, tuple[float, float]]) -> str | None:
    """The field whose x-band contains center-x ``cx`` (bands are non-overlapping); else None."""
    for field, (lo, hi) in bands.items():
        if lo <= cx < hi:
            return field
    return None


def _row_column_sign(row: dict, bands: dict[str, tuple[float, float]]) -> int | None:
    """The amount's sign from the COLUMN it occupies, when that is UNAMBIGUOUS; else None.

    Faithful signing: a single-valued money token sitting in the Deposits/credit column is a credit
    (+1); in the Withdrawals/debit column a debit (-1); in a single signed Amount column the printed
    sign is honored. Returns None when the amount cannot be column-placed — its money token is FUSED
    with another value (e.g. an "$amount $balance" run, recognized by carrying 2+ money matches) or it
    sits only in the balance column (the date+desc+amount got merged). Those rows are signed by the
    balance chain instead (see :func:`_assign_geo_signs`), calibrated from the rows we ARE sure of.
    """
    for t in row["tokens"]:
        if len(list(_MONEY_TOKEN.finditer(t["text"]))) != 1:
            continue  # a fused multi-value token can't locate the amount's column reliably
        field = _field_for_x((t["x0"] + t["x1"]) / 2.0, bands)
        if field == "credit":
            return 1
        if field == "debit":
            return -1
        if field == "amount":
            v = _parse_money(t["text"])
            if v is not None and v != 0:
                return 1 if v > 0 else -1
            return None
    return None


def _segment_to_record(
    segment: str, *, fallback_year: int, col_sign: int | None
) -> dict | None:
    """Parse one date-bounded segment ("date [desc] amount [balance]") into a record, or None.

    The amount is the FIRST money value and the balance the LAST (≥2 money => amount+balance; a fused
    "$amount $balance" run splits here too). A segment with a SINGLE money value and NO alphabetic
    description is a balance entry — a DAILY ENDING BALANCE / carried-forward line — and is dropped, so
    a running balance is never ingested as a phantom transaction. ``col_sign`` (the faithful column
    sign) is carried only for cleanly-positioned single-date rows; segmented blobs sign by balance chain.
    """
    txn_date = _parse_date(segment, fallback_year=fallback_year)
    if txn_date is None:
        return None
    moneys = list(_MONEY_TOKEN.finditer(segment))
    if not moneys:
        return None
    date_m = _DATE_TOKEN.search(segment)
    desc = segment[date_m.end():moneys[0].start()].strip(" \t-$")
    if len(moneys) == 1:
        # date + a lone number with no descriptive text => a daily/closing balance line, not a txn.
        if not re.search(r"[A-Za-z]", desc):
            return None
        balance = None
    else:
        balance = _parse_money(moneys[-1].group(0))
    mag = _parse_money(moneys[0].group(0))
    if mag is None or mag == 0:
        return None
    return {"date": txn_date, "desc": desc[:500], "mag": abs(mag), "balance": balance, "col_sign": col_sign}


def _geo_row_to_fields(
    row: dict, bands: dict[str, tuple[float, float]], *, fallback_year: int
) -> tuple[str, list[dict] | str | None]:
    """Classify one geometry row: ``("txn", [records])`` / ``("cont", desc)`` / ``("skip", None)``.

    The row is read as a LINE (its tokens joined left-to-right), because opendataloader fuses
    date+description (and often amount+balance) into single tokens on real statements — a strict
    column-by-x read drops ~2/3 of the rows. A line may also carry SEVERAL transactions fused into one
    token ("date desc amt bal date desc amt bal …", up to dozens), so the line is SEGMENTED on its date
    boundaries and each segment becomes its own record (see :func:`_segment_to_record`). A single-date
    row keeps its faithful column sign (``col_sign``); multi-date (segmented) rows sign by the balance
    chain. A header-keyword line is skipped; a dateless line with text but no money is a wrapped
    description continuation of the prior row.
    """
    line = " ".join(t["text"] for t in row["tokens"])
    if any(kw in line.lower() for kw in _HEADER_LINE_KEYWORDS):
        return "skip", None

    date_starts = [m.start() for m in _DATE_TOKEN.finditer(line)]
    if not date_starts:
        # No date + no money + has text => a wrapped description continuation of the prior row.
        if not list(_MONEY_TOKEN.finditer(line)) and line.strip(" \t-$"):
            return "cont", line.strip(" \t-$")
        return "skip", None

    # A line carrying TWO OR MORE dates is a fused block: either a DAILY ENDING BALANCE grid
    # ("date bal date bal …") or several transactions opendataloader merged into one token
    # ("date desc amt bal" repeated, up to dozens). Empirically these blocks do NOT re-segment into a
    # clean running-balance chain (their internal numbers don't reconcile either as one row or split),
    # so emitting them — whole or segmented — only injects phantom transactions. They are SKIPPED: a
    # statement that relies on them then fails reconciliation and routes to Needs Attention (req 7),
    # which is correct (never emit numbers we cannot verify). Single-date rows parse normally.
    if len(date_starts) >= 2:
        return "skip", None
    rec = _segment_to_record(line, fallback_year=fallback_year, col_sign=_row_column_sign(row, bands))
    return ("txn", [rec]) if rec is not None else ("skip", None)


def _assign_geo_signs(records: list[dict], opening: Decimal | None) -> None:
    """Assign each record's ``sign`` (+1/-1). Mutates ``records`` in place.

    Column-placed rows (``col_sign`` set) are signed faithfully from their column. The remaining
    rows — where the amount was fused and its column is unknown — are signed from the running-balance
    movement, in the statement's reading direction. That direction (oldest-first vs newest-first) is
    CALIBRATED from the column-placed rows: for each, we check whether its balance moved by its signed
    amount going forward (vs the previous row) or backward (vs the next row), and take the majority.
    This keeps signing faithful where the layout allows and robust (not order-heuristic-fragile)
    where it does not. Magnitude and balance are still parsed independently, so reconciliation holds.
    """
    n = len(records)
    tol = Decimal("0.01")
    fwd = bwd = 0
    for i, r in enumerate(records):
        if r["col_sign"] is None or r["balance"] is None:
            continue
        signed = r["col_sign"] * r["mag"]
        if i - 1 >= 0 and records[i - 1]["balance"] is not None:
            if abs((r["balance"] - records[i - 1]["balance"]) - signed) <= tol:
                fwd += 1
        if i + 1 < n and records[i + 1]["balance"] is not None:
            if abs((r["balance"] - records[i + 1]["balance"]) - signed) <= tol:
                bwd += 1
    forward = fwd >= bwd  # reading order is oldest-first unless the backward fit is strictly better

    for i, r in enumerate(records):
        if r["col_sign"] is not None:
            r["sign"] = r["col_sign"]
            continue
        if forward:
            prev = records[i - 1]["balance"] if i - 1 >= 0 else opening
        else:
            prev = records[i + 1]["balance"] if i + 1 < n else opening
        delta = (r["balance"] - prev) if (r["balance"] is not None and prev is not None) else None
        # Default to debit when the chain cannot decide (most txns are debits; recon catches errors).
        r["sign"] = 1 if (delta is not None and delta > 0) else -1


def _chain_consistency(txns: list[CanonicalTransaction]) -> float:
    """Best-direction fraction of adjacent rows where |Δ running-balance| == |amount| (self-recon score).

    Independent of the stated closing: it measures whether each row's parsed amount matches the move in
    the parsed balance — i.e. whether amount and balance were reconstructed from the SAME row. Computed
    in BOTH reading directions and the better taken, because a statement may print newest-first (per-word
    geometry) or oldest-first (table) and a correct ledger chains cleanly in exactly one of them. (A
    per-PAIR direction-agnostic OR check would over-score fused blobs; this whole-sequence max does not —
    a garbage ledger chains in NEITHER direction.) Used to choose the best-assembled strategy.
    """
    pairs = fwd = rev = 0
    tol = Decimal("0.01")
    for i in range(1, len(txns)):
        b0, b1 = txns[i - 1].balance_after, txns[i].balance_after
        if b0 is None or b1 is None:
            continue
        pairs += 1
        delta = abs(b1 - b0)
        if abs(delta - abs(txns[i].amount)) <= tol:        # oldest-first: step matches THIS row's amount
            fwd += 1
        if abs(delta - abs(txns[i - 1].amount)) <= tol:    # newest-first: step matches the PRIOR row's
            rev += 1
    return max(fwd, rev) / pairs if pairs else 0.0


def _reconstruct_by_geometry(
    elements: dict, *, fallback_year: int, opening: Decimal | None = None
) -> list[CanonicalTransaction]:
    """Rebuild transactions from raw positioned tokens across ALL pages (the geometry strategy).

    Geometry handles ROW CAPTURE (group tokens by page+y — uniform across tabled and loose pages);
    each row is then read as a line (date / amount / balance, splitting fused money) and signed by
    column where possible, else by the balance chain. Returns [] when the tree carries no positioned
    tokens or no learnable column header — the caller falls back to the table / line strategies.
    """
    tokens: list[dict] = []
    _collect_positioned_tokens(elements, tokens)
    if not tokens:
        return []
    rows = _group_into_rows(tokens)
    bands = _learn_geo_bands(rows)
    if not bands:
        return []

    records: list[dict] = []
    for row in rows:
        kind, payload = _geo_row_to_fields(row, bands, fallback_year=fallback_year)
        if kind == "txn" and isinstance(payload, list):
            records.extend(payload)
        elif kind == "cont" and records and isinstance(payload, str):
            merged = f"{records[-1]['desc']} {payload}".strip()
            records[-1]["desc"] = merged[:500]
    if not records:
        return []

    _assign_geo_signs(records, opening)
    out: list[CanonicalTransaction] = []
    for r in records:
        amount = r["sign"] * r["mag"]
        direction = "credit" if amount > 0 else "debit"
        out.append(CanonicalTransaction(
            date=r["date"],
            type="CREDIT" if direction == "credit" else "DEBIT",
            raw_description=r["desc"],
            amount=amount,
            direction=direction,
            balance_after=r["balance"],
        ))
    return out


# --------------------------------------------------------------------------- #
# Per-WORD geometry reconstruction (pdfplumber word boxes) — the per-word path  #
# --------------------------------------------------------------------------- #
#
# opendataloader fuses borderless variable-row-height tables into single paragraph "blobs", losing the
# row<->value 2-D association (proven 2026-06-25: capture/values are ~98.8% recoverable but global ORDER +
# SIGN are not, from the fused 1-D text). pdfplumber reads the PDF's embedded text layer and yields each
# WORD as its own positioned token, so rows never fuse: every transaction is one y-row with its money
# values as separate, column-placeable words. Fed into the SAME `_group_into_rows` / `_learn_geo_bands`
# machinery, this restores faithful column-based signing and correct (page, y) ordering.
#
# CISO GUARDRAILS (vendor-risk 2026-06-25, draft pending review): text layer ONLY — we call
# `extract_words()` and NEVER `.to_image()`/`render()` (the sole path that reaches the bundled native
# PDFium); OCR stays disabled; runs local with no network egress (SR-01).


def _collect_pdfplumber_tokens(pdf_path: str) -> list[dict]:
    """Per-word positioned tokens via pdfplumber's text layer, in the `_collect_positioned_tokens` shape.

    Returns ``[{text, x0, x1, y0, y1, page}]`` (y from page top, like opendataloader's boxes). Born-digital
    only; pure-Python pdfminer.six text layer — no OCR, no `.to_image()`, no network (CISO guardrail).
    """
    import pdfplumber  # lazy: only the per-word path needs it (kept off normalize.py import time)

    out: list[dict] = []
    with pdfplumber.open(pdf_path) as pdf:
        for pageno, page in enumerate(pdf.pages, start=1):
            for w in page.extract_words(use_text_flow=False, keep_blank_chars=False):
                out.append({
                    "text": w["text"],
                    "x0": float(w["x0"]), "x1": float(w["x1"]),
                    "y0": float(w["top"]), "y1": float(w["bottom"]),
                    "page": pageno,
                })
    return out


def _multi_pair_digest(tokens: list[dict]) -> bool:
    """True if the row is a repeating ``(date, value)`` digest grid (e.g. DAILY ENDING BALANCE).

    Format-INDEPENDENT structural test: walk the row left-to-right and count dates that are followed by
    a money token before the next date. A digest grid yields 2+ such pairs (``date money date money …``)
    of ANY column width or order; a real transaction yields exactly ONE, because all its money (amount +
    balance) sits to the RIGHT of all its dates — so even a transaction with an embedded date in its memo
    still produces a single pair. So this never flags a transaction and makes no mandatory-field
    assumption; it keys purely off the row's internal periodicity, which is universal to digest grids.
    """
    pairs = 0
    pending_date = False
    for t in tokens:  # tokens are pre-sorted left-to-right by _group_into_rows
        if _DATE_TOKEN.search(t["text"]):
            pending_date = True
        elif pending_date and _MONEY_TOKEN.search(t["text"]):
            pairs += 1
            pending_date = False
    return pairs >= 2


def _geo_row_to_txn_columnar(
    row: dict, bands: dict[str, tuple[float, float]], *, fallback_year: int
) -> dict | None:
    """Build one record from a positioned row by COLUMN (data-driven role — NOT a fixed money position).

    Each token is assigned to a field by the x-band it occupies (learned from the header). The date comes
    from the DATE column (so a date embedded in a description never misclassifies the row); the amount and
    its SIGN come from the column the money sits in (Deposits/credit -> +, Withdrawals/debit -> -, a single
    signed Amount column honored as printed); the balance from the BALANCE column. Amount and balance are
    read from DIFFERENT columns, so reconciliation stays independent. Returns None for a non-transaction
    row (no date in the date column, no money in a money column, or the repeating-pair digest shape — all
    structural). Generalizes across bank templates because every role is derived from the header geometry.
    """
    # NOTE: no header-keyword filter here — a substring match ("period", "statement", …) would wrongly
    # drop real transactions whose description contains those words (e.g. "SERVICE CHARGES - PRIOR
    # PERIOD" contains "period"). Header/summary lines are excluded STRUCTURALLY instead: they have no
    # date in the Date column, or no amount in a money column, or the repeating-pair digest shape — all
    # handled below. This keeps the parser free of a hardcoded vocabulary that misfires on real memos.
    cols: dict[str, list[dict]] = {f: [] for f in _GEO_FIELDS}
    for t in row["tokens"]:
        field = _field_for_x((t["x0"] + t["x1"]) / 2.0, bands)
        if field:
            cols[field].append(t)

    # DAILY ENDING BALANCE / digest rows are repeating (date, value) pairs, not transactions. They are
    # caught by their STRUCTURE (the repeating cadence), not by any assumption about which fields a
    # transaction must carry — so this generalizes to any grid width / column order across bank formats.
    if _multi_pair_digest(row["tokens"]):
        return None

    txn_date = _parse_date(" ".join(t["text"] for t in cols["date"]), fallback_year=fallback_year)
    if txn_date is None:
        return None

    def money_in(field: str) -> Decimal | None:
        for t in cols[field]:
            v = _parse_money(t["text"])
            if v is not None and v != 0:
                return v
        return None

    credit, debit, amt = money_in("credit"), money_in("debit"), money_in("amount")
    if credit is not None:
        mag, col_sign = abs(credit), 1
    elif debit is not None:
        mag, col_sign = abs(debit), -1
    elif amt is not None:
        mag, col_sign = abs(amt), (1 if amt > 0 else -1)
    else:
        return None  # no money in any amount column -> not a transaction row

    balance = money_in("balance")
    # Sanity invariant (NOT a mandatory-field rule): a real deposit/withdrawal never equals its own
    # post-transaction balance, so a row whose amount equals its balance is a balance that bled into a
    # money column — drop it. Residual digest strays that slip past are removed by the chain check in
    # reconstruct_from_pdf (a transaction participates in the running balance; a stray balance does not).
    if balance is not None and abs(mag - abs(balance)) <= Decimal("0.01"):
        return None
    desc = " ".join(t["text"] for t in cols["description"]).strip(" \t-$")
    return {"date": txn_date, "desc": desc[:500], "mag": mag, "balance": balance, "col_sign": col_sign}


def _drop_chain_strays(txns: list[CanonicalTransaction]) -> list[CanonicalTransaction]:
    """Format-INDEPENDENT transaction-validity net: a real transaction participates in the running
    balance (its ``|amount|`` equals the balance step to an adjacent row); a digest/grid stray does not.

    Drop a row ONLY on the high-confidence stray signature — it fits NEITHER neighbour's balance step
    AND its amount equals some balance value elsewhere in the set (a balance that leaked into a money
    column). This is conservative by design: a genuine transaction sitting next to a gap (no matching
    neighbour) is NOT dropped, because a real amount is not itself a running-balance value. Makes no
    assumption about which fields must be present — it tests the amount↔balance RELATIONSHIP instead.
    """
    n = len(txns)
    if n < 3:
        return txns
    tol = Decimal("0.01")
    bal_pool = [t.balance_after for t in txns if t.balance_after is not None]

    def _fits(i: int) -> bool:
        b = txns[i].balance_after
        if b is None:
            return True  # no balance to judge against -> keep
        amt = abs(txns[i].amount)
        for j in (i - 1, i + 1):
            bj = txns[j].balance_after if 0 <= j < n else None
            if bj is not None and abs(abs(b - bj) - amt) <= tol:
                return True
        return False

    kept: list[CanonicalTransaction] = []
    for i, t in enumerate(txns):
        amount_is_a_balance = any(abs(abs(t.amount) - b) <= tol for b in bal_pool)
        if amount_is_a_balance and not _fits(i):
            continue  # a balance value masquerading as an off-chain transaction -> drop
        kept.append(t)
    return kept


def reconstruct_from_pdf(
    pdf_path: str, *, fallback_year: int, opening: Decimal | None = None
) -> list[CanonicalTransaction]:
    """Per-WORD geometry reconstruction from pdfplumber word boxes (capture EVERY page, no fused blobs).

    Collects per-word tokens, groups them into rows by (page, y), learns the column x-bands from the
    header, and reads each row by column (date/amount/balance/sign from the band it occupies). Returns []
    when there is no text layer or no learnable header, so a caller can fall back to the table / opendataloader
    strategies. Signs are faithful (column-derived); `_assign_geo_signs` keeps them and only balance-chains
    a row whose column is genuinely ambiguous.
    """
    tokens = _collect_pdfplumber_tokens(pdf_path)
    if not tokens:
        return []
    rows = _group_into_rows(tokens)
    bands = _learn_geo_bands(rows)
    if not bands:
        return []

    records: list[dict] = []
    for row in rows:
        rec = _geo_row_to_txn_columnar(row, bands, fallback_year=fallback_year)
        if rec is not None:
            records.append(rec)
    if not records:
        return []

    _assign_geo_signs(records, opening)
    out: list[CanonicalTransaction] = []
    for r in records:
        amount = r["sign"] * r["mag"]
        direction = "credit" if amount > 0 else "debit"
        out.append(CanonicalTransaction(
            date=r["date"],
            type="CREDIT" if direction == "credit" else "DEBIT",
            raw_description=r["desc"],
            amount=amount,
            direction=direction,
            balance_after=r["balance"],
        ))
    return _drop_chain_strays(out)


def word_geometry_debug(pdf_path: str, *, fallback_year: int | None = None) -> dict:
    """PII-SAFE per-WORD row-class diagnostics: how each visual row classifies, to surface rows that
    were SKIPPED but might be missed transactions (a date + a balance, yet no captured amount = a
    withdrawal/deposit whose value fell outside its column). Counts + page numbers only, no text/value.
    """
    if fallback_year is None:
        fallback_year = datetime.now().year
    tokens = _collect_pdfplumber_tokens(pdf_path)
    rows = _group_into_rows(tokens)
    bands = _learn_geo_bands(rows)
    classes: dict[str, int] = {}
    missed_pages: list[int] = []  # date+balance rows with no captured amount (candidate missed txns)
    for row in rows:
        if not bands:
            k = "no_bands"
        else:
            cols: dict[str, list[dict]] = {f: [] for f in _GEO_FIELDS}
            for t in row["tokens"]:
                f = _field_for_x((t["x0"] + t["x1"]) / 2.0, bands)
                if f:
                    cols[f].append(t)
            if _multi_pair_digest(row["tokens"]):
                k = "skip_digest_grid"
            elif _parse_date(" ".join(t["text"] for t in cols["date"]), fallback_year=fallback_year) is None:
                k = "skip_no_date"
            else:
                amt = next((v for f in ("credit", "debit", "amount")
                            for v in (_parse_money(t["text"]) for t in cols[f]) if v not in (None, Decimal("0"))), None)
                bals = [b for b in (_parse_money(t["text"]) for t in cols["balance"]) if b is not None]
                bal = bals[0] if bals else None
                if amt is not None:
                    if bal is not None and abs(abs(amt) - abs(bal)) <= Decimal("0.01"):
                        k = "skip_amount_eq_balance"
                    else:
                        k = "txn"
                elif bal is not None:
                    k = "skip_date_balance_no_amount"
                    if row["page"] is not None and len(missed_pages) < 20:
                        missed_pages.append(row["page"])
                else:
                    k = "skip_date_no_money"
        classes[k] = classes.get(k, 0) + 1

    return {
        "n_rows": len(rows),
        "row_classes": classes,
        "candidate_missed_txn_rows": classes.get("skip_date_balance_no_amount", 0),
        "candidate_missed_txn_pages": sorted(set(missed_pages)),
        "bands": {f: [None if lo == float("-inf") else round(lo, 1),
                      None if hi == float("inf") else round(hi, 1)] for f, (lo, hi) in (bands or {}).items()},
    }


def geometry_debug(elements: dict, *, fallback_year: int | None = None) -> dict:
    """PII-SAFE structural diagnostics for the geometry reconstruction (positions/kinds/counts only).

    Returns the learned column x-bands, a token x-center histogram, the per-row classification
    histogram, and a SAMPLE of rows describing each token by COLUMN + KIND (date/money/other) + its
    x-extent — never the token TEXT or VALUE. Mirrors the PII-safety of the geometry probe so it can
    be run on a real statement the AI must not read (D-23). Used to debug why a real statement's
    reconstructed amount/balance fail to chain.
    """
    if fallback_year is None:
        text_parts: list[str] = []
        _collect_text(elements, text_parts)
        hdr = _extract_header("\n".join(text_parts))
        fallback_year = hdr["period_start"].year if isinstance(hdr.get("period_start"), date) else datetime.now().year

    tokens: list[dict] = []
    _collect_positioned_tokens(elements, tokens)
    rows = _group_into_rows(tokens)
    bands = _learn_geo_bands(rows)

    def kind(text: str) -> str:
        if _DATE_TOKEN.search(text):
            return "date"
        if _MONEY_TOKEN.search(text):
            return "money"
        return "other"

    # token x-center histogram (10px buckets) — reveals the true column structure
    xhist: dict[int, int] = {}
    for t in tokens:
        b = int(((t["x0"] + t["x1"]) / 2) // 10 * 10)
        xhist[b] = xhist.get(b, 0) + 1

    # date-fusion signal: how many date-bearing tokens land in the DATE band vs elsewhere. A low
    # in-band ratio means the parser fused the date into a wider token (date+description) whose
    # center falls outside the date column — the failure mode that starves column-by-x assignment.
    date_total = date_in_band = 0
    for t in tokens:
        if kind(t["text"]) == "date":
            date_total += 1
            if bands and _field_for_x((t["x0"] + t["x1"]) / 2, bands) == "date":
                date_in_band += 1

    klass: dict[str, int] = {}
    # money-by-column histogram across ALL rows: where do money tokens actually land?
    money_by_col: dict[str, int] = {}
    # money-VALUES-per-txn-row histogram: a clean txn row has 2 (amount + balance); 3+ means an extra
    # money (a number in the description or an extra column) so first/last money picks the wrong pair.
    txn_money_counts: dict[int, int] = {}
    sample: list[dict] = []
    n = len(rows)
    sample_idx = set(list(range(min(15, n))) + list(range(max(0, n // 2 - 5), min(n, n // 2 + 5))) + list(range(max(0, n - 15), n)))
    for ri, row in enumerate(rows):
        if bands:
            k, _payload = _geo_row_to_fields(row, bands, fallback_year=fallback_year)
        else:
            k = "no_bands"
        klass[k] = klass.get(k, 0) + 1
        if k == "txn":
            nm = len(list(_MONEY_TOKEN.finditer(" ".join(t["text"] for t in row["tokens"]))))
            txn_money_counts[nm] = txn_money_counts.get(nm, 0) + 1
        for t in row["tokens"]:
            if kind(t["text"]) == "money":
                col = (_field_for_x((t["x0"] + t["x1"]) / 2, bands) if bands else None) or "none"
                money_by_col[col] = money_by_col.get(col, 0) + 1
        if ri in sample_idx:
            sample.append({
                "row": ri, "page": row["page"], "y": round(row["y"], 1),
                "n_tokens": len(row["tokens"]),
                "n_money": len(list(_MONEY_TOKEN.finditer(" ".join(t["text"] for t in row["tokens"])))),
                "klass": k,
                "tokens": [{
                    "col": (_field_for_x((t["x0"] + t["x1"]) / 2, bands) if bands else None) or "none",
                    "kind": kind(t["text"]),
                    "x0": round(t["x0"], 1), "x1": round(t["x1"], 1),
                } for t in row["tokens"]],
            })

    return {
        "n_tokens": len(tokens),
        "n_rows": n,
        "bands": {f: [None if lo == float("-inf") else round(lo, 1),
                      None if hi == float("inf") else round(hi, 1)] for f, (lo, hi) in (bands or {}).items()},
        "row_classes": klass,
        "money_by_column": money_by_col,
        "txn_money_counts": dict(sorted(txn_money_counts.items())),
        "date_tokens": {"total": date_total, "in_date_band": date_in_band},
        "x_center_histogram": dict(sorted(xhist.items())),
        "blobs": _blob_structure_probe(rows, fallback_year=fallback_year),
        "volume_audit": _volume_audit(rows, fallback_year=fallback_year),
        "recon_experiment": _recon_signing_experiment(elements, fallback_year=fallback_year),
        "sample_rows": sample,
    }


def _blob_structure_probe(rows: list[dict], *, fallback_year: int) -> dict:
    """PII-SAFE structure of the fused multi-date 'blob' rows: per date-segment word/money COUNTS only.

    For every row whose joined line carries 2+ dates (the fused multi-transaction / daily-grid blocks),
    we segment on dates and describe each segment by ``{w: non-money-words, m: money-values}`` — never
    any text or value. A histogram of segment shapes across all blobs shows whether they are a clean,
    uniform "date desc amount balance" repeat (e.g. mostly ``2w/2m`` -> segmentable) or irregular /
    non-ledger (mixed shapes). A handful of full samples show the per-segment sequence.
    """
    shape_hist: dict[str, int] = {}
    samples: list[dict] = []
    n_blob_rows = 0
    blob_keys: set[tuple] = set()          # (date_iso, abs_amount) of blob segments
    clean_keys: set[tuple] = set()         # (date_iso, abs_amount) of single-date rows
    internal_pairs = internal_match = 0    # do a blob's own segments chain (|Δbal| == |amount|)?
    blob_seg_txns = 0

    for row in rows:
        line = " ".join(t["text"] for t in row["tokens"])
        starts = [m.start() for m in _DATE_TOKEN.finditer(line)]
        if not starts:
            continue
        if len(starts) == 1:
            d = _parse_date(line, fallback_year=fallback_year)
            ms = list(_MONEY_TOKEN.finditer(line))
            if d is not None and ms:
                v = _parse_money(ms[0].group(0))
                if v is not None:
                    clean_keys.add((d.isoformat(), str(abs(v))))
            continue

        n_blob_rows += 1
        seg_shapes: list[str] = []
        seg_amts: list[Decimal] = []
        seg_bals: list[Decimal | None] = []
        for i, s in enumerate(starts):
            e = starts[i + 1] if i + 1 < len(starts) else len(line)
            seg = line[s:e]
            ms = list(_MONEY_TOKEN.finditer(seg))
            n_money = len(ms)
            words = [w for w in re.split(r"\s+", seg) if w]
            n_other = sum(1 for w in words if not _MONEY_TOKEN.search(w) and not _DATE_TOKEN.search(w))
            shape = f"{n_other}w/{n_money}m"
            seg_shapes.append(shape)
            shape_hist[shape] = shape_hist.get(shape, 0) + 1
            if n_money >= 2:  # date + ... + amount + balance => a transaction-shaped segment
                amt = _parse_money(ms[0].group(0))
                bal = _parse_money(ms[-1].group(0))
                d = _parse_date(seg, fallback_year=fallback_year)
                if amt is not None and bal is not None:
                    blob_seg_txns += 1
                    seg_amts.append(abs(amt))
                    seg_bals.append(bal)
                    if d is not None:
                        blob_keys.add((d.isoformat(), str(abs(amt))))
        # internal chain: do consecutive 2-money segments' balances move by a transaction amount?
        # Direction-agnostic (the statement may be newest- or oldest-first): the gap between two
        # adjacent balances should equal EITHER segment's amount.
        for j in range(1, len(seg_bals)):
            if seg_bals[j] is None or seg_bals[j - 1] is None:
                continue
            internal_pairs += 1
            gap = abs(seg_bals[j] - seg_bals[j - 1])
            if abs(gap - seg_amts[j]) <= Decimal("0.01") or abs(gap - seg_amts[j - 1]) <= Decimal("0.01"):
                internal_match += 1
        if len(samples) < 8:
            samples.append({"n_dates": len(starts), "n_tokens": len(row["tokens"]),
                            "page": row["page"], "segment_shapes": seg_shapes[:16]})

    overlap = len(blob_keys & clean_keys)
    return {
        "n_blob_rows": n_blob_rows,
        "segment_shape_histogram": dict(sorted(shape_hist.items(), key=lambda kv: -kv[1])[:16]),
        "blob_txn_segments": blob_seg_txns,
        "internal_chain": {"pairs": internal_pairs, "matches": internal_match,
                           "pct": round(1000 * internal_match / internal_pairs) / 10 if internal_pairs else None},
        "duplicate_overlap": {"blob_keys": len(blob_keys), "clean_keys": len(clean_keys),
                              "date_amount_overlap": overlap},
        "samples": samples,
    }


def _volume_audit(rows: list[dict], *, fallback_year: int) -> dict:
    """PII-SAFE dollar-volume audit of the FULL geometry reconstruction (clean rows + blob segments).

    Uniformly date-segments EVERY row — single-date "clean" rows and multi-date fused "blob" rows —
    pulling each segment's ``(date, |amount|=first money, balance=last money)``. Reports:

    * SIGN-INDEPENDENT magnitude (count + Σ|amount|): the bulletproof test of whether the captured
      volume matches the statement's true total movement (= true credits + true debits). Needs no
      ordering, so it is immune to the unsolved global-ordering problem.
    * A balance-delta-signed credit/debit/deposit-count ESTIMATE (forward attribution within each
      source's captured order; exact for an oldest-first statement), with its chain-match rate as a
      confidence signal.

    Numbers only — no statement text or per-transaction value leaves the probe (D-23).
    """
    DEC0 = Decimal("0")
    TOL = Decimal("0.01")
    clean: list[tuple] = []   # (date, abs_amount, balance) for single-date rows
    blob: list[tuple] = []    # ditto for each 2+-money segment of a multi-date (fused) row
    for row in rows:
        line = " ".join(t["text"] for t in row["tokens"])
        starts = [m.start() for m in _DATE_TOKEN.finditer(line)]
        if not starts:
            continue
        if len(starts) == 1:
            d = _parse_date(line, fallback_year=fallback_year)
            ms = list(_MONEY_TOKEN.finditer(line))
            if d is not None and len(ms) >= 2:
                amt = _parse_money(ms[0].group(0))
                bal = _parse_money(ms[-1].group(0))
                if amt is not None and bal is not None:
                    clean.append((d, abs(amt), bal))
            continue
        for i, s in enumerate(starts):
            e = starts[i + 1] if i + 1 < len(starts) else len(line)
            seg = line[s:e]
            ms = list(_MONEY_TOKEN.finditer(seg))
            if len(ms) >= 2:
                amt = _parse_money(ms[0].group(0))
                bal = _parse_money(ms[-1].group(0))
                d = _parse_date(seg, fallback_year=fallback_year)
                if amt is not None and bal is not None:
                    blob.append((d, abs(amt), bal))

    allc = clean + blob

    def sum_abs(items: list[tuple]) -> Decimal:
        return sum((a for _, a, _ in items), DEC0)

    def signed_split(items: list[tuple]) -> dict:
        """Forward attribution within ONE source's captured order: sign item i by (b_i - b_{i-1})."""
        cr = db = DEC0
        crn = dbn = matched = pairs = 0
        for i in range(1, len(items)):
            b = items[i][2]
            bp = items[i - 1][2]
            if b is None or bp is None:
                continue
            pairs += 1
            delta = b - bp
            ai, ap = items[i][1], items[i - 1][1]
            if abs(abs(delta) - ai) <= TOL or abs(abs(delta) - ap) <= TOL:
                matched += 1
            if delta > 0:
                cr += ai
                crn += 1
            elif delta < 0:
                db += ai
                dbn += 1
        return {"credit_sum": cr, "debit_sum": db, "credit_count": crn, "debit_count": dbn,
                "chain_matched": matched, "pairs": pairs}

    # Sign clean and blob runs SEPARATELY (each in its own captured order), then combine — a blob's
    # internal order chains ~100%, but clean→blob is not contiguous, so never sign across the seam.
    sc, sb = signed_split(clean), signed_split(blob)
    cr_sum = sc["credit_sum"] + sb["credit_sum"]
    db_sum = sc["debit_sum"] + sb["debit_sum"]
    pairs = sc["pairs"] + sb["pairs"]
    matched = sc["chain_matched"] + sb["chain_matched"]

    clean_k = {(d.isoformat(), str(a)) for d, a, _ in clean if d is not None}
    blob_k = {(d.isoformat(), str(a)) for d, a, _ in blob if d is not None}

    return {
        "n_clean_txns": len(clean),
        "n_blob_txns": len(blob),
        "n_total_txns": len(allc),
        "abs_volume": {"clean": str(sum_abs(clean)), "blob": str(sum_abs(blob)),
                       "total": str(sum_abs(allc))},
        "signed_estimate": {
            "credit_sum": str(cr_sum), "debit_sum": str(db_sum),
            "credit_count": sc["credit_count"] + sb["credit_count"],
            "debit_count": sc["debit_count"] + sb["debit_count"],
            "chain_match_pct": round(1000 * matched / pairs) / 10 if pairs else None,
        },
        "duplicate_overlap_date_amount": len(clean_k & blob_k),
        "note": "abs_volume.total (no signing/ordering needed) compares to true credits+debits total "
                "movement; signed_estimate buckets each |amount| by its running-balance delta "
                "(forward attribution per source — exact for oldest-first). PII-safe: counts+sums only.",
    }


def _recon_signing_experiment(elements: dict, *, fallback_year: int) -> dict:
    """PII-SAFE experiment (#1): does CORRECT signing collapse the recon error on a fused statement?

    Captures EVERY transaction via geometry (clean single-date rows + each fused-blob date-segment),
    then derives the amount-vs-balance ROLE WITHOUT a hardcoded position — first from the LEARNED
    header column order (is the Balance column right or left of the amount columns?), and, when no
    header is learnable, from which role makes the running balance self-consistent. It then signs
    every transaction by the reconstructed running-balance chain under two global orderings
    (chronological by date; visual by page+y) and reconciles each against the PRINTED opening/ending.

    Returns credit/debit sums + counts + recon delta per ordering, plus the detected role and its
    evidence — numbers only, never statement text or a per-transaction value (D-23).
    """
    TOL = Decimal("0.01")
    tokens: list[dict] = []
    _collect_positioned_tokens(elements, tokens)
    rows = _group_into_rows(tokens)
    bands = _learn_geo_bands(rows)

    parts: list[str] = []
    _collect_text(elements, parts)
    hdr = _extract_header("\n".join(parts))
    opening = hdr.get("beginning_balance")
    ending = hdr.get("ending_balance_stated")

    # Role from the learned header geometry: where does the Balance column sit vs the amount columns?
    def _center(field: str):
        if not bands or field not in bands:
            return None
        lo, hi = bands[field]
        if lo == float("-inf"):
            return hi
        if hi == float("inf"):
            return lo
        return (lo + hi) / 2.0

    bal_c = _center("balance")
    amt_cs = [c for c in (_center("credit"), _center("debit"), _center("amount")) if c is not None]
    header_balance_is_last = (bal_c > max(amt_cs)) if (bal_c is not None and amt_cs) else None

    # Gather role-AGNOSTIC segments: (date, [money values left->right], page, y).
    raw_segs: list[dict] = []
    for row in rows:
        line = " ".join(t["text"] for t in row["tokens"])
        if any(kw in line.lower() for kw in _HEADER_LINE_KEYWORDS):
            continue
        starts = [m.start() for m in _DATE_TOKEN.finditer(line)]
        if not starts:
            continue
        if len(starts) == 1:
            segs = [line]
        else:
            segs = [line[s:(starts[i + 1] if i + 1 < len(starts) else len(line))]
                    for i, s in enumerate(starts)]
        for seg in segs:
            d = _parse_date(seg, fallback_year=fallback_year)
            if d is None:
                continue
            vals = [v for v in (_parse_money(m.group(0)) for m in _MONEY_TOKEN.finditer(seg)) if v is not None]
            if len(vals) < 2:
                continue
            raw_segs.append({"date": d, "vals": vals, "page": row["page"] or 0, "y": row["y"]})

    def build(balance_last: bool) -> list[dict]:
        out: list[dict] = []
        for s in raw_segs:
            mag = abs(s["vals"][0]) if balance_last else abs(s["vals"][-1])
            bal = s["vals"][-1] if balance_last else s["vals"][0]
            if mag == 0:
                continue
            out.append({"date": s["date"], "mag": mag, "bal": bal, "page": s["page"], "y": s["y"]})
        return out

    def chain_rate(items: list[dict]) -> float:
        ok = pr = 0
        prev = opening
        for r in sorted(items, key=lambda x: (x["date"], x["page"], x["y"])):
            if r["bal"] is not None and prev is not None:
                pr += 1
                if abs(abs(r["bal"] - prev) - r["mag"]) <= TOL:
                    ok += 1
                prev = r["bal"]
        return ok / pr if pr else 0.0

    cr_last, cr_first = chain_rate(build(True)), chain_rate(build(False))
    if header_balance_is_last is not None:
        balance_is_last, role_source = header_balance_is_last, "header_bands"
    else:
        balance_is_last, role_source = (cr_last >= cr_first), "chain_consistency"
    cands = build(balance_is_last)

    # Dedup an exact (date, mag, bal) captured both as a clean row and a blob segment.
    seen: set = set()
    deduped: list[dict] = []
    for r in cands:
        key = (r["date"].isoformat(), str(r["mag"]), str(r["bal"]))
        if key in seen:
            continue
        seen.add(key)
        deduped.append(r)

    def reconcile_under(order_key) -> dict:
        cr = db = Decimal("0")
        crn = dbn = ok = pr = 0
        prev = opening
        for r in sorted(deduped, key=order_key):
            b = r["bal"]
            if b is not None and prev is not None:
                pr += 1
                delta = b - prev
                if abs(abs(delta) - r["mag"]) <= TOL:
                    ok += 1
                if delta > 0:
                    cr += r["mag"]; crn += 1
                else:
                    db += r["mag"]; dbn += 1
                prev = b
            else:
                db += r["mag"]; dbn += 1
        computed = (opening + cr - db) if opening is not None else None
        delta_recon = (computed - ending) if (computed is not None and ending is not None) else None
        return {
            "credit_sum": str(cr), "debit_sum": str(db),
            "credit_count": crn, "debit_count": dbn,
            "chain_pct": round(1000 * ok / pr) / 10 if pr else None,
            "computed_closing": str(computed) if computed is not None else None,
            "recon_delta": str(delta_recon) if delta_recon is not None else None,
            "recon_passed": bool(delta_recon is not None and abs(delta_recon) <= TOL),
        }

    return {
        "opening": str(opening) if opening is not None else None,
        "ending_stated": str(ending) if ending is not None else None,
        "n_candidates": len(deduped),
        "role": {"balance_is_last": balance_is_last, "source": role_source,
                 "header_says_balance_last": header_balance_is_last,
                 "chain_rate_balance_last": round(cr_last, 3),
                 "chain_rate_balance_first": round(cr_first, 3),
                 "bands": {f: [None if lo == float("-inf") else round(lo, 1),
                               None if hi == float("inf") else round(hi, 1)]
                           for f, (lo, hi) in (bands or {}).items()}},
        "by_date": reconcile_under(lambda r: (r["date"], r["page"], r["y"])),
        "by_position": reconcile_under(lambda r: (r["page"], r["y"], r["date"])),
        "note": "Signs come from the running-balance chain (data-driven role from header column order, "
                "chain-consistency fallback — NO hardcoded amount/balance position). Compare credit_sum/"
                "debit_sum/credit_count to the statement summary; recon_passed = correct signs reconcile.",
    }


def _line_to_txn(line: str, *, fallback_year: int) -> CanonicalTransaction | None:
    """Reconstruct one transaction from a statement line (date + desc + signed amount)."""
    lower = line.lower()
    if any(kw in lower for kw in _HEADER_LINE_KEYWORDS):
        # Statement header/summary line (account/period/balance) — not a transaction.
        return None
    txn_date = _parse_date(line, fallback_year=fallback_year)
    if txn_date is None:
        return None
    money_matches = list(_MONEY_TOKEN.finditer(line))
    if not money_matches:
        return None
    # The transaction amount is the first money token after the date; a trailing token (if
    # any) is the running balance. (Statement layout: date desc AMOUNT BALANCE.)
    amount = _parse_money(money_matches[0].group(0))
    if amount is None:
        return None
    balance_after = (
        _parse_money(money_matches[-1].group(0)) if len(money_matches) > 1 else None
    )
    # Description = the slice between the date and the first money token. Many statements
    # carry NO per-line description (date + amount + balance only) — leave it EMPTY rather
    # than dumping the whole line, which would shove the date/amount/balance into the
    # description. raw_description is an unconstrained str, so "" is schema-valid; the
    # keyword classifiers (scrub position-detection / obligations / fraud) simply find no
    # match on an empty description.
    date_end = _DATE_TOKEN.search(line).end()
    desc = line[date_end : money_matches[0].start()].strip(" \t-$")

    # Sign already encodes direction when the token was negative; if the parser dropped the
    # sign, infer a debit unless the description reads like a credit.
    if amount > 0 and not any(k in desc.lower() for k in _CREDIT_KEYWORDS):
        # Ambiguous positive with non-credit description: leave as-is (positive=credit).
        pass
    direction = "credit" if amount > 0 else "debit"
    return CanonicalTransaction(
        date=txn_date,
        type="CREDIT" if direction == "credit" else "DEBIT",
        raw_description=desc[:500],
        amount=amount,
        direction=direction,
        balance_after=balance_after,
    )


def _strip_header_prefix(text: str) -> str:
    """Drop the statement header preamble so date-boundary segmentation starts at the txns.

    Some parsers (the digital Java core in particular) emit the WHOLE statement as one
    space-joined string with no line breaks. The header (account/period/balances) sits in
    front of the transaction list and itself contains dates (the period range) and money
    (the balances), which would otherwise be mis-segmented as transactions. We cut the text
    at the last header keyword occurrence so segmentation begins after the balances.
    """
    lower = text.lower()
    cut = 0
    for kw in ("ending balance", "beginning balance", "balance forward", "period"):
        idx = lower.rfind(kw)
        if idx != -1:
            # Advance past the keyword and its trailing money/label token.
            after = idx + len(kw)
            money = _MONEY_TOKEN.search(text, after)
            cut = max(cut, money.end() if money else after)
    return text[cut:]


def _segment_by_dates(text: str, *, fallback_year: int) -> list[CanonicalTransaction]:
    """Segment a single newline-free statement string into transactions on date boundaries.

    Each date token starts a new record; the record runs to just before the next date token
    (or end of string). Header content is removed first via :func:`_strip_header_prefix`.
    """
    body = _strip_header_prefix(text)
    starts = [m.start() for m in _DATE_TOKEN.finditer(body)]
    txns: list[CanonicalTransaction] = []
    for i, start in enumerate(starts):
        end = starts[i + 1] if i + 1 < len(starts) else len(body)
        segment = body[start:end].strip()
        txn = _line_to_txn(segment, fallback_year=fallback_year)
        if txn is not None:
            txns.append(txn)
    return txns


def _extract_header(text: str) -> dict:
    """Pull account / period / beginning / ending balance from the statement text."""
    header: dict = {}
    if (m := _ACCOUNT_RE.search(text)):
        header["account"] = m.group(1)
    if (m := _PERIOD_RE.search(text)):
        ps = _parse_date(m.group(1), fallback_year=datetime.now().year)
        pe = _parse_date(m.group(2), fallback_year=datetime.now().year)
        if ps:
            header["period_start"] = ps
        if pe:
            header["period_end"] = pe
    if (m := _BEGIN_RE.search(text)):
        bb = _parse_money(m.group(1))
        if bb is not None:
            header["beginning_balance"] = abs(bb)
    if (m := _END_RE.search(text)):
        eb = _parse_money(m.group(1))
        if eb is not None:
            header["ending_balance_stated"] = abs(eb)
    return header


def _extract_identity(text: str) -> dict:
    """Pull the §1 account-holder identity fields the statement PRINTS (REQ-1, D-14).

    Returns a dict with ``holder_name`` / ``holder_address`` / ``ein`` set ONLY where the
    statement prints them. A field the statement does not print is OMITTED here and written as
    ``None`` by the caller -- it is NEVER fabricated (RESEARCH Anti-Pattern "Fabricated §1
    identity values"; REQ-1 acceptance). These are read from the printed header fields the
    parse output exposes, not synthesized from any summary box. Synthetic-only data (D-23).
    """
    identity: dict = {}
    if (m := _HOLDER_NAME_RE.search(text)) and m.group("v").strip():
        identity["holder_name"] = m.group("v").strip()
    if (m := _HOLDER_ADDRESS_RE.search(text)) and m.group("v").strip():
        identity["holder_address"] = m.group("v").strip()
    if (m := _EIN_RE.search(text)) and m.group("v").strip():
        identity["ein"] = m.group("v").strip()
    return identity


def to_canonical(
    elements: dict,
    tier0_result: Tier0Result,
    metadata: ParseMetadata,
) -> CanonicalStatement:
    """Transform opendataloader element JSON into a validated CanonicalStatement (req 5).

    Raises:
        NormalizationError: the elements could not be reconstructed into a schema-valid
            statement (missing header balances, no transactions, or a pydantic validation
            failure) — a structured failure routed to Needs Attention (req 7).
    """
    text_parts: list[str] = []
    _collect_text(elements, text_parts)
    full_text = "\n".join(text_parts)

    header = _extract_header(full_text)
    # §1 account-holder identity: populated only where printed; absent -> None below (REQ-1).
    identity = _extract_identity(full_text)
    fallback_year = (
        header["period_start"].year
        if isinstance(header.get("period_start"), date)
        else datetime.now().year
    )

    transactions: list[CanonicalTransaction] = []
    boundary_x: float | None = None  # credit/debit x-divide, learned from a clean column-headed table
    opening_balance = header.get("beginning_balance")
    # Strategy 1: table elements. Column-aware where the table names its columns (sign from the
    # column, Part B); a column-collapsed continuation table is signed by token x-position vs the
    # learned boundary, else by running-balance movement; non-transaction tables are skipped
    # (Part C); anything else falls back to positional parsing.
    for table in _iter_tables(elements):
        rows = _table_rows(table)
        if not rows:
            continue
        detected = _detect_column_map(rows)
        if _is_pseudo_table(rows, has_txn_header=detected is not None):
            continue
        if detected is not None:
            header_idx, col_map = detected
            if boundary_x is None:
                boundary_x = _learn_credit_debit_boundary(table, header_idx, col_map)
            for row in rows[header_idx + 1:]:
                txn = _row_to_txn_columnar(row, col_map, fallback_year=fallback_year)
                if txn is not None:
                    transactions.append(txn)
        elif _is_collapsed_money_table(rows):
            transactions.extend(_extract_collapsed_table(
                _table_cells_geo(table),
                fallback_year=fallback_year,
                boundary_x=boundary_x,
                opening=opening_balance,
            ))
        else:
            for row in rows:
                joined = " ".join(row)
                txn = _line_to_txn(joined, fallback_year=fallback_year)
                if txn is not None:
                    transactions.append(txn)
    # Strategy 2: line-based fallback when no table-derived rows were found.
    if not transactions:
        for line in full_text.splitlines():
            txn = _line_to_txn(line, fallback_year=fallback_year)
            if txn is not None:
                transactions.append(txn)
    # Strategy 3: date-boundary segmentation for a single newline-free blob (the form the
    # digital Java core emits — the whole statement collapsed into one paragraph string).
    if not transactions:
        transactions = _segment_by_dates(full_text, fallback_year=fallback_year)

    # Strategy 0 / cross-check: rebuild from raw token POSITIONS and keep whichever strategy assembles
    # the most SELF-CONSISTENT ledger — the one whose per-row amount best matches its running-balance
    # move (`_chain_consistency`), breaking ties by transaction count, with the table result winning ties
    # so a clean single-table statement never regresses. Two position-based rebuilds are tried:
    #   (a) opendataloader-token geometry (`_reconstruct_by_geometry`) — legacy, from the parsed tree;
    #   (b) per-WORD geometry from pdfplumber word boxes (`reconstruct_from_pdf`, reading `metadata.path`)
    #       — captures the borderless / multi-page / fused statements opendataloader drops or fuses, and
    #       reconciles them (a sanitized 20-page test statement: table path 25% -> per-word path $0.00 exact).
    # Both self-guard to [] (no positioned tokens, no learnable column header, or no text layer — e.g. a
    # scanned PDF), so header-less or image statements fall back to the table/line strategies untouched.
    best = transactions
    best_score = (round(_chain_consistency(transactions), 2), len(transactions))
    geo_transactions = _reconstruct_by_geometry(
        elements, fallback_year=fallback_year, opening=opening_balance
    )
    word_transactions: list[CanonicalTransaction] = []
    try:
        word_transactions = reconstruct_from_pdf(
            metadata.path, fallback_year=fallback_year, opening=opening_balance
        )
    except Exception:  # noqa: BLE001 - a pdfplumber open/parse failure must never break normalization
        word_transactions = []
    for candidate in (geo_transactions, word_transactions):
        if candidate:
            score = (round(_chain_consistency(candidate), 2), len(candidate))
            if score > best_score:
                best, best_score = candidate, score
    transactions = best

    missing = [
        k
        for k in ("account", "period_start", "period_end", "beginning_balance", "ending_balance_stated")
        if k not in header
    ]
    if missing:
        raise NormalizationError(
            "statement header could not be reconstructed",
            path=metadata.path,
            detail=f"missing: {', '.join(missing)}",
        )
    if not transactions:
        raise NormalizationError(
            "no transactions could be reconstructed",
            path=metadata.path,
            detail="zero transaction-like rows in parsed elements",
        )

    try:
        return CanonicalStatement(
            account=header["account"],
            period_start=header["period_start"],
            period_end=header["period_end"],
            beginning_balance=header["beginning_balance"],
            ending_balance_stated=header["ending_balance_stated"],
            bank_guess=tier0_result.bank_guess,
            # §1 identity: the value where the statement prints it, else None (never fabricated).
            holder_name=identity.get("holder_name"),
            holder_address=identity.get("holder_address"),
            ein=identity.get("ein"),
            is_scanned=tier0_result.is_scanned,
            transactions=transactions,
            parse_metadata=metadata,
        )
    except ValidationError as exc:
        raise NormalizationError(
            "normalized statement failed schema validation",
            path=metadata.path,
            detail=str(exc),
        ) from exc
