// Beta 6 lines 711-772 (markup) + _exportSimCSV (line 9567).
// Three-CSV ZIP export. Body lets the user pick:
//   - Resolution for the price-paths CSV (Minute / 30-Min / Day / Week)
//   - Which of the three CSVs to include
//
// All export logic lives in lib/export/simZip.js — this component is purely
// UI state + a button that calls exportSimZip().

import { useEffect, useState } from 'react';
import { useStore } from '../../store/index.js';
import { exportSimZip } from '../../lib/export/simZip.js';

const RESOLUTIONS = [
  { id: 'minute', label: 'Minute' },
  { id: '30min',  label: '30 Min' },
  { id: 'day',    label: 'Day'    },
  { id: 'week',   label: 'Week'   },
];

export default function ExportSimModal({ open, onClose }) {
  const tickLogLength = useStore(s => s.sim.tickLog.length);
  const [resolution, setResolution] = useState('day');
  const [csv1, setCsv1] = useState(true);
  const [csv2, setCsv2] = useState(true);
  const [csv3, setCsv3] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setBusy(false);
  }, [open]);

  if (!open) return null;

  const noData      = tickLogLength === 0;
  const noSelection = !csv1 && !csv2 && !csv3;
  const exportDisabled = busy || noData || noSelection;

  const onExport = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await exportSimZip({ resolution, csv1, csv2, csv3 });
      if (r.ok) onClose();
      else setError(r.error === 'NO_DATA'
        ? 'No simulation data yet. Run the simulation first.'
        : `Export failed: ${r.error}`);
    } catch (err) {
      setError(`Export failed: ${err?.message || 'unknown error'}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="export-sim-overlay"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <div className="export-sim-box">
        <div className="export-sim-header">
          <span className="export-sim-title">Export Simulation Data</span>
          <button className="btn-export-sim-close" type="button" onClick={onClose} disabled={busy}>×</button>
        </div>

        <div className="export-sim-body">
          <div className="export-sim-row">
            <div className="export-sim-lbl">Resolution (price paths)</div>
            <div className="export-res-group">
              {RESOLUTIONS.map(r => (
                <button
                  key={r.id}
                  type="button"
                  className={`export-res-btn ${resolution === r.id ? 'active' : ''}`}
                  onClick={() => setResolution(r.id)}
                  disabled={busy}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          <div className="export-sim-row">
            <div className="export-sim-lbl">Components</div>
            <div className="export-check-group">
              <label className="export-check-item">
                <input type="checkbox" checked={csv1} onChange={e => setCsv1(e.target.checked)} disabled={busy} />
                <span>
                  <div className="export-check-lbl">Price Paths CSV</div>
                  <div className="export-check-sub">Per-position prices + portfolio MV at the selected resolution.</div>
                </span>
              </label>
              <label className="export-check-item">
                <input type="checkbox" checked={csv2} onChange={e => setCsv2(e.target.checked)} disabled={busy} />
                <span>
                  <div className="export-check-lbl">Event Logs CSV</div>
                  <div className="export-check-sub">Risk signals, closed/trimmed positions, and day-close port log.</div>
                </span>
              </label>
              <label className="export-check-item">
                <input type="checkbox" checked={csv3} onChange={e => setCsv3(e.target.checked)} disabled={busy} />
                <span>
                  <div className="export-check-lbl">Risk Metrics CSV</div>
                  <div className="export-check-sub">Position params, settings, VaR/ES time series, correlation matrix.</div>
                </span>
              </label>
            </div>
          </div>

          {noData && (
            <div style={{
              fontFamily: 'var(--serif)', fontSize: 10, color: 'var(--faint)',
              fontStyle: 'italic', marginTop: '.4rem',
            }}>
              Run the simulation first — no tick data has been recorded yet.
            </div>
          )}

          {error && (
            <div style={{
              fontFamily: 'var(--serif)', fontSize: 10, color: '#f87171',
              fontStyle: 'italic', marginTop: '.4rem',
            }}>
              {error}
            </div>
          )}
        </div>

        <div className="export-sim-footer">
          <button
            className="btn-export-cancel"
            type="button"
            onClick={onClose}
            disabled={busy}
          >Cancel</button>
          <button
            className="btn-export-zip"
            type="button"
            onClick={onExport}
            disabled={exportDisabled}
          >
            {busy ? 'Building…' : 'Export ZIP'}
          </button>
        </div>
      </div>
    </div>
  );
}
