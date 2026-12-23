"""Tests for the §8 non-MCA obligation classifier + DSCR proxy (REQ-2, D-12, D-15).

§8 classifies each non-MCA recurring obligation (payroll / lease / EFTPS tax / insurance /
SaaS / term-loan) by its DESCRIPTOR TOKEN -- the funder-signature token-dictionary pattern from
positions/detect.py -- and computes a DSCR proxy = total identifiable fixed obligations / true
monthly revenue. The classification key is the descriptor, NEVER the dollar amount (D-15), and
classification is advisory: an unmatched debit stays unclassified rather than being forced into
a bucket, and no category detection blocks processing.

These are pure-function tests over the synthetic ground-truth fixture (10.5-01); no DB / Java.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from app.obligations.classify import classify_obligation, classify_obligations, dscr_proxy
from tests.fixtures.obligations_statements import OBLIGATIONS_ONE_PER_CATEGORY


class _Debit:
    """Minimal canonical-transaction shape the classifier reads (descriptor + amount)."""

    def __init__(self, raw_description: str, amount: Decimal) -> None:
        self.raw_description = raw_description
        self.amount = amount


def _debits_from_fixture() -> list[_Debit]:
    return [
        _Debit(o["raw_description"], o["amount"])
        for o in OBLIGATIONS_ONE_PER_CATEGORY["obligations"]
    ]


# ---------------------------------------------------------------------------
# Test 1: each seeded debit classifies to its correct category via its descriptor
# ---------------------------------------------------------------------------


def test_each_category_classifies_from_descriptor() -> None:
    """Each of the six seeded debits classifies to its expected bucket from its descriptor."""
    expected = OBLIGATIONS_ONE_PER_CATEGORY["expected"]["categories"]
    for o in OBLIGATIONS_ONE_PER_CATEGORY["obligations"]:
        category, evidence = classify_obligation(_Debit(o["raw_description"], o["amount"]))
        assert category == o["category"], (
            f"{o['raw_description']!r} expected {o['category']} got {category}"
        )
        # The evidence records WHICH descriptor token matched (the explainable basis).
        assert evidence.get("matched_token"), f"{o['raw_description']!r} carries no matched token"
    # Every expected category is covered by the fixture (six categories).
    assert set(expected) == {"payroll", "lease", "tax", "insurance", "saas", "term_loan"}


# ---------------------------------------------------------------------------
# Test 2: dscr_proxy matches the seeded ratio within tolerance
# ---------------------------------------------------------------------------


def test_dscr_proxy_matches_seeded_ratio() -> None:
    """dscr_proxy(fixed_obligations, revenue) equals the seeded ratio within $0.01-equivalent."""
    fixed = OBLIGATIONS_ONE_PER_CATEGORY["expected"]["fixed_obligations_total"]
    revenue = OBLIGATIONS_ONE_PER_CATEGORY["true_monthly_revenue"]
    expected_ratio = OBLIGATIONS_ONE_PER_CATEGORY["expected"]["dscr_proxy"]

    ratio, inputs = dscr_proxy(fixed, revenue)
    assert ratio == expected_ratio
    assert isinstance(ratio, Decimal)
    # The inputs carry the exact numerator + denominator (the explanation invariant).
    assert inputs["fixed_obligations"] == str(fixed)
    assert inputs["true_monthly_revenue"] == str(revenue)
    # The month-basis choice is documented in the inputs (CONTEXT discretion).
    assert "month_basis" in inputs


def test_dscr_proxy_from_classified_total_matches() -> None:
    """Summing the classified obligations then dividing by revenue reproduces the seeded DSCR."""
    debits = _debits_from_fixture()
    classified = classify_obligations(debits)
    fixed_total = sum((abs(c["amount"]) for c in classified["classified"]), Decimal("0"))
    assert fixed_total == OBLIGATIONS_ONE_PER_CATEGORY["expected"]["fixed_obligations_total"]

    ratio, _ = dscr_proxy(fixed_total, OBLIGATIONS_ONE_PER_CATEGORY["true_monthly_revenue"])
    assert ratio == OBLIGATIONS_ONE_PER_CATEGORY["expected"]["dscr_proxy"]


# ---------------------------------------------------------------------------
# Test 3: an unmatched descriptor is left UNCLASSIFIED; classification never blocks
# ---------------------------------------------------------------------------


def test_unmatched_descriptor_stays_unclassified() -> None:
    """A debit with no matching descriptor token is left unclassified (advisory, never forced)."""
    category, evidence = classify_obligation(
        _Debit("ACH DEBIT MISCELLANEOUS UNKNOWN VENDOR ZZZ", Decimal("-500.00"))
    )
    assert category is None
    assert evidence.get("matched_token") is None

    # Classification of a mixed list does not raise and reports the unclassified debit separately.
    debits = _debits_from_fixture() + [
        _Debit("ACH DEBIT MISCELLANEOUS UNKNOWN VENDOR ZZZ", Decimal("-500.00"))
    ]
    result = classify_obligations(debits)
    assert len(result["classified"]) == 6
    assert len(result["unclassified"]) == 1
    # The unclassified debit is NOT summed into the fixed-obligations total.
    fixed_total = sum((abs(c["amount"]) for c in result["classified"]), Decimal("0"))
    assert fixed_total == OBLIGATIONS_ONE_PER_CATEGORY["expected"]["fixed_obligations_total"]


# ---------------------------------------------------------------------------
# Test 4: amount is NEVER a classification key
# ---------------------------------------------------------------------------


def test_amount_is_never_a_classification_key() -> None:
    """Two debits with IDENTICAL amounts but different descriptors classify to different buckets."""
    payroll, _ = classify_obligation(_Debit("ACH DEBIT GUSTO PAYROLL RUN", Decimal("-5000.00")))
    lease, _ = classify_obligation(_Debit("COMMERCIAL LEASE RENT SUITE 200", Decimal("-5000.00")))
    assert payroll == "payroll"
    assert lease == "lease"
    assert payroll != lease  # same amount, different descriptor -> different bucket


def test_dscr_proxy_guards_zero_revenue() -> None:
    """dscr_proxy returns 0 with an explanatory note when revenue is zero or negative (no divide)."""
    ratio, inputs = dscr_proxy(Decimal("1000.00"), Decimal("0"))
    assert ratio == Decimal("0")
    assert "note" in inputs
