"""§11 two-account merchant ground-truth fixture (synthetic, test-only, D-23).

REQ-6: the aggregated MerchantProfile nets inter-account transfers — aggregate revenue
EXCLUDES the inter-account transfer. ``TWO_ACCOUNT_MERCHANT`` is two CanonicalStatement-shaped
dicts for ONE merchant, where account B receives an inter-account transfer FROM account A.

The transfer credit on account B carries an "INTERNAL TRANSFER FROM" descriptor token so the
§3 true-revenue exclusion (``_TRANSFER_TOKENS`` in scrub/metrics.py) drops it — the credit is
own-account movement, not revenue. ``expected.aggregate_revenue`` is the sum of NON-transfer
credits only (the transfer is netted out), computed here in ``Decimal``.

DETERMINISM (D-15): all amounts/dates are hard-coded DATA; no wall-clock, no random.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

# Synthetic, well-formed-but-fake masked account numbers (NOT real accounts).
_ACCOUNT_A = "XXXXXX1001"
_ACCOUNT_B = "XXXXXX2002"


def _d(value: str) -> Decimal:
    return Decimal(value)


def _txn(day: date, raw_description: str, amount: Decimal) -> dict:
    return {
        "date": day,
        "type": "CREDIT" if amount > 0 else "DEBIT",
        "raw_description": raw_description,
        "amount": amount,
        "direction": "credit" if amount > 0 else "debit",
        "balance_after": None,
        "external_id": None,
        "ach_company_id": None,
    }


# Account A: two genuine revenue deposits, then an outbound transfer TO account B.
_ACCOUNT_A_TXNS = [
    _txn(date(2026, 3, 4), "CARD SETTLEMENT BATCH", _d("9000.00")),
    _txn(date(2026, 3, 12), "MOBILE DEPOSIT", _d("6000.00")),
    # Outbound own-account movement to account B (debit; not revenue either way).
    _txn(date(2026, 3, 20), "INTERNAL TRANSFER TO XXXXXX2002", _d("-5000.00")),
]

# Account B: one genuine revenue deposit + the inbound inter-account transfer FROM account A.
# The transfer credit MUST be excluded from aggregate revenue (own-account movement).
_TRANSFER_AMOUNT = _d("5000.00")
_ACCOUNT_B_TXNS = [
    _txn(date(2026, 3, 8), "CARD SETTLEMENT BATCH", _d("4000.00")),
    _txn(date(2026, 3, 20), "INTERNAL TRANSFER FROM XXXXXX1001", _TRANSFER_AMOUNT),
]


def _statement(account: str, txns: list[dict]) -> dict:
    return {
        "account": account,
        "period_start": date(2026, 3, 1),
        "period_end": date(2026, 3, 31),
        "transactions": txns,
    }


# Sum of NON-transfer credits across both accounts (the transfer is netted out):
#   A: 9000 + 6000 = 15000 ; B: 4000 ; transfer 5000 EXCLUDED -> aggregate 19000.00
_NON_TRANSFER_CREDITS = _d("9000.00") + _d("6000.00") + _d("4000.00")

TWO_ACCOUNT_MERCHANT: dict = {
    "merchant_legal_name": "Northwind Trading LLC",
    "statements": [
        _statement(_ACCOUNT_A, _ACCOUNT_A_TXNS),
        _statement(_ACCOUNT_B, _ACCOUNT_B_TXNS),
    ],
    "transfer_amount": _TRANSFER_AMOUNT,
    "expected": {
        # Aggregate revenue = Σ non-transfer credits only; the inter-account transfer is netted.
        "aggregate_revenue": _NON_TRANSFER_CREDITS,  # Decimal("19000.00")
        "transfer_excluded": _TRANSFER_AMOUNT,  # Decimal("5000.00")
    },
}
