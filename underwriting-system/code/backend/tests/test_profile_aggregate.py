"""§11 worker-side per-account assembly + two-account netting (Plan 10.5-07, Task 3 -- REQ-6).

This is the WORKER half of REQ-6 (the api half is api/test/merchant-profile.spec.ts): the
per-account scrub is computed per account, then aggregated per merchant with inter-account
transfers NETTED OUT. The per-account ``true_revenue`` already excludes transfer-token credits
(``_TRANSFER_TOKENS`` in scrub/metrics.py), so the aggregate revenue is the SUM of the per-account
true_revenue figures -- the inter-account transfer is NEVER re-summed from raw credits (Pitfall 5).

Runs against the synthetic ``TWO_ACCOUNT_MERCHANT`` ground-truth fixture (D-23): account B receives
an INTERNAL TRANSFER FROM account A; the aggregate revenue must EXCLUDE that transfer.

DETERMINISM (D-15): pure Decimal arithmetic over the fixture data; no wall-clock, no random; a
repeated run yields the identical aggregate.
"""

from __future__ import annotations

from decimal import Decimal

from app.scrub.metrics import true_revenue
from app.schema.canonical import CanonicalTransaction
from tests.fixtures.multi_account import TWO_ACCOUNT_MERCHANT


def _txns(statement: dict) -> list[CanonicalTransaction]:
    """Build validated CanonicalTransaction objects from a fixture statement dict."""
    return [
        CanonicalTransaction(
            date=t["date"],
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


def _per_account_true_revenue() -> list[Decimal]:
    """Compute the transfer-net true_revenue for EACH account independently."""
    return [true_revenue(_txns(s))[0] for s in TWO_ACCOUNT_MERCHANT["statements"]]


def _aggregate_revenue() -> Decimal:
    """Aggregate per-merchant revenue = SUM of the per-account transfer-net true_revenue."""
    return sum(_per_account_true_revenue(), Decimal("0"))


def test_per_account_true_revenue_is_transfer_net() -> None:
    """Each per-account true_revenue already excludes the transfer-token credit.

    Account A: 9000 + 6000 genuine deposits, plus a -5000 OUTBOUND transfer (a debit, never
    revenue) -> 15000.00. Account B: 4000 genuine deposit + a 5000 INBOUND inter-account transfer
    (a credit, but a transfer token -> excluded from revenue) -> 4000.00.
    """
    per_account = _per_account_true_revenue()
    assert per_account[0] == Decimal("15000.00")  # account A
    assert per_account[1] == Decimal("4000.00")  # account B (the 5000 transfer is excluded)


def test_aggregate_revenue_nets_the_inter_account_transfer() -> None:
    """The aggregate revenue EXCLUDES the inter-account transfer (REQ-6 acceptance).

    aggregate = 15000 + 4000 = 19000.00 ; the 5000 inter-account transfer is NETTED OUT (it was
    already excluded from each per-account true_revenue, never re-summed from raw credits).
    """
    aggregate = _aggregate_revenue()
    expected = TWO_ACCOUNT_MERCHANT["expected"]["aggregate_revenue"]
    assert aggregate == expected  # Decimal("19000.00")

    # the transfer is NOT added back into revenue.
    transfer = TWO_ACCOUNT_MERCHANT["expected"]["transfer_excluded"]
    assert aggregate != expected + transfer
    assert transfer == Decimal("5000.00")


def test_aggregate_revenue_is_deterministic() -> None:
    """Identical inputs produce an identical aggregate (D-15 reproducibility)."""
    assert _aggregate_revenue() == _aggregate_revenue()
