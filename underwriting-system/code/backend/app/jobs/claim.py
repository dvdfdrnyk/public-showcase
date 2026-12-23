"""DB-backed parse-job claim: FOR UPDATE SKIP LOCKED + visibility timeout (RESEARCH Pattern 1).

The parse_job row IS the queue (D-07 — no Redis). ``claim`` atomically leases ONE job:

  - eligible rows: ``status='queued'`` OR a ZOMBIE (``status='in_progress'`` whose
    ``visible_at`` lease has expired — a worker that died mid-parse, Pitfall 4);
  - ``FOR UPDATE SKIP LOCKED LIMIT 1`` so concurrent workers never block on or double-claim
    the same row (the canonical Postgres queue primitive);
  - flips it to ``in_progress`` with a FUTURE ``visible_at`` lease, stamps ``worker_id``,
    and increments ``attempts``;
  - the claim COMMITS immediately so the row lock releases and the ``visible_at`` lease (not
    a held lock) governs reclaim while the job is processed.

Delivery is AT-LEAST-ONCE: a worker may crash after writing results but before marking the
job terminal, so the job gets reclaimed and re-run. ``mark_complete`` / ``mark_failed`` each
VERIFY ``worker_id`` ownership before the terminal write (T-10-23 / Pitfall 4), so a worker
whose job was reclaimed by another worker cannot clobber the terminal state.

All SQL goes through ``text(...)`` with BOUND PARAMETERS — never string-formatted — so the
claim is not a SQL-injection surface (T-10-21, VALIDATION security domain).
"""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.orm import Session

# Default visibility/lease window (seconds). Sized to the worst-case scanned parse, NOT just
# the UI 5-min bound (Pitfall 4 — a lease shorter than the real parse ceiling causes a mid-
# flight reclaim + double-processing). 600s ≥ the observed scanned OCR ceiling.
DEFAULT_VISIBILITY_SECONDS = 600

# A job whose lease expired this many times (the worker died or hung on it each time) is a poison
# pill: a crafted PDF that crashes or stalls the parser. It is retired as ``failed`` instead of
# being reclaimed forever, so one file can never keep a worker busy indefinitely (SR-05).
MAX_ATTEMPTS = 3

_CLAIM_SQL = text(
    """
    UPDATE parse_job
    SET status = 'in_progress',
        worker_id = :worker_id,
        visible_at = now() + make_interval(secs => :visibility_seconds),
        attempts = attempts + 1
    WHERE id = (
        SELECT id FROM parse_job
        WHERE (status = 'queued')
           OR (status = 'in_progress' AND visible_at < now() AND attempts < :max_attempts)
        ORDER BY created_at
        FOR UPDATE SKIP LOCKED
        LIMIT 1
    )
    RETURNING id, org_id, deal_id, deal_file_id, attempts;
    """
)

# Retire the expired leases that have used up their attempts (see MAX_ATTEMPTS).
_RETIRE_EXHAUSTED_SQL = text(
    """
    UPDATE parse_job
    SET status = 'failed',
        completed_at = now(),
        warnings = CAST(:warnings AS jsonb)
    WHERE status = 'in_progress' AND visible_at < now() AND attempts >= :max_attempts
    RETURNING id;
    """
)

_MARK_COMPLETE_SQL = text(
    """
    UPDATE parse_job
    SET status = 'complete',
        completed_at = now(),
        latency_ms = COALESCE(:latency_ms, latency_ms),
        resource_proxy = COALESCE(CAST(:resource_proxy AS jsonb), resource_proxy)
    WHERE id = :job_id AND worker_id = :worker_id AND status = 'in_progress'
    RETURNING id;
    """
)

_MARK_FAILED_SQL = text(
    """
    UPDATE parse_job
    SET status = 'failed',
        completed_at = now(),
        warnings = COALESCE(CAST(:warnings AS jsonb), warnings)
    WHERE id = :job_id AND worker_id = :worker_id AND status = 'in_progress'
    RETURNING id;
    """
)

# Needs-Attention is the recoverable terminal state for the graceful failure ladder (req 7):
# a parse/normalize failure or a recon failure routes here (NOT the hard 'failed' state) so the
# file is visibly recoverable via re-upload or manual entry. Records the metering surface
# (latency/resource) even on this path (req 13) plus a structured reason in warnings.
_MARK_NEEDS_ATTENTION_SQL = text(
    """
    UPDATE parse_job
    SET status = 'needs_attention',
        completed_at = now(),
        latency_ms = COALESCE(:latency_ms, latency_ms),
        resource_proxy = COALESCE(CAST(:resource_proxy AS jsonb), resource_proxy),
        warnings = COALESCE(CAST(:warnings AS jsonb), warnings)
    WHERE id = :job_id AND worker_id = :worker_id AND status = 'in_progress'
    RETURNING id;
    """
)


