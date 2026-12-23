"""§10 persistence contract: fired signals -> Discrepancy(kind='statistical') rows (REQ-4/D-06).

Each fired §10 signal must reach the shared Discrepancy table so it surfaces in the Discrepancy
Review + the send-gate (D-06). This module proves the worker half of that contract:

    1. ``compute_and_store_fraud_flags`` over a firing deal stages one
       ``Discrepancy(kind='statistical', status='open')`` row per fired signal (org-scoped,
       check_name = signal name, with severity + detail).
    2. Over the clean control it stages ZERO statistical rows.
    3. It is idempotent — a re-run for the same (org, deal) replaces the prior statistical rows
       (delete-then-insert) and NEVER duplicates; the delete is scoped to kind='statistical' so a
       §9 kind='consistency' row survives.
    4. ``process_job`` invokes the per-deal compute on a real job run, so a firing fixture leaves a
       kind='statistical' row after the worker pipeline (not only in the unit test).
    5. A §10 signal NEVER blocks the job — the statement still persists and process_job returns its
       JobResult even when statistical flags fire (advisory).

DB-touching: these SKIP without SUS_DATABASE_URL and self-clean under a unique org (ZERO ROW
LEAK — the established :5434 discipline). They need NO Java / opendataloader (the parse seam is
monkeypatched for the process_job tests).
"""

from __future__ import annotations

import os
import uuid
from datetime import datetime, timezone

import pytest
from sqlalchemy import text

from app.fraud.persist import compute_and_store_fraud_flags
from tests.fixtures.statistical_statements import (
    CLEAN_STATISTICAL,
    IMPOSSIBLE_BALANCE,
    TEMPLATE_REUSED,
)

pytestmark = pytest.mark.skipif(
    not os.environ.get("SUS_DATABASE_URL"),
    reason="SUS_DATABASE_URL unset — requires the dedicated SUS Postgres on :5434",
)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _firing_deal_statements() -> list[dict]:
    """A deal whose statements fire template-reuse (3 shared-fingerprint months) + impossible-seq."""
    statements = [dict(s) for s in TEMPLATE_REUSED["statements"]]
    # Attach the impossible-balance transactions + opening to the FIRST statement so a per-statement
    # signal (impossible_sequence) ALSO fires alongside the deal-level template_reuse.
    statements[0] = {
        **statements[0],
        "beginning_balance": IMPOSSIBLE_BALANCE["beginning_balance"],
        "transactions": IMPOSSIBLE_BALANCE["transactions"],
    }
    return statements


def _clean_deal_statements() -> list[dict]:
    """The clean control as a deal (distinct fingerprints, matching balances, plausible Benford)."""
    statements = [dict(s) for s in CLEAN_STATISTICAL["statements"]]
    # Spread the clean transactions across the months so the pooled Benford sample is plausible.
    statements[0] = {**statements[0], "transactions": CLEAN_STATISTICAL["transactions"]}
    return statements


# ---------------------------------------------------------------------------
# Test 1 — fired signals stage kind='statistical' open rows (org-scoped)
# ---------------------------------------------------------------------------


def test_fired_signals_stage_statistical_rows() -> None:
    from app.db.session import get_sessionmaker

    run = uuid.uuid4().hex[:10]
    org, deal = f"org_fraud_{run}", f"deal_fraud_{run}"
    Session = get_sessionmaker()
    session = Session()
    try:
        flags = compute_and_store_fraud_flags(
            session, org_id=org, deal_id=deal, statements=_firing_deal_statements(), recon_results=[]
        )
        session.commit()
        assert flags, "the firing deal should fire at least one §10 signal"

        rows = session.execute(
            text(
                "SELECT kind, check_name, severity, detail, status FROM discrepancy "
                "WHERE org_id = :org AND deal_id = :deal"
            ),
            {"org": org, "deal": deal},
        ).all()
        assert len(rows) == len(flags)  # one row per fired flag
        names = {r.check_name for r in rows}
        assert "template_reuse" in names  # the deal-level cross-month signal persisted
        assert "impossible_sequence" in names  # the per-statement signal persisted
        for r in rows:
            assert r.kind == "statistical"
            assert r.status == "open"
            assert r.severity and r.detail  # carried from the flag
    finally:
        session.execute(text("DELETE FROM discrepancy WHERE org_id = :org"), {"org": org})
        session.commit()
        session.close()


