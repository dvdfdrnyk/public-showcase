"""Per-job orchestration: Tier-0 -> parse (subprocess) -> normalize -> idempotent persist.

``process_job`` takes one claimed ParseJob and a Session and runs the worker pipeline for
its file:

    1. Resolve the DealFile (the server-assigned stored path — never a client raw path,
       T-10-25) for the job's (org_id, deal_id, deal_file_id).
    2. Tier-0 classify (digital vs scanned).
    3. parse_file in a FRESH SUBPROCESS (Pattern 3 / D-10 — EasyOCR leak isolation).
    4. normalize to a validated CanonicalStatement (req 5).
    5. Persist a Statement + its Transaction rows IDEMPOTENTLY, keyed on
       (deal_id, deal_file_id) (at-least-once delivery, RESEARCH Pattern 1 / T-10-23):
       a re-run overwrites rather than duplicates.
    6. Record latency_ms + resource_proxy + warnings on the parse_job row (req 13 metering).

A ParseError / NormalizationError (req 7 structured failures) is surfaced to the caller
(the claim/mark_failed layer) — it is NOT swallowed — so the file lands in Needs Attention
(handled in 10-07) rather than a silent pass. org_id is carried onto every written row so
tenant scoping reaches into the worker (RESEARCH Pattern 2).
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

import json

from app.db.models import (
    DealFile,
    FunderSignature,
    ParseJob,
    ReconResult,
    Statement,
    Transaction,
)
from app.fraud.persist import compute_and_store_fraud_flags
from app.jobs.claim import mark_complete, mark_needs_attention
from app.jobs.failure_ladder import (
    NEEDS_ATTENTION,
    Outcome,
    ParseAttempt,
    route_outcome,
)
from app.parsing.normalize import NormalizationError, to_canonical
from app.parsing.parse import SUS_PARSE_DEFAULTS, ParseError, parse_file
from app.parsing.tier0 import classify
from app.positions.detect import detect_and_store_positions
from app.reconciliation.reconcile import reconcile_month
from app.schema.canonical import CanonicalStatement, ParseMetadata
from app.scrub.explanation import compute_and_store_scrub


def _load_funder_signatures(session: Session, org_id: str) -> list[dict]:
    """Load the org's funder signatures (the fingerprint reference) from the DB.

    Production reads the per-org ``funder_signature`` table (seeded test-only in Phase 10,
    D-15/D-23 — it MUST NOT carry into Phase 11). Returns the signature dicts the fingerprint
    matcher consumes; an org with no signatures simply detects no positions.
    """
    rows = session.execute(
        select(FunderSignature).where(FunderSignature.org_id == org_id)
    ).scalars().all()
    return [
        {
            "funder_name": r.funder_name,
            "ach_company_id": r.ach_company_id,
            "name_pattern": r.name_pattern,
            "cadence": None,  # cadence is inferred from the debit rhythm, not the signature row
        }
        for r in rows
    ]

def _load_deal_statements_for_fraud(
    session: Session, *, org_id: str, deal_id: str
) -> tuple[list[dict], list[dict]]:
    """Load ALL of a deal's persisted statements (+ recon verdicts) for the per-deal §10 compute.

    The per-deal §10 signals (template-reuse across the months, Benford over the pooled sample,
    impossible-sequence / rounding per statement) need EVERY reconciled statement of the deal, not
    just the one this job persisted (BLOCKER 2). We read the deal's Statement rows back (the ones
    persist_statement just staged are visible within the caller's transaction), pull each
    statement's Transactions, and shape a statement dict the compute consumes
    (``transactions`` + ``beginning_balance`` + ``parse_metadata``). The recon verdicts are loaded
    alongside for parity with the orchestrator. Everything read is DATA already on the rows — no
    wall-clock (D-15).
    """
    statements = session.execute(
        select(Statement).where(
            Statement.org_id == org_id,
            Statement.deal_id == deal_id,
        )
    ).scalars().all()

    statement_dicts: list[dict] = []
    for stmt in statements:
        txn_rows = session.execute(
            select(Transaction).where(Transaction.statement_id == stmt.id)
        ).scalars().all()
        statement_dicts.append(
            {
                "period_start": stmt.period_start.date()
                if isinstance(stmt.period_start, datetime)
                else stmt.period_start,
                "period_end": stmt.period_end.date()
                if isinstance(stmt.period_end, datetime)
                else stmt.period_end,
                "beginning_balance": stmt.beginning_balance,
                "parse_metadata": stmt.parse_metadata or {},
                "transactions": [
                    {
                        "date": t.date.date() if isinstance(t.date, datetime) else t.date,
                        "amount": t.amount,
                        "direction": t.direction,
                        "balance_after": t.balance_after,
                        "raw_description": t.raw_description,
                    }
                    for t in txn_rows
                ],
            }
        )

    recon_rows = session.execute(
        select(ReconResult).where(
            ReconResult.org_id == org_id,
            ReconResult.deal_id == deal_id,
        )
    ).scalars().all()
    recon_results = [{"passed": bool(r.passed), "delta": str(r.delta)} for r in recon_rows]
    return statement_dicts, recon_results


_PARSER_VERSION = "opendataloader-pdf@2.4.7"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _resolve_deal_file(session: Session, job: ParseJob) -> DealFile:
    """Load the DealFile for this job, scoped to the job's org (tenant isolation)."""
    stmt = select(DealFile).where(
        DealFile.id == job.deal_file_id,
        DealFile.org_id == job.org_id,
        DealFile.deal_id == job.deal_id,
    )
    deal_file = session.execute(stmt).scalar_one_or_none()
    if deal_file is None:
        raise FileNotFoundError(
            f"deal_file {job.deal_file_id} not found for org {job.org_id} / deal {job.deal_id}"
        )
    return deal_file


