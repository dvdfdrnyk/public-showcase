"""SUS parse-worker SUPERVISOR — the LOCAL-DEV process manager that keeps the worker alive.

The Python parse-worker (app.main) is the SOLE PDF parser: the API only enqueues parse_job rows; the
worker claims + parses them. In local development we want it to be DEPENDABLE — restart on crash/hang,
controllable from the Settings page, and never left orphaned when the launcher window closes. That is
this process's whole job. (In a deployed multi-container env the platform manages the worker lifecycle;
this surface — and the api/src/worker/* endpoints it backs — is gated to local/dev only.)

Coordination is the file-based protocol in app.worker_state (shared with the worker and the API):
  - supervisor.json — THIS process writes its own liveness beat (~2s). The worker's heartbeat thread
    watches it: if the supervisor (= the launcher window) vanishes, the worker self-exits, a belt to
    the console cascade so no orphan is left.
  - heartbeat.json — the WORKER writes (~3s); we read it to tell a live worker from a hung one.
  - restart.flag   — the API writes (a Settings "Restart" press); we clear it and relaunch.
  - autorestart    — the API writes ("on"/"off"); we honor it for crash/hang recovery (default ON).

Lifecycle / no-orphans: the worker is spawned as a console-ATTACHED child (NO new console), so closing
the launcher window terminates the whole console group. On top of that OS cascade we triple-cover the
teardown — POSIX/console signals, atexit, and (Windows) a SetConsoleCtrlHandler for CTRL_CLOSE/LOGOFF/
SHUTDOWN — each of which force-kills the worker subtree. A forceful kill is SAFE here: the worker's
writes are idempotent and at-least-once (a killed mid-job lease simply expires and the job is reclaimed
+ re-run without duplication), so we tree-kill (taskkill /F /T) to also reap the per-job parse child.

Run it with:  uv run python -m app.supervisor   (the launcher runs it foreground in the main window).
"""

from __future__ import annotations

import atexit
import logging
import os
import signal
import subprocess
import sys
import time

from app import worker_state

logging.basicConfig(
    level=os.environ.get("SUS_LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)s [sus-supervisor] %(message)s",
)
log = logging.getLogger("sus.supervisor")

# How often the supervisor writes its own liveness beat + ticks the monitor loop.
_SUPERVISOR_BEAT_S = float(os.environ.get("SUS_SUPERVISOR_BEAT_S", "2.0"))

# Worker is HUNG (not merely slow) once its heartbeat is older than this. The worker beats every ~3s
# even during a long OCR parse (a daemon thread, see app.main), so a 20s gap means truly stuck/dead.
_HUNG_AFTER_S = float(os.environ.get("SUS_WORKER_HUNG_S", "20.0"))

# Small settle delay between killing the old worker and spawning the new one, so the OS releases the
# PID and the prior visibility lease has a moment before the fresh claim loop starts.
_RELAUNCH_SETTLE_S = float(os.environ.get("SUS_RELAUNCH_SETTLE_S", "0.5"))

_IS_WINDOWS = os.name == "nt"

# The worker invocation — same interpreter/venv as the supervisor (under `uv run`, sys.executable is
# the venv python), as a module so `-m app.main` resolves from the backend working directory.
_WORKER_CMD = [sys.executable, "-m", "app.main"]


def _kill_proc_tree(proc: subprocess.Popen) -> None:
    """Force-terminate the worker AND its children (the per-job parse subprocess / any OCR backend).

    Forceful is intentional + safe (see module docstring): the worker is idempotent at-least-once, so
    a killed mid-job run is reclaimed and re-run without duplication. On Windows ``taskkill /F /T``
    walks the tree; elsewhere we terminate then kill the process.
    """
    if proc.poll() is not None:
        return
    if _IS_WINDOWS:
        try:
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                capture_output=True,
                check=False,
            )
        except OSError:
            proc.kill()
    else:
        proc.terminate()
        try:
            proc.wait(timeout=8)
        except subprocess.TimeoutExpired:
            proc.kill()
    try:
        proc.wait(timeout=8)
    except subprocess.TimeoutExpired:
        log.warning("worker (pid %s) did not exit after kill", proc.pid)


class _Supervisor:
    """Owns the single worker subprocess + the teardown guards. (N=1 today; shaped to grow to a pool
    later — see the FUTURE note in the build handoff — by managing a list of children keyed by id.)"""

    def __init__(self) -> None:
        self.proc: subprocess.Popen | None = None
        self.stopping = False
        self._down_announced = False  # rate-limit the "down, auto-restart off" log to once
        self._hung_announced = False  # rate-limit the "hung, auto-restart off" log to once

    def spawn(self) -> None:
        """Start the worker as a console-attached child (NO CREATE_NEW_CONSOLE, so a window close
        cascades to it). Inherit the full env (JAVA_HOME, SUS_DATABASE_URL, SUS_WORKER_STATE_DIR, OCR
        flags) so the worker sees exactly what the launcher set."""
        self.proc = subprocess.Popen(_WORKER_CMD, env=dict(os.environ))
        self._down_announced = False
        self._hung_announced = False
        log.info("spawned worker (pid %s)", self.proc.pid)

    def kill_worker(self) -> None:
        if self.proc is not None and self.proc.poll() is None:
            log.info("terminating worker (pid %s)", self.proc.pid)
            _kill_proc_tree(self.proc)
        self.proc = None

    def relaunch(self) -> None:
        self.kill_worker()
        time.sleep(_RELAUNCH_SETTLE_S)
        self.spawn()

    def shutdown(self, *_args: object) -> None:
        """Idempotent teardown — safe to call from a signal handler, atexit, AND the console-ctrl
        handler (any/all may fire); the first wins, the rest no-op."""
        if self.stopping:
            return
        self.stopping = True
        log.info("supervisor shutting down — terminating worker")
        self.kill_worker()


