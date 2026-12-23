"""Worker entry point: the DB-backed parse-job claim loop (D-06/D-07, RESEARCH Pattern 1/3).

This is the long-lived process the worker image runs as its entrypoint. It owns NO HTTP
surface (the API never parses; the worker never serves — D-07); its only contact point is the
dedicated SUS Postgres on :5434. The loop, top to bottom:

  1. Resolve a stable ``worker_id`` (SUS_WORKER_ID or a generated one) — the lease owner for
     the SKIP-LOCKED claim + the ownership guard on every terminal write (claim.py / Pitfall 4).
  2. Start the LOCAL docling+EasyOCR hybrid OCR server in the background (the scanned path's
     backend — ``opendataloader-pdf-hybrid``). It is on-machine only (no cloud, D-12) and uses
     the models PREFETCHED at image-build time via DOCLING_ARTIFACTS_PATH (Pitfall 3 — never a
     runtime download). A worker built/run without the hybrid binary still serves the digital
     path; only the scanned rung needs it.
  3. Loop: ``claim`` one queued (or zombie) job; if none, sleep briefly and retry. For a claimed
     job, ``run_job`` drives it to a TERMINAL state (complete / needs_attention) through the
     graceful failure ladder — the parse step itself runs in a FRESH SUBPROCESS per job
     (parse.py, Pattern 3) so the documented EasyOCR memory leak is reclaimed on every job exit
     and a malicious PDF cannot crash the long-lived loop.
  4. A SIGTERM/SIGINT (docker compose down / a redeploy) flips a flag so the loop drains
     the current job and exits cleanly; the hybrid subprocess is torn down on exit.

Idempotency is at-least-once (a crash mid-job → the visibility lease expires → another worker
reclaims it): ``run_job``/``persist_statement`` write idempotently keyed on (deal_id, deal_file_id),
so a re-run overwrites rather than duplicates (T-10-23). One unexpected exception in ``run_job``
is already routed to a recoverable terminal state inside the runner; this loop additionally guards
against an exception ESCAPING ``claim``/``run_job`` so a single bad job never kills the worker.
"""

from __future__ import annotations

import logging
import os
import signal
import socket
import subprocess
import sys
import threading
import time
import uuid
from types import FrameType

from app import worker_state
from app.db.session import get_sessionmaker
from app.jobs.claim import claim
from app.jobs.runner import run_job
from app.parsing.parse import ocr_enabled, scrubbed_env