# ---------------------------------------------------------------------------
# Test 2 — the clean control stages ZERO statistical rows
# ---------------------------------------------------------------------------


def test_clean_control_stages_zero_rows() -> None:
    from app.db.session import get_sessionmaker

    run = uuid.uuid4().hex[:10]
    org, deal = f"org_clean_{run}", f"deal_clean_{run}"
    Session = get_sessionmaker()
    session = Session()
    try:
        flags = compute_and_store_fraud_flags(
            session, org_id=org, deal_id=deal, statements=_clean_deal_statements(), recon_results=[]
        )
        session.commit()
        # No deviation-level §10 signal fires on the clean control.
        forbidden = {"benford_deviation", "rounding_anomaly", "impossible_sequence", "template_reuse"}
        assert not (forbidden & {f["name"] for f in flags})

        rows = session.execute(
            text(
                "SELECT check_name FROM discrepancy WHERE org_id = :org AND kind = 'statistical'"
            ),
            {"org": org},
        ).all()
        assert not ({r.check_name for r in rows} & forbidden)
    finally:
        session.execute(text("DELETE FROM discrepancy WHERE org_id = :org"), {"org": org})
        session.commit()
        session.close()


# ---------------------------------------------------------------------------
# Test 3 — idempotent (replaces prior statistical rows; never touches §9 consistency rows)
# ---------------------------------------------------------------------------


def test_idempotent_replace_scoped_to_statistical() -> None:
    from app.db.session import get_sessionmaker

    run = uuid.uuid4().hex[:10]
    org, deal = f"org_idem_{run}", f"deal_idem_{run}"
    Session = get_sessionmaker()
    session = Session()
    try:
        # Seed a §9 consistency row that MUST survive the §10 idempotent delete.
        session.execute(
            text(
                "INSERT INTO discrepancy "
                "(id, org_id, deal_id, kind, check_name, severity, detail, status, created_at) "
                "VALUES (:id, :org, :deal, 'consistency', 'ein_mismatch', 'warning', 'd', 'open', now())"
            ),
            {"id": f"con_{run}", "org": org, "deal": deal},
        )
        session.commit()

        # First compute -> N statistical rows.
        first = compute_and_store_fraud_flags(
            session, org_id=org, deal_id=deal, statements=_firing_deal_statements(), recon_results=[]
        )
        session.commit()
        n_stat = session.execute(
            text("SELECT count(*) FROM discrepancy WHERE org_id = :org AND kind = 'statistical'"),
            {"org": org},
        ).scalar()
        assert n_stat == len(first)

        # Re-run -> the statistical rows are REPLACED, not duplicated.
        compute_and_store_fraud_flags(
            session, org_id=org, deal_id=deal, statements=_firing_deal_statements(), recon_results=[]
        )
        session.commit()
        n_stat_again = session.execute(
            text("SELECT count(*) FROM discrepancy WHERE org_id = :org AND kind = 'statistical'"),
            {"org": org},
        ).scalar()
        assert n_stat_again == n_stat  # replaced, not duplicated

        # The §9 consistency row was NEVER touched (delete scoped to kind='statistical').
        n_con = session.execute(
            text("SELECT count(*) FROM discrepancy WHERE org_id = :org AND kind = 'consistency'"),
            {"org": org},
        ).scalar()
        assert n_con == 1
    finally:
        session.execute(text("DELETE FROM discrepancy WHERE org_id = :org"), {"org": org})
        session.commit()
        session.close()


# ---------------------------------------------------------------------------
# Test 4 + 5 — process_job invokes the compute on a real job; a §10 flag never blocks the job
# ---------------------------------------------------------------------------


def _build_canonical_from_impossible():
    """Build a CanonicalStatement from the IMPOSSIBLE_BALANCE fixture (the firing statement)."""
    from decimal import Decimal

    from app.schema.canonical import CanonicalStatement, CanonicalTransaction, ParseMetadata

    txns = [
        CanonicalTransaction(
            date=t["date"],
            type=t["type"],
            raw_description=t["raw_description"],
            amount=t["amount"],
            direction=t["direction"],
            balance_after=t.get("balance_after"),
        )
        for t in IMPOSSIBLE_BALANCE["transactions"]
    ]
    return CanonicalStatement(
        account="synthetic-acct",
        period_start=IMPOSSIBLE_BALANCE["period_start"],
        period_end=IMPOSSIBLE_BALANCE["period_end"],
        beginning_balance=IMPOSSIBLE_BALANCE["beginning_balance"],
        # Stated closing == recompute over the txns so recon PASSES (the §10 flag is the focus).
        ending_balance_stated=Decimal("11500.00"),
        bank_guess=None,
        is_scanned=False,
        transactions=txns,
        parse_metadata=ParseMetadata(
            path="synthetic/impossible.pdf",
            parser_version="opendataloader-pdf@2.4.7",
            latency_ms=200,
            resource_proxy={"pages": 1, "peak_rss_mb": 100},
            warnings=[],
        ),
    )


