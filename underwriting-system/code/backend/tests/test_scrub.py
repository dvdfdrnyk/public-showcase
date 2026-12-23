"""Tests for the scrub-metrics engine + explanation layer (req 8 / req 13).

The scrub is where underwriting CORRECTNESS lives: every derived number is computed ONLY
from canonical transactions (never raw parse output), every number carries the inputs it was
derived from (the explanation invariant, req 13), and all math is Decimal so no float drift
can creep into the dollar figures.

These tests operate on the synthetic canonical fixtures (10-03) + small hand-built txn lists
directly, so the pure metric math needs NO Java / opendataloader / DB. The runner-integration
test (persisting ScrubMetric rows) is DB-touching and SKIPS when SUS_DATABASE_URL is unset; it
drives its OWN deal under a unique org and cleans up after itself so it leaks zero rows into
the shared :5434 DB.
"""

from __future__ import annotations

import os
import uuid
from datetime import date, datetime, timezone
from decimal import Decimal

import pytest

from app.scrub.explanation import MetricRecord, as_record
from app.scrub.metrics import (
    DEFAULT_EXCLUSION_RULES,
    average_daily_balance,
    deposit_consistency,
    deposit_count,
    month_over_month_trend,
    negative_days,
    nsf_count,
    true_revenue,
)
from app.schema.canonical import CanonicalTransaction


def _txn(
    day: date,
    type_: str,
    desc: str,
    amount: Decimal,
    *,
    ach_company_id: str | None = None,
) -> CanonicalTransaction:
    return CanonicalTransaction(
        date=day,
        type=type_,
        raw_description=desc,
        amount=amount,
        direction="credit" if amount > 0 else "debit",
        ach_company_id=ach_company_id,
    )


# ---------------------------------------------------------------------------
# true_revenue — qualifying credits only; each exclusion attributable to a rule
# ---------------------------------------------------------------------------


def test_true_revenue_strips_transfer_mca_and_return() -> None:
    """true_revenue keeps organic sales credits and strips a transfer, an MCA advance, a return."""
    txns = [
        _txn(date(2026, 3, 2), "DEP", "CARD SETTLEMENT BATCH", Decimal("10000.00")),
        _txn(date(2026, 3, 5), "DEP", "MOBILE DEPOSIT SALES", Decimal("5000.00")),
        # Excluded: a transfer between the merchant's own accounts.
        _txn(date(2026, 3, 7), "XFER", "TRANSFER FROM SAVINGS XXXX", Decimal("8000.00")),
        # Excluded: MCA / funder advance proceeds (incoming disbursement).
        _txn(date(2026, 3, 9), "CREDIT", "LARKMOOR CAPITAL FUNDING ADVANCE", Decimal("25000.00")),
        # Excluded: a return / reversal credited back.
        _txn(date(2026, 3, 12), "CREDIT", "RETURNED ITEM REVERSAL", Decimal("300.00")),
    ]
    value, inputs = true_revenue(txns, DEFAULT_EXCLUSION_RULES)

    # Only the two organic sales credits qualify.
    assert value == Decimal("15000.00")
    assert isinstance(value, Decimal)

    # The qualifying credits are listed.
    assert inputs["qualifying_credits"] == Decimal("15000.00")
    assert len(inputs["qualifying"]) == 2

    # Each excluded deposit is attributable to a NAMED rule (the explainable inputs).
    excluded = inputs["excluded"]
    assert len(excluded) == 3
    rules = {e["rule"] for e in excluded}
    assert rules == {"transfer", "mca_advance", "return_reversal"}
    # Every excluded entry references the txn it stripped.
    for e in excluded:
        assert "description" in e and "amount" in e


def test_true_revenue_excludes_debits_entirely() -> None:
    """Debits are money out; they are never revenue regardless of the exclusion rules."""
    txns = [
        _txn(date(2026, 3, 2), "DEP", "SALES DEPOSIT", Decimal("4000.00")),
        _txn(date(2026, 3, 8), "DIRECTDEBIT", "ACH DEBIT VENDOR", Decimal("-1500.00")),
    ]
    value, inputs = true_revenue(txns, DEFAULT_EXCLUSION_RULES)
    assert value == Decimal("4000.00")
    assert all(e["amount"] for e in inputs["excluded"]) or inputs["excluded"] == []


# ---------------------------------------------------------------------------
# average_daily_balance — carry the prior closing forward EVERY calendar day
# ---------------------------------------------------------------------------


