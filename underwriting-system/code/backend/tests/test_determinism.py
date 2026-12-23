"""Run-twice-identical determinism test for every new 10.5 worker section (REQ-8, D-15).

The reproducibility invariant the whole scrub rests on: each pure compute function reads only its
DATA inputs (period dates, opening balances, amounts, fingerprints carried on the fixture), never a
wall-clock and never randomness, so running it TWICE on the SAME fixture yields a byte-identical
result. This test proves that invariant for each section introduced in phase 10.5:

    §8  -- classify_obligations + dscr_proxy over OBLIGATIONS_ONE_PER_CATEGORY
    §10 per-statement -- the four signals (benford / rounding / impossible-sequence / template) on
                         each statistical fixture
    §10 per-deal      -- statistical_signals_for_deal over the TEMPLATE_REUSED 3-statement deal AND
                         the pooled-Benford deal (the per-deal compute site, plan 04)
    §12 generic       -- supportable_advance + residual_payment_capacity + holdback_capacity on
                         CAPACITY_KNOWN (and the holdback-unavailable variant)
    §11 worker aggregate -- the per-account -> aggregate transfer-net revenue on TWO_ACCOUNT_MERCHANT

These are PURE-FUNCTION run-twice assertions: no DB, no Java, no opendataloader. The api-side
§9/§12/§11 determinism is covered by its own e2e specs running on a fixed as-of date. Together they
discharge REQ-8 (a determinism test runs each new section twice and gets identical outputs).
"""

from __future__ import annotations

from decimal import Decimal

from app.fraud import config as cfg
from app.fraud.signals import (
    _benford_deviation,
    _impossible_sequence,
    _rounding_anomaly,
    _template_reuse,
    statistical_signals_for_deal,
)
from app.obligations.classify import classify_obligations, dscr_proxy
from app.scrub import capacity_config
from app.scrub.capacity import (
    holdback_capacity,
    residual_payment_capacity,
    supportable_advance,
)
from app.scrub.metrics import true_revenue
from app.schema.canonical import CanonicalTransaction
from tests.fixtures.capacity_fixtures import (
    CAPACITY_HOLDBACK_UNAVAILABLE,
    CAPACITY_KNOWN,
)
from tests.fixtures.multi_account import TWO_ACCOUNT_MERCHANT
from tests.fixtures.obligations_statements import OBLIGATIONS_ONE_PER_CATEGORY
from tests.fixtures.statistical_statements import (
    BENFORD_TAMPERED,
    CLEAN_STATISTICAL,
    IMPOSSIBLE_BALANCE,
    ROUNDING_CLUSTERED,
    TEMPLATE_REUSED,
)


class _Debit:
    """Minimal canonical-transaction shape the §8 classifier reads (descriptor + amount)."""

    def __init__(self, raw_description: str, amount: Decimal) -> None:
        self.raw_description = raw_description
        self.amount = amount


def _obligation_debits() -> list[_Debit]:
    return [
        _Debit(o["raw_description"], o["amount"])
        for o in OBLIGATIONS_ONE_PER_CATEGORY["obligations"]
    ]


def _canonical_txns(statement: dict) -> list[CanonicalTransaction]:
    """Build validated CanonicalTransaction objects from a fixture statement dict (§11 aggregate)."""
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


def _aggregate_revenue() -> Decimal:
    """§11 aggregate: SUM of per-account transfer-net true_revenue (the inter-account transfer is netted)."""
    return sum(
        (true_revenue(_canonical_txns(s))[0] for s in TWO_ACCOUNT_MERCHANT["statements"]),
        Decimal("0"),
    )


# ---------------------------------------------------------------------------
# §8 -- classify_obligations + dscr_proxy run twice -> identical
# ---------------------------------------------------------------------------


def test_section8_classification_and_dscr_is_run_twice_identical() -> None:
    """§8 classify + dscr_proxy on the same fixture produce byte-identical output across two runs."""
    first = classify_obligations(_obligation_debits())
    second = classify_obligations(_obligation_debits())
    # Deep-equal on the classified buckets (already sorted deterministically) + the unclassified set.
    assert first == second

    revenue = OBLIGATIONS_ONE_PER_CATEGORY["true_monthly_revenue"]
    fixed_total = OBLIGATIONS_ONE_PER_CATEGORY["expected"]["fixed_obligations_total"]
    ratio_a, inputs_a = dscr_proxy(fixed_total, revenue)
    ratio_b, inputs_b = dscr_proxy(fixed_total, revenue)
    assert ratio_a == ratio_b
    assert inputs_a == inputs_b
    # And it matches the seeded ground truth (the value is stable, not just self-consistent).
    assert ratio_a == OBLIGATIONS_ONE_PER_CATEGORY["expected"]["dscr_proxy"]


# ---------------------------------------------------------------------------
# §10 per-statement -- the four signals run twice -> identical
# ---------------------------------------------------------------------------


