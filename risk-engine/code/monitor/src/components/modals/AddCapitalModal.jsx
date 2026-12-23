// Beta 6 lines 2157-2172 (markup) + S14 dialog logic (lines 7866-7939).
// Tabbed Add / Withdraw with a single amount input. On confirm, dispatches
// the matching store action and closes.

import { useEffect, useRef, useState } from 'react';
import { useStore } from '../../store/index.js';
import { fmt$ } from '../../lib/utils/format.js';

function parseAmount(raw) {
  return parseFloat(String(raw ?? '').replace(/[$,\s]/g, ''));
}

export default function AddCapitalModal() {
  const open      = useStore(s => s.sim.addCapitalOpen);
  const cash      = useStore(s => s.params.cash);
  const setOpen   = useStore(s => s.setAddCapitalOpen);
  const addCapital      = useStore(s => s.addCapital);
  const withdrawCapital = useStore(s => s.withdrawCapital);

  const [mode, setMode]   = useState('add');     // 'add' | 'withdraw'
  const [value, setValue] = useState('');
  const [error, setError] = useState(null);
  const inputRef = useRef(null);

  // Reset to Add tab + clear input each time the dialog opens; focus the input.
  useEffect(() => {
    if (!open) return;
    setMode('add');
    setValue('');
    setError(null);
    const id = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(id);
  }, [open]);

  if (!open) return null;

  const switchMode = (next) => {
    setMode(next);
    setValue('');
    setError(null);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const close = () => setOpen(false);

  const onConfirm = () => {
    const amt = parseAmount(value);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Please enter a positive dollar amount.');
      return;
    }
    if (mode === 'withdraw') {
      if (amt > cash) {
        setError(`Insufficient cash. Available: ${fmt$(cash)}`);
        return;
      }
      withdrawCapital(amt);
    } else {
      addCapital(amt);
    }
    close();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter')  onConfirm();
    if (e.key === 'Escape') close();
  };

  // Confirm-button colour shifts based on mode (Beta 6 line 7875).
  const confirmStyle = mode === 'add'
    ? { color: '#4ade80', borderColor: 'rgba(22,163,74,.45)' }
    : { color: '#fbbf24', borderColor: 'rgba(217,119,6,.4)' };

  const lbl = mode === 'add' ? 'Amount to add ($)' : 'Amount to withdraw ($)';

  return (
    <div className="add-capital-overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="add-capital-box">
        <div className="add-capital-title">Capital</div>

        <div className="cap-tabs">
          <button
            type="button"
            className={`cap-tab ${mode === 'add' ? 'active' : ''}`}
            onClick={() => switchMode('add')}
          >Add Capital</button>
          <button
            type="button"
            className={`cap-tab ${mode === 'withdraw' ? 'active' : ''}`}
            onClick={() => switchMode('withdraw')}
          >Withdraw Capital</button>
        </div>

        <label className="add-capital-lbl">{lbl}</label>
        <input
          ref={inputRef}
          type="text"
          inputMode="decimal"
          placeholder="e.g. 50000"
          value={value}
          onChange={(e) => { setValue(e.target.value); setError(null); }}
          onKeyDown={onKeyDown}
          style={{ width: '100%' }}
        />

        {error && (
          <div className="add-capital-err" style={{ display: 'block' }}>{error}</div>
        )}

        <div className="add-capital-footer">
          <button type="button" className="btn-sm" onClick={close}>Cancel</button>
          <button type="button" className="btn-sm" style={confirmStyle} onClick={onConfirm}>Confirm</button>
        </div>
      </div>
    </div>
  );
}
