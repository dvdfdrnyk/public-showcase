"""Breadth tests for the fraud-signal flags beyond the single fixture (Plan 10-17, Task 2 — req 8).

10-09 wired the four flag families against the one selling-state fixture. This suite proves each
family is ROBUST across varied synthetic inputs (T-10-71): a different producer string and an
alternate metadata shape for ``pdf_metadata_modified``; a font/size-distribution anomaly run for
``font_inconsistency`` (computed from element metadata, not a pre-set boolean); a 2-of-3-month set
for ``missing_month``; a localized recon break day for ``reconciliation_break``. Each flag carries
a name + a human-readable detail (declarative voice, no exclamation marks / em dashes / emoji,
req 14). All inputs are synthetic/test-only (D-23); no Java / opendataloader / DB.
"""

from __future__ import annotations

from datetime import date

from app.fraud.signals import fraud_signals


def _flag_names(flags) -> set[str]:
    return {f["name"] for f in flags}


def _detail(flags, name: str) -> str:
    return next(f for f in flags if f["name"] == name)["detail"]


def _assert_declarative(flags) -> None:
    """Every flag's detail follows the design-system voice (req 14)."""
    for f in flags:
        assert f["name"] and f["detail"]
        assert "!" not in f["detail"]
        assert "—" not in f["detail"]


# ---------------------------------------------------------------------------
# pdf_metadata_modified — beyond the single fixture (varied producer / shape)
# ---------------------------------------------------------------------------


def test_pdf_metadata_editor_producer_alone_flags() -> None:
    """A PDF-editor producer string alone (no modified-after-date) raises the flag."""
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 4, 1), date(2026, 5, 1)],
        recon_results=[{"passed": True}, {"passed": True}, {"passed": True}],
        parse_metadata={"producer": "Foxit PhantomPDF Editor", "modified_after_statement_date": False},
    )
    assert "pdf_metadata_modified" in _flag_names(flags)
    assert "Foxit" in _detail(flags, "pdf_metadata_modified")


def test_pdf_metadata_modified_after_date_with_a_benign_producer_flags() -> None:
    """A modified-after-statement-date with an otherwise-benign producer raises the flag."""
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 4, 1), date(2026, 5, 1)],
        recon_results=[{"passed": True}, {"passed": True}, {"passed": True}],
        parse_metadata={
            "producer": "BankCorp Statement Generator",
            "statement_date": "2026-05-31",
            "file_modified_date": "2026-06-04",
        },
    )
    assert "pdf_metadata_modified" in _flag_names(flags)
    assert "modified after statement date" in _detail(flags, "pdf_metadata_modified")


def test_pdf_metadata_modified_derived_from_dates_without_an_explicit_flag() -> None:
    """A later file_modified_date than statement_date is derived even when the boolean is absent."""
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 4, 1), date(2026, 5, 1)],
        recon_results=[{"passed": True}, {"passed": True}, {"passed": True}],
        parse_metadata={
            "producer": "Acme Bank PDF",
            "statement_date": "2026-05-31",
            "file_modified_date": "2026-07-01",
            # NOTE: no modified_after_statement_date key -> must be derived from the two dates
        },
    )
    assert "pdf_metadata_modified" in _flag_names(flags)


def test_clean_pdf_metadata_raises_no_flag() -> None:
    """A clean producer + a modified date on/before the statement date raises no pdf flag."""
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 4, 1), date(2026, 5, 1)],
        recon_results=[{"passed": True}, {"passed": True}, {"passed": True}],
        parse_metadata={
            "producer": "BankCorp Statement Generator",
            "statement_date": "2026-05-31",
            "file_modified_date": "2026-05-31",
        },
    )
    assert "pdf_metadata_modified" not in _flag_names(flags)


# ---------------------------------------------------------------------------
# font_inconsistency — computed from the element font/size distribution
# ---------------------------------------------------------------------------


def _font_elements(dominant: tuple[str, float], anomalies: list[tuple[str, float]], dominant_count: int = 40):
    """Build an opendataloader-style element list (font + size per element)."""
    els = [{"font": dominant[0], "size": dominant[1]} for _ in range(dominant_count)]
    for font, size in anomalies:
        els.append({"font": font, "size": size})
    return els


def test_font_inconsistency_from_an_anomalous_run_in_the_element_distribution() -> None:
    """A small run of a different font/size within a dominant distribution raises the flag."""
    # 40 Helvetica-10 rows (the statement body) + 2 pasted-in Arial-9 rows -> an anomalous run.
    elements = _font_elements(("Helvetica", 10.0), anomalies=[("Arial", 9.0), ("Arial", 9.0)])
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 4, 1), date(2026, 5, 1)],
        recon_results=[{"passed": True}, {"passed": True}, {"passed": True}],
        parse_metadata={"font_elements": elements},
    )
    assert "font_inconsistency" in _flag_names(flags)
    detail = _detail(flags, "font_inconsistency")
    assert "Arial" in detail


def test_font_inconsistency_legacy_font_anomaly_boolean_still_supported() -> None:
    """The legacy pre-computed font_anomaly boolean still raises the flag (back-compat)."""
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 4, 1), date(2026, 5, 1)],
        recon_results=[{"passed": True}, {"passed": True}, {"passed": True}],
        parse_metadata={"fonts": ["Helvetica", "Helvetica", "Arial-Edited"], "font_anomaly": True},
    )
    assert "font_inconsistency" in _flag_names(flags)