def _install_windows_ctrl_handler(sup: _Supervisor) -> None:
    """Windows-only: kill the worker on CTRL_CLOSE/LOGOFF/SHUTDOWN (the launcher window's X button).

    Python's signal module does not deliver CTRL_CLOSE, so register a kernel32 console-control handler
    via ctypes (dependency-free). Returning False lets default handling proceed (the process then
    exits) — but we have already killed the worker synchronously inside the handler. No-op elsewhere."""
    if not _IS_WINDOWS:
        return
    try:
        import ctypes
        from ctypes import wintypes
    except Exception:  # noqa: BLE001 — ctypes unavailable: rely on signals + atexit + console cascade
        return

    handler_type = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.DWORD)

    def _on_ctrl(ctrl: int) -> bool:
        log.info("console control event %s — terminating worker", ctrl)
        sup.shutdown()
        return False  # not handled here -> default handler runs, the supervisor exits

    # Keep a reference on the instance so the callback is not garbage-collected.
    sup._ctrl_handler = handler_type(_on_ctrl)  # type: ignore[attr-defined]
    if not ctypes.windll.kernel32.SetConsoleCtrlHandler(sup._ctrl_handler, True):  # type: ignore[attr-defined]
        log.debug("SetConsoleCtrlHandler failed — relying on signals + atexit + console cascade")


def main() -> int:
    sup = _Supervisor()

    # Triple-cover the teardown so closing the launcher window never orphans a worker:
    # (1) POSIX/console signals,
    signal.signal(signal.SIGINT, sup.shutdown)
    signal.signal(signal.SIGTERM, sup.shutdown)
    if hasattr(signal, "SIGBREAK"):  # Windows CTRL_BREAK
        signal.signal(signal.SIGBREAK, sup.shutdown)  # type: ignore[attr-defined]
    # (2) atexit (normal interpreter exit / sys.exit),
    atexit.register(sup.shutdown)
    # (3) Windows console close/logoff/shutdown.
    _install_windows_ctrl_handler(sup)

    worker_state.write_supervisor_heartbeat()
    log.info(
        "supervisor up (state dir %s, beat %.1fs, hung-after %.1fs, auto-restart %s)",
        worker_state.state_dir(),
        _SUPERVISOR_BEAT_S,
        _HUNG_AFTER_S,
        "on" if worker_state.autorestart_enabled() else "off",
    )
    sup.spawn()

    try:
        while not sup.stopping:
            # A transient file/IO error in a tick (e.g. WinError 5 on a heartbeat write while AV or the
            # worker briefly holds the file) must NEVER kill the supervisor — it is the reliable
            # component. Catch + log + keep managing the worker; the next tick retries.
            try:
                worker_state.write_supervisor_heartbeat()

                # 1) Explicit restart from the API (Settings "Restart") — ALWAYS relaunch, regardless
                #    of the auto-restart toggle (the user asked for it), and clear the consumed flag.
                if worker_state.restart_requested():
                    worker_state.clear_restart()
                    log.info("restart requested (API) — relaunching worker")
                    sup.relaunch()

                else:
                    worker_running = sup.proc is not None and sup.proc.poll() is None

                    if not worker_running:
                        # 2) Worker exited / crashed (or is intentionally down). Recover iff auto-
                        #    restart is ON — which also covers a later re-ENABLE bringing it back.
                        if worker_state.autorestart_enabled():
                            code = None if sup.proc is None else sup.proc.returncode
                            log.warning("worker not running (exit=%s), auto-restart ON — relaunching", code)
                            sup.relaunch()
                        elif not sup._down_announced:
                            log.warning("worker down, auto-restart OFF — staying down until restart/re-enable")
                            sup._down_announced = True
                            sup.proc = None

                    else:
                        # 3) Worker alive but its heartbeat is stale past the hung threshold -> stuck.
                        age = worker_state.heartbeat_age_seconds()
                        if age is not None and age > _HUNG_AFTER_S:
                            if worker_state.autorestart_enabled():
                                log.warning("worker hung (heartbeat age %.1fs), auto-restart ON — relaunching", age)
                                sup.relaunch()
                            elif not sup._hung_announced:
                                log.warning("worker hung (heartbeat age %.1fs), auto-restart OFF — leaving it", age)
                                sup._hung_announced = True
            except OSError as exc:
                log.warning("transient IO error in supervisor tick (%s) — continuing", exc)

            time.sleep(_SUPERVISOR_BEAT_S)
    finally:
        sup.shutdown()
    return 0


if __name__ == "__main__":
    sys.exit(main())
