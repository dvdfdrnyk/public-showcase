// C.4 refinement (2026-05-21) — confirmation gate for the header "New Sim"
// button. Pattern + styles copied from ConfirmRemovePositionPopup so the
// two destructive-action modals look + feel consistent.
//
// "New Sim" is irreversible (full page reload + abandoned backend
// session); confirmation prevents accidental click during a live demo
// from blowing away an in-progress session.

import { useEffect } from 'react';
import { useStore } from '../../store/index.js';
import { startNewSession } from '../../lib/sim/sessionBootstrap.js';
import { detachSelectedAccount } from '../../lib/api/liveSim.js';

export default function ConfirmNewSessionModal() {
  const open  = useStore(s => s.ui.confirmNewSession);
  const close = useStore(s => s.closeConfirmNewSession);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') close();
      // S3-4: detach the cardholder broadcast before the reload abandons the session.
      if (e.key === 'Enter')  { close(); detachSelectedAccount().finally(() => startNewSession()); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, close]);

  if (!open) return null;

  const doConfirm = async () => {
    close();
    // S3-4: detach the cardholder broadcast before the reload abandons the session.
    await detachSelectedAccount();
    startNewSession();
  };

  return (
    <div
      className="remove-confirm-overlay"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div className="remove-confirm-box">
        <div className="remove-confirm-title">Start a new sim session?</div>
        <div className="remove-confirm-msg">
          Your current session will be abandoned. The page will reload and you'll
          start over from an empty portfolio.
        </div>
        <div className="remove-confirm-footer">
          <button type="button" className="btn-pdf-cancel" onClick={close}>
            Cancel
          </button>
          <button type="button" className="btn-remove-confirm" onClick={doConfirm}>
            Start New
          </button>
        </div>
      </div>
    </div>
  );
}
