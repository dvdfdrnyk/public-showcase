// C.4 refinement (2026-05-21) — confirmation gate for Reset.
//
// Same pattern as ConfirmRemovePositionPopup + ConfirmNewSessionModal so
// destructive-action modals stay visually + behaviourally consistent.
//
// Reset wipes every accumulated sim state on the backend session (logs,
// prices, OHLC, day rows) but keeps the session id. That's recoverable
// by Running again with the same positions, but mid-demo it's destructive
// enough to warrant a confirmation.
//
// Opened from two call sites:
//   - LifecycleControls (header) — always-visible Reset button.
//   - PortfolioChartGearPopup — Beta-6 gear-popup Reset button.
//
// Both just call `openConfirmResetSession()` from the store; the
// dispatch + snapshot reconcile happens inside `doConfirm` here, so the
// call sites stay lean and there's one source of truth for "what Reset
// actually does."

import { useEffect } from 'react';
import { useStore } from '../../store/index.js';
import * as simApi from '../../lib/api/sim.js';
import { detachSelectedAccount } from '../../lib/api/liveSim.js';

export default function ConfirmResetSessionModal() {
  const open  = useStore(s => s.ui.confirmResetSession);
  const close = useStore(s => s.closeConfirmResetSession);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') close();
      if (e.key === 'Enter')  doConfirm();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, close]);

  if (!open) return null;

  const doConfirm = async () => {
    close();
    const { sessionId, applySimSnapshot } = useStore.getState();
    if (!sessionId) return;
    try {
      const snap = await simApi.reset(sessionId);
      applySimSnapshot(snap);
      // S3-4: reset means the engine is back to idle — stop driving the
      // cardholder (detach the broadcast + clear the imported-account marker).
      await detachSelectedAccount();
    } catch (err) {
      // 410 auto-recovery handles the "session gone" case transparently;
      // anything else is a network blip and gets surfaced via console for
      // the dev to debug. End-user UX: the modal closes either way.
      // eslint-disable-next-line no-console
      console.warn('[risk-engine] reset failed:', err);
    }
  };

  return (
    <div
      className="remove-confirm-overlay"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div className="remove-confirm-box">
        <div className="remove-confirm-title">Reset the current session?</div>
        <div className="remove-confirm-msg">
          The simulation will return to idle. Sim state (logs, prices, OHLC, day
          rows) will be cleared. Your portfolio positions stay; click Run when
          you're ready to start a fresh run with the same setup.
        </div>
        <div className="remove-confirm-footer">
          <button type="button" className="btn-pdf-cancel" onClick={close}>
            Cancel
          </button>
          <button type="button" className="btn-remove-confirm" onClick={doConfirm}>
            Reset
          </button>
        </div>
      </div>
    </div>
  );
}
