// Beta 6 lines 1965-2000 (markup) + renderVarTermStructure (line 8913).
// 1d/5d/10d horizon picker scales cache.varValues by √h. Backend writes
// cache.varValues per varCadence tick (C.5a); the √h scaling stays
// client-side because the horizon picker is UI-interactive — round-
// tripping per pill click would be wasteful (it's a trivial multiply).

import { useState } from 'react';
import { useStore } from '../../store/index.js';
import { fmt$, fmtPct2 } from '../../lib/utils/format.js';

const HORIZONS = [1, 5, 10];

// The horizon picker is a CLIENT-ONLY UI choice (the √h scaling is a trivial
// frontend multiply — see top comment). The backend has no notion of it, so
// its `cache.varHorizon` is always the default. The `var_update` SSE frame
// (~1Hz cadence) carries `cache: <full backend risk sub-tree>` and the
// handler in useSimulation.js does `Object.assign(state.cache, data.cache)`,
// which clobbers `cache.varHorizon` back to the backend default every tick —
// snapping a user's 5d/10d pick back to 1d within ~1s. So we DERIVE the
// rendered horizon from component-local state (seeded once from the store on
// mount), which the per-tick store merge can't overwrite. We still mirror the
// pick into the store so `clearCache` preserve-horizon + any other reader
// stay consistent. Picks the local value if it diverges from the (clobbered)
// store value — i.e. the user's selection always wins over the tick frame.
export function pickHorizon(local, storeHorizon) {
  const h = local ?? storeHorizon ?? 1;
  return h === 1 || h === 5 || h === 10 ? h : 1;
}

// Trivial multiply-by-√h scaling. Was previously `computeVarTermScaling` in
// lib/analytics/sensitivity.js (slated for D.3b deletion). Inlined here as
// the only consumer.
function scaleVarValues(varValues, horizon) {
  if (!varValues) return null;
  const sqrtT = Math.sqrt(horizon || 1);
  const scale = (m) => m && {
    v95:  m.v95  != null ? m.v95  * sqrtT : null,
    v99:  m.v99  != null ? m.v99  * sqrtT : null,
    v995: m.v995 != null ? m.v995 * sqrtT : null,
    v99p: m.v99p != null ? m.v99p * sqrtT : null,
    es99: m.es99 != null ? m.es99 * sqrtT : null,
  };
  return { p: scale(varValues.p), mc: scale(varValues.mc), hs: scale(varValues.hs) };
}

const METHODS = [
  { key: 'p',  title: 'Parametric',     sub: null               },
  { key: 'mc', title: 'Monte Carlo',    sub: '(10,000 paths)'  },
  { key: 'hs', title: 'Historical Sim', sub: '(2,520 scen.)'   },
];

const fmtVal = (v, isPct) => {
  if (v == null) return { txt: '—', cls: 'var-val ph' };
  return { txt: isPct ? fmtPct2(v) : fmt$(v), cls: 'var-val' };
};

function VarCard({ method, scaled }) {
  const v = scaled ?? {};
  const v95   = fmtVal(v.v95,  false);
  const v99   = fmtVal(v.v99,  false);
  const v995  = fmtVal(v.v995, false);
  const v99p  = fmtVal(v.v99p, true);
  const es99  = fmtVal(v.es99, false);
  return (
    <div className="var-card">
      <div className="var-card-title">
        {method.title}
        {method.sub && <span style={{ fontSize: 8, fontWeight: 400, fontStyle: 'italic' }}> {method.sub}</span>}
      </div>
      <div className="var-row"><span className="var-lbl">VaR 95%</span><span className={v95.cls}>{v95.txt}</span></div>
      <div className="var-row"><span className="var-lbl">VaR 99%</span><span className={v99.cls}>{v99.txt}</span></div>
      <div className="var-row"><span className="var-lbl">VaR 99.5%</span><span className={v995.cls}>{v995.txt}</span></div>
      <div className="var-row"><span className="var-lbl">VaR 99% (%)</span><span className={v99p.cls}>{v99p.txt}</span></div>
      <div className="var-row"><span className="var-lbl">ES 99%</span><span className={es99.cls}>{es99.txt}</span></div>
    </div>
  );
}

export default function VarTermStructureCard() {
  const setVarHorizon = useStore(s => s.setVarHorizon);
  const varValues     = useStore(s => s.cache.varValues);

  // Seed once from the store's current horizon (lazy initializer runs only on
  // mount), then own the selection in local state so per-tick `var_update`
  // frames cannot snap it back. `useStore.getState()` reads without
  // subscribing — we deliberately do NOT subscribe to `s.cache.varHorizon`
  // (that's the field the tick frame clobbers).
  const [localHorizon, setLocalHorizon] = useState(
    () => pickHorizon(null, useStore.getState().cache.varHorizon),
  );
  const horizon = pickHorizon(localHorizon, null);
  const scaled  = scaleVarValues(varValues, horizon);

  const selectHorizon = (h) => {
    setLocalHorizon(h);  // what this component renders — survives ticks
    setVarHorizon(h);    // mirror into the store for clearCache + other readers
  };

  return (
    <div className="section-card">
      <div className="section-title">VaR Term Structure</div>
      <div className="analytics-pills">
        {HORIZONS.map(h => (
          <button
            key={h}
            type="button"
            className={`a-pill ${horizon === h ? 'active' : ''}`}
            onClick={() => selectHorizon(h)}
          >{h} Day</button>
        ))}
      </div>
      <div className="var-grid">
        {METHODS.map(m => (
          <VarCard key={m.key} method={m} scaled={scaled?.[m.key]} />
        ))}
      </div>
      <p className="info-note" style={{ marginTop: '.5rem' }}>
        Multi-day VaR scaled by √T (square-root-of-time rule). Assumes IID returns and constant
        volatility — internally consistent with the GBM simulation. Overestimates multi-day risk
        under mean-reversion; underestimates under volatility clustering.
        <em> Future: path-dependent MC re-simulation for 5d/10d horizons.</em>
      </p>
    </div>
  );
}
