// C.4 refinement (2026-05-21) — persistent lifecycle control bar.
//
// Renders Run/Pause/Resume + Reset + New Sim as compact header buttons,
// visible on every tab (mounted inside AppHeader). The full-fat Setup-tab
// `RunControls` keeps its existing role (seed input, sim-mode pills,
// detailed error rendering, the New-Seed button); this header surface is
// a lighter "control any time" alternative.
//
// Why two surfaces (not "lift everything"): seed input + sim-mode pills
// only matter at start-time + only on Setup. Lifting them to the header
// would crowd it without UX benefit (seed has no meaning during a run).
// What WAS missing pre-2026-05-21 was the ability to Pause / Reset / start
// a fresh session from the Dashboard or Analytics tab — that gap is what
// this component closes.
//
// Button semantics:
//   - Run / Pause / Resume — same state machine as RunControls. From Dashboard
//     when sim is idle, clicking Run goes through `POST /:id/params` (full
//     positions + params push) + `POST /:id/start`. No tab-switch required.
//     (Beta-6 idiom: Run from any tab; the auto-tab-switch to Dashboard
//     fires from App.jsx's effect on `isActive`.)
//   - Reset — `POST /:id/reset`. Same session id, state goes back to idle.
//     Enabled only when `isActive` (running or paused) — matches the gear
//     popup's Reset semantics.
//   - New Sim — opens ConfirmNewSessionModal. Confirm → `startNewSession()`
//     which drops `?session=…` from the URL and navigates to the clean URL
//     for a full reload. Always enabled (you can always start over).
//
// Error rendering: a single compact line beneath the button row. Surfaces
// startErrors that come from the header Run flow (NO_POSITIONS,
// INSUFFICIENT_BACKTEST_DATA, NETWORK). The full-fat RunControls on Setup
// has its own independent error state — both surfaces work simultaneously.

import { useState } from 'react';
import { useStore } from '../../store/index.js';
import * as simApi from '../../lib/api/sim.js';
import { attachSelectedAccount } from '../../lib/api/liveSim.js';
import { selectHasRunnablePortfolio } from '../../store/selectors.js';

export default function LifecycleControls() {
  const [startError, setStartError] = useState(null);
  const [busy,       setBusy]       = useState(false);

  const running   = useStore(s => s.sim.running);
  const paused    = useStore(s => s.sim.paused);
  const runnable  = useStore(selectHasRunnablePortfolio);
  const openConfirmNewSession   = useStore(s => s.openConfirmNewSession);
  const openConfirmResetSession = useStore(s => s.openConfirmResetSession);

  const isActive = running || paused;
  const phase    = running ? 'running' : paused ? 'paused' : 'idle';

  const runLabel =
    phase === 'running' ? '⏸ Pause' :
    phase === 'paused'  ? '▶ Resume' :
                          '▶ Run';

  const runDisabled = busy || (phase === 'idle' && !runnable);

  const onRunPause = async () => {
    if (runDisabled) return;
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
      // Idle → mirror RunControls' two-step flow.
      const paramsSnap = await simApi.setParams(sessionId, { positions, params });
      applySimSnapshot(paramsSnap);
      try {
        const startSnap = await simApi.start(sessionId, { seedInput: '' });
        applySimSnapshot(startSnap);
        // S3-4: bind the session to the imported account (if any) for cardholder stream.
        await attachSelectedAccount();
      } catch (err) {
        if (err?.status === 400 && err?.code) {
          setStartError({ error: err.code, message: err.message });
        } else {
          throw err;
        }
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[risk-engine] header lifecycle dispatch failed:', err);
      setStartError({ error: 'NETWORK', message: err?.message ?? 'Lifecycle request failed' });
    } finally {
      setBusy(false);
    }
  };

  const onReset = () => {
    if (!isActive || busy) return;
    openConfirmResetSession();
  };

  const onNewSim = () => {
    openConfirmNewSession();
  };

  return (
    <div className="header-lifecycle-controls" style={{ display: 'flex', flexDirection: 'column', gap: '.2rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '.3rem' }}>
        <button
          type="button"
          className="btn-export"
          onClick={onRunPause}
          disabled={runDisabled}
          title={
            phase === 'idle' && !runnable
              ? 'Add positions on the Setup tab before running'
              : phase === 'running' ? 'Pause the simulation'
              : phase === 'paused'  ? 'Resume the simulation'
              :                       'Start the simulation'
          }
        >{runLabel}</button>
        <button
          type="button"
          className="btn-export"
          onClick={onReset}
          disabled={!isActive || busy}
          title={
            !isActive ? 'No active simulation to reset'
                      : 'Reset the current session — state back to idle, ready to Run again'
          }
        >↺ Reset</button>
        <button
          type="button"
          className="btn-export"
          onClick={onNewSim}
          title="Abandon the current session and start fresh — full page reload"
        >＋ New Sim</button>
      </div>
      {startError && (
        <div
          style={{
            color: 'var(--red)',
            fontSize: 10,
            fontStyle: 'italic',
            textAlign: 'right',
            maxWidth: 360,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
          title={startError.message}
        >{startError.message}</div>
      )}
    </div>
  );
}
