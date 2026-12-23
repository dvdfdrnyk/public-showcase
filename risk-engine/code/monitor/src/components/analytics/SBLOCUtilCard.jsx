// Beta 6 lines 2029-2085 (markup) + updateSBLOCUtil (line 9014).
//
// Two user inputs (outstanding loan, annual rate) + computed outputs:
// monthly/annual interest, breakeven return, call threshold MV, distance
// to call ($ + %), call gauge bar.
//
// Calls updateSBLOCUtil on every input change to keep cache.callThreshold
// + cache.sblocUtil in sync (the credit hero arc reads callThreshold).

import { useEffect, useState } from 'react';
import { useStore } from '../../store/index.js';
import { computeSBLOCUtilRemote } from '../../lib/api/analytics.js';
import { fmt$, fmtPct2 } from '../../lib/utils/format.js';

export default function SBLOCUtilCard() {
  const [outstanding, setOutstanding] = useState(0);
  const [ratePct, setRatePct] = useState(12);

  // We don't subscribe to store snapshots here — updateSBLOCUtil reads the
  // latest store state and returns the result we render. We re-run on
  // input change AND when relevant store fields change (cache.mv,
  // cache.haircut, params.cash, sim.smoothedCredit).
  const mv             = useStore(s => s.cache.mv);
  const haircut        = useStore(s => s.cache.haircut10d ?? s.cache.pES99pct ?? s.cache.pVar99pct);
  const cash           = useStore(s => s.params.cash);
  const smoothedCredit = useStore(s => s.sim.smoothedCredit);

  const [result, setResult] = useState(null);
  useEffect(() => {
    // D.3a — POST /api/analytics/sbloc-util directly (was previously routed
    // through the `updateSBLOCUtil` orchestrator in lib/analytics/sensitivity.js,
    // which also wrote cache.callThreshold + cache.sblocUtil back to the store
    // for CreditDashboard to read). Replicating that write in the effect here
    // since CreditDashboard reads cache.callThreshold for its hero arc gauge.
    let cancelled = false;
    (async () => {
      try {
        const r = await computeSBLOCUtilRemote({
          outstanding, ratePct,
          portfolioMV: mv, haircut10d: haircut, cash, smoothedCredit,
        });
        if (cancelled) return;
        setResult(r);
        // Write the cache fields CreditDashboard reads. Frontend-only mutation —
        // these aren't backend session state (the calculation is per-user-input,
        // not per-tick), so updating local store directly is correct here.
        useStore.setState((s) => {
          s.cache.callThreshold = r?.callThreshold ?? null;
          s.cache.sblocUtil     = r ?? null;
        });
      } catch (_err) {
        // Backend unreachable or 400 — leave previous result on screen.
      }
    })();
    return () => { cancelled = true; };
    // Trigger on store changes + input changes.
  }, [outstanding, ratePct, mv, haircut, cash, smoothedCredit]);

  const r = result ?? {};

  return (
    <div className="section-card">
      <div className="section-title">SBLOC Utilization</div>

      {/* Inputs */}
      <div className="sbloc-util-inputs">
        <div className="util-input-group">
          <label className="util-input-lbl">Outstanding Balance ($)</label>
          <input
            type="number"
            value={outstanding}
            min="0"
            step="1000"
            placeholder="Enter outstanding balance"
            style={{ width: 160, textAlign: 'right' }}
            onChange={(e) => setOutstanding(Math.max(0, parseFloat(e.target.value) || 0))}
          />
        </div>
        <div className="util-input-group">
          <label className="util-input-lbl">Annual Rate (SOFR&nbsp;+&nbsp;spread)</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: '.4rem' }}>
            <input
              type="number"
              value={ratePct}
              min="0"
              max="100"
              step="0.1"
              style={{ width: 70, textAlign: 'right' }}
              onChange={(e) => setRatePct(Math.max(0, parseFloat(e.target.value) || 0))}
            />
            <span style={{ fontSize: 11, color: 'var(--muted)' }}>%</span>
          </div>
        </div>
      </div>

      {/* Outputs */}
      <div className="util-outputs">
        <div className="util-section-hd">Carry Cost</div>
        <div className="util-row">
          <span className="util-input-lbl">Monthly Interest</span>
          <span className="util-val">{r.monthlyInt != null ? fmt$(r.monthlyInt) : '$0.00'}</span>
        </div>
        <div className="util-row">
          <span className="util-input-lbl">Annual Interest</span>
          <span className="util-val">{r.annualInt != null ? fmt$(r.annualInt) : '$0.00'}</span>
        </div>
        <div className="util-row">
          <span className="util-input-lbl">Breakeven Portfolio Return</span>
          <span className="util-val">{r.breakeven != null ? fmtPct2(r.breakeven) : '0.00%'}</span>
        </div>

        <div className="util-section-hd" style={{ marginTop: '.7rem' }}>Collateral Call Threshold</div>
        <div className="util-row">
          <span className="util-input-lbl">Call at Portfolio MV</span>
          <span className="util-val">
            {r.exceedsMaxCredit ? '⚠ Exceeds max credit limit'
              : r.callMV != null ? fmt$(r.callMV)
              : '—'}
          </span>
        </div>
        <div className="util-row">
          <span className="util-input-lbl">Distance to Call ($)</span>
          <span className="util-val">{r.distUsd != null ? fmt$(r.distUsd) : '—'}</span>
        </div>
        <div className="util-row">
          <span className="util-input-lbl">Distance to Call (%)</span>
          <span className="util-val">{r.distPct != null ? fmtPct2(r.distPct) : '—'}</span>
        </div>

        {r.gaugeFillPct != null && (
          <div className="call-gauge-wrap" style={{ display: 'block' }}>
            <div className="call-gauge-labels">
              <span className="gauge-lbl-left">Call: {r.callMV != null ? fmt$(r.callMV) : '—'}</span>
              <span className="gauge-lbl-right">Current: {mv != null ? fmt$(mv) : '—'}</span>
            </div>
            <div className="call-gauge-track">
              <div
                className="call-gauge-fill"
                style={{ width: `${r.gaugeFillPct.toFixed(1)}%`, background: r.gaugeColor }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
