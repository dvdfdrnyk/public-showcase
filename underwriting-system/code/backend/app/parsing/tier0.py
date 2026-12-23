"""Tier-0 classification: digital-native vs scanned bank statement (req 5).

The Tier-0 gate decides which parse path a PDF takes (10-RESEARCH Pattern flow 3b):

    digital-native  -> opendataloader fast local path (no OCR)
    scanned/image   -> opendataloader --hybrid docling-fast (local docling + EasyOCR)

Pitfall 6 (10-RESEARCH): some bank PDFs embed a scanned image with NO real text layer,
or a thin junk text layer. A naive "does the PDF have any text object?" check misroutes
these to the no-OCR path -> empty/garbage extraction. So the classifier looks for an
EXTRACTABLE TEXT LAYER WITH TRANSACTION-LIKE CONTENT (dates + signed money amounts on the
same line), not merely "any text". When the evidence is ambiguous, it defaults to
``is_scanned=True`` and routes to the hybrid OCR path, which handles BOTH digital and
scanned input — recon (10-07) is the backstop that catches a misroute either way.

Bank identification is best-effort from the header text and is advisory only (``bank_guess``).
"""

from __future__ import annotations

import re
from dataclasses import dataclass

import pdfplumber

from app.parsing.parse import check_pdf_limits

# A "transaction-like" line carries a date AND a signed money amount. We score lines that
# match both; a digital statement has many, a scanned image (no text layer) has ~zero.
_DATE_RE = re.compile(r"\b(\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?|\d{4}-\d{2}-\d{2})\b")
_MONEY_RE = re.compile(r"[-+(]?\$?\s?\d{1,3}(?:,\d{3})*(?:\.\d{2})\)?")

# Minimum count of transaction-like lines for a PDF to be confidently DIGITAL. Below this,
# even if some text exists, treat as scanned and let hybrid OCR (which handles both) parse it.
_MIN_TXN_LIKE_LINES = 2

# Advisory bank-name fingerprints matched case-insensitively against the header text. The
# value is the canonical display name. Synthetic-friendly: matches the fixture banks too.
_BANK_FINGERPRINTS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"synthetic national bank", re.I), "Synthetic National Bank"),
    (re.compile(r"synthetic community bank", re.I), "Synthetic Community Bank"),
    (re.compile(r"\bchase\b", re.I), "JPMorgan Chase"),
    (re.compile(r"bank of america", re.I), "Bank of America"),
    (re.compile(r"\bwells fargo\b", re.I), "Wells Fargo"),
    (re.compile(r"\bcitibank\b|\bciti\b", re.I), "Citibank"),
    (re.compile(r"\bpnc\b", re.I), "PNC Bank"),
    (re.compile(r"\bu\.?s\.? bank\b", re.I), "U.S. Bank"),
    (re.compile(r"truist", re.I), "Truist"),
    (re.compile(r"td bank", re.I), "TD Bank"),
    (re.compile(r"capital one", re.I), "Capital One"),
]


@dataclass(frozen=True)
class Tier0Result:
    """The Tier-0 verdict: is_scanned routes the parse path; bank_guess is advisory."""

    is_scanned: bool
    bank_guess: str | None


def _transaction_like_line_count(text: str) -> int:
    """Count lines that look like a statement transaction (a date AND a money amount)."""
    count = 0
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        if _DATE_RE.search(line) and _MONEY_RE.search(line):
            count += 1
    return count


def _guess_bank(header_text: str) -> str | None:
    """Best-effort bank identification from the statement header (advisory only)."""
    for pattern, name in _BANK_FINGERPRINTS:
        if pattern.search(header_text):
            return name
    return None


def classify(pdf_path: str) -> Tier0Result:
    """Classify a PDF as digital-native or scanned (Pitfall 6 — text-layer + content check).

    Strategy:
      1. Extract the text layer with pdfplumber.
      2. Count transaction-like lines (a date AND a signed money amount on one line).
      3. If the count clears ``_MIN_TXN_LIKE_LINES`` -> digital-native (is_scanned=False).
         Otherwise -> scanned (is_scanned=True): either no text layer (a pure image) or a
         text layer with no real transaction content (the Pitfall-6 misroute case). The
         hybrid OCR path handles both; recon is the backstop.
      4. If pdfplumber cannot open/read the PDF at all, default to scanned (route to OCR).

    The bank guess is taken from the first page's text (the header) regardless of routing.

    Before ANY of that, the input limits are enforced (SR-05): a file that is not a PDF, is over
    the size limit or has too many pages raises a structured ParseError (Needs Attention), so no
    text extraction ever runs on pathological input.
    """
    check_pdf_limits(pdf_path)
    try:
        with pdfplumber.open(pdf_path) as pdf:
            page_texts: list[str] = []
            for page in pdf.pages:
                page_texts.append(page.extract_text() or "")
    except Exception:
        # Unreadable / corrupt / image-only with no parseable structure -> route to OCR.
        return Tier0Result(is_scanned=True, bank_guess=None)

    full_text = "\n".join(page_texts)
    header_text = page_texts[0] if page_texts else ""
    bank_guess = _guess_bank(header_text)

    txn_like = _transaction_like_line_count(full_text)
    is_scanned = txn_like < _MIN_TXN_LIKE_LINES
    return Tier0Result(is_scanned=is_scanned, bank_guess=bank_guess)


def classify_text(text: str, *, bank_text: str | None = None) -> Tier0Result:
    """Classify from already-extracted text (test seam + reuse when text is in hand).

    Mirrors :func:`classify` but takes the text layer directly, so a test can exercise the
    Pitfall-6 boundary (text present but no transaction-like lines -> scanned) without
    fabricating a real image-only PDF. ``bank_text`` defaults to ``text`` for the bank guess.
    """
    txn_like = _transaction_like_line_count(text)
    is_scanned = txn_like < _MIN_TXN_LIKE_LINES
    bank_guess = _guess_bank(bank_text if bank_text is not None else text)
    return Tier0Result(is_scanned=is_scanned, bank_guess=bank_guess)
