"""§8 non-MCA obligation ground-truth fixtures (synthetic, test-only, D-23).

REQ-2: descriptor-based classification of each non-MCA recurring obligation category
(payroll, lease/rent, EFTPS tax, insurance, SaaS subscription, term-loan payment) plus a
DSCR proxy = total identifiable fixed obligations / true monthly revenue.

The classification key is the DESCRIPTOR TOKEN, NEVER the dollar amount (the funder-signature
token-dictionary pattern from positions/detect.py, D-12). Each seeded debit carries a
descriptor token that the plan-04 classifier matches into exactly one category.

``expected.dscr_proxy`` is the seeded fixed-obligations / revenue ratio, computed here in
``Decimal`` and quantized to 4 places so the worker test asserts ``computed == expected``
within the deterministic tolerance. All money is ``Decimal``; all descriptors synthetic.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal


def _d(value: str) -> Decimal:
    return Decimal(value)


# Deterministic period date carried as DATA (no wall-clock). The §8 compute is a pure function
# over the transaction list; the period is an input the fixture pins.
_PERIOD_START = date(2026, 3, 1)
_PERIOD_END = date(2026, 3, 31)

# Known TRUE monthly revenue for this fixture merchant (the §3 output the DSCR divides into).
_TRUE_MONTHLY_REVENUE = _d("60000.00")


# One synthetic debit per §8 category. `category` is the expected classification bucket;
# `token` is the descriptor substring the plan-04 token-dictionary classifier keys on (the
# amount is NEVER a match key). Amounts are deliberately varied to prove amount is not the key.
_OBLIGATION_DEBITS: list[dict] = [
    {
        "date": date(2026, 3, 3),
        "type": "DIRECTDEBIT",
        "raw_description": "ACH DEBIT GUSTO PAYROLL RUN",
        "amount": _d("-8200.00"),
        "direction": "debit",
        "category": "payroll",
        "token": "PAYROLL",
    },
    {
        "date": date(2026, 3, 5),
        "type": "DEBIT",
        "raw_description": "COMMERCIAL LEASE RENT - SUITE 200",
        "amount": _d("-4500.00"),
        "direction": "debit",
        "category": "lease",
        "token": "LEASE",
    },
    {
        "date": date(2026, 3, 12),
        "type": "DIRECTDEBIT",
        "raw_description": "EFTPS TAX PAYMENT US TREASURY",
        "amount": _d("-3100.00"),
        "direction": "debit",
        "category": "tax",
        "token": "EFTPS",
    },
    {
        "date": date(2026, 3, 15),
        "type": "DIRECTDEBIT",
        "raw_description": "ACH DEBIT HARTFORD BUSINESS INSURANCE PREMIUM",
        "amount": _d("-1250.00"),
        "direction": "debit",
        "category": "insurance",
        "token": "INSURANCE",
    },
    {
        "date": date(2026, 3, 18),
        "type": "DEBIT",
        "raw_description": "SOFTWARE SUBSCRIPTION SAAS MONTHLY",
        "amount": _d("-640.00"),
        "direction": "debit",
        "category": "saas",
        "token": "SUBSCRIPTION",
    },
    {
        "date": date(2026, 3, 22),
        "type": "DIRECTDEBIT",
        "raw_description": "TERM LOAN PAYMENT COMMERCIAL NOTE",
        "amount": _d("-2310.00"),
        "direction": "debit",
        "category": "term_loan",
        "token": "TERM LOAN",
    },
]


def _total_fixed_obligations() -> Decimal:
    """Sum of the absolute seeded obligation amounts (the DSCR numerator)."""
    return sum((abs(o["amount"]) for o in _OBLIGATION_DEBITS), Decimal("0"))


def _dscr_proxy() -> Decimal:
    """fixed_obligations / true_monthly_revenue, quantized to 4 places (the §8 DSCR proxy)."""
    return (_total_fixed_obligations() / _TRUE_MONTHLY_REVENUE).quantize(Decimal("0.0001"))


# `OBLIGATIONS_ONE_PER_CATEGORY` — one debit per §8 category + the known true monthly revenue,
# so the plan-04 test asserts each debit classifies into its bucket and dscr_proxy == expected.
OBLIGATIONS_ONE_PER_CATEGORY: dict = {
    "period_start": _PERIOD_START,
    "period_end": _PERIOD_END,
    "true_monthly_revenue": _TRUE_MONTHLY_REVENUE,
    # The seeded debits the classifier runs over (token is the match key, amount never is).
    "obligations": _OBLIGATION_DEBITS,
    "expected": {
        # Each category must be classified from its descriptor token.
        "categories": {o["category"]: o["token"] for o in _OBLIGATION_DEBITS},
        "fixed_obligations_total": _total_fixed_obligations(),  # Decimal("20000.00")
        "dscr_proxy": _dscr_proxy(),  # Decimal("0.3333")
    },
}