def persist_statement(
    session: Session,
    *,
    org_id: str,
    deal_id: str,
    deal_file_id: str,
    canonical: CanonicalStatement,
) -> str:
    """Idempotently upsert a Statement (+ Transaction rows) keyed on (deal_id, deal_file_id).

    At-least-once delivery (Pattern 1): a job may be reclaimed and re-run after a crash, so
    we DELETE any prior Statement for this (deal_id, deal_file_id) and its child Transaction
    rows, then insert fresh — a re-run overwrites rather than duplicating (T-10-23). The
    caller commits; this function only stages the writes within the caller's transaction.
    """
    # Find + remove any prior statement(s) for this file (and their transactions).
    prior_ids = session.execute(
        select(Statement.id).where(
            Statement.org_id == org_id,
            Statement.deal_id == deal_id,
            Statement.deal_file_id == deal_file_id,
        )
    ).scalars().all()
    if prior_ids:
        session.execute(
            delete(Transaction).where(Transaction.statement_id.in_(prior_ids))
        )
        session.execute(delete(Statement).where(Statement.id.in_(prior_ids)))

    statement_id = str(uuid.uuid4())
    session.add(
        Statement(
            id=statement_id,
            org_id=org_id,
            deal_id=deal_id,
            deal_file_id=deal_file_id,
            account=canonical.account,
            period_start=datetime.combine(
                canonical.period_start, datetime.min.time(), tzinfo=timezone.utc
            ),
            period_end=datetime.combine(
                canonical.period_end, datetime.min.time(), tzinfo=timezone.utc
            ),
            beginning_balance=canonical.beginning_balance,
            ending_balance_stated=canonical.ending_balance_stated,
            bank_guess=canonical.bank_guess,
            is_scanned=canonical.is_scanned,
            parse_metadata=canonical.parse_metadata.model_dump(mode="json"),
            created_at=_now(),
        )
    )
    for txn in canonical.transactions:
        session.add(
            Transaction(
                id=str(uuid.uuid4()),
                org_id=org_id,
                statement_id=statement_id,
                date=datetime.combine(
                    txn.date, datetime.min.time(), tzinfo=timezone.utc
                ),
                type=txn.type,
                raw_description=txn.raw_description,
                amount=txn.amount,
                direction=txn.direction,
                balance_after=txn.balance_after,
                external_id=txn.external_id,
                ach_company_id=txn.ach_company_id,
            )
        )
    return statement_id


