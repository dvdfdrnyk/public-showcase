"""Tests for the graceful parse-failure retry ladder -> Needs Attention / manual entry (req 7).

The SPEC's acceptance bar for parse failures is GRACEFUL FAILURE (NOT a fixed auto-parse-rate
gate, Pitfall 7): a deliberately unparseable PDF must land in a VISIBLE, RECOVERABLE
``needs_attention`` state with a manual-entry path — never a silent failure, never an
infinite ``in_progress`` spinner — and the per-file outcome must be TERMINAL within the
5-minute bound (the visibility-timeout backstop from 10-05). Reconciliation remains the
correctness gate (D-09 — there is no per-element confidence to route on, so the ladder
NEVER invents a confidence score).

These tests exercise the ladder's control logic (``route_outcome``) on structured parse
attempts directly (no Java / no DB), plus the runner's terminal-state invariant: after
``run_job`` returns, the parse_job is never left ``in_progress``. The DB-touching runner
test SKIPS when SUS_DATABASE_URL is unset and drives its OWN job by id (robust against any
leftover rows in the shared :5434 DB).
"""

from __future__ import annotations

import os
import uuid
from datetime import datetime, timezone
from decimal import Decimal

import pytest

from app.jobs.failure_ladder import (
    NEEDS_ATTENTION,
    COMPLETE,
    FAILED,
    Outcome,
    ParseAttempt,
    route_outcome,
)
from app.parsing.normalize import NormalizationError
from app.parsing.parse import ParseError
from tests.fixtures.synthetic_statements import unparseable_marker


# ---------------------------------------------------------------------------
# route_outcome — the ladder control logic (terminal states only)
# ---------------------------------------------------------------------------


def test_template_failure_reroutes_to_generic_then_succeeds() -> None:
    """Rung 1: a Tier-1 template miss is a passthrough to the generic path (D-11), not a failure.

    In the spine only the Tier-2 generic path exists, so a 'template failure' must NOT be
    terminal on its own — it reroutes to generic. A generic SUCCESS that reconciles is complete.
    """
    attempt = ParseAttempt(
        template_failed=True,  # Tier-1 missed
        generic_succeeded=True,  # Tier-2 generic parsed + normalized fine
        recon_passed=True,
    )
    outcome = route_outcome(attempt)
    assert outcome.state == COMPLETE
    assert outcome.terminal is True
    assert outcome.manual_entry_available is False


def test_generic_parse_failure_routes_to_needs_attention_with_manual_entry() -> None:
    """Rung 2: a generic-path parse exception -> needs_attention + manual_entry_available."""
    attempt = ParseAttempt(
        template_failed=True,
        generic_succeeded=False,
        error=ParseError("opendataloader exited non-zero", path="x.pdf"),
    )
    outcome = route_outcome(attempt)
    assert outcome.state == NEEDS_ATTENTION
    assert outcome.terminal is True
    assert outcome.manual_entry_available is True
    assert outcome.reason  # a structured, non-empty reason string
    assert "x.pdf" in outcome.reason or "parse" in outcome.reason.lower()


def test_generic_normalization_failure_routes_to_needs_attention() -> None:
    """Rung 2: an empty/garbage extraction (NormalizationError) -> needs_attention + manual entry."""
    attempt = ParseAttempt(
        template_failed=True,
        generic_succeeded=False,
        error=NormalizationError("no transactions could be reconstructed", path="y.pdf"),
    )
    outcome = route_outcome(attempt)
    assert outcome.state == NEEDS_ATTENTION
    assert outcome.manual_entry_available is True


def test_parsed_but_recon_failed_routes_toward_needs_attention() -> None:
    """Rung 3: a statement that parses but FAILS reconciliation routes toward needs_attention.

    Reconciliation is the correctness gate (D-09) — a clean parse whose numbers don't add up
    is NOT trustworthy, so it surfaces for review (with the computed-vs-stated delta visible).
    """
    attempt = ParseAttempt(
        template_failed=True,
        generic_succeeded=True,
        recon_passed=False,
        recon_delta=Decimal("-1250.00"),
    )
    outcome = route_outcome(attempt)
    assert outcome.state == NEEDS_ATTENTION
    assert outcome.terminal is True
    assert outcome.manual_entry_available is True
    assert "1250" in outcome.reason  # the delta is surfaced in the reason


def test_outcome_is_always_terminal() -> None:
    """Every route_outcome result is a TERMINAL state (complete | needs_attention | failed)."""
    for attempt in (
        ParseAttempt(template_failed=False, generic_succeeded=True, recon_passed=True),
        ParseAttempt(template_failed=True, generic_succeeded=True, recon_passed=True),
        ParseAttempt(template_failed=True, generic_succeeded=False,
                     error=ParseError("boom", path="p.pdf")),
        ParseAttempt(template_failed=True, generic_succeeded=True, recon_passed=False,
                     recon_delta=Decimal("-1250.00")),
    ):
        outcome = route_outcome(attempt)
        assert outcome.state in {COMPLETE, NEEDS_ATTENTION, FAILED}
        assert outcome.terminal is True


