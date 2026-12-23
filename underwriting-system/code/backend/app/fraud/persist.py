"""Persist fired §10 statistical signals as Discrepancy rows (the §10-flag data contract, D-06).

Each fired §10 signal MUST reach the Discrepancy Review + the send-gate, which read the shared
``Discrepancy`` table (plan 10.5-01: one discriminated table, two producers). This module is the
worker half of that contract: it runs the per-deal §10 compute (``statistical_signals_for_deal``)
over ALL of a deal's reconciled statements and STAGES one ``Discrepancy(kind='statistical',
status='open')`` row per fired flag, org-scoped, idempotently.

Persistence convention (mirrors ``scrub.explanation.compute_and_store_scrub``): the writes are
staged in the CALLER's transaction (the caller commits), and a re-run is idempotent — prior
``kind='statistical'`` rows for this (org, deal) are DELETED first so an at-least-once re-run
OVERWRITES rather than duplicates. The delete is SCOPED to ``kind='statistical'`` so the §9
``kind='consistency'`` rows the api writes (plan 10.5-05) are never touched (T-105-08b).

DETERMINISM (D-15): every input the signals read (period dates, opening balances, amounts,
fingerprints) is DATA carried on the statement dicts — there is NO wall-clock read in the compute
path. The only ``created_at`` timestamp is the row's audit stamp, supplied by the caller / a
single ``_now()`` at the write boundary, not consumed by any signal.

ADVISORY (T-105-07): a fired §10 flag is surfaced for human resolution; it NEVER raises and never
blocks the job. ``compute_and_store_fraud_flags`` returns the staged flag list and swallows no
real error other than the advisory-skip already handled inside the per-deal compute.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.db.models import Discrepancy
from app.fraud.signals import statistical_signals_for_deal


def _now() -> datetime:
    """The row audit timestamp (NOT a signal input — D-15 determinism is unaffected)."""
    return datetime.now(timezone.utc)


def compute_and_store_fraud_flags(
    session: Session,
    *,
    org_id: str,
    deal_id: str,
    statements: list[dict],
    recon_results: list[dict] | None = None,
) -> list[dict]:
    """Run the per-deal §10 compute and STAGE a Discrepancy(kind='statistical') row per fired flag.

    Args:
        session: the caller's SQLAlchemy session (the caller commits; we only stage writes).
        org_id / deal_id: the tenant + deal scope carried onto every staged row.
        statements: the deal's statements (the per-deal compute input) — each a dict carrying
            ``transactions``, an optional ``beginning_balance``/``opening``, and ``parse_metadata``.
        recon_results: the per-statement recon verdicts (passed through to the compute).

    Returns the list of fired ``{name, detail, severity}`` flags (the staged statistical rows).
    Idempotent: any prior ``kind='statistical'`` rows for this (org, deal) are removed first;
    the §9 ``kind='consistency'`` rows are left untouched (the delete is scoped to kind).
    """
    flags = statistical_signals_for_deal(statements, recon_results=recon_results or [])

    # Idempotent overwrite, SCOPED to kind='statistical' so §9 consistency rows survive (T-105-08b).
    session.execute(
        delete(Discrepancy).where(
            Discrepancy.org_id == org_id,
            Discrepancy.deal_id == deal_id,
            Discrepancy.kind == "statistical",
        )
    )

    created_at = _now()
    for flag in flags:
        session.add(
            Discrepancy(
                id=str(uuid.uuid4()),
                org_id=org_id,
                deal_id=deal_id,
                kind="statistical",
                check_name=flag["name"],
                severity=flag["severity"],
                detail=flag["detail"],
                status="open",  # the worker only ever opens; resolution is the api's audited action
                created_at=created_at,
            )
        )
    return flags