def test_no_font_inconsistency_for_a_uniform_distribution() -> None:
    """A uniform font/size distribution raises no font flag."""
    elements = _font_elements(("Helvetica", 10.0), anomalies=[])
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 4, 1), date(2026, 5, 1)],
        recon_results=[{"passed": True}, {"passed": True}, {"passed": True}],
        parse_metadata={"font_elements": elements},
    )
    assert "font_inconsistency" not in _flag_names(flags)


def test_no_font_inconsistency_for_a_few_naturally_varied_fonts() -> None:
    """Natural minor variation (a bold header font) is NOT flagged as anomalous."""
    # A header font appearing many times is normal structure, not a pasted-in run.
    elements = (
        [{"font": "Helvetica", "size": 10.0} for _ in range(40)]
        + [{"font": "Helvetica-Bold", "size": 12.0} for _ in range(8)]
    )
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 4, 1), date(2026, 5, 1)],
        recon_results=[{"passed": True}, {"passed": True}, {"passed": True}],
        parse_metadata={"font_elements": elements},
    )
    assert "font_inconsistency" not in _flag_names(flags)


# ---------------------------------------------------------------------------
# missing_month — a 2-of-3-month set
# ---------------------------------------------------------------------------


def test_missing_month_on_a_two_of_three_set() -> None:
    """A 2-of-3 month set (March + May, April withheld) raises a missing_month flag."""
    flags = fraud_signals(
        statement_months=[date(2026, 3, 31), date(2026, 5, 31)],
        recon_results=[{"passed": True}, {"passed": True}],
        parse_metadata={},
    )
    assert "missing_month" in _flag_names(flags)
    assert "2026-04" in _detail(flags, "missing_month")


def test_missing_month_across_a_year_boundary() -> None:
    """A gap that crosses a year boundary (Nov 2025 + Jan 2026, Dec withheld) is flagged."""
    flags = fraud_signals(
        statement_months=[date(2025, 11, 30), date(2026, 1, 31)],
        recon_results=[{"passed": True}, {"passed": True}],
        parse_metadata={},
    )
    assert "missing_month" in _flag_names(flags)
    assert "2025-12" in _detail(flags, "missing_month")


def test_no_missing_month_for_three_consecutive() -> None:
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 4, 1), date(2026, 5, 1)],
        recon_results=[{"passed": True}, {"passed": True}, {"passed": True}],
        parse_metadata={},
    )
    assert "missing_month" not in _flag_names(flags)


# ---------------------------------------------------------------------------
# reconciliation_break — a localized break day (from 10-07 running balance)
# ---------------------------------------------------------------------------


def test_reconciliation_break_localizes_the_break_day() -> None:
    """A failed recon month with a localized break day surfaces the day in the detail."""
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 4, 1), date(2026, 5, 1)],
        recon_results=[
            {"passed": True, "delta": "0.00"},
            {"passed": True, "delta": "0.00"},
            {"passed": False, "delta": "-1250.00", "break_day": "2026-05-18", "period": "2026-05"},
        ],
        parse_metadata={},
    )
    assert "reconciliation_break" in _flag_names(flags)
    detail = _detail(flags, "reconciliation_break")
    assert "1250.00" in detail
    assert "2026-05-18" in detail


def test_reconciliation_break_without_a_break_day_still_flags() -> None:
    """A failed recon month without a localized day still raises the flag (delta basis)."""
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 4, 1), date(2026, 5, 1)],
        recon_results=[
            {"passed": True},
            {"passed": True},
            {"passed": False, "delta": "-1250.00"},
        ],
        parse_metadata={},
    )
    assert "reconciliation_break" in _flag_names(flags)


def test_no_reconciliation_break_when_all_pass() -> None:
    flags = fraud_signals(
        statement_months=[date(2026, 3, 1), date(2026, 4, 1), date(2026, 5, 1)],
        recon_results=[{"passed": True}, {"passed": True}, {"passed": True}],
        parse_metadata={},
    )
    assert "reconciliation_break" not in _flag_names(flags)


# ---------------------------------------------------------------------------
# A clean statement emits no flags at all
# ---------------------------------------------------------------------------


def test_a_fully_clean_statement_emits_no_flags() -> None:
    """A clean statement (good metadata, uniform fonts, consecutive months, all recon pass)."""
    elements = _font_elements(("Helvetica", 10.0), anomalies=[])
    flags = fraud_signals(
        statement_months=[date(2026, 3, 31), date(2026, 4, 30), date(2026, 5, 31)],
        recon_results=[{"passed": True}, {"passed": True}, {"passed": True}],
        parse_metadata={
            "producer": "BankCorp Statement Generator",
            "statement_date": "2026-05-31",
            "file_modified_date": "2026-05-31",
            "font_elements": elements,
        },
    )
    assert flags == []


# ---------------------------------------------------------------------------
# All four families fire together; each carries a declarative detail
# ---------------------------------------------------------------------------


def test_all_four_families_fire_with_declarative_details() -> None:
    """A statement exercising every family raises all four flags, each declarative."""
    elements = _font_elements(("Helvetica", 10.0), anomalies=[("Courier", 8.0), ("Courier", 8.0)])
    flags = fraud_signals(
        statement_months=[date(2026, 3, 31), date(2026, 5, 31)],  # April missing
        recon_results=[
            {"passed": True},
            {"passed": False, "delta": "-1250.00", "break_day": "2026-05-18", "period": "2026-05"},
        ],
        parse_metadata={
            "producer": "PDF Editor 6.1",
            "modified_after_statement_date": True,
            "font_elements": elements,
        },
    )
    names = _flag_names(flags)
    assert {"pdf_metadata_modified", "font_inconsistency", "missing_month", "reconciliation_break"} <= names
    _assert_declarative(flags)