logging.basicConfig(
    level=os.environ.get("SUS_LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)s [sus-worker] %(message)s",
)
log = logging.getLogger("sus.worker")

# Poll interval when the queue is empty (seconds). Short enough that a newly-enqueued job is
# picked up promptly; long enough that an idle worker is not a busy-loop on the DB.
_IDLE_SLEEP_S = float(os.environ.get("SUS_WORKER_IDLE_SLEEP_S", "2.0"))

# Backoff after an UNEXPECTED loop-level error (a DB blip), so a transient fault does not spin.
_ERROR_SLEEP_S = float(os.environ.get("SUS_WORKER_ERROR_SLEEP_S", "5.0"))

# Worker heartbeat cadence. The supervisor + the API read heartbeat.json (worker_state) to tell a
# live (or merely slow) worker from a dead/hung one — so the beat runs on its own daemon thread and
# keeps ticking even during a long OCR parse on the main loop.
_HEARTBEAT_INTERVAL_S = float(os.environ.get("SUS_WORKER_HEARTBEAT_S", "3.0"))

# Supervisor-liveness window for the worker's self-exit safety net. Once a supervisor heartbeat has
# been OBSERVED, if it later goes older than this (or the file vanishes) the parent launcher window
# is gone -> the worker drains and exits so no orphan keeps looping (belt to the console-close kill).
# A worker started WITHOUT a supervisor (the demo builder, the pytest suite, a bare `python -m
# app.main`) never observes one, so this never fires there — standalone runs are unaffected.
_SUPERVISOR_STALE_S = float(os.environ.get("SUS_SUPERVISOR_STALE_S", "8.0"))

# The local hybrid OCR backend (docling + EasyOCR) for the scanned path. Host/port must match
# SUS_HYBRID_URL that parse.py points the scanned invocation at (default localhost:5002).
_HYBRID_HOST = os.environ.get("SUS_HYBRID_HOST", "127.0.0.1")
_HYBRID_PORT = int(os.environ.get("SUS_HYBRID_PORT", "5002"))
# OCR is DISABLED BY DEFAULT (deferred to Phase 11; see parse.ocr_enabled). The server is only
# launched when SUS_OCR_ENABLED=1 is set in a provisioned, model-prefetched env. With OCR off,
# the digital path is unaffected and a scanned job routes to Needs Attention (parse.parse_file
# raises a structured "OCR disabled" failure before any backend is contacted).


class _Shutdown:
    """A tiny flag flipped by SIGTERM/SIGINT so the loop drains and exits cleanly."""

    def __init__(self) -> None:
        self.requested = False

    def request(self, signum: int, _frame: FrameType | None) -> None:
        log.info("shutdown signal %s received — draining and exiting after the current job", signum)
        self.requested = True


def _worker_id() -> str:
    """A stable lease owner id: SUS_WORKER_ID, else ``<hostname>-<short-uuid>``."""
    explicit = os.environ.get("SUS_WORKER_ID")
    if explicit:
        return explicit
    return f"{socket.gethostname()}-{uuid.uuid4().hex[:8]}"


def _start_hybrid_server() -> subprocess.Popen | None:
    """Start the on-machine docling+EasyOCR hybrid OCR backend (the scanned path), or None.

    Runs ``opendataloader-pdf-hybrid`` as a background child. It serves the LOCAL OCR backend
    only (no cloud — D-12) and consumes the models prefetched at build time (DOCLING_ARTIFACTS_PATH,
    Pitfall 3). If the binary is absent (a digital-only image) we log and continue — the digital
    path needs no server; only a scanned job would then route to Needs Attention via the ladder.
    """
    if not ocr_enabled():
        log.info(
            "OCR disabled (SUS_OCR_ENABLED not set) — scanned OCR backend not started; "
            "deferred to Phase 11. Digital path active; scanned jobs route to Needs Attention."
        )
        return None
    cmd = [
        "opendataloader-pdf-hybrid",
        "--host",
        _HYBRID_HOST,
        "--port",
        str(_HYBRID_PORT),
        "--force-ocr",
        "--ocr-lang",
        os.environ.get("SUS_OCR_LANG", "en"),
    ]
    try:
        # The OCR backend handles untrusted page images: no database URL or secret in its env.
        proc = subprocess.Popen(cmd, env=scrubbed_env())
    except FileNotFoundError:
        log.warning(
            "opendataloader-pdf-hybrid not found on PATH — the scanned OCR rung is unavailable; "
            "the digital path still works (a scanned file would route to Needs Attention)"
        )
        return None
    log.info("started local hybrid OCR backend on %s:%s (pid %s)", _HYBRID_HOST, _HYBRID_PORT, proc.pid)
    return proc


def _stop_hybrid_server(proc: subprocess.Popen | None) -> None:
    if proc is None or proc.poll() is not None:
        return
    log.info("stopping local hybrid OCR backend (pid %s)", proc.pid)
    proc.terminate()
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        proc.kill()


def run_loop(shutdown: _Shutdown, worker_id: str) -> None:
    """Claim-and-process loop until shutdown is requested. Never crashes on a single bad job."""
    Session = get_sessionmaker()
    log.info("worker %s entering claim loop (idle sleep %.1fs)", worker_id, _IDLE_SLEEP_S)

    while not shutdown.requested:
        session = Session()
        try:
            job = claim(session, worker_id)
            if job is None:
                # Empty queue: release the session and sleep before re-polling.
                session.close()
                time.sleep(_IDLE_SLEEP_S)
                continue

            log.info(
                "claimed job %s (deal=%s file=%s attempt=%s)",
                job.id, job.deal_id, job.deal_file_id, job.attempts,
            )
            outcome = run_job(session, job_id=job.id, worker_id=worker_id)
            log.info("job %s -> %s (%s)", job.id, outcome.state, outcome.reason)
        except Exception:  # noqa: BLE001 — a single bad job/DB blip must never kill the worker
            log.exception("unexpected loop-level error; backing off %.1fs", _ERROR_SLEEP_S)
            try:
                session.rollback()
            except Exception:  # noqa: BLE001
                pass
            time.sleep(_ERROR_SLEEP_S)
        finally:
            session.close()

    log.info("claim loop exited cleanly (worker %s)", worker_id)


def _heartbeat_loop(shutdown: _Shutdown, worker_id: str, stop: threading.Event) -> None:
    """Daemon-thread liveness beat (worker_state protocol).

    Every ~3s: write heartbeat.json (so the supervisor + API can distinguish a hung parse from a
    dead worker) AND watch the supervisor's heartbeat. The supervisor-watch is a self-exit SAFETY
    NET: once a supervisor beat has been observed, if it later goes stale (> _SUPERVISOR_STALE_S) or
    its file vanishes, the parent launcher window has closed — flip the shutdown flag so the main
    loop drains the current job and exits, leaving no orphan worker looping in the background. It
    only ever fires if a supervisor was present to begin with, so a standalone worker (demo builder,
    pytest, bare invocation) is never affected.
    """
    supervisor_seen = False
    while not stop.is_set() and not shutdown.requested:
        try:
            worker_state.write_heartbeat(worker_id)
        except OSError:
            log.debug("heartbeat write failed (transient) — continuing")
        age = worker_state.supervisor_age_seconds()
        if age is not None:
            supervisor_seen = True
        if supervisor_seen and (age is None or age > _SUPERVISOR_STALE_S):
            log.warning(
                "supervisor heartbeat stale/absent (age=%s) — parent gone, draining and exiting",
                "absent" if age is None else round(age, 1),
            )
            shutdown.requested = True
            break
        stop.wait(_HEARTBEAT_INTERVAL_S)


def main() -> int:
    shutdown = _Shutdown()
    signal.signal(signal.SIGTERM, shutdown.request)
    signal.signal(signal.SIGINT, shutdown.request)

    worker_id = _worker_id()
    log.info("SUS worker starting (worker_id=%s)", worker_id)

    # Liveness beat on a daemon thread (keeps ticking during a long parse on the main loop).
    hb_stop = threading.Event()
    hb_thread = threading.Thread(
        target=_heartbeat_loop,
        args=(shutdown, worker_id, hb_stop),
        name="sus-heartbeat",
        daemon=True,
    )
    hb_thread.start()

    hybrid = _start_hybrid_server()
    try:
        run_loop(shutdown, worker_id)
    finally:
        hb_stop.set()
        _stop_hybrid_server(hybrid)
    return 0


if __name__ == "__main__":
    sys.exit(main())