def test_adb_carries_balance_forward_on_no_txn_days() -> None:
    """ADB sums an end-of-day balance for EVERY day, carrying prior closing across no-txn days."""
    opening = Decimal("1000.00")
    # One deposit on day 2 of a 4-day period; days 1, 3, 4 have no transaction.
    txns = [_txn(date(2026, 3, 2), "DEP", "DEPOSIT", Decimal("400.00"))]
    value, inputs = average_daily_balance(
        opening, txns, date(2026, 3, 1), date(2026, 3, 4)
    )
    # Day1 = 1000, Day2 = 1400, Day3 = 1400 (carry), Day4 = 1400 (carry).
    # sum = 5200 over 4 days => 1300.
    assert inputs["days"] == 4
    assert inputs["sum_eod"] == Decimal("5200.00")
    assert value == Decimal("1300.00")
    assert isinstance(value, Decimal)


def test_adb_single_day_period() -> None:
    """A one-day period averages to that single day's end-of-day balance."""
    value, inputs = average_daily_balance(
        Decimal("500.00"), [], date(2026, 3, 1), date(2026, 3, 1)
    )
    assert inputs["days"] == 1
    assert value == Decimal("500.00")


# ---------------------------------------------------------------------------
# negative_days — every calendar day whose end-of-day balance is < 0
# ---------------------------------------------------------------------------


def test_negative_days_counts_each_negative_calendar_day() -> None:
    """A debit that drives the balance negative counts every day it stays negative."""
    opening = Decimal("100.00")
    txns = [
        _txn(date(2026, 3, 2), "DIRECTDEBIT", "ACH DEBIT", Decimal("-300.00")),  # -> -200
        _txn(date(2026, 3, 4), "DEP", "DEPOSIT", Decimal("500.00")),  # -> +300
    ]
    value, inputs = negative_days(opening, txns, date(2026, 3, 1), date(2026, 3, 5))
    # Day1 +100, Day2 -200, Day3 -200 (carry), Day4 +300, Day5 +300 => 2 negative days.
    assert value == 2
    assert inputs["days_negative"] == [date(2026, 3, 2).isoformat(), date(2026, 3, 3).isoformat()]


# ---------------------------------------------------------------------------
# nsf_count — detect NSF / returned-item / OD / insufficient-funds events
# ---------------------------------------------------------------------------


def test_nsf_count_detects_events_from_descriptions() -> None:
    """NSF / RETURNED ITEM / OD FEE / INSUFFICIENT FUNDS descriptions are each counted."""
    txns = [
        _txn(date(2026, 3, 2), "FEE", "NSF FEE", Decimal("-35.00")),
        _txn(date(2026, 3, 3), "FEE", "OD FEE OVERDRAFT", Decimal("-35.00")),
        _txn(date(2026, 3, 4), "DEBIT", "RETURNED ITEM CHARGEBACK", Decimal("-120.00")),
        _txn(date(2026, 3, 5), "DEBIT", "INSUFFICIENT FUNDS", Decimal("-0.00")),
        _txn(date(2026, 3, 6), "DEP", "MOBILE DEPOSIT", Decimal("500.00")),  # not an event
    ]
    value, inputs = nsf_count(txns)
    assert value == 4
    assert len(inputs["events"]) == 4
    for e in inputs["events"]:
        assert "description" in e and "matched_token" in e


# ---------------------------------------------------------------------------
# deposit_count / consistency / month_over_month_trend — across the 3 months
# ---------------------------------------------------------------------------


def test_deposit_count_counts_qualifying_credits_only() -> None:
    """deposit_count is the number of qualifying credit transactions (excludes a transfer)."""
    txns = [
        _txn(date(2026, 3, 2), "DEP", "SALES", Decimal("1000.00")),
        _txn(date(2026, 3, 5), "DEP", "SALES", Decimal("2000.00")),
        _txn(date(2026, 3, 9), "XFER", "TRANSFER FROM SAVINGS", Decimal("5000.00")),
        _txn(date(2026, 3, 12), "DIRECTDEBIT", "ACH DEBIT", Decimal("-400.00")),
    ]
    value, inputs = deposit_count(txns, DEFAULT_EXCLUSION_RULES)
    assert value == 2
    assert inputs["qualifying_deposit_count"] == 2


def test_deposit_consistency_coefficient_of_variation() -> None:
    """deposit_consistency is the coefficient of variation of monthly revenue (lower = steadier)."""
    # Steady revenue => low CoV; volatile => high CoV.
    steady, steady_inputs = deposit_consistency(
        [Decimal("50000"), Decimal("50000"), Decimal("50000")]
    )
    assert steady == Decimal("0")
    assert steady_inputs["mean"] == Decimal("50000")

    volatile, _ = deposit_consistency([Decimal("20000"), Decimal("60000"), Decimal("10000")])
    assert volatile > steady
    assert isinstance(volatile, Decimal)


def test_month_over_month_trend_direction() -> None:
    """month_over_month_trend reports the directional change across the 3 months."""
    rising, inputs = month_over_month_trend(
        [Decimal("40000"), Decimal("50000"), Decimal("60000")]
    )
    assert inputs["direction"] == "up"
    assert inputs["per_month_change"] == [Decimal("10000"), Decimal("10000")]
    assert isinstance(rising, Decimal)

    falling, finputs = month_over_month_trend(
        [Decimal("60000"), Decimal("50000"), Decimal("40000")]
    )
    assert finputs["direction"] == "down"


