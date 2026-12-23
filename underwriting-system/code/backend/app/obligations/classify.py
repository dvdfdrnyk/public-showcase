"""§8 obligation classification + DSCR proxy -- descriptor-keyed, advisory (REQ-2, D-12, D-15).

Classify each non-MCA recurring obligation into one of six categories (payroll / lease / EFTPS
tax / insurance / SaaS / term-loan) by matching its DESCRIPTOR against a token dictionary, in the
same named-token-tuple + ordered-precedence convention the revenue exclusion rules use
(scrub/metrics.py:51-74) and the funder-signature dictionary uses (positions/detect.py, D-12).

AMOUNT IS NEVER A MATCH KEY (D-15). Funders and vendors vary the dollar amount; keying on the
amount would let a merchant hide an obligation by nudging it, and two obligations of the same
size in different categories must classify differently. The token is the only match key; the
amount is summed only AFTER a debit is already classified by its descriptor.

Classification is ADVISORY (REQ-2 acceptance): a debit whose descriptor matches no category is
left UNCLASSIFIED rather than forced into a bucket, and nothing here blocks processing.

Every function returns ``(value, inputs)`` so the explanation layer (scrub/explanation.py) can
wrap it into a MetricRecord. The token dictionary values are synthetic / test-only (D-23).

This module defines NO §12 house advance multiple -- that single worker-tier home is
``app.scrub.capacity_config`` (D-10). Do not inline or redefine those multiples here.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Protocol


class _Debit(Protocol):
    """The attributes the §8 classifier reads off a canonical transaction (descriptor + amount)."""

    raw_description: str
    amount: Decimal


# ---------------------------------------------------------------------------
# Descriptor token dictionary -- one named tuple per §8 category (synthetic, D-23)
# ---------------------------------------------------------------------------

PAYROLL_TOKENS = ("GUSTO", "ADP", "PAYROLL", "PAYCHEX")
LEASE_TOKENS = ("RENT", "LEASE", "PROPERTY MGMT")
TAX_TOKENS = ("EFTPS", "IRS USATAXPYMT", "TAX PYMT", "TAX PAYMENT")
INSURANCE_TOKENS = ("INSURANCE", "PREMIUM", "GEICO", "HARTFORD")
SAAS_TOKENS = ("SUBSCRIPTION", "SAAS", "SOFTWARE")
TERM_LOAN_TOKENS = ("LOAN PYMT", "SBA", "TERM LOAN", "EQUIPMENT")


# OBLIGATION_CATEGORIES: ordered (category, tokens). The order is the precedence a debit is
# attributed to when its descriptor matches more than one category's tokens. Payroll / lease /
# tax (the least ambiguous fixed costs) take precedence over the broader insurance / SaaS /
# term-loan token sets. Amount is NEVER consulted (D-15).
OBLIGATION_CATEGORIES: list[tuple[str, tuple[str, ...]]] = [
    ("payroll", PAYROLL_TOKENS),
    ("lease", LEASE_TOKENS),
    ("tax", TAX_TOKENS),
    ("insurance", INSURANCE_TOKENS),
    ("saas", SAAS_TOKENS),
    ("term_loan", TERM_LOAN_TOKENS),
]


def _matches(description: str, tokens: tuple[str, ...]) -> str | None:
    """Return the first token present in ``description`` (case-insensitive), else None."""
    up = description.upper()
    for tok in tokens:
        if tok.strip() and tok.strip() in up:
            return tok.strip()
    return None


def classify_obligation(debit: _Debit) -> tuple[str | None, dict]:
    """Classify one debit into a §8 category by its descriptor token (amount never a key, D-15).

    Returns ``(category | None, evidence)``. ``evidence`` records WHICH token matched (the
    explainable basis); an unmatched debit returns ``(None, {"matched_token": None})`` and is left
    unclassified (advisory). Precedence follows OBLIGATION_CATEGORIES order.
    """
    for category, tokens in OBLIGATION_CATEGORIES:
        token = _matches(debit.raw_description, tokens)
        if token:
            return category, {
                "matched_token": token,
                "category": category,
                "description": debit.raw_description,
            }
    return None, {"matched_token": None, "category": None, "description": debit.raw_description}


def classify_obligations(debits: list[_Debit]) -> dict:
    """Classify a list of debits, returning the classified buckets + the unclassified remainder.

    Each entry carries the matched descriptor token (the explainable basis); the amount is
    recorded only after the descriptor classifies the debit. An unmatched debit lands in
    ``unclassified`` and is excluded from the fixed-obligations total (advisory, never forced).

    Returns ``{classified: [{category, token, amount, description}], unclassified: [...]}``.
    """
    classified: list[dict] = []
    unclassified: list[dict] = []
    for d in debits:
        category, evidence = classify_obligation(d)
        if category is None:
            unclassified.append({"description": d.raw_description, "amount": d.amount})
        else:
            classified.append(
                {
                    "category": category,
                    "token": evidence["matched_token"],
                    "amount": d.amount,
                    "description": d.raw_description,
                }
            )
    # Deterministic order so output is stable across runs (by category, then descriptor).
    classified.sort(key=lambda c: (c["category"], c["description"]))
    return {"classified": classified, "unclassified": unclassified}


def dscr_proxy(
    fixed_obligations: Decimal, true_monthly_revenue: Decimal
) -> tuple[Decimal, dict]:
    """DSCR proxy = total identifiable fixed obligations / true monthly revenue (REQ-2, advisory).

    Month-basis: single-month (the fixture's per-month fixed obligations over the same month's
    true revenue), matching the 10.5-01 ground-truth fixture; documented in the inputs dict per
    CONTEXT discretion. Guards zero / negative revenue (no divide), quantizes to 0.0001.

    Returns ``(ratio: Decimal, inputs)`` where inputs carries the numerator + denominator (the
    explanation invariant) plus the documented month-basis.
    """
    if true_monthly_revenue <= 0:
        return Decimal("0"), {
            "fixed_obligations": str(fixed_obligations),
            "true_monthly_revenue": str(true_monthly_revenue),
            "month_basis": "single_month",
            "note": "revenue zero or negative; ratio undefined",
        }
    ratio = (fixed_obligations / true_monthly_revenue).quantize(Decimal("0.0001"))
    return ratio, {
        "fixed_obligations": str(fixed_obligations),
        "true_monthly_revenue": str(true_monthly_revenue),
        "month_basis": "single_month",
    }
