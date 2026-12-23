"""Explanation layer (req 8 / req 13) — every derived number traceable to its inputs.

This is the binding explanation invariant: a metric is NEVER a bare number. Each scrub metric
is wrapped into a uniform ``{name, value, inputs}`` record that persists as a ``scrub_metric``
row (org-scoped). ``inputs`` carries the exact data the number was derived from so the UI can
render a "how this is calculated" view, and ``value`` carries the headline figure plus a short
human-readable basis line.

``compute_and_store_scrub`` is the runner-facing entry point: given the canonical transactions
for a deal it computes every headline metric, builds its explanation record, and STAGES a
ScrubMetric row per metric (the caller commits, matching the persist_statement / reconcile_and_store
convention in the runner). Decimals are serialized to strings in the JSON columns so exactness
is preserved (the same convention recon_result.inputs uses).
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.db.models import ScrubMetric
from app.obligations.classify import classify_obligations, dscr_proxy
from app.scrub.capacity import (
    holdback_capacity,
    residual_payment_capacity,
    supportable_advance,
)
from app.scrub.metrics import (
    DEFAULT_EXCLUSION_RULES,
    average_daily_balance,
    deposit_consistency,
    deposit_count,
    month_over_month_trend,
    negative_days,
    nsf_count,
    true_revenue,
)


def _jsonify(value: Any) -> Any:
    """Recursively make a value JSON-safe, serializing Decimal -> str to preserve exactness."""
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, dict):
        return {k: _jsonify(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_jsonify(v) for v in value]
    return value


@dataclass(frozen=True)
class MetricRecord:
    """A uniform explanation record: a metric name, its value, and the inputs it derives from.

    This IS the explanation-layer invariant (req 13). ``value`` is the headline figure (Decimal
    or int); ``inputs`` is the non-empty traceability dict the metric returned. ``to_json``
    produces the JSON payload persisted to ``scrub_metric.value`` / ``scrub_metric.inputs``.
    """

    name: str
    value: Decimal | int
    inputs: dict

    def to_json(self) -> dict:
        """The persisted payload: {name, value:{value, basis}, inputs:{...}} (Decimals -> str)."""
        return {
            "name": self.name,
            "value": {"value": _jsonify(self.value), "basis": _basis_line(self.name, self.inputs)},
            "inputs": _jsonify(self.inputs),
        }


def _basis_line(name: str, inputs: dict) -> str:
    """A short, declarative human-readable basis for the metric (voice rules: no !/em-dash/emoji)."""
    if name == "true_revenue":
        return (
            f"Sum of {len(inputs.get('qualifying', []))} qualifying credits; "
            f"{len(inputs.get('excluded', []))} deposits excluded by rule."
        )
    if name == "average_daily_balance":
        return f"Sum of end-of-day balances over {inputs.get('days', 0)} calendar days, divided by days."
    if name == "negative_days":
        return f"{len(inputs.get('days_negative', []))} calendar days ended with a negative balance."
    if name == "nsf_count":
        return f"{len(inputs.get('events', []))} NSF or returned-item or overdraft events detected."
    if name == "deposit_count":
        return f"{inputs.get('qualifying_deposit_count', 0)} qualifying credit transactions."
    if name == "deposit_consistency":
        return "Coefficient of variation of monthly revenue. Lower is steadier."
    if name == "month_over_month_trend":
        return f"Net change in revenue across the period. Direction {inputs.get('direction', 'flat')}."
    if name == "dscr_proxy":
        return (
            f"Identifiable fixed obligations of {inputs.get('fixed_obligations', '0')} "
            f"divided by true monthly revenue of {inputs.get('true_monthly_revenue', '0')}."
        )
    if name == "fixed_obligations_total":
        return (
            f"Sum of {len(inputs.get('classified', []))} classified non-MCA obligations; "
            f"{len(inputs.get('unclassified', []))} debits left unclassified."
        )
    if name == "supportable_advance_low":
        return (
            f"True monthly revenue times the house low multiple of "
            f"{inputs.get('low_multiple', '0')}."
        )
    if name == "supportable_advance_high":
        return (
            f"True monthly revenue times the house high multiple of "
            f"{inputs.get('high_multiple', '0')}."
        )
    if name == "residual_payment_capacity":
        return (
            f"Estimated capacity of {inputs.get('estimated_capacity', '0')} "
            f"minus existing MCA burden of {inputs.get('existing_mca_burden', '0')}."
        )
    if name == "holdback_capacity":
        return (
            f"Holdback capacity from card-settlement volume. Provenance "
            f"{inputs.get('provenance', 'unavailable')}."
        )
    return "Derived from canonical transactions."


def as_record(name: str, value: Decimal | int, inputs: dict) -> MetricRecord:
    """Wrap a metric's ``(value, inputs)`` into a MetricRecord (the explanation invariant)."""
    return MetricRecord(name=name, value=value, inputs=inputs)


