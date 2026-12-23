"""Tests for the Tier-0 digital-vs-scanned classifier (req 5, Pitfall 6).

Generates real PDFs at runtime with reportlab:
  - a digital-native statement (a text layer with transaction-like lines) -> is_scanned False
  - an image-only PDF (a drawn rectangle, NO text layer) -> is_scanned True

and exercises the Pitfall-6 boundary directly via classify_text: a PDF whose text layer is
present but carries NO transaction-like content must still classify as scanned (route to the
hybrid OCR path that handles both). Bank identification is checked from the header text.
"""

from __future__ import annotations

from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

from app.parsing.tier0 import classify, classify_text

_DIGITAL_LINES = [
    "SYNTHETIC NATIONAL BANK - Monthly Statement",
    "Account: XXXXXX4242   Period: 03/01/2026 - 03/31/2026",
    "Beginning Balance: 38,412.20    Ending Balance: 40,626.62",
    "03/03/2026  MOBILE DEPOSIT             42,704.55   81,116.75",
    "03/08/2026  ACH DEBIT LARKMOOR CAP    -12,000.00   69,116.75",
    "03/15/2026  CARD SETTLEMENT BATCH      18,500.00   87,616.75",
    "03/18/2026  NSF FEE                       -35.00   87,581.75",
    "03/24/2026  VENDOR PAYMENT            -46,955.13   40,626.62",
]


def _write_digital_pdf(path: str) -> None:
    c = canvas.Canvas(path, pagesize=letter)
    y = 720
    for line in _DIGITAL_LINES:
        c.drawString(54, y, line)
        y -= 22
    c.showPage()
    c.save()


def _write_image_only_pdf(path: str) -> None:
    """A PDF with NO extractable text layer — only a drawn shape (a scanned-image stand-in)."""
    c = canvas.Canvas(path, pagesize=letter)
    c.rect(72, 400, 400, 200, stroke=1, fill=0)
    c.line(72, 500, 472, 500)
    c.showPage()
    c.save()


def test_digital_pdf_classified_digital(tmp_path) -> None:
    pdf = str(tmp_path / "digital.pdf")
    _write_digital_pdf(pdf)
    result = classify(pdf)
    assert result.is_scanned is False
    assert result.bank_guess == "Synthetic National Bank"


def test_image_only_pdf_classified_scanned(tmp_path) -> None:
    pdf = str(tmp_path / "image_only.pdf")
    _write_image_only_pdf(pdf)
    result = classify(pdf)
    # No extractable transaction text -> scanned (route to hybrid OCR which handles both).
    assert result.is_scanned is True


def test_pitfall6_text_without_transactions_classified_scanned() -> None:
    """A text layer present but with NO transaction-like lines must classify scanned."""
    junk = "Thank you for banking with us.\nPlease retain for your records.\nPage 1 of 1"
    result = classify_text(junk)
    assert result.is_scanned is True


def test_text_with_transactions_classified_digital() -> None:
    result = classify_text("\n".join(_DIGITAL_LINES))
    assert result.is_scanned is False
    assert result.bank_guess == "Synthetic National Bank"


def test_unreadable_path_defaults_scanned(tmp_path) -> None:
    """A missing/corrupt PDF defaults to scanned (route to OCR), never crashes the worker."""
    missing = str(tmp_path / "does_not_exist.pdf")
    result = classify(missing)
    assert result.is_scanned is True
    assert result.bank_guess is None
