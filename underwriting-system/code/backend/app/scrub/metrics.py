"""MCA scrub-metric formulas — Decimal, computed ONLY from canonical transactions (req 8/13).

This is where underwriting correctness lives. Every formula here is verbatim from the
10-RESEARCH MCA Domain Reference (verified multi-source) and computes from a
``list[CanonicalTransaction]`` (the validated OFX/STMTTRN-shaped canonical txns from 10-05),
NEVER from raw parse output. Each function returns ``(value, inputs)`` where ``inputs`` is the
explanation layer (req 13): the exact data the number was derived from, so the UI can render a
"how this is calculated" view. No metric is ever a bare number with no traceable basis.

Sign convention (OFX TRNAMT): a CREDIT amount is POSITIVE, a DEBIT amount is NEGATIVE.

All money is ``Decimal`` end-to-end (never ``float``) so dollar figures stay exact.

The metric definitions (RESEARCH MCA Domain Reference):

    true_revenue(month) = Σ(qualifying credits)   # exclude transfers / MCA proceeds /
                                                   # returns / one-time windfalls
    ADB(period)         = Σ(end_of_day_balance for EVERY calendar day) / number_of_days
    negative_days       = count of days where end_of_day_balance < 0
    nsf_count           = count of NSF / returned-item / OD / insufficient-funds events
    deposit_count       = number of qualifying credit transactions
    deposit_consistency = stability (coefficient of variation) of revenue across the 3 months
    month_over_month    = directional change in true_revenue across the 3 months
"""

from __future__ import annotations

import re
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal
from typing import Protocol


class _Txn(Protocol):
    """The attributes a scrub metric reads off a canonical transaction."""

    date: date
    type: str
    raw_description: str
    amount: Decimal
    direction: str
    ach_company_id: str | None


# ---------------------------------------------------------------------------
# Exclusion rules for true_revenue — each is a NAMED rule so an excluded deposit is attributable
# ---------------------------------------------------------------------------

# A rule is (rule_name, description-token-matcher). A credit matching ANY rule is excluded from
# revenue and attributed to that rule (the explainable input). Tokens are matched case-folded.
_TRANSFER_TOKENS = ("TRANSFER", "XFER", "TFR FROM", "TFR TO", "INTERNAL TRANSFER")
_MCA_ADVANCE_TOKENS = ("ADVANCE", "MCA", "FUNDING DEPOSIT", "FUNDER", "MERCHANT CASH", "DISBURSEMENT")
_RETURN_TOKENS = ("RETURN", "REVERSAL", "CHARGEBACK", "REFUND")
_WINDFALL_TOKENS = ("TAX REFUND", "IRS", "INSURANCE CLAIM", "LOTTERY", "GIFT", "GRANT")


def _matches(description: str, tokens: tuple[str, ...]) -> str | None:
    """Return the first token present in ``description`` as a WHOLE WORD (case-insensitive), else None.

    Word-boundary matching (not bare substring containment) so a short token never matches inside an
    unrelated word — e.g. "NSF" must not match "TRA**NSF**ER" and "OD" must not match "GO**OD**".
    Multi-word and hyphenated tokens ("OD FEE", "NON-SUFFICIENT") match verbatim with boundaries at the
    ends. Fixes a substring-fragility bug where every "...ONLINE TRANSFER" was miscounted as an NSF event.
    """
    up = description.upper()
    for tok in tokens:
        t = tok.strip()
        if t and re.search(r"\b" + re.escape(t) + r"\b", up):
            return t
    return None


# DEFAULT_EXCLUSION_RULES: ordered list of (rule_name, tokens). The order is the precedence a
# credit is attributed to when it matches more than one rule (transfers first — they are the
# least ambiguous own-account movement).
DEFAULT_EXCLUSION_RULES: list[tuple[str, tuple[str, ...]]] = [
    ("transfer", _TRANSFER_TOKENS),
    ("mca_advance", _MCA_ADVANCE_TOKENS),
    ("return_reversal", _RETURN_TOKENS),
    ("windfall", _WINDFALL_TOKENS),
]


# ---------------------------------------------------------------------------
# true_revenue — qualifying credits only; every exclusion attributable to a rule
# ---------------------------------------------------------------------------