def reconcile_and_store(
    session: Session,
    *,
    org_id: str,
    deal_id: str,
    statement_id: str,
    canonical: CanonicalStatement,
) -> dict:
    """Reconcile a statement month at $0.01 and persist the verdict as a ReconResult row (req 6).

    Reconciliation is the SPEC's correctness gate (D-09 — there is no per-element confidence,
    so whether the numbers ADD UP is the only trust signal). We compute the monthly identity
    (opening + credits − debits vs the stated closing) and persist the result — including the
    explanation-layer ``inputs`` {opening, credits, debits} (req 13) — org-scoped, keyed to the
    statement. A FAIL (|delta| > $0.01) is the signal that routes the deal toward Needs
    Attention (handled by the failure ladder) and is selling-state (a) (recon failure with the
    math visible). Writes are IDEMPOTENT: any prior ReconResult for this statement is removed
    first so an at-least-once re-run overwrites rather than duplicating.

    The caller commits; this stages writes within the caller's transaction. Returns the recon
    result dict (so the runner/ladder can act on ``passed`` without re-querying).
    """
    result = reconcile_month(
        canonical.beginning_balance,
        canonical.ending_balance_stated,
        canonical.transactions,
    )

    # Idempotent: drop any prior recon row for this statement before inserting fresh.
    session.execute(
        delete(ReconResult).where(
            ReconResult.org_id == org_id,
            ReconResult.statement_id == statement_id,
        )
    )
    session.add(
        ReconResult(
            id=str(uuid.uuid4()),
            org_id=org_id,
            deal_id=deal_id,
            statement_id=statement_id,
            computed_closing=result["computed_closing"],
            stated_closing=result["stated_closing"],
            delta=result["delta"],
            passed=result["passed"],
            # JSON column: serialize the Decimal inputs as strings to preserve exactness.
            inputs={k: str(v) for k, v in result["inputs"].items()},
            created_at=_now(),
        )
    )
    return result


@dataclass
class JobResult:
    """The structured result of a successful ``process_job`` run (the ladder's input feed)."""

    statement_id: str
    recon_passed: bool
    recon_delta: Decimal
    latency_ms: int
    resource_proxy: dict


