"""Tests for the per-month reconciliation gate + daily running-balance recompute (req 6).

Reconciliation is the SPEC's correctness backstop (D-09 — opendataloader exposes NO
per-element confidence, so the only trust gate is whether the extracted numbers add up).
These tests operate on the synthetic canonical fixtures (10-03) directly, so the pure
recon math needs NO Java / opendataloader / DB:

  - the clean fixture (March) reconciles to PASS within $0.01;
  - the injected-discrepancy fixture (May) reconciles to FAIL with delta exactly -1250.00;
  - the result dict carries the explanation-layer ``inputs`` {opening, credits, debits};
  - a constructed mid-month running-balance break is localized to the day it diverges;
  - all math is Decimal (no float drift) — the $0.01 tolerance stays exact.

The runner-integration test (persisting a ReconResult row) is DB-touching and SKIPS when
SUS_DATABASE_URL is unset; it inserts + drives its OWN deal/file/statement under a unique
org so it is robust against any leftover rows in the shared :5434 DB.
"""

from __future__ import annotations

import os
import uuid
from datetime import datetime, timezone
from decimal import Decimal

import pytest

from app.reconciliation.reconcile import reconcile_month
from app.reconciliation.running_balance import recompute_running
from app.schema.canonical import CanonicalTransaction
from tests.fixtures.synthetic_statements import (
    clean_statement,
    injected_discrepancy_statement,
)


def _txns(statement: dict) -> list[CanonicalTransaction]:
    """Build validated CanonicalTransaction objects from a fixture statement dict."""
    return [
        CanonicalTransaction(
            date=t["date"].date() if isinstance(t["date"], datetime) else t["date"],
            type=t["type"],
            raw_description=t["raw_description"],
            amount=t["amount"],
            direction=t["direction"],
            balance_after=t.get("balance_after"),
            external_id=t.get("external_id"),
            ach_company_id=t.get("ach_company_id"),
        )
        for t in statement["transactions"]
    ]


# ---------------------------------------------------------------------------
# reconcile_month — the $0.01 correctness gate
# ---------------------------------------------------------------------------


def test_clean_statement_reconciles_pass() -> None:
    """A known-good statement reconciles to PASS within $0.01."""
    stmt = clean_statement("March")
    result = reconcile_month(
        stmt["beginning_balance"], stmt["ending_balance_stated"], _txns(stmt)
    )
    assert result["passed"] is True
    assert abs(result["delta"]) <= Decimal("0.01")
    assert result["computed_closing"] == stmt["ending_balance_stated"]
    assert result["stated_closing"] == stmt["ending_balance_stated"]


def test_injected_discrepancy_fails_with_minus_1250_delta() -> None:
    """The May fixture: computed 39,868.07 vs stated 41,118.07 -> delta exactly -1250.00."""
    stmt = injected_discrepancy_statement()
    result = reconcile_month(
        stmt["beginning_balance"], stmt["ending_balance_stated"], _txns(stmt)
    )
    assert result["passed"] is False
    assert result["computed_closing"] == Decimal("39868.07")
    assert result["stated_closing"] == Decimal("41118.07")
    assert result["delta"] == Decimal("-1250.00")
    # The fixture's own self-declared expectation must agree with the gate.
    assert result["delta"] == stmt["expected_delta"]


def test_result_carries_explanation_inputs() -> None:
    """The result exposes inputs {opening, credits, debits} for the explanation layer (req 13)."""
    stmt = clean_statement("April")
    result = reconcile_month(
        stmt["beginning_balance"], stmt["ending_balance_stated"], _txns(stmt)
    )
    inputs = result["inputs"]
    assert set(inputs) == {"opening", "credits", "debits"}
    assert inputs["opening"] == stmt["beginning_balance"]
    # opening + credits - debits must reproduce the computed closing exactly.
    assert (
        inputs["opening"] + inputs["credits"] - inputs["debits"]
        == result["computed_closing"]
    )
    # credits/debits are the absolute magnitudes (debits stored positive in the inputs view).
    assert inputs["credits"] > 0
    assert inputs["debits"] > 0


def test_all_decimal_no_float() -> None:
    """Every money value in the result is a Decimal (no float drift in the $0.01 gate)."""
    stmt = injected_discrepancy_statement()
    result = reconcile_month(
        stmt["beginning_balance"], stmt["ending_balance_stated"], _txns(stmt)
    )
    for key in ("computed_closing", "stated_closing", "delta"):
        assert isinstance(result[key], Decimal), f"{key} must be Decimal"
    for key in ("opening", "credits", "debits"):
        assert isinstance(result["inputs"][key], Decimal)


def test_exactly_one_cent_passes_two_cents_fails() -> None:
    """The $0.01 tolerance is INCLUSIVE: a 1-cent delta passes, 2 cents fails."""
    opening = Decimal("100.00")
    txns = [
        CanonicalTransaction(
            date=datetime(2026, 3, 2).date(),
            type="DEP",
            raw_description="DEPOSIT",
            amount=Decimal("50.00"),
            direction="credit",
        )
    ]
    # computed = 150.00; stated 150.01 -> delta -0.01 -> PASS (boundary inclusive).
    one_cent = reconcile_month(opening, Decimal("150.01"), txns)
    assert one_cent["passed"] is True
    assert one_cent["delta"] == Decimal("-0.01")
    # stated 150.02 -> delta -0.02 -> FAIL.
    two_cents = reconcile_month(opening, Decimal("150.02"), txns)
    assert two_cents["passed"] is False
    assert two_cents["delta"] == Decimal("-0.02")


