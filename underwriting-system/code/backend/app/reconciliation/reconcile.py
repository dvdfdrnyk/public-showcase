"""Per-month reconciliation gate (req 6) — the SPEC's correctness backstop (D-09).

opendataloader exposes NO per-element confidence (D-09), so the ONLY trust gate on a
parsed statement is whether the extracted numbers add up. The MCA-domain identity
(10-RESEARCH MCA Domain Reference / Code Examples):

    reconciled_pass  ⟺  | opening + Σ(credits) − Σ(debits) − stated_closing | ≤ $0.01

with the OFX sign convention (a CREDIT amount is positive, a DEBIT amount is negative, so
``credits`` sums the positive amounts and ``debits`` sums the magnitudes of the negative
amounts). The $0.01 tolerance is INCLUSIVE.

Every number exposes its inputs (the explanation invariant, req 13): the returned dict
carries an ``inputs`` block {opening, credits, debits} so a reviewer can see HOW the
computed closing was derived — and, on a FAIL, the computed-vs-stated delta is the
selling-state-(a) surface ("recon failure with the math visible").

All money is ``Decimal`` end-to-end (never float) so the $0.01 boundary is exact — no
float-rounding drift can flip a pass/fail near the tolerance edge.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Iterable, Protocol

# The exact reconciliation tolerance (req 6). Inclusive: |delta| <= TOLERANCE passes.
TOLERANCE = Decimal("0.01")


class _Signed(Protocol):
    """The single attribute reconciliation needs off a transaction: a signed Decimal amount."""

    amount: Decimal


def reconcile_month(
    opening: Decimal,
    stated_closing: Decimal,
    txns: Iterable[_Signed],
) -> dict:
    """Reconcile one statement month at the $0.01 tolerance; return the explainable result.

    Args:
        opening: the beginning balance (Decimal).
        stated_closing: the ending balance the statement PRINTS (Decimal).
        txns: the canonical transactions for the month; each carries a SIGNED ``amount``
            (OFX convention — credit positive, debit negative).

    Returns:
        A dict carrying the verdict AND its explanation-layer inputs::

            {
              "computed_closing": Decimal,   # opening + credits − debits
              "stated_closing":   Decimal,   # what the statement printed
              "delta":            Decimal,   # computed − stated (negative => stated too high)
              "passed":           bool,      # |delta| <= $0.01
              "inputs": {"opening": Decimal, "credits": Decimal, "debits": Decimal},
            }

        ``credits`` and ``debits`` are positive MAGNITUDES (the explanation view); the
        identity ``opening + credits − debits == computed_closing`` always holds.
    """
    txns = list(txns)
    credits = sum((t.amount for t in txns if t.amount > 0), Decimal("0"))
    # debits stored negative (OFX); sum their magnitudes for the explanation view.
    debits = sum((-t.amount for t in txns if t.amount < 0), Decimal("0"))
    computed_closing = opening + credits - debits
    delta = computed_closing - stated_closing
    return {
        "computed_closing": computed_closing,
        "stated_closing": stated_closing,
        "delta": delta,
        "passed": abs(delta) <= TOLERANCE,
        "inputs": {"opening": opening, "credits": credits, "debits": debits},
    }