def test_process_job_invokes_compute_and_never_blocks(monkeypatch) -> None:
    from app.db.session import get_sessionmaker
    from app.jobs import runner as runner_mod
    from app.jobs.runner import JobResult, process_job
    from app.parsing.parse import ParseOutput
    from app.parsing.tier0 import Tier0Result

    run = uuid.uuid4().hex[:10]
    org, deal = f"org_pj_{run}", f"deal_pj_{run}"
    file_id, job_id = f"file_pj_{run}", f"job_pj_{run}"
    canonical = _build_canonical_from_impossible()

    # Monkeypatch the heavy parse seam: classify + parse_file + to_canonical all return the fixture
    # statement so process_job runs end-to-end with NO Java / opendataloader. The parse_file stub
    # keeps the real signature, including the keyword-only `options` the runner passes.
    monkeypatch.setattr(
        runner_mod, "classify", lambda path: Tier0Result(is_scanned=False, bank_guess=None)
    )
    monkeypatch.setattr(
        runner_mod,
        "parse_file",
        lambda path, scanned, *, options=None: ParseOutput(
            elements={"passthrough": True}, latency_ms=200, resource_proxy={"pages": 1}, warnings=[]
        ),
    )
    monkeypatch.setattr(runner_mod, "to_canonical", lambda elements, tier0, metadata: canonical)

    Session = get_sessionmaker()
    session = Session()
    try:
        session.execute(
            text(
                "INSERT INTO deal_file (id, org_id, deal_id, file_type, path, original_name, created_at) "
                "VALUES (:id, :org, :deal, 'bank_statement', :path, 'impossible.pdf', now())"
            ),
            {"id": file_id, "org": org, "deal": deal, "path": "synthetic/impossible.pdf"},
        )
        session.execute(
            text(
                "INSERT INTO parse_job "
                "(id, org_id, deal_id, deal_file_id, status, attempts, created_at) "
                "VALUES (:id, :org, :deal, :file, 'in_progress', 1, now())"
            ),
            {"id": job_id, "org": org, "deal": deal, "file": file_id},
        )
        session.commit()

        job = session.get(runner_mod.ParseJob, job_id)
        result = process_job(session, job)  # MUST NOT raise on a fired §10 flag (advisory)
        session.commit()

        # Test 5: the job still produced its JobResult and the statement persisted.
        assert isinstance(result, JobResult)
        stmt_count = session.execute(
            text("SELECT count(*) FROM statement WHERE org_id = :org"), {"org": org}
        ).scalar()
        assert stmt_count == 1

        # Test 4: a kind='statistical' Discrepancy row exists after the real job run.
        stat_rows = session.execute(
            text(
                "SELECT check_name FROM discrepancy WHERE org_id = :org AND kind = 'statistical'"
            ),
            {"org": org},
        ).all()
        assert any(r.check_name == "impossible_sequence" for r in stat_rows), (
            "process_job should have invoked the per-deal §10 compute and persisted the flag"
        )
    finally:
        # ZERO ROW LEAK: children first.
        session.execute(text("DELETE FROM discrepancy WHERE org_id = :org"), {"org": org})
        session.execute(text("DELETE FROM detected_position WHERE org_id = :org"), {"org": org})
        session.execute(text("DELETE FROM scrub_metric WHERE org_id = :org"), {"org": org})
        session.execute(text("DELETE FROM recon_result WHERE org_id = :org"), {"org": org})
        session.execute(
            text(
                "DELETE FROM statement_txn WHERE statement_id IN "
                "(SELECT id FROM statement WHERE org_id = :org)"
            ),
            {"org": org},
        )
        session.execute(text("DELETE FROM statement WHERE org_id = :org"), {"org": org})
        session.execute(text("DELETE FROM deal_file WHERE org_id = :org"), {"org": org})
        session.execute(text("DELETE FROM parse_job WHERE org_id = :org"), {"org": org})
        session.commit()
        session.close()
