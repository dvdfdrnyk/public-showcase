"""The SPEC req-15 selling-state acceptance assertions, WORKER side (10-16, Task 1).

Req 15's acceptance bar is FIVE automated tests, one per anchor "selling state". Two of the
five are owned by the Python worker (the parse/recon/fraud engines run here); the other three
(disqualification, duplicate_guard, multi_offer) are owned by the NestJS API and asserted in
``api/test/selling-states.e2e-spec.ts``. This module proves the two worker-owned states
against the EXACT engineered values in the 10-03 ``selling_states`` fixture corpus:

  (a) recon_failure — ``reconcile_month`` on the May injected-discrepancy fixture returns
      ``passed=False`` with the computed-vs-stated delta exactly ``-1250.00`` and the
      explanation-layer inputs {opening, credits, debits} visible (req 6/13 — "recon failure
      with the math visible").
  (b) fraud_flag — ``fraud_signals`` on the tampered-PDF-metadata fixture emits the named
      ``pdf_metadata_modified`` flag with its human-readable basis (req 8 — named flags,
      declarative voice).

Both run on the synthetic fixtures directly, so they need NO Java / opendataloader / DB. The
fixture corpus is the SINGLE source of the engineered numbers (D-23); these tests assert the
fixture's own ``expected`` block AND the live engine output agree, so a regression in either
the fixture or the engine fails here.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal

from app.fraud.signals import fraud_signals
from app.reconciliation.reconcile import reconcile_month
from app.schema.canonical import CanonicalTransaction
from tests.fixtures.selling_states import SELLING_STATES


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
# Selling state (a): reconciliation FAILURE with the math visible
# ---------------------------------------------------------------------------


def test_recon_failure_with_math() -> None:
    """The recon_failure fixture reconciles to FAIL with delta -1250.00 and inputs visible.

    This is selling state (a): the computed-vs-stated variance is surfaced WITH the math (the
    explanation-layer inputs {opening, credits, debits}), not a bare "failed" flag. The live
    ``reconcile_month`` output must agree with the fixture's own engineered ``expected`` block.
    """
    state = SELLING_STATES["recon_failure"]
    statement = state["statement"]
    expected = state["expected"]

    result = reconcile_month(
        statement["beginning_balance"],
        statement["ending_balance_stated"],
        _txns(statement),
    )

    # The selling state: FAIL, with the engineered numbers exactly.
    assert result["passed"] is False
    assert result["delta"] == Decimal("-1250.00")
    assert result["computed_closing"] == Decimal("39868.07")
    assert result["stated_closing"] == Decimal("41118.07")

    # The fixture's own declared expectation must agree with the live engine (no drift).
    assert result["passed"] == expected["passed"]
    assert result["delta"] == expected["delta"]
    assert result["computed_closing"] == expected["computed_closing"]
    assert result["stated_closing"] == expected["stated_closing"]
    # The fixture's recon-identity self-check reproduces the same delta.
    assert expected["recon_identity_delta"] == Decimal("-1250.00")

    # "The math visible" (req 13): the inputs {opening, credits, debits} are present and the
    # identity opening + credits - debits reproduces the computed closing exactly.
    inputs = result["inputs"]
    assert set(inputs) == {"opening", "credits", "debits"}
    assert inputs["opening"] == statement["beginning_balance"]
    assert (
        inputs["opening"] + inputs["credits"] - inputs["debits"]
        == result["computed_closing"]
    )
    # Every surfaced money value is a Decimal (the $0.01 gate stays exact, no float drift).
    for key in ("computed_closing", "stated_closing", "delta"):
        assert isinstance(result[key], Decimal)
    for key in ("opening", "credits", "debits"):
        assert isinstance(inputs[key], Decimal)


# ---------------------------------------------------------------------------
# Selling state (b): a fraud flag
# ---------------------------------------------------------------------------


def test_fraud_flag() -> None:
    """The fraud_flag fixture (tampered PDF metadata) emits the named pdf_metadata_modified flag.

    This is selling state (b): a NAMED flag (not a score) with a human-readable, declarative
    basis (req 8/14). The fixture engineers a PDF that was modified after the statement date by
    a PDF editor; ``fraud_signals`` must surface ``pdf_metadata_modified`` with the producer +
    modified-after-date basis.
    """
    state = SELLING_STATES["fraud_flag"]
    meta = state["statement_parse_metadata"]
    expected = state["expected"]

    flags = fraud_signals(
        statement_months=[],  # the gap check is irrelevant to this single-signal fixture
        recon_results=[{"passed": True}],
        parse_metadata=meta,
    )

    names = {f["name"] for f in flags}
    assert expected["fraud_flag"] in names  # "pdf_metadata_modified"

    flag = next(f for f in flags if f["name"] == expected["fraud_flag"])
    # The named-flag contract: name + human-readable detail + severity.
    assert flag["name"] == "pdf_metadata_modified"
    assert flag["severity"] == expected["severity"]  # "warning"
    # The detail carries the producer + modified-after-date basis (the explainable signal).
    assert "PDF Editor 6.1" in flag["detail"]
    assert "modified after statement date" in flag["detail"]
    # Declarative voice (req 14): no exclamation marks, no em dashes, no emoji.
    assert "!" not in flag["detail"]
    assert "—" not in flag["detail"]  # em dash
    assert flag["detail"].isascii()