def process_job(session: Session, job: ParseJob) -> JobResult:
    """Run the full pipeline for one claimed job; return the recon verdict + metering.

    Raises ParseError / NormalizationError (structured failures, req 7) so the caller
    (:func:`run_job`) routes the file to Needs Attention. On success it persists the
    statement + the ReconResult and returns a :class:`JobResult` so the caller can drive the
    failure ladder on the recon verdict WITHOUT re-querying.
    """
    deal_file = _resolve_deal_file(session, job)

    # Tier-0 first enforces the size, header and page-count limits (SR-05), then classifies.
    tier0 = classify(deal_file.path)
    # Use the SUS production parse config (cluster table method — recovers multi-page rows the
    # border default drops; see SUS_PARSE_DEFAULTS in app.parsing.parse).
    parsed = parse_file(deal_file.path, tier0.is_scanned, options=SUS_PARSE_DEFAULTS)

    metadata = ParseMetadata(
        path=deal_file.path,
        parser_version=_PARSER_VERSION,
        latency_ms=parsed.latency_ms,
        resource_proxy=parsed.resource_proxy,
        warnings=parsed.warnings,
    )
    canonical = to_canonical(parsed.elements, tier0, metadata)

    statement_id = persist_statement(
        session,
        org_id=job.org_id,
        deal_id=job.deal_id,
        deal_file_id=job.deal_file_id,
        canonical=canonical,
    )

    # Reconciliation gate (req 6): persist a per-month ReconResult right after the statement.
    # A FAIL here is what the failure ladder (Task 2) routes toward Needs Attention.
    recon = reconcile_and_store(
        session,
        org_id=job.org_id,
        deal_id=job.deal_id,
        statement_id=statement_id,
        canonical=canonical,
    )

    # Scrub profile (req 8/13): after reconciliation, compute the derived metrics for this
    # statement period from the canonical transactions and persist ScrubMetric rows with the
    # explanation layer. The deal-level cross-month series (consistency / MoM trend) is assembled
    # in the matching plan (10-11) where all 3 months are present; here we compute the per-period
    # metrics so each statement contributes its scrub the moment it reconciles.
    compute_and_store_scrub(
        session,
        org_id=job.org_id,
        deal_id=job.deal_id,
        opening=canonical.beginning_balance,
        txns=list(canonical.transactions),
        period_start=canonical.period_start,
        period_end=canonical.period_end,
        # Per-statement scrub (file-removal feature): stamp this statement so the api can merge the
        # deal's non-excluded statements on the spot + drop a removed one. Idempotent per statement.
        statement_id=statement_id,
    )

    # Existing-position detection (D-15): fingerprint the recurring debits against the org's
    # funder signatures (ACH Company ID / name pattern / cadence, NEVER amount) and persist the
    # detected positions as "detected, review" (D-16). Reads the per-org signature table (seeded
    # test-only in Phase 10); an org with no signatures simply detects nothing.
    funder_signatures = _load_funder_signatures(session, job.org_id)
    detect_and_store_positions(
        session,
        org_id=job.org_id,
        deal_id=job.deal_id,
        txns=list(canonical.transactions),
        funder_signatures=funder_signatures,
    )

    # §10 statistical/behavioral fraud signals (REQ-5 / D-06): the per-deal compute runs the four
    # signals over ALL of the deal's reconciled statements (template-reuse / Benford / sequence /
    # rounding) and PERSISTS each fired flag as a Discrepancy(kind='statistical', status='open')
    # row so it reaches the Discrepancy Review + send-gate. This is the deterministic per-deal
    # compute SITE (BLOCKER 2): it sees the statement(s) persisted above for this (org, deal), not
    # just this job's one statement — a mid-ingest deal recomputes (idempotent overwrite) on the
    # next statement's job. ADVISORY (T-105-07): a fired §10 flag NEVER blocks the job; the rows
    # commit atomically with the statement in run_job's session.commit().
    deal_statements, deal_recon = _load_deal_statements_for_fraud(
        session, org_id=job.org_id, deal_id=job.deal_id
    )
    compute_and_store_fraud_flags(
        session,
        org_id=job.org_id,
        deal_id=job.deal_id,
        statements=deal_statements,
        recon_results=deal_recon,
    )

    # Record parse metering on the job row (req 13).
    job.latency_ms = parsed.latency_ms
    job.resource_proxy = parsed.resource_proxy
    job.warnings = {"warnings": parsed.warnings}
    return JobResult(
        statement_id=statement_id,
        recon_passed=bool(recon["passed"]),
        recon_delta=recon["delta"],
        latency_ms=parsed.latency_ms,
        resource_proxy=parsed.resource_proxy,
    )


