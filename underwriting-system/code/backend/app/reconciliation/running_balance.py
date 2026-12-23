"""Daily running-balance recomputation + mid-month break localization (req 6).

The per-month identity (reconcile.py) catches a statement whose totals don't add up. The
running-balance recompute is the FINER gate: where a statement PRINTS a daily running
balance (the ``balance_after`` column), we walk the transactions in order, carry the
balance forward day by day, and compare the recompute to the printed figure. The FIRST day
the two diverge LOCALIZES a mid-month extraction break (10-RESEARCH MCA Domain Reference) —
turning "this month doesn't reconcile" into "the extraction broke on this specific day",
which is the explainable signal a reviewer acts on.

Carry-forward semantics: each transaction's signed ``amount`` (OFX — credit positive, debit
negative) is added to the running balance in transaction order. A transaction with NO
printed ``balance_after`` (and a day with no printed balance in ``printed_balances``) is
NOT a divergence — we only flag a day where a printed figure exists AND disagrees with the
recompute beyond the $0.01 tolerance. All money is ``Decimal`` (no float drift).
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Iterable, Mapping, Protocol

# Reuse the per-month tolerance so the running-balance gate and the monthly gate agree.
from app.reconciliation.reconcile import TOLERANCE


class _DatedSigned(Protocol):
    """The attributes the recompute needs: a transaction date, signed amount, printed balance."""

    date: date
    amount: Decimal
    balance_after: Decimal | None


def recompute_running(
    opening: Decimal,
    txns_in_order: Iterable[_DatedSigned],
    printed_balances: Mapping[date, Decimal | None] | None = None,
) -> dict:
    """Recompute the daily running balance and localize the first divergent printed day.

    Args:
        opening: the beginning balance to carry forward from (Decimal).
        txns_in_order: the month's transactions in statement (reading) order; each carries
            a signed ``amount`` and an optional printed ``balance_after``.
        printed_balances: optional explicit {date: printed_running_balance} map. When a
            date is present here it OVERRIDES the per-transaction ``balance_after`` as the
            printed figure to compare against (lets a caller supply a separately-extracted
            running-balance column). When omitted, each transaction's own ``balance_after``
            is used as the printed figure.

    Returns:
        ``{"days": [...], "first_break": date | None}`` where each ``days`` entry is::

            {"day": date, "computed": Decimal, "printed": Decimal | None, "matches": bool}

        ``first_break`` is the date of the FIRST day whose printed figure diverges from the
        recompute beyond $0.01, or ``None`` when every printed figure matches (or none was
        printed). ``matches`` is ``True`` for any day with no printed figure to compare.
    """
    printed_balances = printed_balances or {}
    bal = opening
    days: list[dict] = []
    first_break: date | None = None

    for txn in txns_in_order:
        bal += txn.amount  # signed; debits negative
        # Prefer an explicit printed_balances entry; else the transaction's own balance_after.
        if txn.date in printed_balances:
            printed = printed_balances[txn.date]
        else:
            printed = txn.balance_after

        if printed is None:
            matches = True  # nothing printed to compare against -> not a divergence
        else:
            matches = abs(bal - printed) <= TOLERANCE
            if not matches and first_break is None:
                first_break = txn.date

        days.append(
            {"day": txn.date, "computed": bal, "printed": printed, "matches": matches}
        )

    return {"days": days, "first_break": first_break}