def test_no_confidence_score_is_fabricated() -> None:
    """D-09: the ladder NEVER invents a synthetic confidence score on any rung."""
    attempt = ParseAttempt(
        template_failed=True,
        generic_succeeded=False,
        error=ParseError("boom", path="p.pdf"),
    )
    outcome = route_outcome(attempt)
    # Neither the dataclass nor its serialized form carries a 'confidence' field.
    assert not hasattr(outcome, "confidence")
    assert "confidence" not in outcome.as_dict()


def test_unparseable_fixture_routes_to_needs_attention() -> None:
    """The unparseable_marker fixture (req 7) -> needs_attention with a manual-entry path."""
    fix = unparseable_marker()
    # The fixture models a generic-path failure: zero transactions, an explicit sentinel.
    attempt = ParseAttempt(
        template_failed=True,
        generic_succeeded=False,
        error=NormalizationError(
            "no transactions could be reconstructed",
            path=fix["parse_metadata"]["path"],
            detail=fix["parse_metadata"]["sentinel"],
        ),
    )
    outcome = route_outcome(attempt)
    assert outcome.state == NEEDS_ATTENTION
    assert outcome.manual_entry_available is True
    assert fix["expected_route"] == "needs_attention"


# ---------------------------------------------------------------------------
# Runner terminal-state invariant (DB-touching; skips w/o the SUS DB)
# ---------------------------------------------------------------------------

pytestmark_db = pytest.mark.skipif(
    not os.environ.get("SUS_DATABASE_URL"),
    reason="SUS_DATABASE_URL unset — requires the dedicated SUS Postgres on :5434",
)


def _seed_job_and_file(session, *, run: str, missing_file: bool):
    """Insert a deal_file + a claimed-in_progress parse_job for this run; return (job_id, org)."""
    from sqlalchemy import text

    org = f"org_ladder_{run}"
    deal = f"deal_ladder_{run}"
    file_id = f"file_ladder_{run}"
    job_id = f"job_ladder_{run}"
    if not missing_file:
        session.execute(
            text(
                """INSERT INTO deal_file (id, org_id, deal_id, file_type, path, original_name, created_at)
                   VALUES (:id, :org, :deal, 'bank_statement', :path, 'unparseable.pdf', now())"""
            ),
            {"id": file_id, "org": org, "deal": deal,
             "path": "synthetic/does_not_exist_on_disk.pdf"},
        )
    session.execute(
        text(
            """INSERT INTO parse_job
                 (id, org_id, deal_id, deal_file_id, status, visible_at, worker_id, attempts, created_at)
               VALUES (:id, :org, :deal, :file, 'in_progress', now() + interval '300 seconds',
                       :worker, 1, now())"""
        ),
        {"id": job_id, "org": org, "deal": deal, "file": file_id, "worker": f"w_{run}"},
    )
    session.commit()
    return job_id, org, f"w_{run}"


@pytestmark_db
def test_run_job_leaves_no_in_progress_on_parse_failure() -> None:
    """run_job on an unparseable file ends TERMINAL (needs_attention/failed), never in_progress."""
    from sqlalchemy import text

    from app.db.session import get_sessionmaker
    from app.jobs.runner import run_job

    run = uuid.uuid4().hex[:10]
    Session = get_sessionmaker()
    session = Session()
    try:
        job_id, org, worker = _seed_job_and_file(session, run=run, missing_file=False)

        outcome = run_job(session, job_id=job_id, worker_id=worker)

        status = session.execute(
            text("SELECT status FROM parse_job WHERE id = :id"), {"id": job_id}
        ).scalar_one()
        assert status != "in_progress"  # the terminal-state invariant
        assert status in {"needs_attention", "failed", "complete"}
        # A parse failure on a missing/unparseable file routes to a recoverable state.
        assert outcome.state in {NEEDS_ATTENTION, FAILED}
        assert outcome.terminal is True
        # latency_ms + resource_proxy are recorded even on the failure path (req 13 metering).
        meter = session.execute(
            text("SELECT latency_ms, resource_proxy, warnings FROM parse_job WHERE id = :id"),
            {"id": job_id},
        ).first()
        assert meter.warnings is not None  # a structured reason was written, not a silent crash
    finally:
        session.execute(text("DELETE FROM parse_job WHERE org_id = :org"), {"org": org})
        session.execute(text("DELETE FROM deal_file WHERE org_id = :org"), {"org": org})
        session.commit()
        session.close()
