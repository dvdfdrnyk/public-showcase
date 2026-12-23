"""Tests for the SKIP-LOCKED job-claim loop against the REAL SUS Postgres (:5434).

FOR UPDATE SKIP LOCKED behavior cannot be faithfully tested on SQLite — it needs real
Postgres MVCC + row locks. These tests run against the dedicated SUS DB on :5434 (docker
sus-db) via SUS_DATABASE_URL (project policy: never unset, never :5432/:5433). If the env
var is missing they SKIP (so the suite stays green where the DB is absent, e.g. CI without
the container); when present they prove:

  - claim() returns one queued job and flips it to in_progress with a future visible_at;
  - two CONCURRENT claimers (separate sessions/connections) get DIFFERENT jobs (no double-
    claim) — the SKIP LOCKED guarantee;
  - a stuck in_progress job whose visible_at is in the past is reclaimed (zombie reclaim);
  - mark_complete with a stale worker_id is a NO-OP (ownership guard, T-10-23).

Each test isolates its rows under a unique run id and cleans them up in a finally block.
"""

from __future__ import annotations

import os
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import text

from app.db.session import get_sessionmaker
from app.jobs.claim import claim, mark_complete, mark_failed

pytestmark = pytest.mark.skipif(
    not os.environ.get("SUS_DATABASE_URL"),
    reason="SUS_DATABASE_URL unset — requires the dedicated SUS Postgres on :5434",
)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _is_future(dt: datetime) -> bool:
    """True if dt is in the future, tolerant of tz-naive vs tz-aware driver returns."""
    if dt.tzinfo is None:
        return dt > datetime.now(timezone.utc).replace(tzinfo=None)
    return dt > datetime.now(timezone.utc)


def _insert_job(session, *, run_id: str, status: str, created_at, visible_at=None,
                worker_id=None, attempts: int = 0) -> str:
    """Insert one parse_job row directly (bypassing Prisma) and return its id."""
    job_id = f"job_{run_id}_{uuid.uuid4().hex[:8]}"
    session.execute(
        text(
            """
            INSERT INTO parse_job
              (id, org_id, deal_id, deal_file_id, status, visible_at, worker_id,
               attempts, created_at)
            VALUES
              (:id, :org_id, :deal_id, :deal_file_id, :status, :visible_at, :worker_id,
               :attempts, :created_at)
            """
        ),
        {
            "id": job_id,
            "org_id": f"org_{run_id}",
            "deal_id": f"deal_{run_id}",
            "deal_file_id": f"file_{job_id}",
            "status": status,
            "visible_at": visible_at,
            "worker_id": worker_id,
            "attempts": attempts,
            "created_at": created_at,
        },
    )
    session.commit()
    return job_id


def _cleanup(session, run_id: str) -> None:
    session.execute(
        text("DELETE FROM parse_job WHERE org_id = :org"), {"org": f"org_{run_id}"}
    )
    session.commit()


@pytest.fixture
def run_id() -> str:
    return uuid.uuid4().hex[:10]


@pytest.fixture(autouse=True)
def _isolate_claim_queue():
    """Clear pre-existing CLAIMABLE rows before each claim test (test-isolation; deferred-items).

    The dedicated SUS DB on :5434 is shared, and an aborted prior run can leave ``queued`` or
    expired-lease ``in_progress`` parse_job rows behind. ``claim()`` orders by ``created_at``
    GLOBALLY (production-correct — oldest first across all orgs), so such cruft is leased ahead
    of a test's freshly-inserted row and makes this suite flaky on a full run (the per-test
    ``org_id`` cleanup only scopes each test's OWN rows, not the global claim ordering).

    This deletes EXACTLY ``claim()``'s eligible set (``status='queued'`` OR an ``in_progress``
    row whose ``visible_at`` lease has expired) BEFORE each test runs — never terminal
    (``complete``/``failed``/``needs_attention``) or future-leased rows — so every claim test
    starts from an empty claimable queue. The per-test ``finally`` ``_cleanup()`` still removes
    each test's own rows (defense in depth). NOT a logic change to ``claim.py``; the claim
    primitive is correct. Assumes the worker suite is not run concurrently against :5434 with
    another producer (the documented run policy: py suite, then api e2e, sequentially).
    """
    if not os.environ.get("SUS_DATABASE_URL"):
        return  # belt-and-suspenders: the suite already skips when the DB is absent
    Session = get_sessionmaker()
    session = Session()
    try:
        session.execute(
            text(
                "DELETE FROM parse_job "
                "WHERE status = 'queued' "
                "OR (status = 'in_progress' AND visible_at < now())"
            )
        )
        session.commit()
    finally:
        session.close()


