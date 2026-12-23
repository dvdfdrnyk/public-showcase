"""§10 statistical-fraud signal tests (REQ-5 — four deterministic, advisory, config-driven flags).

The four §10 signals (Benford leading-digit deviation, rounding-anomaly clustering,
impossible-sequence, cross-month template-reuse) each fire on their seeded positive fixture and
none on the clean control. They read every threshold from ``app.fraud.config`` (so a config change
flips the outcome — proven by the monkeypatch threshold-flip test), are hand-rolled in Decimal (no
third-party stats package), reuse the existing running-balance walk, and NEVER block parsing
(advisory). A per-deal compute (``statistical_signals_for_deal``) runs the four over ALL of a
deal's reconciled statements so the cross-month signals (template-reuse, the fuller Benford
sample) can fire — the function the worker (Task 3) and plan 09's e2e exercise.

These tests need NO Java / opendataloader / DB: they call the signal functions directly against
the synthetic ground-truth fixtures (tests/fixtures/statistical_statements.py, plan 10.5-01).
"""

from __future__ import annotations

from decimal import Decimal

import pytest

from app.fraud import config as cfg
from app.fraud.signals import (
    _benford_deviation,
    _impossible_sequence,
    _rounding_anomaly,
    _template_reuse,
    statistical_signals_for_deal,
)
from tests.fixtures.statistical_statements import (
    BENFORD_TAMPERED,
    CLEAN_STATISTICAL,
    IMPOSSIBLE_BALANCE,
    ROUNDING_CLUSTERED,
    TEMPLATE_REUSED,
)


def _names(flags) -> set[str]:
    return {f["name"] for f in flags}


# ---------------------------------------------------------------------------
# Test 1 — Benford leading-digit deviation (fires on tampered; low-confidence on thin)
# ---------------------------------------------------------------------------


def test_benford_deviation_fires_on_tampered_sample() -> None:
    """A high-digit-heavy ledger at/above the min sample fires a benford_deviation warning."""
    flag = _benford_deviation(BENFORD_TAMPERED["transactions"], cfg)
    assert flag is not None
    assert flag["name"] == "benford_deviation"
    assert flag["severity"] == "warning"
    # Declarative voice (req 14): no exclamation marks / em dashes / emoji.
    assert "!" not in flag["detail"] and "—" not in flag["detail"]


def test_benford_low_confidence_below_min_sample() -> None:
    """Below BENFORD_MIN_SAMPLE the signal emits a low-confidence info flag, NOT a deviation."""
    thin = BENFORD_TAMPERED["transactions"][:5]
    flag = _benford_deviation(thin, cfg)
    assert flag is not None
    assert flag["name"] == "benford_low_confidence"
    assert flag["severity"] == "info"
    # The actual sample count is surfaced (T-105-08: never a misleading green).
    assert "5" in flag["detail"]


# ---------------------------------------------------------------------------
# Test 2 — impossible-sequence (printed balance jump with no transaction)
# ---------------------------------------------------------------------------


def test_impossible_sequence_fires_on_phantom_balance_jump() -> None:
    """A printed running balance that diverges from the recompute fires impossible_sequence."""
    flag = _impossible_sequence(
        IMPOSSIBLE_BALANCE["beginning_balance"], IMPOSSIBLE_BALANCE["transactions"]
    )
    assert flag is not None
    assert flag["name"] == "impossible_sequence"
    # It localizes the first divergent printed day (running_balance.first_break).
    assert IMPOSSIBLE_BALANCE["expected"]["first_break"].isoformat() in flag["detail"]


def test_impossible_sequence_quiet_when_balances_match() -> None:
    """A statement whose printed balances all match the recompute fires nothing."""
    opening = Decimal("0")
    txns = CLEAN_STATISTICAL["transactions"]  # no printed balance_after -> nothing to diverge
    assert _impossible_sequence(opening, txns) is None


# ---------------------------------------------------------------------------
# Test 3 — rounding-anomaly clustering
# ---------------------------------------------------------------------------


def test_rounding_anomaly_fires_on_round_number_cluster() -> None:
    """An improbable cluster of exact-multiple-of-ROUNDING_UNIT amounts fires rounding_anomaly."""
    flag = _rounding_anomaly(ROUNDING_CLUSTERED["transactions"], cfg)
    assert flag is not None
    assert flag["name"] == "rounding_anomaly"


# ---------------------------------------------------------------------------
# Test 4 — cross-month template reuse
# ---------------------------------------------------------------------------