def run_job(session: Session, *, job_id: str, worker_id: str) -> Outcome:
    """Orchestrate one claimed job to a TERMINAL outcome via the graceful failure ladder (req 7).

    Wraps the parse -> normalize -> reconcile sequence so ANY failure produces a terminal,
    VISIBLE parse_job state — never a silent crash, never a lingering ``in_progress``:

      - a structured ParseError / NormalizationError (generic-path failure, rung 2) ->
        ``needs_attention`` with a manual-entry path;
      - a parsed-but-recon-FAILED statement (rung 3) -> ``needs_attention`` (recon is the
        correctness gate, D-09; the computed-vs-stated delta is surfaced);
      - a clean, reconciled statement -> ``complete``;
      - any UNEXPECTED exception is ALSO caught and routed to ``needs_attention`` (recoverable)
        rather than escaping and leaving the job spinning — the terminal-state invariant.

    The latency/resource metering is written on EVERY path (req 13), and a structured reason
    is recorded in ``warnings``. The 10-05 visibility-timeout backstop guarantees a job that
    is never picked up here still becomes terminal within the 5-minute bound. The ownership
    guard in the terminal writers means a reclaimed job cannot be clobbered.
    """
    job = session.get(ParseJob, job_id)
    if job is None:
        raise FileNotFoundError(f"parse_job {job_id} not found")

    started = datetime.now(timezone.utc)

    try:
        result = process_job(session, job)
        # Persist the statement + recon staged by process_job.
        session.commit()
        attempt = ParseAttempt(
            template_failed=True,  # spine has no Tier-1 templates yet (D-11) -> passthrough
            generic_succeeded=True,
            recon_passed=result.recon_passed,
            recon_delta=result.recon_delta,
        )
        outcome = route_outcome(attempt)
        latency_ms = result.latency_ms
        resource_proxy = result.resource_proxy
    except (ParseError, NormalizationError) as exc:
        # Generic-path failure (rung 2): structured, recoverable -> Needs Attention.
        session.rollback()
        attempt = ParseAttempt(
            template_failed=True, generic_succeeded=False, error=exc
        )
        outcome = route_outcome(attempt)
        latency_ms = int((datetime.now(timezone.utc) - started).total_seconds() * 1000)
        resource_proxy = {"latency_ms": latency_ms, "failure": type(exc).__name__}
    except Exception as exc:  # noqa: BLE001 - terminal-state invariant: never let one escape
        # An UNEXPECTED fault is still routed to a recoverable terminal state, never a silent
        # crash or an infinite spinner. (A bad PDF crashing the subprocess is already a
        # ParseError; this guards a defensive last resort.)
        session.rollback()
        attempt = ParseAttempt(
            template_failed=True,
            generic_succeeded=False,
            error=RuntimeError(f"unexpected worker fault: {exc}"),
        )
        outcome = route_outcome(attempt)
        latency_ms = int((datetime.now(timezone.utc) - started).total_seconds() * 1000)
        resource_proxy = {"latency_ms": latency_ms, "failure": type(exc).__name__}

    _write_terminal(
        session,
        job_id=job_id,
        worker_id=worker_id,
        outcome=outcome,
        latency_ms=latency_ms,
        resource_proxy=resource_proxy,
    )
    return outcome


def _write_terminal(
    session: Session,
    *,
    job_id: str,
    worker_id: str,
    outcome: Outcome,
    latency_ms: int,
    resource_proxy: dict,
) -> None:
    """Write the ladder's terminal state to the parse_job row (req 7/13).

    A structured reason (the ladder outcome) is recorded in ``warnings`` on EVERY terminal
    path so a failure is visible, never silent. Metering (latency/resource) is recorded even
    on the Needs-Attention path (req 13). The terminal writers carry the ownership guard.
    """
    warnings_json = json.dumps({"outcome": outcome.as_dict()})
    if outcome.state == NEEDS_ATTENTION:
        mark_needs_attention(
            session,
            job_id,
            worker_id,
            warnings=warnings_json,
            latency_ms=latency_ms,
            resource_proxy=json.dumps(resource_proxy),
        )
    else:  # COMPLETE
        mark_complete(
            session,
            job_id,
            worker_id,
            latency_ms=latency_ms,
            resource_proxy=json.dumps(resource_proxy),
        )
