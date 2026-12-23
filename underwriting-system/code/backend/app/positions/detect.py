"""Existing-position detection by FINGERPRINT, never amount (D-15).

Detect recurring MCA debits and match them against the synthetic/test-only funder-signature
dictionary on STABLE fingerprints, in this precedence (10-RESEARCH match_funder + D-15); the
cadence is read only after a match:

    1. ACH Company ID  — the single strongest anchor (the NACHA originator Company Identification
       travels with the debit; a bank places an ACH block on the funder's specific Company ID).
    2. Name pattern    — a fuzzy match of the signature's name_pattern against the debit
       description (rapidfuzz partial_ratio >= 90), used when no Company ID is printed.
    Then cadence       — daily (~every business day) or weekly, read from the matched debits'
                         RHYTHM to scale the payment; it is not a match key.

AMOUNT IS NEVER A MATCH KEY. Funders deliberately vary the debit by a few cents or split one
debit into two, and amounts vary per merchant, so keying on amount would let a merchant hide a
position by nudging the amount (T-10-41). Amount is used ONLY to ESTIMATE the payment per cycle
(the median of the recent debits) once a position is already matched on its fingerprint.

Each detected position is emitted as ``status="detected"`` (D-16 — shown as "detected, review"
for the broker to confirm or dismiss; the funder dictionary grows only on a confirmed match).
"""

from __future__ import annotations

import statistics
import uuid
from collections import defaultdict
from datetime import date
from decimal import Decimal
from typing import Protocol

from rapidfuzz import fuzz
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.db.models import DetectedPosition

# A recurring debit needs at least this many occurrences to read as an ongoing position (not a
# one-off charge). Two is the floor; an MCA shows up far more often, but a low floor keeps the
# detection sensitive on a single-month statement window.
_MIN_OCCURRENCES = 2

# rapidfuzz partial_ratio threshold for a name-pattern fingerprint match (RESEARCH match_funder).
_NAME_MATCH_THRESHOLD = 90


class _Txn(Protocol):
    date: date
    raw_description: str
    amount: Decimal
    direction: str
    ach_company_id: str | None


def _match_signature(txn: _Txn, funder_signatures: list[dict]) -> tuple[dict, dict] | None:
    """Fingerprint one debit against the signatures. Returns (signature, evidence) or None.

    Precedence: ACH Company ID (strongest anchor) -> name_pattern fuzzy match (>= 90). Amount is
    never consulted. ``evidence`` records WHICH fingerprint matched (the explainable basis).
    """
    for sig in funder_signatures:
        company_id = sig.get("ach_company_id")
        if company_id and txn.ach_company_id and txn.ach_company_id == company_id:
            return sig, {"company_id": company_id}
    for sig in funder_signatures:
        pattern = sig.get("name_pattern")
        if pattern and fuzz.partial_ratio(pattern.lower(), txn.raw_description.lower()) >= _NAME_MATCH_THRESHOLD:
            return sig, {"company_id": None, "matched_pattern": pattern}
    return None  # amount is NEVER used as a match key (D-15)


def _detect_cadence(debit_dates: list[date], signature_cadence: str | None) -> str:
    """Infer the debit rhythm (daily / weekly) from the gaps between debits.

    The signature's declared cadence is the tie-breaker; the observed median gap confirms it.
    A median gap of <= 3 days reads daily (every business day); a gap around a week reads weekly.
    """
    if len(debit_dates) < 2:
        return signature_cadence or "unknown"
    ordered = sorted(debit_dates)
    gaps = [(ordered[i + 1] - ordered[i]).days for i in range(len(ordered) - 1)]
    median_gap = statistics.median(gaps)
    if median_gap <= 3:
        observed = "daily"
    elif median_gap <= 10:
        observed = "weekly"
    else:
        observed = signature_cadence or "monthly"
    # Prefer the observed rhythm; fall back to the signature's declared cadence.
    return observed if observed in ("daily", "weekly") else (signature_cadence or observed)


def _median_amount(amounts: list[Decimal]) -> Decimal:
    """Median of the (positive) debit magnitudes — for ESTIMATION only, never matching."""
    ordered = sorted(amounts)
    n = len(ordered)
    if n == 0:
        return Decimal("0")
    mid = n // 2
    if n % 2 == 1:
        return ordered[mid]
    return (ordered[mid - 1] + ordered[mid]) / 2


