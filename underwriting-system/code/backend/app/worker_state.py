"""Worker health + control — a tiny file-based protocol shared by the worker, the supervisor,
and the API (read side). LOCAL-DEV ops only: in a deployed multi-container env the platform
manages worker lifecycle; this is the one-machine "is the parser alive, restart it, toggle
auto-restart" surface the Settings page drives.

Why files (not the DB): the worker (Python), the supervisor (Python), and the API (NestJS) are
three separate processes on ONE machine. A shared state directory with single-writer files is the
simplest race-free medium they can all reach without a schema migration. The API re-implements the
SAME file names/formats in TypeScript (api/src/worker/worker.service.ts) — keep them in sync.

State directory: SUS_WORKER_STATE_DIR, else <tmpdir>/sus-worker (the launcher sets it explicitly so
all three agree). Files:
  heartbeat.json   {"ts": <epoch_seconds>, "pid": <int>, "workerId": <str>}  — WORKER writes (only).
  supervisor.json  {"ts": <epoch_seconds>, "pid": <int>}                      — SUPERVISOR writes (only).
  restart.flag     (presence = restart requested)                            — API writes, SUPERVISOR clears.
  autorestart      "on" | "off" (absent => "on")                             — API writes; SUPERVISOR + launcher read.
"""

from __future__ import annotations

import json
import os
import tempfile
import time
from pathlib import Path

HEARTBEAT = "heartbeat.json"
SUPERVISOR = "supervisor.json"
RESTART = "restart.flag"
AUTORESTART = "autorestart"


def state_dir() -> Path:
    """The shared state directory, created if needed. SUS_WORKER_STATE_DIR or <tmpdir>/sus-worker."""
    raw = os.environ.get("SUS_WORKER_STATE_DIR") or os.path.join(tempfile.gettempdir(), "sus-worker")
    d = Path(raw)
    d.mkdir(parents=True, exist_ok=True)
    return d


def _write_json_atomic(path: Path, payload: dict) -> None:
    """Atomic write (tmp + os.replace) so a reader never sees a half-written file.

    On Windows ``os.replace`` can transiently raise PermissionError (WinError 5, Access denied) when
    an antivirus/indexer or the concurrent reader (the worker reads supervisor.json, the API + worker
    read heartbeat.json) briefly holds the destination during the rename. Retry a few times with a
    short backoff so a routine ~2-3s heartbeat write never crashes the long-lived worker/supervisor;
    only re-raise if it stays locked (genuinely unusual), and clean up the temp so it can't accumulate.
    """
    tmp = path.with_name(path.name + f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(payload), encoding="utf-8")
    for attempt in range(5):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            if attempt == 4:
                try:
                    tmp.unlink()
                except OSError:
                    pass
                raise
            time.sleep(0.05)


def _read_json(path: Path) -> dict | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


# ── heartbeat (worker liveness) ──────────────────────────────────────────────
def write_heartbeat(worker_id: str) -> None:
    _write_json_atomic(state_dir() / HEARTBEAT, {"ts": time.time(), "pid": os.getpid(), "workerId": worker_id})


def read_heartbeat() -> dict | None:
    return _read_json(state_dir() / HEARTBEAT)


def heartbeat_age_seconds() -> float | None:
    hb = read_heartbeat()
    if not hb or "ts" not in hb:
        return None
    return max(0.0, time.time() - float(hb["ts"]))


# ── supervisor liveness (so the worker self-exits if the supervisor/window dies) ──
def write_supervisor_heartbeat() -> None:
    _write_json_atomic(state_dir() / SUPERVISOR, {"ts": time.time(), "pid": os.getpid()})


def supervisor_age_seconds() -> float | None:
    sv = _read_json(state_dir() / SUPERVISOR)
    if not sv or "ts" not in sv:
        return None
    return max(0.0, time.time() - float(sv["ts"]))


# ── restart request (API -> supervisor) ──────────────────────────────────────
def request_restart() -> None:
    (state_dir() / RESTART).write_text(str(time.time()), encoding="utf-8")


def restart_requested() -> bool:
    return (state_dir() / RESTART).exists()


def clear_restart() -> None:
    try:
        (state_dir() / RESTART).unlink()
    except FileNotFoundError:
        pass


# ── auto-restart toggle (API -> supervisor/launcher) ─────────────────────────
def set_autorestart(enabled: bool) -> None:
    (state_dir() / AUTORESTART).write_text("on" if enabled else "off", encoding="utf-8")


def autorestart_enabled() -> bool:
    p = state_dir() / AUTORESTART
    if not p.exists():
        return True  # default ON
    try:
        return p.read_text(encoding="utf-8").strip().lower() != "off"
    except OSError:
        return True