def build_scrub_records(
    opening: Decimal,
    txns: list,
    period_start: date,
    period_end: date,
    monthly_revenue: list[Decimal] | None = None,
    *,
    obligation_debits: list | None = None,
    true_monthly_revenue: Decimal | None = None,
    existing_mca_burden: Decimal | None = None,
    card_settlement_volume: Decimal | None = None,
) -> list[MetricRecord]:
    """Compute every headline scrub metric for one statement period and wrap each as a record.

    ``monthly_revenue`` (the per-month true_revenue series across the deal's 3 months) drives
    deposit_consistency + month_over_month_trend; when omitted the single-period revenue is used
    as a one-element series so the records still carry a (flat) trend.

    The §8 obligation + §12 capacity records are appended only when their inputs are supplied so
    the existing headline-metric callers are unaffected (the §8/§12 inputs are not derivable from
    the txn list alone):

      - ``obligation_debits`` + ``true_monthly_revenue`` drive the §8 ``fixed_obligations_total``
        + ``dscr_proxy`` records (the classifier keys on the descriptor, never the amount, D-15).
      - ``true_monthly_revenue`` drives the §12 ``supportable_advance_low`` / ``_high`` band
        (the house band is read from scrub.capacity_config, the single worker home, D-10).
      - ``existing_mca_burden`` (the sum of detected_position.estimated_burden) drives
        ``residual_payment_capacity`` against the high band.
      - ``card_settlement_volume`` (None when not isolable, D-08) drives ``holdback_capacity``.

    All §8/§12 inputs are passed in directly (the already-computed true monthly revenue + existing
    burden); none is re-read from a statement summary box (the traceability invariant, T-105-05).
    """
    tr_value, tr_inputs = true_revenue(txns, DEFAULT_EXCLUSION_RULES)
    series = monthly_revenue if monthly_revenue is not None else [tr_value]

    records = [
        as_record("true_revenue", tr_value, tr_inputs),
        as_record("average_daily_balance", *average_daily_balance(opening, txns, period_start, period_end)),
        as_record("negative_days", *negative_days(opening, txns, period_start, period_end)),
        as_record("nsf_count", *nsf_count(txns)),
        as_record("deposit_count", *deposit_count(txns, DEFAULT_EXCLUSION_RULES)),
        as_record("deposit_consistency", *deposit_consistency(series)),
        as_record("month_over_month_trend", *month_over_month_trend(series)),
    ]

    # §8 obligation classification + DSCR proxy (REQ-2). Appended only when the obligation debits
    # and the true monthly revenue (the DSCR denominator) are both supplied.
    if obligation_debits is not None and true_monthly_revenue is not None:
        classified = classify_obligations(obligation_debits)
        fixed_total = sum(
            (abs(c["amount"]) for c in classified["classified"]), Decimal("0")
        )
        records.append(
            as_record(
                "fixed_obligations_total",
                fixed_total,
                {
                    "classified": classified["classified"],
                    "unclassified": classified["unclassified"],
                    "true_monthly_revenue": str(true_monthly_revenue),
                },
            )
        )
        records.append(as_record("dscr_proxy", *dscr_proxy(fixed_total, true_monthly_revenue)))

    # §12 generic capacity (REQ-7). The supportable-advance band needs the true monthly revenue;
    # the residual + holdback build on it when their own inputs are present.
    if true_monthly_revenue is not None:
        (low, high), adv_inputs = supportable_advance(true_monthly_revenue)
        records.append(as_record("supportable_advance_low", low, adv_inputs))
        records.append(as_record("supportable_advance_high", high, adv_inputs))

        if existing_mca_burden is not None:
            records.append(
                as_record(
                    "residual_payment_capacity",
                    *residual_payment_capacity(high, existing_mca_burden),
                )
            )

        hb_value, hb_inputs = holdback_capacity(card_settlement_volume)
        # holdback value may be None (unavailable, D-08); persist 0 as the headline with the
        # provenance carried in inputs so the record stays explainable without a guessed figure.
        records.append(
            as_record("holdback_capacity", hb_value if hb_value is not None else Decimal("0"), hb_inputs)
        )

    return records


def compute_and_store_scrub(
    session: Session,
    *,
    org_id: str,
    deal_id: str,
    opening: Decimal,
    txns: list,
    period_start: date,
    period_end: date,
    monthly_revenue: list[Decimal] | None = None,
    statement_id: str | None = None,
) -> list[MetricRecord]:
    """Compute the scrub metrics for a STATEMENT and STAGE a ScrubMetric row per metric (org-scoped).

    PER-STATEMENT (file-removal feature): when ``statement_id`` is given, the metrics are stamped
    with it and the idempotent delete is scoped to THAT statement — so each of a deal's statements
    keeps its own scrub set side by side (the api merges the non-excluded ones on the spot, and a
    removed statement simply drops from the aggregate). When ``statement_id`` is None (legacy /
    unit-test callers) the delete is scoped to the whole (org, deal) and the rows carry a null
    statement id, preserving the old deal-wide-overwrite behavior.

    Idempotent either way: a re-run overwrites rather than duplicating (the same convention the
    runner uses for Statement + ReconResult). The caller commits; this stages writes in the
    caller's transaction. Returns the MetricRecords so the runner / summary PDF can reuse them.
    """
    records = build_scrub_records(opening, txns, period_start, period_end, monthly_revenue)

    del_stmt = delete(ScrubMetric).where(
        ScrubMetric.org_id == org_id,
        ScrubMetric.deal_id == deal_id,
    )
    # Scope the idempotent delete to the statement when known so sibling statements are untouched;
    # otherwise fall back to the deal-wide clear (legacy single-set behavior).
    if statement_id is not None:
        del_stmt = del_stmt.where(ScrubMetric.statement_id == statement_id)
    session.execute(del_stmt)

    for rec in records:
        payload = rec.to_json()
        session.add(
            ScrubMetric(
                id=str(uuid.uuid4()),
                org_id=org_id,
                deal_id=deal_id,
                statement_id=statement_id,
                name=rec.name,
                value=payload["value"],
                inputs=payload["inputs"],
            )
        )
    return records