def true_revenue(
    txns: list[_Txn],
    exclusion_rules: list[tuple[str, tuple[str, ...]]] = DEFAULT_EXCLUSION_RULES,
) -> tuple[Decimal, dict]:
    """Sum the qualifying credits; strip transfers / MCA proceeds / returns / windfalls (req 8).

    A qualifying credit is a positive-amount transaction whose description matches NONE of the
    exclusion rules. Each excluded credit is attributed to the NAMED rule that stripped it (the
    explainable inputs, req 13). Debits (money out) are never revenue and are ignored.

    Returns ``(true_revenue: Decimal, inputs)`` where inputs carries::

        {
          "qualifying_credits": Decimal,        # the headline sum
          "qualifying": [{description, amount}],
          "excluded":   [{description, amount, rule}],   # each rule-attributed
          "rules":      [rule_name, ...],
        }
    """
    qualifying: list[dict] = []
    excluded: list[dict] = []
    total = Decimal("0")

    for t in txns:
        if t.amount <= 0:  # debits + zero memos are not revenue
            continue
        matched_rule = None
        for rule_name, tokens in exclusion_rules:
            if _matches(t.raw_description, tokens):
                matched_rule = rule_name
                break
        if matched_rule:
            excluded.append(
                {
                    "description": t.raw_description,
                    "amount": str(t.amount),
                    "rule": matched_rule,
                }
            )
        else:
            qualifying.append(
                {"description": t.raw_description, "amount": str(t.amount)}
            )
            total += t.amount

    inputs = {
        "qualifying_credits": total,
        "qualifying": qualifying,
        "excluded": excluded,
        "rules": [name for name, _ in exclusion_rules],
    }
    return total, inputs


# ---------------------------------------------------------------------------
# average_daily_balance — carry the prior closing forward EVERY calendar day
# ---------------------------------------------------------------------------


def _by_date(txns: list[_Txn]) -> dict[date, list[_Txn]]:
    grouped: dict[date, list[_Txn]] = defaultdict(list)
    for t in txns:
        grouped[t.date].append(t)
    return grouped


def average_daily_balance(
    opening: Decimal,
    txns: list[_Txn],
    period_start: date,
    period_end: date,
) -> tuple[Decimal, dict]:
    """ADB = Σ(end-of-day balance for EVERY calendar day) / number_of_days (RESEARCH ADB).

    The prior day's closing balance is carried FORWARD on days with no transaction — every
    calendar day in [period_start, period_end] contributes an end-of-day balance, not just the
    days a transaction posts. This is the verified Experian / CFI definition.

    Returns ``(adb: Decimal, inputs)`` with inputs ``{days, sum_eod, opening}``.
    """
    grouped = _by_date(txns)
    bal = opening
    total = Decimal("0")
    days = 0
    d = period_start
    while d <= period_end:
        for t in grouped.get(d, []):
            bal += t.amount  # signed; debits negative
        total += bal  # end-of-day balance, every calendar day (carry forward)
        days += 1
        d += timedelta(days=1)
    adb = total / days if days else Decimal("0")
    return adb, {"days": days, "sum_eod": total, "opening": str(opening)}


# ---------------------------------------------------------------------------
# negative_days — every calendar day whose end-of-day balance is < 0
# ---------------------------------------------------------------------------


def negative_days(
    opening: Decimal,
    txns: list[_Txn],
    period_start: date,
    period_end: date,
) -> tuple[int, dict]:
    """Count calendar days where the carried end-of-day balance is negative (RESEARCH).

    Returns ``(count: int, inputs)`` with inputs ``{days_negative: [iso-date, ...]}``.
    """
    grouped = _by_date(txns)
    bal = opening
    negative: list[str] = []
    d = period_start
    while d <= period_end:
        for t in grouped.get(d, []):
            bal += t.amount
        if bal < 0:
            negative.append(d.isoformat())
        d += timedelta(days=1)
    return len(negative), {"days_negative": negative}


# ---------------------------------------------------------------------------
# nsf_count — NSF / returned-item / OD / insufficient-funds events from descriptions
# ---------------------------------------------------------------------------

