"""Tests for existing-position detection by FINGERPRINT, never amount (D-15).

Position detection identifies recurring MCA debits by matching them against a
synthetic/test-only funder-signature dictionary on STABLE fingerprints — ACH Company ID
(strongest anchor), then a fuzzy name-pattern match (rapidfuzz partial_ratio >= 90), then
cadence (daily / weekly). Amount is NEVER a match key: funders deliberately vary the debit by
a few cents or split it, so two debits of DIFFERENT amounts from the same funder must still
match (the amount-independence invariant proven below).

These tests build small canonical txn lists directly against the 10-03 synthetic
funder-signature starter list, so they need NO Java / opendataloader. The DB-touching persist
test SKIPS without SUS_DATABASE_URL and self-cleans under a unique org.
"""

from __future__ import annotations

import os
import uuid
from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.positions.detect import detect_positions
from app.schema.canonical import CanonicalTransaction
from tests.fixtures.funder_signatures import FUNDER_SIGNATURES


def _debit(
    day: date, desc: str, amount: Decimal, *, ach_company_id: str | None = None
) -> CanonicalTransaction:
    return CanonicalTransaction(
        date=day,
        type="DIRECTDEBIT",
        raw_description=desc,
        amount=-abs(amount),
        direction="debit",
        ach_company_id=ach_company_id,
    )


def _daily_debits(
    company_id: str | None,
    desc: str,
    amounts: list[Decimal],
    *,
    start: date = date(2026, 3, 2),
    step_days: int = 1,
) -> list[CanonicalTransaction]:
    """A run of recurring debits (one per step) from a single funder."""
    txns = []
    d = start
    for amt in amounts:
        # skip weekends so a daily cadence reads as ~every business day
        while d.weekday() >= 5:
            d += timedelta(days=1)
        txns.append(_debit(d, desc, amt, ach_company_id=company_id))
        d += timedelta(days=step_days)
    return txns


# ---------------------------------------------------------------------------
# Company-ID match — the strongest anchor
# ---------------------------------------------------------------------------


def test_detects_position_by_ach_company_id() -> None:
    """A run of debits carrying a funder's ACH Company ID is detected (strongest anchor)."""
    txns = _daily_debits(
        "9990001111",  # Larkmoor Capital Funding
        "ACH DEBIT LARKMOOR CAPITAL FUNDING",
        [Decimal("412.00"), Decimal("412.00"), Decimal("411.50"), Decimal("412.00"), Decimal("412.00")],
    )
    positions = detect_positions(txns, FUNDER_SIGNATURES)
    assert len(positions) == 1
    pos = positions[0]
    assert pos["funder_guess"] == "Larkmoor Capital Funding"
    assert pos["status"] == "detected"  # D-16 detected, review
    assert pos["evidence"]["company_id"] == "9990001111"
    assert pos["cadence"] == "daily"


# ---------------------------------------------------------------------------
# Name-pattern match — fallback when no Company ID is printed (rapidfuzz >= 90)
# ---------------------------------------------------------------------------


def test_detects_position_by_name_pattern_without_company_id() -> None:
    """When no Company ID is present, a fuzzy name-pattern match (>=90) detects the funder."""
    txns = _daily_debits(
        None,  # no ACH Company ID printed on this statement
        "ACH WEEKLY GANNET POINT ADV LLC PMT",
        [Decimal("1500.00"), Decimal("1500.00"), Decimal("1500.00")],
        step_days=7,
    )
    positions = detect_positions(txns, FUNDER_SIGNATURES)
    assert len(positions) == 1
    pos = positions[0]
    assert pos["funder_guess"] == "Gannet Point Advance"
    assert pos["evidence"].get("company_id") in (None, "")
    assert pos["evidence"]["matched_pattern"] == "GANNET POINT ADV"
    assert pos["cadence"] == "weekly"


# ---------------------------------------------------------------------------
# Amount-independence — the D-15 invariant
# ---------------------------------------------------------------------------


