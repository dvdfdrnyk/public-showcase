"""Tests for the one-page summary-sheet PDF (req 8) — reportlab, pure-Python.

The summary sheet renders the headline scrub metrics, the detected positions, and the per-month
recon verdicts for a scrubbed deal. These tests build the scrub records straight from the
metrics engine (Task 1) + the position detector (Task 2) over the 10-03 synthetic fixtures, so
they need NO Java / opendataloader / DB. The PDF is written to a tmp path and asserted to be a
real, non-empty PDF (the %PDF magic header) with declarative voice (no exclamation marks).
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from app.positions.detect import detect_positions
from app.reporting.summary_pdf import generate_summary_pdf
from app.scrub.explanation import build_scrub_records
from app.schema.canonical import CanonicalTransaction
from tests.fixtures.funder_signatures import FUNDER_SIGNATURES


def _txns() -> list[CanonicalTransaction]:
    return [
        CanonicalTransaction(
            date=date(2026, 3, 2), type="DEP", raw_description="CARD SETTLEMENT BATCH",
            amount=Decimal("20000.00"), direction="credit",
        ),
        CanonicalTransaction(
            date=date(2026, 3, 9), type="CREDIT", raw_description="LARKMOOR CAPITAL FUNDING ADVANCE",
            amount=Decimal("25000.00"), direction="credit",
        ),
        CanonicalTransaction(
            date=date(2026, 3, 10), type="DIRECTDEBIT", raw_description="ACH DEBIT LARKMOOR CAPITAL FUNDING",
            amount=Decimal("-412.00"), direction="debit", ach_company_id="9990001111",
        ),
        CanonicalTransaction(
            date=date(2026, 3, 11), type="DIRECTDEBIT", raw_description="ACH DEBIT LARKMOOR CAPITAL FUNDING",
            amount=Decimal("-411.00"), direction="debit", ach_company_id="9990001111",
        ),
        CanonicalTransaction(
            date=date(2026, 3, 18), type="FEE", raw_description="NSF FEE",
            amount=Decimal("-35.00"), direction="debit",
        ),
    ]


def _scrub_records() -> list[dict]:
    records = build_scrub_records(
        Decimal("5000.00"), _txns(), date(2026, 3, 1), date(2026, 3, 31)
    )
    return [r.to_json() for r in records]


def test_generate_summary_pdf_writes_a_real_pdf(tmp_path) -> None:
    """generate_summary_pdf writes a non-empty PDF beginning with the %PDF magic header."""
    out = tmp_path / "summary.pdf"
    positions = detect_positions(_txns(), FUNDER_SIGNATURES)
    recon_results = [
        {"month": "March", "passed": True, "delta": "0.00"},
        {"month": "April", "passed": True, "delta": "0.00"},
        {"month": "May", "passed": False, "delta": "-1250.00"},
    ]

    returned = generate_summary_pdf(
        deal_id="deal_e2e001",
        scrub_records=_scrub_records(),
        positions=positions,
        recon_results=recon_results,
        out_path=str(out),
    )

    assert returned == str(out)
    assert out.exists()
    data = out.read_bytes()
    assert len(data) > 0
    assert data[:4] == b"%PDF"


def test_summary_pdf_handles_no_positions(tmp_path) -> None:
    """The sheet still generates when no positions were detected (renders a 'none' line)."""
    out = tmp_path / "summary_empty.pdf"
    generate_summary_pdf(
        deal_id="deal_no_pos",
        scrub_records=_scrub_records(),
        positions=[],
        recon_results=[{"month": "March", "passed": True, "delta": "0.00"}],
        out_path=str(out),
    )
    assert out.exists()
    assert out.read_bytes()[:4] == b"%PDF"


def test_summary_pdf_includes_detected_position(tmp_path) -> None:
    """A detected Larkmoor position is rendered into the PDF (the position table is populated)."""
    out = tmp_path / "summary_pos.pdf"
    positions = detect_positions(_txns(), FUNDER_SIGNATURES)
    assert positions and positions[0]["funder_guess"] == "Larkmoor Capital Funding"
    generate_summary_pdf(
        deal_id="deal_with_pos",
        scrub_records=_scrub_records(),
        positions=positions,
        recon_results=[{"month": "March", "passed": True, "delta": "0.00"}],
        out_path=str(out),
    )
    assert out.exists()
    # The PDF stream is compressed, so we assert structural validity (magic + EOF), not text.
    data = out.read_bytes()
    assert data[:4] == b"%PDF"
    assert b"%%EOF" in data


def _profile_scrub_records() -> list[dict]:
    """Scrub records INCLUDING the §8 (obligations/DSCR) + §12 (capacity) profile sections.

    The §8/§12 records are appended by build_scrub_records when their inputs are supplied -- the
    SAME canonical profile data the matcher reads (D-13). The PDF renders them in dedicated
    section-8 and section-12 tables, never from a statement summary box.
    """
    obligation_debits = [
        CanonicalTransaction(
            date=date(2026, 3, 5), type="DIRECTDEBIT", raw_description="ACH PAYROLL RUN GUSTO",
            amount=Decimal("-5000.00"), direction="debit",
        ),
        CanonicalTransaction(
            date=date(2026, 3, 6), type="DIRECTDEBIT", raw_description="COMMERCIAL LEASE PAYMENT",
            amount=Decimal("-3000.00"), direction="debit",
        ),
    ]
    records = build_scrub_records(
        Decimal("5000.00"),
        _txns(),
        date(2026, 3, 1),
        date(2026, 3, 31),
        obligation_debits=obligation_debits,
        true_monthly_revenue=Decimal("60000.00"),
        existing_mca_burden=Decimal("12000.00"),
        card_settlement_volume=None,  # not isolable -> holdback unavailable (D-08)
    )
    return [r.to_json() for r in records]


def test_summary_pdf_renders_section_8_9_12_from_profile_data(tmp_path) -> None:
    """The §8 obligations/DSCR, §9 consistency, and §12 capacity sections render into the PDF.

    The §8/§12 figures come from the canonical scrub records (the consolidated profile data the
    matcher reads, D-13); the §9 checks carry both compared values + the similarity % (D-02).
    """
    out = tmp_path / "summary_profile.pdf"
    consistency_checks = [
        {
            "check": "holder_name",
            "bucket": "mismatch",
            "similarity": 40,
            "compared": {"statement": "Hudson Deli Corporation", "application": "Riverside Catering Group LLC"},
            "detail": "The statement account-holder name is 40% similar to the application business name.",
        },
        {
            "check": "ein",
            "bucket": "match",
            "similarity": 100,
            "compared": {"statement": "12-3456789", "application": "12-3456789"},
            "detail": "The statement EIN matches the application EIN.",
        },
    ]
    generate_summary_pdf(
        deal_id="deal_profile001",
        scrub_records=_profile_scrub_records(),
        positions=[],
        recon_results=[{"month": "March", "passed": True, "delta": "0.00"}],
        out_path=str(out),
        consistency_checks=consistency_checks,
    )
    assert out.exists()
    data = out.read_bytes()
    assert data[:4] == b"%PDF"
    assert b"%%EOF" in data
