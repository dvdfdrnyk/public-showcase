"""Tests for the fraud-signal flags (req 8 — named flags, not a score).

Fraud signals surface as NAMED flags (not a numeric score) so the broker sees exactly which
corroborating signal fired and why: ``pdf_metadata_modified`` (the file was modified after the
statement date / a PDF editor produced it), ``reconciliation_break`` (a month failed recon),
``font_inconsistency`` (font metadata variance, where available), and ``missing_month`` (a gap
in the 3-month sequence). Each flag carries a name + a human-readable detail (declarative voice,
no exclamation marks / em dashes / emoji per req 14).

These tests use the 10-03 ``fraud_flag`` selling-state fixture (the modified-after-date PDF
metadata) + small constructed inputs; they need NO Java / opendataloader / DB.
"""

from __future__ import annotations

from datetime import date

from app.fraud.signals import fraud_signals
from tests.fixtures.selling_states import SELLING_STATES


def _flag_names(flags) -> set[str]:
    return {f["name"] for f in flags}


# ---------------------------------------------------------------------------
# pdf_metadata_modified — the selling-state (b) fixture
# ---------------------------------------------------------------------------


def test_pdf_metadata_modified_flag_from_selling_state_fixture() -> None:
    """The tampered-PDF-metadata fixture raises a pdf_metadata_modified flag."""
    meta = SELLING_STATES["fraud_flag"]["statement_parse_metadata"]
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 4, 1), date(2026, 5, 1)],
        recon_results=[{"passed": True}, {"passed": True}, {"passed": True}],
        parse_metadata=meta,
    )
    names = _flag_names(flags)
    assert "pdf_metadata_modified" in names
    flag = next(f for f in flags if f["name"] == "pdf_metadata_modified")
    # The detail references the producer + the modified-after-date basis (human-readable).
    assert "PDF Editor 6.1" in flag["detail"]
    assert "!" not in flag["detail"] and "—" not in flag["detail"]


def test_clean_metadata_raises_no_pdf_flag() -> None:
    """Clean parse metadata (no editor / not modified after date) raises no pdf flag."""
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 4, 1), date(2026, 5, 1)],
        recon_results=[{"passed": True}, {"passed": True}, {"passed": True}],
        parse_metadata={"producer": "BankCorp Statement Generator", "modified_after_statement_date": False},
    )
    assert "pdf_metadata_modified" not in _flag_names(flags)


# ---------------------------------------------------------------------------
# reconciliation_break — any month failed recon
# ---------------------------------------------------------------------------


def test_reconciliation_break_flag_when_a_month_fails() -> None:
    """A failed recon month raises a reconciliation_break flag with the delta in the detail."""
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 4, 1), date(2026, 5, 1)],
        recon_results=[
            {"passed": True, "delta": "0.00"},
            {"passed": True, "delta": "0.00"},
            {"passed": False, "delta": "-1250.00"},
        ],
        parse_metadata={},
    )
    names = _flag_names(flags)
    assert "reconciliation_break" in names
    flag = next(f for f in flags if f["name"] == "reconciliation_break")
    assert "1250.00" in flag["detail"]


def test_no_reconciliation_break_when_all_pass() -> None:
    """All-passing recon raises no reconciliation_break flag."""
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 4, 1), date(2026, 5, 1)],
        recon_results=[{"passed": True}, {"passed": True}, {"passed": True}],
        parse_metadata={},
    )
    assert "reconciliation_break" not in _flag_names(flags)


# ---------------------------------------------------------------------------
# missing_month — a gap in the 3-month sequence
# ---------------------------------------------------------------------------


def test_missing_month_flag_on_gap_in_sequence() -> None:
    """A gap in the consecutive-month sequence raises a missing_month flag."""
    # March + May present, April missing.
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 5, 1)],
        recon_results=[{"passed": True}, {"passed": True}],
        parse_metadata={},
    )
    names = _flag_names(flags)
    assert "missing_month" in names
    flag = next(f for f in flags if f["name"] == "missing_month")
    assert "2026-04" in flag["detail"]


def test_no_missing_month_for_consecutive_sequence() -> None:
    """Three consecutive months raise no missing_month flag."""
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 4, 1), date(2026, 5, 1)],
        recon_results=[{"passed": True}, {"passed": True}, {"passed": True}],
        parse_metadata={},
    )
    assert "missing_month" not in _flag_names(flags)


# ---------------------------------------------------------------------------
# font_inconsistency — font metadata variance where available
# ---------------------------------------------------------------------------


def test_font_inconsistency_flag_when_fonts_vary() -> None:
    """Font metadata variance (an element-level signal, where available) raises a flag."""
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 4, 1), date(2026, 5, 1)],
        recon_results=[{"passed": True}, {"passed": True}, {"passed": True}],
        parse_metadata={"fonts": ["Helvetica", "Helvetica", "Arial-Edited"], "font_anomaly": True},
    )
    assert "font_inconsistency" in _flag_names(flags)


def test_every_flag_has_name_and_detail() -> None:
    """Every emitted flag carries a name + a human-readable detail (the flag contract)."""
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 5, 1)],
        recon_results=[{"passed": False, "delta": "-1250.00"}, {"passed": True}],
        parse_metadata=SELLING_STATES["fraud_flag"]["statement_parse_metadata"],
    )
    assert flags  # at least pdf + recon-break + missing-month fired
    for f in flags:
        assert f["name"] and f["detail"]
        assert "!" not in f["detail"]