def test_two_different_amount_debits_from_one_funder_still_match() -> None:
    """Different amounts from the SAME funder still match — amount is NEVER a match key (D-15)."""
    txns = _daily_debits(
        "9990003333",  # Hazelrow Working Capital
        "ACH DEBIT HAZELROW WC",
        # deliberately varied amounts (funders vary the debit by a few cents / split it)
        [Decimal("250.13"), Decimal("249.87"), Decimal("251.00"), Decimal("248.50"), Decimal("250.00")],
    )
    positions = detect_positions(txns, FUNDER_SIGNATURES)
    assert len(positions) == 1
    pos = positions[0]
    assert pos["funder_guess"] == "Hazelrow Working Capital"
    # All the varied-amount debits were grouped into ONE position (amount-independence).
    assert len(pos["evidence"]["debit_dates"]) == 5


def test_estimated_payment_uses_median_for_estimation_not_matching() -> None:
    """estimated_payment is the median of the debit amounts (estimation only, not a match key)."""
    txns = _daily_debits(
        "9990001111",
        "ACH DEBIT LARKMOOR CAPITAL FUNDING",
        [Decimal("400.00"), Decimal("500.00"), Decimal("600.00")],
    )
    positions = detect_positions(txns, FUNDER_SIGNATURES)
    assert positions[0]["estimated_payment"] == Decimal("500.00")  # median


def test_no_match_for_unknown_funder() -> None:
    """A recurring debit with no matching signature produces no detected position."""
    txns = _daily_debits(
        "8880009999",
        "ACH DEBIT UNKNOWN VENDOR PAYMENT",
        [Decimal("100.00"), Decimal("100.00"), Decimal("100.00")],
    )
    positions = detect_positions(txns, FUNDER_SIGNATURES)
    assert positions == []


def test_single_isolated_debit_is_not_a_position() -> None:
    """A one-off debit (no recurring rhythm) is not treated as an existing position."""
    txns = [_debit(date(2026, 3, 9), "ACH DEBIT LARKMOOR CAPITAL FUNDING", Decimal("412.00"),
                   ach_company_id="9990001111")]
    positions = detect_positions(txns, FUNDER_SIGNATURES)
    assert positions == []


# ---------------------------------------------------------------------------
# Runner integration: persisted DetectedPosition rows (DB-touching; skips w/o the SUS DB)
# ---------------------------------------------------------------------------

pytestmark_db = pytest.mark.skipif(
    not os.environ.get("SUS_DATABASE_URL"),
    reason="SUS_DATABASE_URL unset — requires the dedicated SUS Postgres on :5434",
)


@pytestmark_db
def test_detect_and_store_positions_persists_rows() -> None:
    """detect_and_store_positions writes DetectedPosition rows (org-scoped, status detected)."""
    from sqlalchemy import text

    from app.db.session import get_sessionmaker
    from app.positions.detect import detect_and_store_positions

    run = uuid.uuid4().hex[:10]
    org = f"org_pos_{run}"
    deal = f"deal_pos_{run}"
    txns = _daily_debits(
        "9990001111",
        "ACH DEBIT LARKMOOR CAPITAL FUNDING",
        [Decimal("412.00"), Decimal("412.00"), Decimal("411.00")],
    )

    Session = get_sessionmaker()
    session = Session()
    try:
        positions = detect_and_store_positions(
            session, org_id=org, deal_id=deal, txns=txns, funder_signatures=FUNDER_SIGNATURES
        )
        session.commit()
        assert len(positions) == 1

        rows = session.execute(
            text("SELECT funder_guess, cadence, status, evidence FROM detected_position WHERE org_id = :org"),
            {"org": org},
        ).all()
        assert len(rows) == 1
        assert rows[0].funder_guess == "Larkmoor Capital Funding"
        assert rows[0].status == "detected"
        # The evidence carries the fingerprint basis (company id / dates), not the amount as a key.
        assert rows[0].evidence.get("company_id") == "9990001111"
    finally:
        session.execute(
            text("DELETE FROM detected_position WHERE org_id = :org"), {"org": org}
        )
        session.commit()
        session.close()
