"""§12 funding-capacity ground-truth fixtures (synthetic, test-only, D-23).

REQ-7: deterministic capacity on the profile (generic) and per-lender. ``CAPACITY_KNOWN``
seeds a known true monthly revenue, a known existing MCA burden (a detected position's
``estimated_burden``), and a lender with a known advance multiple / floors. ``expected``
records the deterministic formula outputs:

    supportable_advance band = revenue x (low_mult, high_mult)
    residual_payment_capacity = estimated_capacity - existing_mca_burden
    per-lender headroom = merchant_value vs lender_floor

A second variant (``CAPACITY_HOLDBACK_UNAVAILABLE``) is identical except card-settlement
volume is NOT isolable, so holdback capacity is ``unavailable`` (D-08 — no guess; the
provenance tag is set rather than a fabricated number).

DETERMINISM (D-15): all money is ``Decimal``; every figure is computed here so the worker /
matcher test asserts ``computed == expected``. No wall-clock, no random.
"""

from __future__ import annotations

from decimal import Decimal


def _d(value: str) -> Decimal:
    return Decimal(value)


# --- Known inputs -----------------------------------------------------------
_TRUE_MONTHLY_REVENUE = _d("60000.00")
# Existing MCA burden = a detected position's estimated monthly burden (positions/detect.py).
_EXISTING_MCA_BURDEN = _d("13200.00")
# House-default generic band (illustrative 0.8x - 1.5x; configurable, CONTEXT A4).
_LOW_MULT = _d("0.8")
_HIGH_MULT = _d("1.5")
# A known per-lender advance multiple + floors (extends the 10-10 structured criteria, D-07).
_LENDER_ADVANCE_MULTIPLE = _d("1.2")
_LENDER_MIN_MONTHLY_REVENUE = _d("40000.00")
_LENDER_MIN_AVERAGE_DAILY_BALANCE = _d("5000.00")

# Known average daily balance (the §5 output the per-lender balance-floor headroom compares).
_AVERAGE_DAILY_BALANCE = _d("12000.00")
# Isolable card-settlement monthly volume (the §4 output holdback capacity derives from).
_CARD_SETTLEMENT_VOLUME = _d("28000.00")


def _supportable_advance() -> tuple[Decimal, Decimal]:
    low = (_TRUE_MONTHLY_REVENUE * _LOW_MULT).quantize(Decimal("0.01"))
    high = (_TRUE_MONTHLY_REVENUE * _HIGH_MULT).quantize(Decimal("0.01"))
    return low, high


def _per_lender_supportable_advance() -> Decimal:
    return (_TRUE_MONTHLY_REVENUE * _LENDER_ADVANCE_MULTIPLE).quantize(Decimal("0.01"))


def _residual_payment_capacity() -> Decimal:
    # estimated_capacity = the high end of the generic band, minus the existing burden.
    _, high = _supportable_advance()
    return (high - _EXISTING_MCA_BURDEN).quantize(Decimal("0.01"))


_LOW, _HIGH = _supportable_advance()

CAPACITY_KNOWN: dict = {
    "true_monthly_revenue": _TRUE_MONTHLY_REVENUE,
    "average_daily_balance": _AVERAGE_DAILY_BALANCE,
    "existing_mca_burden": _EXISTING_MCA_BURDEN,
    "card_settlement_volume": _CARD_SETTLEMENT_VOLUME,  # isolable -> holdback computable
    "house_band": {"low_multiple": _LOW_MULT, "high_multiple": _HIGH_MULT},
    "lender": {
        "advance_multiple": _LENDER_ADVANCE_MULTIPLE,
        "min_monthly_revenue": _LENDER_MIN_MONTHLY_REVENUE,
        "min_average_daily_balance": _LENDER_MIN_AVERAGE_DAILY_BALANCE,
    },
    "expected": {
        # Generic (worker-side) supportable-advance band: 48,000.00 - 90,000.00.
        "supportable_advance_band": {"low": _LOW, "high": _HIGH},
        # Residual payment capacity = high band - existing burden: 90,000 - 13,200 = 76,800.00.
        "residual_payment_capacity": _residual_payment_capacity(),
        # Holdback capacity is computable here because card-settlement volume is isolable (D-08).
        "holdback_provenance": "computed",
        # Per-lender (api-side) supportable advance: 60,000 x 1.2 = 72,000.00.
        "per_lender_supportable_advance": _per_lender_supportable_advance(),
        # Per-lender headroom: merchant value clears both floors (revenue + ADB above min).
        "per_lender_clears_floors": True,
    },
}


# --- Variant: card-settlement volume NOT isolable -> holdback unavailable (D-08) -----
CAPACITY_HOLDBACK_UNAVAILABLE: dict = {
    "true_monthly_revenue": _TRUE_MONTHLY_REVENUE,
    "average_daily_balance": _AVERAGE_DAILY_BALANCE,
    "existing_mca_burden": _EXISTING_MCA_BURDEN,
    # Card-settlement volume is NOT isolable from the deposit stream here.
    "card_settlement_volume": None,
    "house_band": {"low_multiple": _LOW_MULT, "high_multiple": _HIGH_MULT},
    "lender": {
        "advance_multiple": _LENDER_ADVANCE_MULTIPLE,
        "min_monthly_revenue": _LENDER_MIN_MONTHLY_REVENUE,
        "min_average_daily_balance": _LENDER_MIN_AVERAGE_DAILY_BALANCE,
    },
    "expected": {
        # The advance band + residual still compute (they do not depend on card volume).
        "supportable_advance_band": {"low": _LOW, "high": _HIGH},
        "residual_payment_capacity": _residual_payment_capacity(),
        # Holdback is marked unavailable via the provenance tag -- NO guessed number (D-08).
        "holdback_provenance": "unavailable",
        "per_lender_supportable_advance": _per_lender_supportable_advance(),
        "per_lender_clears_floors": True,
    },
}