def test_section10_per_statement_signals_are_run_twice_identical() -> None:
    """Each §10 per-statement signal fires the identical flag across two runs on the same fixture."""
    # Benford on the tampered sample.
    assert _benford_deviation(BENFORD_TAMPERED["transactions"], cfg) == _benford_deviation(
        BENFORD_TAMPERED["transactions"], cfg
    )
    # Rounding-anomaly on the round-number cluster.
    assert _rounding_anomaly(ROUNDING_CLUSTERED["transactions"], cfg) == _rounding_anomaly(
        ROUNDING_CLUSTERED["transactions"], cfg
    )
    # Impossible-sequence on the phantom balance jump (localized first-break day is stable).
    seq_a = _impossible_sequence(
        IMPOSSIBLE_BALANCE["beginning_balance"], IMPOSSIBLE_BALANCE["transactions"]
    )
    seq_b = _impossible_sequence(
        IMPOSSIBLE_BALANCE["beginning_balance"], IMPOSSIBLE_BALANCE["transactions"]
    )
    assert seq_a == seq_b
    # Template-reuse over the 3-statement fingerprint set.
    template_meta = [s["parse_metadata"] for s in TEMPLATE_REUSED["statements"]]
    assert _template_reuse(template_meta, cfg) == _template_reuse(template_meta, cfg)
    # The clean control fires the identical (empty-of-the-four) result both times.
    assert _benford_deviation(CLEAN_STATISTICAL["transactions"], cfg) == _benford_deviation(
        CLEAN_STATISTICAL["transactions"], cfg
    )


# ---------------------------------------------------------------------------
# §10 per-deal -- statistical_signals_for_deal run twice -> identical (incl. order-stable list)
# ---------------------------------------------------------------------------


def test_section10_per_deal_statistical_signals_for_deal_is_run_twice_identical() -> None:
    """statistical_signals_for_deal over a deal's statements is order-stable + identical run-to-run.

    This is the per-deal §10 compute site (plan 04): the four signals run over ALL of a deal's
    reconciled statements. Running it twice on the TEMPLATE_REUSED 3-statement deal must produce an
    IDENTICAL flag list (same flags, same order) -- the reproducibility invariant on the per-deal
    aggregation, not just the per-statement signals.
    """
    first = statistical_signals_for_deal(TEMPLATE_REUSED["statements"], recon_results=[])
    second = statistical_signals_for_deal(TEMPLATE_REUSED["statements"], recon_results=[])
    # Deep-equal including list ORDER (the dedupe preserves first-firing order).
    assert first == second
    assert [f["name"] for f in first] == [f["name"] for f in second]
    assert "template_reuse" in {f["name"] for f in first}

    # The pooled-Benford deal: two statements whose pooled sample clears the Benford minimum.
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
    pooled_first = statistical_signals_for_deal([stmt_a, stmt_b], recon_results=[])
    pooled_second = statistical_signals_for_deal([stmt_a, stmt_b], recon_results=[])
    assert pooled_first == pooled_second
    assert "benford_deviation" in {f["name"] for f in pooled_first}


# ---------------------------------------------------------------------------
# §12 generic -- supportable_advance + residual + holdback run twice -> identical
# ---------------------------------------------------------------------------


def test_section12_generic_capacity_is_run_twice_identical() -> None:
    """§12 generic capacity (band + residual + holdback) is byte-identical across two runs."""
    revenue = CAPACITY_KNOWN["true_monthly_revenue"]
    burden = CAPACITY_KNOWN["existing_mca_burden"]
    card_volume = CAPACITY_KNOWN["card_settlement_volume"]

    # Supportable-advance band (defaults read the config band; no wall-clock).
    band_a, band_inputs_a = supportable_advance(revenue)
    band_b, band_inputs_b = supportable_advance(revenue)
    assert band_a == band_b
    assert band_inputs_a == band_inputs_b
    # The high end of the band feeds the residual capacity.
    estimated_capacity = band_a[1]
    residual_a, residual_inputs_a = residual_payment_capacity(estimated_capacity, burden)
    residual_b, residual_inputs_b = residual_payment_capacity(estimated_capacity, burden)
    assert residual_a == residual_b
    assert residual_inputs_a == residual_inputs_b

    # Holdback computed (isolable card volume) -> identical value + provenance both runs.
    holdback_a = holdback_capacity(card_volume)
    holdback_b = holdback_capacity(card_volume)
    assert holdback_a == holdback_b
    assert holdback_a[1]["provenance"] == "computed"

    # Holdback unavailable variant -> identical None + 'unavailable' provenance both runs (D-08).
    unavailable_volume = CAPACITY_HOLDBACK_UNAVAILABLE["card_settlement_volume"]
    holdback_u_a = holdback_capacity(unavailable_volume)
    holdback_u_b = holdback_capacity(unavailable_volume)
    assert holdback_u_a == holdback_u_b
    assert holdback_u_a[0] is None
    assert holdback_u_a[1]["provenance"] == "unavailable"

    # The band matches its seeded ground truth (the value is stable, not just self-consistent).
    expected_band = CAPACITY_KNOWN["expected"]["supportable_advance_band"]
    assert band_a == (expected_band["low"], expected_band["high"])
    assert capacity_config.HOUSE_ADVANCE_BAND_LOW == Decimal("0.8")


# ---------------------------------------------------------------------------
# §11 worker aggregate -- per-account -> aggregate transfer-net revenue run twice -> identical
# ---------------------------------------------------------------------------


def test_section11_worker_aggregate_is_run_twice_identical() -> None:
    """The §11 per-account -> aggregate transfer-net revenue is identical across two runs.

    The aggregate SUMS the per-account transfer-net true_revenue (the inter-account transfer is
    netted out, never re-summed). Running the assembly twice on TWO_ACCOUNT_MERCHANT yields the
    identical aggregate (REQ-6 reproducibility).
    """
    assert _aggregate_revenue() == _aggregate_revenue()
    # And it matches the seeded ground truth (the 5000 inter-account transfer is netted out).
    assert _aggregate_revenue() == TWO_ACCOUNT_MERCHANT["expected"]["aggregate_revenue"]