def test_claim_flips_queued_to_in_progress(run_id) -> None:
    Session = get_sessionmaker()
    session = Session()
    try:
        base = _now()
        job_id = _insert_job(session, run_id=run_id, status="queued", created_at=base)

        claimed = claim(session, worker_id="w1", visibility_seconds=300)
        assert claimed is not None
        assert claimed.id == job_id
        assert claimed.attempts == 1

        row = session.execute(
            text("SELECT status, worker_id, visible_at FROM parse_job WHERE id = :id"),
            {"id": job_id},
        ).first()
        assert row.status == "in_progress"
        assert row.worker_id == "w1"
        assert _is_future(row.visible_at)  # future lease
    finally:
        _cleanup(session, run_id)
        session.close()


def test_two_concurrent_claimers_get_different_jobs(run_id) -> None:
    """SKIP LOCKED: two claimers on separate connections never claim the same row."""
    Session = get_sessionmaker()
    seed = Session()
    try:
        base = _now()
        id_a = _insert_job(seed, run_id=run_id, status="queued",
                           created_at=base - timedelta(seconds=10))
        id_b = _insert_job(seed, run_id=run_id, status="queued", created_at=base)

        # Two independent sessions (= two connections) to exercise real concurrency.
        s1, s2 = Session(), Session()
        try:
            c1 = claim(s1, worker_id="w1", visibility_seconds=300)
            c2 = claim(s2, worker_id="w2", visibility_seconds=300)
            assert c1 is not None and c2 is not None
            assert {c1.id, c2.id} == {id_a, id_b}  # both claimed, and DIFFERENT rows
            assert c1.id != c2.id
        finally:
            s1.close()
            s2.close()
    finally:
        _cleanup(seed, run_id)
        seed.close()


def test_zombie_in_progress_is_reclaimed(run_id) -> None:
    """A stuck in_progress job whose visible_at is in the past gets reclaimed."""
    Session = get_sessionmaker()
    session = Session()
    try:
        base = _now()
        # An in_progress job leased to a dead worker, lease EXPIRED 1 minute ago.
        job_id = _insert_job(
            session,
            run_id=run_id,
            status="in_progress",
            created_at=base - timedelta(minutes=10),
            visible_at=base - timedelta(minutes=1),
            worker_id="dead-worker",
            attempts=1,
        )

        claimed = claim(session, worker_id="w2", visibility_seconds=300)
        assert claimed is not None
        assert claimed.id == job_id
        assert claimed.attempts == 2  # reclaim increments attempts

        row = session.execute(
            text("SELECT worker_id, visible_at FROM parse_job WHERE id = :id"),
            {"id": job_id},
        ).first()
        assert row.worker_id == "w2"  # ownership transferred to the reclaiming worker
        assert _is_future(row.visible_at)
    finally:
        _cleanup(session, run_id)
        session.close()


