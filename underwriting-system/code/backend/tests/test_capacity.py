"""Tests for the §12 generic funding-capacity functions (REQ-7, D-08, D-09, D-10).

§12-generic computes a deterministic supportable-advance band (true monthly revenue x a
configurable house band), a residual payment capacity (capacity - existing MCA burden), and a
holdback capacity that is marked UNAVAILABLE when card-settlement volume is not isolable (D-08 --
no guess). All math is pure Decimal carrying its explanation inputs.

The house default band has EXACTLY ONE worker-tier home: ``app.scrub.capacity_config`` (D-10).
``capacity.py`` READS the band from there; it does not redefine it. The band-source test proves
this by monkeypatching the config module and observing the default band change on the fixture.

Pure-function tests over the synthetic ground-truth fixture (10.5-01); no DB / Java.
"""

from __future__ import annotations

from decimal import Decimal

from app.scrub import capacity_config
from app.scrub.capacity import (
    holdback_capacity,
    residual_payment_capacity,
    supportable_advance,
)
from tests.fixtures.capacity_fixtures import (
    CAPACITY_HOLDBACK_UNAVAILABLE,
    CAPACITY_KNOWN,
)


# ---------------------------------------------------------------------------
# Test 1: supportable_advance == (revenue*low, revenue*high), default band from config
# ---------------------------------------------------------------------------


def test_supportable_advance_matches_band_computation() -> None:
    """supportable_advance(revenue) defaults to the config band and matches the seeded band."""
    revenue = CAPACITY_KNOWN["true_monthly_revenue"]
    expected = CAPACITY_KNOWN["expected"]["supportable_advance_band"]

    (low, high), inputs = supportable_advance(revenue)
    assert low == expected["low"]
    assert high == expected["high"]
    assert isinstance(low, Decimal) and isinstance(high, Decimal)
    # The inputs carry BOTH multiples actually used (the explanation invariant).
    assert inputs["low_multiple"] == str(capacity_config.HOUSE_ADVANCE_BAND_LOW)
    assert inputs["high_multiple"] == str(capacity_config.HOUSE_ADVANCE_BAND_HIGH)
    assert inputs["true_monthly_revenue"] == str(revenue)


def test_supportable_advance_explicit_multiples_override_default() -> None:
    """Explicit multiples are used verbatim (the config default applies only when omitted)."""
    (low, high), inputs = supportable_advance(
        Decimal("60000.00"), low_mult=Decimal("1.0"), high_mult=Decimal("2.0")
    )
    assert low == Decimal("60000.00")
    assert high == Decimal("120000.00")
    assert inputs["low_multiple"] == "1.0"
    assert inputs["high_multiple"] == "2.0"


# ---------------------------------------------------------------------------
# Test 2: residual_payment_capacity == capacity - burden, carrying both inputs
# ---------------------------------------------------------------------------


def test_residual_payment_capacity_subtracts_burden() -> None:
    """residual_payment_capacity == estimated_capacity - existing_mca_burden, with both inputs."""
    _, high = (
        CAPACITY_KNOWN["expected"]["supportable_advance_band"]["low"],
        CAPACITY_KNOWN["expected"]["supportable_advance_band"]["high"],
    )
    burden = CAPACITY_KNOWN["existing_mca_burden"]
    expected = CAPACITY_KNOWN["expected"]["residual_payment_capacity"]

    residual, inputs = residual_payment_capacity(high, burden)
    assert residual == expected
    assert isinstance(residual, Decimal)
    assert inputs["estimated_capacity"] == str(high)
    assert inputs["existing_mca_burden"] == str(burden)


# ---------------------------------------------------------------------------
# Test 3: holdback is marked unavailable when card-settlement volume is not isolable (D-08)
# ---------------------------------------------------------------------------


def test_holdback_marked_unavailable_when_card_volume_not_isolable() -> None:
    """holdback_capacity returns provenance 'unavailable' (no guess) when card volume is None."""
    value, inputs = holdback_capacity(CAPACITY_HOLDBACK_UNAVAILABLE["card_settlement_volume"])
    assert value is None
    assert inputs["provenance"] == "unavailable"
    assert inputs["card_settlement_volume"] is None


def test_holdback_computed_when_card_volume_isolable() -> None:
    """holdback_capacity computes a value + 'computed' provenance when card volume is isolable."""
    value, inputs = holdback_capacity(CAPACITY_KNOWN["card_settlement_volume"])
    assert value is not None
    assert isinstance(value, Decimal)
    assert inputs["provenance"] == "computed"
    assert inputs["card_settlement_volume"] == str(CAPACITY_KNOWN["card_settlement_volume"])


# ---------------------------------------------------------------------------
# Test 4: determinism -- identical inputs produce an identical estimate
# ---------------------------------------------------------------------------


def test_supportable_advance_is_deterministic() -> None:
    """Identical inputs produce an identical band on a repeated call (determinism, D-15)."""
    revenue = CAPACITY_KNOWN["true_monthly_revenue"]
    first, _ = supportable_advance(revenue)
    second, _ = supportable_advance(revenue)
    assert first == second


# ---------------------------------------------------------------------------
# Test 5: the house band is sourced from scrub/capacity_config.py (single-source)
# ---------------------------------------------------------------------------


def test_band_is_sourced_from_capacity_config(monkeypatch) -> None:
    """Changing HOUSE_ADVANCE_BAND_LOW in capacity_config changes the default band on the fixture.

    Proves capacity.py READS the band from the single worker config module (D-10) rather than
    inlining it: patching the config value flows through to supportable_advance's default low.
    """
    revenue = CAPACITY_KNOWN["true_monthly_revenue"]
    monkeypatch.setattr(capacity_config, "HOUSE_ADVANCE_BAND_LOW", Decimal("0.5"))

    (low, _high), inputs = supportable_advance(revenue)
    assert low == (revenue * Decimal("0.5")).quantize(Decimal("0.01"))
    assert inputs["low_multiple"] == "0.5"