def detect_positions(txns: list[_Txn], funder_signatures: list[dict]) -> list[dict]:
    """Detect existing MCA positions by fingerprint (Company ID / name pattern / cadence; D-15).

    Groups the matching DEBITS by funder, requires a recurring rhythm (>= 2 occurrences), and
    emits one position per funder with ``{funder_guess, cadence, estimated_payment,
    estimated_burden, evidence, status="detected"}``. ``estimated_payment`` is the MEDIAN of the
    debit magnitudes (estimation only); ``estimated_burden`` is the per-cycle payment scaled to a
    monthly figure by the cadence. Amount never enters the matching decision.
    """
    # Group matched debits by funder name (the fingerprint identity), preserving the evidence.
    grouped: dict[str, dict] = defaultdict(
        lambda: {"signature": None, "amounts": [], "dates": [], "evidence": {}}
    )
    for t in txns:
        if t.amount >= 0:  # only debits (money out) can be a position payment
            continue
        matched = _match_signature(t, funder_signatures)
        if matched is None:
            continue
        sig, evidence = matched
        funder = sig["funder_name"]
        bucket = grouped[funder]
        bucket["signature"] = sig
        bucket["amounts"].append(-t.amount)  # store the positive magnitude
        bucket["dates"].append(t.date)
        # Keep the strongest evidence seen (a company_id beats a name-pattern fallback).
        if evidence.get("company_id") and not bucket["evidence"].get("company_id"):
            bucket["evidence"] = evidence
        elif not bucket["evidence"]:
            bucket["evidence"] = evidence

    positions: list[dict] = []
    for funder, bucket in grouped.items():
        dates = bucket["dates"]
        if len(dates) < _MIN_OCCURRENCES:
            continue  # a single isolated debit is not an ongoing position
        sig = bucket["signature"]
        cadence = _detect_cadence(dates, sig.get("cadence"))
        estimated_payment = _median_amount(bucket["amounts"])
        # Estimated monthly burden from the cadence: daily ~= 22 business days, weekly ~= 4.33.
        if cadence == "daily":
            burden = estimated_payment * Decimal("22")
        elif cadence == "weekly":
            burden = (estimated_payment * Decimal("52") / Decimal("12")).quantize(Decimal("0.01"))
        else:
            burden = estimated_payment
        evidence = dict(bucket["evidence"])
        evidence["debit_dates"] = [d.isoformat() for d in sorted(dates)]
        evidence["occurrences"] = len(dates)
        positions.append(
            {
                "funder_guess": funder,
                "cadence": cadence,
                "estimated_payment": estimated_payment,
                "estimated_burden": burden,
                "evidence": evidence,
                "status": "detected",  # D-16: detected, review (broker confirms / dismisses)
            }
        )
    # Deterministic order (by funder name) so output is stable across runs.
    positions.sort(key=lambda p: p["funder_guess"])
    return positions


def detect_and_store_positions(
    session: Session,
    *,
    org_id: str,
    deal_id: str,
    txns: list[_Txn],
    funder_signatures: list[dict],
) -> list[dict]:
    """Detect positions and STAGE a DetectedPosition row per match (org-scoped, idempotent).

    Idempotent: any prior DetectedPosition rows for this (org, deal) are removed first so an
    at-least-once re-run overwrites rather than duplicating. The caller commits; this stages
    writes in the caller's transaction. Returns the detected positions (for the summary PDF).
    """
    positions = detect_positions(txns, funder_signatures)

    session.execute(
        delete(DetectedPosition).where(
            DetectedPosition.org_id == org_id,
            DetectedPosition.deal_id == deal_id,
        )
    )
    for pos in positions:
        session.add(
            DetectedPosition(
                id=str(uuid.uuid4()),
                org_id=org_id,
                deal_id=deal_id,
                funder_guess=pos["funder_guess"],
                cadence=pos["cadence"],
                estimated_payment=pos["estimated_payment"],
                estimated_burden=pos["estimated_burden"],
                evidence=pos["evidence"],
                status=pos["status"],
            )
        )
    return positions