def test_fresh_in_progress_not_reclaimed(run_id) -> None:
    """An in_progress job with a FUTURE lease must NOT be reclaimed."""
    Session = get_sessionmaker()
    session = Session()
    try:
        base = _now()
        _insert_job(
            session,
            run_id=run_id,
            status="in_progress",
            created_at=base - timedelta(minutes=1),
            visible_at=base + timedelta(minutes=5),  # still leased
            worker_id="busy-worker",
            attempts=1,
        )
        claimed = claim(session, worker_id="w3", visibility_seconds=300)
        assert claimed is None  # nothing eligible
    finally:
        _cleanup(session, run_id)
        session.close()


def test_mark_complete_ownership_guard(run_id) -> None:
    """mark_complete by a stale worker is a no-op; the true owner succeeds."""
    Session = get_sessionmaker()
    session = Session()
    try:
        base = _now()
        job_id = _insert_job(session, run_id=run_id, status="queued", created_at=base)
        claimed = claim(session, worker_id="w-owner", visibility_seconds=300)
        assert claimed is not None and claimed.id == job_id

        # A DIFFERENT worker (e.g. the original after a reclaim) must not clobber it.
        assert mark_complete(session, job_id, worker_id="w-stale") is False
        status = session.execute(
            text("SELECT status FROM parse_job WHERE id = :id"), {"id": job_id}
        ).scalar_one()
        assert status == "in_progress"  # unchanged

        # The true owner succeeds.
        assert (
            mark_complete(session, job_id, worker_id="w-owner", latency_ms=240) is True
        )
        row = session.execute(
            text("SELECT status, latency_ms, completed_at FROM parse_job WHERE id = :id"),
            {"id": job_id},
        ).first()
        assert row.status == "complete"
        assert row.latency_ms == 240
        assert row.completed_at is not None

        # A second mark_complete is now a no-op (status already terminal).
        assert mark_complete(session, job_id, worker_id="w-owner") is False
    finally:
        _cleanup(session, run_id)
        session.close()


def test_mark_failed_ownership_guard(run_id) -> None:
    """mark_failed by the owner reaches a terminal 'failed' state; stale worker is a no-op."""
    Session = get_sessionmaker()
    session = Session()
    try:
        base = _now()
        job_id = _insert_job(session, run_id=run_id, status="queued", created_at=base)
        claim(session, worker_id="w-owner", visibility_seconds=300)

        assert mark_failed(session, job_id, worker_id="w-stale") is False
        assert (
            mark_failed(session, job_id, worker_id="w-owner",
                        warnings='{"warnings": ["parse_error"]}')
            is True
        )
        status = session.execute(
            text("SELECT status FROM parse_job WHERE id = :id"), {"id": job_id}
        ).scalar_one()
        assert status == "failed"
    finally:
        _cleanup(session, run_id)
        session.close()


def test_exhausted_job_is_retired_not_reclaimed(run_id) -> None:
    """A lease that expired MAX_ATTEMPTS times (a poison-pill file) is retired as failed (SR-05).

    The worker died or hung on this file every time it took it, so handing it out again would
    keep a worker busy forever. claim() marks it ``failed`` with a structured reason instead.
    """
    from app.jobs.claim import MAX_ATTEMPTS

    Session = get_sessionmaker()
    session = Session()
    try:
        base = _now()
        job_id = _insert_job(
            session,
            run_id=run_id,
            status="in_progress",
            created_at=base - timedelta(minutes=30),
            visible_at=base - timedelta(minutes=1),
            worker_id="dead-worker",
            attempts=MAX_ATTEMPTS,
        )

        assert claim(session, worker_id="w3", visibility_seconds=300) is None

        row = session.execute(
            text("SELECT status, worker_id, warnings FROM parse_job WHERE id = :id"),
            {"id": job_id},
        ).first()
        assert row.status == "failed"
        assert row.worker_id == "dead-worker"  # never handed to the new worker
        assert row.warnings["outcome"]["state"] == "failed"
        assert row.warnings["outcome"]["manual_entry_available"] is True
    finally:
        _cleanup(session, run_id)
        session.close()