_NSF_TOKENS = (
    "NSF",
    "INSUFFICIENT FUNDS",
    "RETURNED ITEM",
    "OD FEE",
    "OVERDRAFT",
    "RETURN ITEM",
    "NON-SUFFICIENT",
)


def nsf_count(txns: list[_Txn]) -> tuple[int, dict]:
    """Count NSF / insufficient-funds / returned-item / overdraft events (RESEARCH NSF).

    Detection is by description token (e.g. "NSF FEE", "RETURNED ITEM", "OD FEE",
    "INSUFFICIENT FUNDS"). Returns ``(count: int, inputs)`` with inputs ``{events: [...]}``
    listing each matched event + the token that matched (the explainable basis).
    """
    events: list[dict] = []
    for t in txns:
        token = _matches(t.raw_description, _NSF_TOKENS)
        if token:
            events.append(
                {
                    "description": t.raw_description,
                    "amount": str(t.amount),
                    "matched_token": token,
                    "date": t.date.isoformat(),
                }
            )
    return len(events), {"events": events}


# ---------------------------------------------------------------------------
# deposit_count — number of qualifying credit transactions
# ---------------------------------------------------------------------------


def deposit_count(
    txns: list[_Txn],
    exclusion_rules: list[tuple[str, tuple[str, ...]]] = DEFAULT_EXCLUSION_RULES,
) -> tuple[int, dict]:
    """Count qualifying credit transactions (same qualifying set as true_revenue).

    Returns ``(count: int, inputs)`` with inputs ``{qualifying_deposit_count, qualifying}``.
    """
    _, rev_inputs = true_revenue(txns, exclusion_rules)
    qualifying = rev_inputs["qualifying"]
    return len(qualifying), {
        "qualifying_deposit_count": len(qualifying),
        "qualifying": qualifying,
    }


# ---------------------------------------------------------------------------
# deposit_consistency — coefficient of variation of monthly revenue (lower = steadier)
# ---------------------------------------------------------------------------


def deposit_consistency(monthly_revenue: list[Decimal]) -> tuple[Decimal, dict]:
    """Coefficient of variation (stddev / mean) of monthly revenue across the period (RESEARCH).

    Lower is steadier (better). A flat series returns 0. Returns ``(cov: Decimal, inputs)`` with
    inputs ``{monthly_revenue, mean, stddev}``. All Decimal — the stddev uses a Decimal sqrt so
    no float drift enters the figure.
    """
    months = [Decimal(v) for v in monthly_revenue]
    n = len(months)
    if n == 0:
        return Decimal("0"), {"monthly_revenue": [], "mean": Decimal("0"), "stddev": Decimal("0")}
    mean = sum(months, Decimal("0")) / n
    if mean == 0:
        return Decimal("0"), {
            "monthly_revenue": [str(m) for m in months],
            "mean": mean,
            "stddev": Decimal("0"),
        }
    variance = sum(((m - mean) ** 2 for m in months), Decimal("0")) / n
    stddev = variance.sqrt()
    cov = stddev / mean
    return cov, {
        "monthly_revenue": [str(m) for m in months],
        "mean": mean,
        "stddev": stddev,
    }


# ---------------------------------------------------------------------------
# month_over_month_trend — directional change in true_revenue across the months
# ---------------------------------------------------------------------------


def month_over_month_trend(monthly_revenue: list[Decimal]) -> tuple[Decimal, dict]:
    """Directional change in revenue across the months (RESEARCH MoM trend).

    Returns ``(net_change: Decimal, inputs)`` where net_change is last − first and inputs carries
    ``{monthly_revenue, per_month_change, direction}`` (direction up | down | flat).
    """
    months = [Decimal(v) for v in monthly_revenue]
    if len(months) < 2:
        return Decimal("0"), {
            "monthly_revenue": [str(m) for m in months],
            "per_month_change": [],
            "direction": "flat",
        }
    per_month = [months[i + 1] - months[i] for i in range(len(months) - 1)]
    net = months[-1] - months[0]
    direction = "up" if net > 0 else "down" if net < 0 else "flat"
    return net, {
        "monthly_revenue": [str(m) for m in months],
        "per_month_change": per_month,
        "direction": direction,
    }
