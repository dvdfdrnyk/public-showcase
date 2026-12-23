// Beta 6 lines 1472-1494 (markup) + applyRunBtnState (5620), refreshRunButton
// (5092), startSim/pauseSim/resumeSim (lifecycle.js).
//
// Single button drives the state machine:
//   idle    → "Run Simulation" / "Run Backtest"
//   running → "Pause Simulation"
//   paused  → "Resume Simulation"
//
// Sim-mode pills + seed input are disabled while sim is active.
//
// C.4 (2026-05-21): lifecycle now happens server-side. The button dispatches
// `await simApi.{start,pause,resume}(sessionId, ...)` and reconciles the
// returned snapshot via `applySimSnapshot`. The setup-time positions array
// + params are pushed to the backend via POST /:id/params BEFORE /start so
// the backend's lifecycle.startSim sees the user's portfolio. Speed/seed/
// simMode all live on params and travel along the same /params POST.

import { useState } from 'react';
import { useStore } from '../../store/index.js';
import * as simApi from '../../lib/api/sim.js';
import { attachSelectedAccount } from '../../lib/api/liveSim.js';
import { selectHasRunnablePortfolio } from '../../store/selectors.js';

export default function RunControls() {
  const [seedInput, setSeedInput] = useState('');
  const [startError, setStartError] = useState(null);
  const [busy,       setBusy]       = useState(false);

  const running     = useStore(s => s.sim.running);
  const paused      = useStore(s => s.sim.paused);
  const day         = useStore(s => s.sim.day);
  const dayInWeek   = useStore(s => s.sim.dayInWeek);
  const week        = useStore(s => s.sim.week);
  const tick        = useStore(s => s.sim.tick);
  const seed        = useStore(s => s.sim.seed);
  const simMode     = useStore(s => s.params.simMode);
  const setParam    = useStore(s => s.setParam);
  const runnable    = useStore(selectHasRunnablePortfolio);
  const crashError  = useStore(s => s.sim.crashError);

  const isActive = running || paused;
  const phase    = running ? 'running' : paused ? 'paused' : 'idle';

  const btnLabel =
    phase === 'running' ? 'Pause Simulation' :
    phase === 'paused'  ? 'Resume Simulation' :
    simMode === 'backtest' ? 'Run Backtest' : 'Run Simulation';

  const btnClass = `btn-run${phase === 'running' ? ' is-running' : phase === 'paused' ? ' is-paused' : ''}`;

  const onClick = async () => {
    if (busy) return;
    setStartError(null);

    const { sessionId, positions, params, applySimSnapshot } = useStore.getState();
    if (!sessionId) {
      setStartError({ error: 'NO_SESSION', message: 'Session not ready — refresh and try again.' });
      return;
    }

    setBusy(true);
    try {
      if (phase === 'running') {
        const snap = await simApi.pause(sessionId);
        applySimSnapshot(snap);
        return;
      }
      if (phase === 'paused') {
        const snap = await simApi.resume(sessionId);
        applySimSnapshot(snap);
        return;
      }
      // Idle → first push positions+params, then /start.
      const paramsSnap = await simApi.setParams(sessionId, { positions, params });
      applySimSnapshot(paramsSnap);
      try {
        const startSnap = await simApi.start(sessionId, { seedInput });
        applySimSnapshot(startSnap);
        // S3-4: if this run was launched from an imported account, bind the
        // session to that cardholder so the rich-driven sim streams to them.
        await attachSelectedAccount();
      } catch (err) {
        // Backend 400 carries { error: <code>, message: <text> } via client.js
        // ApiError. Surface verbatim so the INSUFFICIENT_BACKTEST_DATA and
        // NO_POSITIONS branches still render the same UI as before.
        if (err?.status === 400 && err?.code) {
          setStartError({ error: err.code, message: err.message });
        } else {
          throw err;
        }
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[risk-engine] lifecycle dispatch failed:', err);
      setStartError({ error: 'NETWORK', message: err?.message ?? 'Lifecycle request failed' });
    } finally {
      setBusy(false);
    }
  };

  const statusText =
    phase === 'idle'   ? 'Simulation not started — configure positions above'
    : phase === 'paused' ? `Paused — Day ${day}, Wk ${week}·D${dayInWeek}, tick ${tick}`
    : `Running — Wk ${week}, Day ${dayInWeek}`;

  const onNewSeed = () => {
    // Mint a uint32 in [1, 2^32-1]. The actual normalisation happens inside
    // sim/seed.js; we just put a value into the input so the user sees it.
    const fresh = ((Math.random() * (4294967294)) | 0) + 1;
    setSeedInput(String(fresh));
  };

  return (
    <>
      {/* Sim status row */}
      <div className="sim-status-row">
        <div className={`sim-dot ${phase === 'running' ? 'running' : phase === 'paused' ? 'paused' : ''}`} />
        <span>{statusText}</span>
      </div>

      {/* Sim mode pills (forward / backtest) — locked while active */}
      <div className="sim-mode-pills">
        <button
          type="button"
          className={`sim-mode-pill ${simMode === 'forward' ? 'active' : ''}`}
          disabled={isActive}
          onClick={() => setParam('simMode', 'forward')}
        >Forward Sim</button>
        <button
          type="button"
          className={`sim-mode-pill ${simMode === 'backtest' ? 'active' : ''}`}
          disabled={isActive}
          onClick={() => setParam('simMode', 'backtest')}
        >Backtest</button>
      </div>

      {/* Seed input row */}
      <div className="seed-ctrl-row">
        <span className="seed-lbl">Seed</span>
        <input
          type="number"
          className="seed-input"
          placeholder="Auto"
          min="1"
          max="4294967295"
          step="1"
          value={isActive && seed != null ? seed : seedInput}
          readOnly={isActive}
          onChange={(e) => setSeedInput(e.target.value)}
        />
        <button className="btn-sm" type="button" onClick={onNewSeed} disabled={isActive}>New</button>
        {isActive && seed != null && (
          <span className="seed-active">Active: {seed}</span>
        )}
      </div>

      {/* Backtest data error (shown only when startSim returns INSUFFICIENT_BACKTEST_DATA) */}
      {startError?.error === 'INSUFFICIENT_BACKTEST_DATA' && (
        <div className="bt-data-err" style={{ display: 'block' }}>{startError.message}</div>
      )}

      {/* Run button */}
      <button
        className={btnClass}
        type="button"
        onClick={onClick}
        disabled={busy || (!isActive && !runnable)}
      >{btnLabel}</button>

      {/* Generic startSim error (NO_POSITIONS / NO_SESSION / NETWORK paths) */}
      {startError && startError.error !== 'INSUFFICIENT_BACKTEST_DATA' && (
        <div className="err-box" style={{ display: 'block' }}>{startError.message}</div>
      )}

      {/* Crash banner */}
      {crashError && (
        <div className="sim-crash-banner" style={{ display: 'block' }}>
          <b>Simulation error</b> at Wk {crashError.week}, D{crashError.dayInWeek}, tick {crashError.tick} — Seed <b>{crashError.seed}</b>
          <br />
          <span style={{ fontSize: 10, opacity: 0.7 }}>{crashError.message}</span>
        </div>
      )}
    </>
  );
}