# ---------------------------------------------------------------------------
# recompute_running — daily running-balance break localization
# ---------------------------------------------------------------------------


def test_running_balance_clean_no_break() -> None:
    """When every printed balance matches the carry-forward, no break is localized."""
    stmt = clean_statement("March")
    txns = _txns(stmt)
    printed = {t.date: t.balance_after for t in txns}
    result = recompute_running(stmt["beginning_balance"], txns, printed)
    assert result["first_break"] is None
    assert all(day["matches"] for day in result["days"])


def test_running_balance_localizes_first_divergent_day() -> None:
    """A printed balance that diverges from the recompute is localized to its exact day."""
    stmt = clean_statement("March")
    txns = _txns(stmt)
    printed = {t.date: t.balance_after for t in txns}
    # Corrupt the printed running balance on the THIRD transaction's day (a mid-month break).
    break_day = txns[2].date
    printed[break_day] = txns[2].balance_after + Decimal("500.00")
    result = recompute_running(stmt["beginning_balance"], txns, printed)
    assert result["first_break"] == break_day
    # Days before the break still match; the break day does not.
    by_day = {d["day"]: d for d in result["days"]}
    assert by_day[txns[0].date]["matches"] is True
    assert by_day[break_day]["matches"] is False


def test_running_balance_skips_days_with_no_printed_balance() -> None:
    """Days with no printed running balance are compared as carry-forward only (no false break)."""
    stmt = clean_statement("April")
    txns = _txns(stmt)
    # Provide NO printed balances at all: recompute should run clean (nothing to diverge from).
    result = recompute_running(stmt["beginning_balance"], txns, printed_balances={})
    assert result["first_break"] is None
    # The final carried balance equals opening + sum(signed amounts).
    expected_final = stmt["beginning_balance"] + sum(
        (t.amount for t in txns), Decimal("0")
    )
    assert result["days"][-1]["computed"] == expected_final


# ---------------------------------------------------------------------------
# Runner integration: a persisted ReconResult row (DB-touching; skips w/o the SUS DB)
# ---------------------------------------------------------------------------

pytestmark_db = pytest.mark.skipif(
    not os.environ.get("SUS_DATABASE_URL"),
    reason="SUS_DATABASE_URL unset — requires the dedicated SUS Postgres on :5434",
)


@pytestmark_db
def test_runner_persists_recon_result_for_a_statement() -> None:
    """reconcile_and_store writes a ReconResult row (org-scoped) for a persisted statement."""
    from sqlalchemy import text

    from app.db.session import get_sessionmaker
    from app.jobs.runner import reconcile_and_store
    from app.schema.canonical import CanonicalStatement, ParseMetadata

    run = uuid.uuid4().hex[:10]
    org = f"org_recon_{run}"
    deal = f"deal_recon_{run}"
    stmt_fix = injected_discrepancy_statement()

    canonical = CanonicalStatement(
        account=stmt_fix["account"],
        period_start=stmt_fix["period_start"].date(),
        period_end=stmt_fix["period_end"].date(),
        beginning_balance=stmt_fix["beginning_balance"],
        ending_balance_stated=stmt_fix["ending_balance_stated"],
        bank_guess=stmt_fix["bank_guess"],
        is_scanned=stmt_fix["is_scanned"],
        transactions=_txns(stmt_fix),
        parse_metadata=ParseMetadata(**stmt_fix["parse_metadata"]),
    )

    Session = get_sessionmaker()
    session = Session()
    statement_id = str(uuid.uuid4())
    try:
        # Insert a minimal statement row this recon result can reference (FK is logical only).
        session.execute(
            text(
                """
                INSERT INTO statement
                  (id, org_id, deal_id, deal_file_id, account, period_start, period_end,
                   beginning_balance, ending_balance_stated, bank_guess, is_scanned,
                   parse_metadata, created_at)
                VALUES
                  (:id, :org, :deal, :file, :account, :ps, :pe, :bb, :eb, :bank, :scanned,
                   CAST(:meta AS jsonb), now())
                """
            ),
            {
                "id": statement_id,
                "org": org,
                "deal": deal,
                "file": f"file_{run}",
                "account": canonical.account,
                "ps": canonical.period_start,
                "pe": canonical.period_end,
                "bb": canonical.beginning_balance,
                "eb": canonical.ending_balance_stated,
                "bank": canonical.bank_guess,
                "scanned": canonical.is_scanned,
                "meta": "{}",
            },
        )
        session.commit()

        result = reconcile_and_store(
            session,
            org_id=org,
            deal_id=deal,
            statement_id=statement_id,
            canonical=canonical,
        )
        assert result["passed"] is False
        assert result["delta"] == Decimal("-1250.00")

        # reconcile_and_store STAGES the write (caller commits, matching persist_statement);
        # flush so the textual SELECT below sees the pending ReconResult row.
        session.flush()

        row = session.execute(
            text(
                """SELECT computed_closing, stated_closing, delta, passed, inputs
                   FROM recon_result WHERE statement_id = :sid"""
            ),
            {"sid": statement_id},
        ).first()
        assert row is not None
        assert Decimal(str(row.computed_closing)) == Decimal("39868.07")
        assert Decimal(str(row.delta)) == Decimal("-1250.00")
        assert row.passed is False
        assert set(row.inputs) == {"opening", "credits", "debits"}
    finally:
        session.execute(
            text("DELETE FROM recon_result WHERE org_id = :org"), {"org": org}
        )
        session.execute(text("DELETE FROM statement WHERE org_id = :org"), {"org": org})
        session.commit()
        session.close()