def test_template_reuse_fires_on_shared_fingerprint() -> None:
    """Three statements sharing an identical producer/font fingerprint fire template_reuse."""
    metadata = [s["parse_metadata"] for s in TEMPLATE_REUSED["statements"]]
    flag = _template_reuse(metadata, cfg)
    assert flag is not None
    assert flag["name"] == "template_reuse"


# ---------------------------------------------------------------------------
# Test 5 — clean control fires NONE of the four
# ---------------------------------------------------------------------------


def test_clean_control_fires_no_statistical_signal() -> None:
    """The clean control fixture fires none of the four §10 signals (deviation level)."""
    flags = statistical_signals_for_deal(CLEAN_STATISTICAL["statements"], recon_results=[])
    names = _names(flags)
    for forbidden in ("benford_deviation", "rounding_anomaly", "impossible_sequence", "template_reuse"):
        assert forbidden not in names, f"{forbidden} should not fire on the clean control"


# ---------------------------------------------------------------------------
# Test 6 — config-driven (a threshold change flips the outcome on the SAME fixture)
# ---------------------------------------------------------------------------


def test_threshold_change_flips_outcome(monkeypatch) -> None:
    """Raising ROUNDING_CLUSTER_PCT above the fixture's round-share suppresses the flag (config)."""
    # As-shipped: the round-clustered fixture fires.
    assert _rounding_anomaly(ROUNDING_CLUSTERED["transactions"], cfg) is not None
    # Raise the cluster threshold above 1.0 (no sample can exceed it) -> the flag no longer fires.
    monkeypatch.setattr(cfg, "ROUNDING_CLUSTER_PCT", Decimal("1.01"))
    assert _rounding_anomaly(ROUNDING_CLUSTERED["transactions"], cfg) is None


def test_benford_threshold_change_flips_outcome(monkeypatch) -> None:
    """Raising BENFORD_MAD_THRESHOLD above the tampered MAD suppresses the deviation (config)."""
    assert _benford_deviation(BENFORD_TAMPERED["transactions"], cfg)["name"] == "benford_deviation"
    # A MAD bound of 1.0 is unreachable (max possible MAD < 1) -> deviation no longer fires.
    monkeypatch.setattr(cfg, "BENFORD_MAD_THRESHOLD", Decimal("1.0"))
    assert _benford_deviation(BENFORD_TAMPERED["transactions"], cfg) is None


# ---------------------------------------------------------------------------
# Test 7 — advisory: the per-deal compute returns a list and never raises
# ---------------------------------------------------------------------------


def test_per_deal_compute_is_advisory_never_raises() -> None:
    """The per-deal compute returns a list (advisory) even on degenerate / empty input."""
    assert statistical_signals_for_deal([], recon_results=[]) == []
    # A statement missing transactions / metadata must not raise.
    out = statistical_signals_for_deal([{"period_start": None}], recon_results=[])
    assert isinstance(out, list)


# ---------------------------------------------------------------------------
# Test 8 — the per-deal compute runs the four signals OVER ALL of a deal's statements
# ---------------------------------------------------------------------------


def test_per_deal_compute_sees_all_statements_for_template_reuse() -> None:
    """statistical_signals_for_deal over the 3-statement TEMPLATE_REUSED deal fires template_reuse."""
    flags = statistical_signals_for_deal(TEMPLATE_REUSED["statements"], recon_results=[])
    assert "template_reuse" in _names(flags)


def test_per_deal_compute_pools_benford_over_statements() -> None:
    """The per-deal compute pools transactions across statements for the Benford sample.

    Each statement carries fewer than BENFORD_MIN_SAMPLE tampered amounts, but pooled across the
    deal's statements the sample clears the minimum and the deviation fires (not low-confidence).
    """
    half = len(BENFORD_TAMPERED["transactions"]) // 2
    stmt_a = {
        "period_start": BENFORD_TAMPERED["period_start"],
        "period_end": BENFORD_TAMPERED["period_end"],
        "transactions": BENFORD_TAMPERED["transactions"][:half],
        "parse_metadata": {"producer": "A", "font_elements": ["X:1"]},
    }
    stmt_b = {
        "period_start": BENFORD_TAMPERED["period_start"],
        "period_end": BENFORD_TAMPERED["period_end"],
        "transactions": BENFORD_TAMPERED["transactions"][half:],
        "parse_metadata": {"producer": "B", "font_elements": ["Y:1"]},
    }
    flags = statistical_signals_for_deal([stmt_a, stmt_b], recon_results=[])
    assert "benford_deviation" in _names(flags)
