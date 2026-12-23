// Beta 6 lines 1680-1698 (markup) + _rebuildRiskLog (line 3800). Hidden when
// the log is empty. Action dropdown lets the user mark an entry as
// "Acknowledged / Hedged / Position Reduced / Other…".

import { useState } from 'react';
import { useStore } from '../../store/index.js';
import * as simApi from '../../lib/api/sim.js';
import { ProfilerWrap } from '../../lib/profile/reconcilerAttribution.jsx';

const PRESET_ACTIONS = ['Acknowledged', 'Hedged', 'Position Reduced'];

function ActionDropdown({ entry }) {
  const [sel, setSel] = useState('');
  const [other, setOther] = useState('');

  if (entry.addressed) {
    return (
      <span style={{ color: 'var(--grn)', fontWeight: 600, fontSize: 9 }}>
        {entry.addressed}
      </span>
    );
  }

  const onConfirm = async () => {
    const action = sel === 'other' ? (other.trim() || 'Addressed') : sel;
    if (!action) return;
    const { sessionId, applySimSnapshot } = useStore.getState();
    if (!sessionId) return;
    try {
      const snap = await simApi.markRiskLogEntryAddressed(sessionId, entry.id, action);
      applySimSnapshot(snap);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[risk-engine] markRiskLogEntryAddressed failed:', err);
    }
  };

  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: '.25rem', flexWrap: 'wrap' }}>
      <select
        value={sel}
        onChange={(e) => setSel(e.target.value)}
        style={{
          fontSize: 9, background: 'var(--surface)', color: 'var(--text)',
          border: '1px solid var(--border)', borderRadius: 3,
          padding: '1px 3px', fontFamily: 'var(--serif)', cursor: 'pointer',
        }}
      >
        <option value="">Action...</option>
        {PRESET_ACTIONS.map(a => <option key={a} value={a}>{a}</option>)}
        <option value="other">Other...</option>
      </select>
      {sel === 'other' && (
        <input
          type="text"
          value={other}
          onChange={(e) => setOther(e.target.value)}
          placeholder="Describe action"
          style={{
            fontSize: 9, background: 'var(--surface)', color: 'var(--text)',
            border: '1px solid var(--border)', borderRadius: 3,
            padding: '1px 4px', width: '7rem', fontFamily: 'var(--serif)',
          }}
        />
      )}
      <button
        onClick={onConfirm}
        style={{
          fontSize: 9, background: 'transparent', color: 'var(--grn)',
          border: '1px solid var(--grn)', borderRadius: 3, padding: '1px 6px',
          cursor: 'pointer', fontFamily: 'var(--serif)',
        }}
      >✓ Mark</button>
    </span>
  );
}

export default function RiskSignalLog() {
  const log = useStore(s => s.sim.riskLog);
  if (!log.length) return null;

  return (
    <ProfilerWrap id="RiskSignalLog">
    <div className="section-card" style={{ marginTop: '1rem' }}>
      <div className="section-title">Risk Signal Log</div>
      <div style={{ maxHeight: 240, overflowY: 'auto' }}>
        <table className="data-table port-log-tbl" style={{ fontSize: 10, width: '100%' }}>
          <thead>
            <tr>
              <th>Day</th>
              <th>Type</th>
              <th>Ticker</th>
              <th>Level</th>
              <th style={{ width: '40%' }}>Trigger</th>
              <th>Addressed</th>
            </tr>
          </thead>
          <tbody>
            {log.map(e => (
              <tr key={e.id}>
                <td>{e.day}</td>
                <td style={{ fontFamily: 'var(--serif)', fontStyle: 'italic' }}>{e.type}</td>
                <td style={{ fontFamily: 'var(--serif)', fontWeight: 700 }}>{e.ticker}</td>
                <td>
                  {e.level === 'red' ? (
                    <span style={{ color: 'var(--red)', fontWeight: 700, fontSize: 9 }}>RED ALERT</span>
                  ) : (
                    <span style={{ color: '#d97706', fontWeight: 700, fontSize: 9 }}>ELEVATED</span>
                  )}
                </td>
                <td style={{ fontSize: 9 }}>{e.trigger}</td>
                <td><ActionDropdown entry={e} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
    </ProfilerWrap>
  );
}
