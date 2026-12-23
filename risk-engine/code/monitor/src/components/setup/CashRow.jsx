// Beta 6 lines 1242-1248. Cash input + Add Capital popup launcher + Trade entry.

import { useStore } from '../../store/index.js';

export default function CashRow() {
  const cash              = useStore(s => s.params.cash);
  const setCash           = useStore(s => s.setCash);
  const setAddCapitalOpen = useStore(s => s.setAddCapitalOpen);
  const openOrderPanel    = useStore(s => s.openOrderPanel);
  const isActive          = useStore(s => s.sim.running || s.sim.paused);

  // Display raw integer dollars; allow decimal entry but format on blur.
  const displayValue = cash === 0 ? '' : `$${cash.toLocaleString('en-US')}`;

  const onChange = (e) => {
    // Strip non-numeric chars except dot for parse.
    const raw = e.target.value.replace(/[^0-9.]/g, '');
    const v = raw === '' ? 0 : parseFloat(raw);
    if (Number.isFinite(v)) setCash(v);
  };

  return (
    <>
      <div className="cash-row">
        <span className="cash-row-label">Cash</span>
        <input
          type="text"
          className="cash-amount-input"
          value={displayValue}
          inputMode="decimal"
          placeholder="$0"
          onChange={onChange}
        />
      </div>
      <button
        className="btn-add btn-add-capital"
        type="button"
        onClick={() => setAddCapitalOpen(true)}
      >
        + Add Capital
      </button>
      <button
        className="btn-trade-entry"
        type="button"
        onClick={() => openOrderPanel({})}
        disabled={!isActive}
        title={isActive ? 'Open the Trade / Order Entry panel' : 'Start simulation to place orders'}
      >
        ▶ Trade / Order Entry
      </button>
    </>
  );
}
