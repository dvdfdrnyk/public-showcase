// Beta 6 lines 1888-1903 (markup) + 6946-6971 (popup handlers).
//
// Anchored under the gear button on the Historical Portfolio Log section.
// Uses .chart-gear-popup styling (already in controls.css from the chart
// gear popup) — the popup variant is just a different inner layout.
//
// Pending-mode pattern: the radio selection lives in local state until the
// user clicks Confirm; only then does the store mode change and the table
// rebuild. Cancel discards. Matches Beta 6 line 6962 — the user can
// "preview" a switch by opening the popup and reading the bullets without
// committing.

import { useEffect, useState } from 'react';

export default function PortLogModePopup({ open, mode, onConfirm, onClose }) {
  const [pending, setPending] = useState(mode);

  // Sync the pending selection with the live mode whenever the popup opens.
  useEffect(() => {
    if (open) setPending(mode);
  }, [open, mode]);

  if (!open) return null;

  const isWeek = pending === 'week';

  return (
    <div
      className="chart-gear-popup open"
      style={{ minWidth: 130, textAlign: 'center' }}
      onClick={(e) => e.stopPropagation()}
    >
      <div style={{
        fontFamily: 'var(--serif)', fontSize: 9, color: 'var(--faint)',
        letterSpacing: '.07em', textTransform: 'uppercase', marginBottom: 6,
      }}>View Mode</div>

      <ModeOption
        label="Day"
        selected={!isWeek}
        onClick={() => setPending('day')}
      />
      <ModeOption
        label="Week"
        selected={isWeek}
        onClick={() => setPending('week')}
      />

      <hr className="gear-tier-divider" />

      <div style={{ display: 'flex', gap: 6, justifyContent: 'center' }}>
        <button
          type="button"
          onClick={() => onConfirm(pending)}
          style={{
            fontFamily: 'var(--serif)', fontSize: 9,
            background: 'rgba(255,255,255,.08)', color: 'var(--text)',
            border: '1px solid rgba(255,255,255,.15)',
            borderRadius: 3, padding: '3px 10px', cursor: 'pointer',
          }}
        >Confirm</button>
        <button
          type="button"
          onClick={onClose}
          style={{
            fontFamily: 'var(--serif)', fontSize: 9,
            background: 'transparent', color: 'var(--muted)',
            border: '1px solid var(--border)',
            borderRadius: 3, padding: '3px 10px', cursor: 'pointer',
          }}
        >Cancel</button>
      </div>
    </div>
  );
}

function ModeOption({ label, selected, onClick }) {
  return (
    <div
      onClick={onClick}
      style={{
        cursor: 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        gap: 6,
        fontFamily: 'var(--serif)', fontSize: 10,
        padding: '4px 8px', borderRadius: 3,
        color: selected ? 'var(--text)' : 'var(--muted)',
      }}
    >
      <span>{selected ? '●' : '○'}</span> {label}
    </div>
  );
}
