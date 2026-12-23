"""§12 generic funding-capacity -- pure Decimal, deterministic, carrying inputs (REQ-7, D-08/09/10).

Three generic (profile-side, not per-lender) capacity functions:

    supportable_advance(revenue, low_mult, high_mult) -> ((low, high), inputs)
        The supportable advance band = true monthly revenue x the house band. When the multiples
        are omitted they default by READING ``HOUSE_ADVANCE_BAND_LOW`` / ``HOUSE_ADVANCE_BAND_HIGH``
        from the single worker config module ``scrub.capacity_config`` (D-10). The numbers are NOT
        inlined here and the band is NOT redefined here.

    residual_payment_capacity(estimated_capacity, existing_mca_burden) -> (residual, inputs)
        The capacity left after the merchant's existing MCA burden (the sum of each detected
        position's ``estimated_burden`` from positions/detect.py).

    holdback_capacity(card_settlement_volume) -> (value | None, inputs)
        Holdback capacity from card-settlement volume WHEN that volume is isolable (§4 separates
        card settlement). When it is NOT isolable the value is None and the inputs mark it
        ``unavailable`` -- NO guessed number (D-08). The aggregate layer (plan 10.5-07) sets the
        provenance tag on the profile from this signal.

All math is pure Decimal (``quantize(Decimal("0.01"))``); no wall-clock, no random -- identical
inputs always produce an identical estimate (determinism, D-15). Every function returns
``(value, inputs)`` so the explanation layer wraps it into a MetricRecord.
"""

from __future__ import annotations

from decimal import Decimal

from app.scrub import capacity_config

# The holdback fraction of card-settlement volume a typical split-funding holdback can support
# (PROVISIONAL, illustrative). It is a generic profile-side estimate; the per-lender holdback
# terms live api-side. Kept local to the holdback computation; it is not the §12 advance band.
_HOLDBACK_FRACTION = Decimal("0.15")


def supportable_advance(
    true_monthly_revenue: Decimal,
    low_mult: Decimal | None = None,
    high_mult: Decimal | None = None,
) -> tuple[tuple[Decimal, Decimal], dict]:
    """Supportable advance band = revenue x (low, high). Defaults read the config band (D-10).

    When ``low_mult`` / ``high_mult`` are omitted they default to ``HOUSE_ADVANCE_BAND_LOW`` /
    ``HOUSE_ADVANCE_BAND_HIGH`` read from ``scrub.capacity_config`` (the single worker home); the
    module is referenced at call time so a monkeypatch / config change flows through. Returns
    ``((low, high), inputs)`` with both multiples in the inputs (the explanation invariant).
    """
    low_multiple = low_mult if low_mult is not None else capacity_config.HOUSE_ADVANCE_BAND_LOW
    high_multiple = high_mult if high_mult is not None else capacity_config.HOUSE_ADVANCE_BAND_HIGH

    low = (true_monthly_revenue * low_multiple).quantize(Decimal("0.01"))
    high = (true_monthly_revenue * high_multiple).quantize(Decimal("0.01"))
    inputs = {
        "true_monthly_revenue": str(true_monthly_revenue),
        "low_multiple": str(low_multiple),
        "high_multiple": str(high_multiple),
        "band_source": "scrub.capacity_config",
    }
    return (low, high), inputs


def residual_payment_capacity(
    estimated_capacity: Decimal, existing_mca_burden: Decimal
) -> tuple[Decimal, dict]:
    """Residual payment capacity = estimated_capacity - existing_mca_burden (REQ-7).

    ``existing_mca_burden`` is the sum of each detected position's ``estimated_burden``
    (positions/detect.py). Returns ``(residual, inputs)`` carrying both operands.
    """
    residual = (estimated_capacity - existing_mca_burden).quantize(Decimal("0.01"))
    return residual, {
        "estimated_capacity": str(estimated_capacity),
        "existing_mca_burden": str(existing_mca_burden),
    }


def holdback_capacity(
    card_settlement_volume: Decimal | None,
) -> tuple[Decimal | None, dict]:
    """Holdback capacity from card-settlement volume; marked unavailable when not isolable (D-08).

    When ``card_settlement_volume`` is isolable (not None) the value is volume x the holdback
    fraction and the provenance is ``computed``. When it is None (card settlement not isolable
    from the deposit stream) the value is None and the provenance is ``unavailable`` -- NO guessed
    number. Returns ``(value | None, inputs)``; the aggregate layer (plan 10.5-07) applies the
    provenance tag to the profile from this signal.
    """
    if card_settlement_volume is None:
        return None, {
            "card_settlement_volume": None,
            "provenance": "unavailable",
            "note": "card-settlement volume not isolable; holdback capacity not estimated",
        }
    value = (card_settlement_volume * _HOLDBACK_FRACTION).quantize(Decimal("0.01"))
    return value, {
        "card_settlement_volume": str(card_settlement_volume),
        "holdback_fraction": str(_HOLDBACK_FRACTION),
        "provenance": "computed",
    }