_EXHAUSTED_WARNINGS = (
    '{"outcome": {"state": "failed", "manual_entry_available": true, '
    '"reason": "parse did not finish after the maximum number of attempts"}}'
)


@dataclass(frozen=True)
class ClaimedJob:
    """A leased parse job (the columns the runner needs to process it)."""

    id: str
    org_id: str
    deal_id: str
    deal_file_id: str
    attempts: int


def claim(
    session: Session,
    worker_id: str,
    visibility_seconds: int = DEFAULT_VISIBILITY_SECONDS,
) -> ClaimedJob | None:
    """Atomically claim one queued (or timed-out) job; return it, or None if the queue is empty.

    First retires any expired lease that has used up MAX_ATTEMPTS (a poison-pill file) as
    ``failed``, so it is never handed out again.

    Commits the claim so the row lock releases and the ``visible_at`` lease governs reclaim
    while the job is processed (Pattern 1). Uses bound params only (T-10-21).
    """
    session.execute(
        _RETIRE_EXHAUSTED_SQL,
        {"max_attempts": MAX_ATTEMPTS, "warnings": _EXHAUSTED_WARNINGS},
    )
    row = session.execute(
        _CLAIM_SQL,
        {
            "worker_id": worker_id,
            "visibility_seconds": visibility_seconds,
            "max_attempts": MAX_ATTEMPTS,
        },
    ).first()
    session.commit()
    if row is None:
        return None
    return ClaimedJob(
        id=row.id,
        org_id=row.org_id,
        deal_id=row.deal_id,
        deal_file_id=row.deal_file_id,
        attempts=row.attempts,
    )


def mark_complete(
    session: Session,
    job_id: str,
    worker_id: str,
    *,
    latency_ms: int | None = None,
    resource_proxy: str | None = None,
) -> bool:
    """Mark a job complete IFF this worker still owns it (ownership guard, T-10-23).

    Returns True if the terminal write happened, False if it was a no-op (the job was
    reclaimed by another worker, or is no longer in_progress) — preventing a stale worker
    from clobbering a reclaimed job's terminal state. Always writes a terminal state so the
    UI never spins forever (req 13). ``resource_proxy`` is a JSON string (or None).
    """
    result = session.execute(
        _MARK_COMPLETE_SQL,
        {
            "job_id": job_id,
            "worker_id": worker_id,
            "latency_ms": latency_ms,
            "resource_proxy": resource_proxy,
        },
    ).first()
    session.commit()
    return result is not None


def mark_failed(
    session: Session,
    job_id: str,
    worker_id: str,
    *,
    warnings: str | None = None,
) -> bool:
    """Mark a job hard-failed IFF this worker still owns it (ownership guard).

    The terminal ``failed`` state is for an UNRECOVERABLE error (an internal/infrastructure
    fault the broker can do nothing about). A parse/normalize/recon failure that the broker
    CAN recover from (re-upload or hand-key) goes to ``needs_attention`` instead
    (:func:`mark_needs_attention`, the graceful-failure ladder, req 7). Returns True if the
    terminal write happened, False if it was a no-op (reclaimed / not in_progress).
    ``warnings`` is a JSON string (or None).
    """
    result = session.execute(
        _MARK_FAILED_SQL,
        {"job_id": job_id, "worker_id": worker_id, "warnings": warnings},
    ).first()
    session.commit()
    return result is not None


def mark_needs_attention(
    session: Session,
    job_id: str,
    worker_id: str,
    *,
    warnings: str | None = None,
    latency_ms: int | None = None,
    resource_proxy: str | None = None,
) -> bool:
    """Mark a job ``needs_attention`` (recoverable) IFF this worker still owns it.

    The graceful-failure terminal state (req 7): a parse/normalize failure or a recon failure
    routes here so the file is VISIBLE and RECOVERABLE (re-upload or manual entry) rather than
    silently lost or hard-failed. Records the metering surface (latency/resource) even on this
    failure path (req 13) and a structured reason in ``warnings``. Returns True on the terminal
    write, False on a no-op (reclaimed / not in_progress). The ownership guard + the
    ``status='in_progress'`` predicate guarantee the job is never left spinning. ``warnings``
    and ``resource_proxy`` are JSON strings (or None).
    """
    result = session.execute(
        _MARK_NEEDS_ATTENTION_SQL,
        {
            "job_id": job_id,
            "worker_id": worker_id,
            "warnings": warnings,
            "latency_ms": latency_ms,
            "resource_proxy": resource_proxy,
        },
    ).first()
    session.commit()
    return result is not None
