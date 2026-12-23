// Beta 6 lines 2177-2188 (markup) + _showInsufCash (line 7987).
// Renders when sim.insufCashRequest is non-null. Single OK button dismisses.
//
// Trigger sites (none yet wired in the React port):
//   - Order placement: a Buy whose total cost exceeds params.cash
//   - Incorporate All Pending: total cost across pending rows exceeds cash
//
// Components / hooks elsewhere call useStore.getState().showInsufficientCash({have, need}).

import { useEffect } from 'react';
import { useStore } from '../../store/index.js';
import { fmt$ } from '../../lib/utils/format.js';

export default function InsufficientCashPopup() {
  const req     = useStore(s => s.sim.insufCashRequest);
  const dismiss = useStore(s => s.clearInsufficientCash);

  // Esc / Enter to dismiss.
  useEffect(() => {
    if (!req) return;
    const onKey = (e) => {
      if (e.key === 'Escape' || e.key === 'Enter') dismiss();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [req, dismiss]);

  if (!req) return null;

  return (
    <div
      className="insuf-cash-overlay"
      onMouseDown={(e) => e.target === e.currentTarget && dismiss()}
    >
      <div className="insuf-cash-box">
        <div className="insuf-cash-msg">
          Insufficient cash to open this position.<br />
          Current cash: <strong>{fmt$(req.have)}</strong>
          &nbsp;·&nbsp;
          Required: <strong>{fmt$(req.need)}</strong>.
          <br />
          Please reduce shares or add capital first.
        </div>
        <div style={{ textAlign: 'right' }}>
          <button type="button" className="btn-sm" onClick={dismiss}>OK</button>
        </div>
      </div>
    </div>
  );
}
