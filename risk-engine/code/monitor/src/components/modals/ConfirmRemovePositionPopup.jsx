// Confirm-remove popup. Renders when ui.removeConfirm is non-null.
//   mode 'single' → "Remove [TICKER]?" — dispatches removePosition(posId)
//   mode 'all'    → "Remove all N positions?" — dispatches clearPositions()
// Two buttons: Cancel (muted) + Remove (destructive red).
//
// Logged in DEVIATIONS.md "Confirm-on-remove for portfolio positions" —
// Beta 6's row × button (line 3367) deleted positions silently with no
// confirmation step.

import { useEffect } from 'react';
import { useStore } from '../../store/index.js';

export default function ConfirmRemovePositionPopup() {
  const cfg               = useStore(s => s.ui.removeConfirm);
  const positions         = useStore(s => s.positions);
  const removePosition    = useStore(s => s.removePosition);
  const clearPositions    = useStore(s => s.clearPositions);
  const closeRemoveConfirm = useStore(s => s.closeRemoveConfirm);

  useEffect(() => {
    if (!cfg) return;
    const onKey = (e) => {
      if (e.key === 'Escape') closeRemoveConfirm();
      if (e.key === 'Enter')  doConfirm();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg]);

  if (!cfg) return null;

  const doConfirm = () => {
    if (cfg.mode === 'single') {
      removePosition(cfg.posId);
    } else if (cfg.mode === 'all') {
      clearPositions();
    }
    closeRemoveConfirm();
  };

  let title;
  let body;
  if (cfg.mode === 'single') {
    title = `Remove ${cfg.ticker || 'position'}?`;
    body  = 'This removes the row from your portfolio. You can re-add it manually afterwards.';
  } else {
    const n = positions.length;
    title = `Remove all ${n} position${n === 1 ? '' : 's'}?`;
    body  = 'This clears every row from your portfolio. Cash and saved-portfolio settings are not affected.';
  }

  return (
    <div
      className="remove-confirm-overlay"
      onMouseDown={(e) => e.target === e.currentTarget && closeRemoveConfirm()}
    >
      <div className="remove-confirm-box">
        <div className="remove-confirm-title">{title}</div>
        <div className="remove-confirm-msg">{body}</div>
        <div className="remove-confirm-footer">
          <button type="button" className="btn-pdf-cancel" onClick={closeRemoveConfirm}>
            Cancel
          </button>
          <button type="button" className="btn-remove-confirm" onClick={doConfirm}>
            Remove
          </button>
        </div>
      </div>
    </div>
  );
}
