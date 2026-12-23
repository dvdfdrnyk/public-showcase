// Beta 6 lines 1337-1364. Collapsible Jump Diffusion (Merton) parameters:
// jump intensity λ, mean jump μ_J, jump std dev σ_J.

import { useState } from 'react';
import { useStore } from '../../store/index.js';

export default function JumpDiffusionCard() {
  const [open, setOpen] = useState(false);
  const lambda    = useStore(s => s.params.lambda);
  const muJ       = useStore(s => s.params.muJ);
  const sigJ      = useStore(s => s.params.sigJ);
  const setParam  = useStore(s => s.setParam);

  return (
    <div className="section-card">
      <div
        className="section-title"
        style={{ cursor: 'pointer', userSelect: 'none', display: 'flex', alignItems: 'center', gap: '.4rem' }}
        onClick={() => setOpen(o => !o)}
      >
        Jump Diffusion — Merton Model
        <span style={{ fontSize: 9, color: 'var(--muted)', lineHeight: 1, transform: open ? 'rotate(90deg)' : 'none' }}>▶</span>
      </div>

      {open && (
        <div style={{ marginTop: '.45rem' }}>
          <div className="slider-row">
            <span className="sr-label">Jump Intensity λ<span className="sr-unit">(jumps / yr)</span></span>
            <input
              type="range" min="0" max="20" step="0.5"
              value={lambda}
              onChange={(e) => setParam('lambda', parseFloat(e.target.value))}
            />
            <span className="sr-val">{lambda.toFixed(1)}</span>
          </div>

          <div className="slider-row">
            <span className="sr-label">Mean Jump μ<sub>J</sub></span>
            <input
              type="range" min="-30" max="10" step="0.5"
              value={Math.round(muJ * 100 * 10) / 10}
              onChange={(e) => setParam('muJ', parseFloat(e.target.value) / 100)}
            />
            <span className="sr-val">{(muJ * 100).toFixed(1)}%</span>
          </div>

          <div className="slider-row">
            <span className="sr-label">Jump Std Dev σ<sub>J</sub></span>
            <input
              type="range" min="0.5" max="25" step="0.5"
              value={Math.round(sigJ * 100 * 10) / 10}
              onChange={(e) => setParam('sigJ', parseFloat(e.target.value) / 100)}
            />
            <span className="sr-val">{(sigJ * 100).toFixed(1)}%</span>
          </div>

          <p className="info-note">
            Poisson arrivals at rate λ. Each jump magnitude ~ N(μ<sub>J</sub>, σ<sub>J</sub>²).
            Drift-corrected for martingale consistency.
          </p>
        </div>
      )}
    </div>
  );
}
