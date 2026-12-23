// Beta 6 lines 1264-1273 (markup) + 3515-3613 (rebuildTickerParams /
// updateTickerParam). Per-position drift (μ) and vol (σ) editors,
// collapsible. Default collapsed.

import { useState } from 'react';
import { useStore } from '../../store/index.js';

export default function PerTickerParams() {
  const [open, setOpen] = useState(false);
  const positions      = useStore(s => s.positions);
  const updatePosition = useStore(s => s.updatePosition);

  return (
    <div className="section-card">
      <div
        className="section-title"
        style={{ cursor: 'pointer', userSelect: 'none', display: 'flex', alignItems: 'center', gap: '.4rem' }}
        onClick={() => setOpen(o => !o)}
      >
        Per-Ticker Parameters
        <span style={{ fontSize: 9, color: 'var(--muted)', lineHeight: 1, transform: open ? 'rotate(90deg)' : 'none' }}>▶</span>
      </div>

      {open && (
        <div style={{ marginTop: '.45rem' }}>
          <div id="ticker-params-container">
            {positions.length === 0 && (
              <div style={{
                fontFamily: 'var(--serif)', fontSize: 10, fontStyle: 'italic',
                color: 'var(--faint)', textAlign: 'center', padding: '.8rem 0',
              }}>
                Add and complete positions above to configure per-ticker parameters
              </div>
            )}
            {positions.map(p => (
              <div key={p._id} className="ticker-param-row">
                <span className="tp-ticker">{p.ticker || '—'}</span>
                <span className="tp-param-lbl">μ</span>
                <input
                  type="number"
                  className="editable-param-val"
                  step="0.5"
                  value={p.drift != null ? (p.drift * 100).toFixed(1) : ''}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v)) updatePosition(p._id, { drift: v / 100 });
                  }}
                />
                <span className="tp-param-lbl">%</span>
                <span className="tp-param-lbl">σ</span>
                <input
                  type="number"
                  className="editable-param-val"
                  step="0.5"
                  min="0"
                  value={p.vol != null ? (p.vol * 100).toFixed(1) : ''}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v) && v >= 0) updatePosition(p._id, { vol: v / 100 });
                  }}
                />
                <span className="tp-param-lbl">%</span>
              </div>
            ))}
          </div>
          <p className="info-note" style={{ marginTop: '.4rem' }}>
            Annual drift μ and volatility σ per position. Values in %. Defaults: μ&nbsp;=&nbsp;8%, σ&nbsp;=&nbsp;25%.
          </p>
        </div>
      )}
    </div>
  );
}