# ---------------------------------------------------------------------------
# Explanation layer — every metric wraps into {name, value, inputs}
# ---------------------------------------------------------------------------


def test_as_record_wraps_metric_into_explanation_record() -> None:
    """as_record produces a uniform {name, value, inputs} explanation record (req 13)."""
    txns = [_txn(date(2026, 3, 2), "DEP", "SALES", Decimal("1000.00"))]
    value, inputs = true_revenue(txns, DEFAULT_EXCLUSION_RULES)
    rec = as_record("true_revenue", value, inputs)
    assert isinstance(rec, MetricRecord)
    assert rec.name == "true_revenue"
    # The value + inputs are JSON-serializable (Decimal -> str) for the ScrubMetric.value/inputs
    # JSON columns; the record must not be empty (the explanation invariant).
    payload = rec.to_json()
    assert payload["name"] == "true_revenue"
    assert payload["value"] != {} and payload["value"] is not None
    assert payload["inputs"] != {}


def test_every_metric_record_has_non_empty_inputs() -> None:
    """EVERY headline metric exposes a non-empty inputs dict (the explanation invariant)."""
    txns = [
        _txn(date(2026, 3, 2), "DEP", "SALES", Decimal("1000.00")),
        _txn(date(2026, 3, 5), "FEE", "NSF FEE", Decimal("-35.00")),
    ]
    records = [
        as_record("true_revenue", *true_revenue(txns, DEFAULT_EXCLUSION_RULES)),
        as_record("average_daily_balance", *average_daily_balance(
            Decimal("0"), txns, date(2026, 3, 1), date(2026, 3, 5))),
        as_record("negative_days", *negative_days(
            Decimal("0"), txns, date(2026, 3, 1), date(2026, 3, 5))),
        as_record("nsf_count", *nsf_count(txns)),
        as_record("deposit_count", *deposit_count(txns, DEFAULT_EXCLUSION_RULES)),
    ]
    for rec in records:
        assert rec.inputs, f"{rec.name} has empty inputs"
        assert rec.to_json()["inputs"], f"{rec.name} serialized inputs empty"


# ---------------------------------------------------------------------------
# Runner integration: persisted ScrubMetric rows (DB-touching; skips w/o the SUS DB)
# ---------------------------------------------------------------------------

pytestmark_db = pytest.mark.skipif(
    not os.environ.get("SUS_DATABASE_URL"),
    reason="SUS_DATABASE_URL unset — requires the dedicated SUS Postgres on :5434",
)


@pytestmark_db
def test_compute_and_store_scrub_metrics_persists_rows() -> None:
    """compute_and_store_scrub writes ScrubMetric rows (org-scoped) with non-empty inputs."""
    from sqlalchemy import text

    from app.db.session import get_sessionmaker
    from app.scrub.explanation import compute_and_store_scrub

    run = uuid.uuid4().hex[:10]
    org = f"org_scrub_{run}"
    deal = f"deal_scrub_{run}"

    txns = [
        _txn(date(2026, 3, 2), "DEP", "CARD SETTLEMENT BATCH", Decimal("20000.00")),
        _txn(date(2026, 3, 9), "CREDIT", "LARKMOOR CAPITAL FUNDING ADVANCE", Decimal("25000.00")),
        _txn(date(2026, 3, 12), "FEE", "NSF FEE", Decimal("-35.00")),
    ]

    Session = get_sessionmaker()
    session = Session()
    try:
        records = compute_and_store_scrub(
            session,
            org_id=org,
            deal_id=deal,
            opening=Decimal("5000.00"),
            txns=txns,
            period_start=date(2026, 3, 1),
            period_end=date(2026, 3, 31),
        )
        session.commit()
        assert any(r.name == "true_revenue" for r in records)

        rows = session.execute(
            text("SELECT name, value, inputs FROM scrub_metric WHERE org_id = :org"),
            {"org": org},
        ).all()
        assert rows, "expected persisted ScrubMetric rows"
        names = {r.name for r in rows}
        assert "true_revenue" in names and "average_daily_balance" in names
        # The explanation invariant on disk: every row carries non-empty inputs.
        for r in rows:
            assert r.inputs, f"{r.name} persisted with empty inputs"
        # true_revenue stripped the MCA advance => 20000 organic.
        tr = next(r for r in rows if r.name == "true_revenue")
        assert Decimal(str(tr.value["value"])) == Decimal("20000.00")
    finally:
        session.execute(
            text("DELETE FROM scrub_metric WHERE org_id = :org"), {"org": org}
        )
        session.commit()
        session.close()


def _unused_silence_imports() -> None:
    _ = (datetime, timezone)
