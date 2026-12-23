// Beta 6 lines 2002-2027 (markup) + renderSensTable (line 8939).
// Collapsible (default closed) credit-sensitivity table over ±30% MV scenarios.

import { useEffect, useState } from 'react';
import { useStore } from '../../store/index.js';
import { computeSensTableRowsRemote } from '../../lib/api/analytics.js';
import { fmt$ } from '../../lib/utils/format.js';

export default function SensTableCard() {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState(null);
  const equityMV    = useStore(s => s.cache.equityMV);
  const cash        = useStore(s => s.params.cash);
  const haircut10d  = useStore(s => s.cache.haircut10d ?? s.cache.pES99pct ?? s.cache.pVar99pct);
  const blendedLTV  = useStore(s => s.cache.blendedLTV);
  const prevDayUtil = useStore(s => s.sim.prevDayUtil);

  // D.3a — POST /api/analytics/sens-table when expanded + on input change.
  // computeSensTableRows runs N stress scenarios; non-trivial CPU, hence
  // gated behind the expand toggle (matches the original UX). Pre-D.3a
  // ran client-side via lib/analytics/sensitivity.js.
  useEffect(() => {
    if (!open) {
      setRows(null);
      return;
    }
    let cancelled = false;
    computeSensTableRowsRemote({ equityMV, cash, haircut10d, blendedLTV, prevDayUtil })
      .then(result => { if (!cancelled) setRows(result?.rows ?? null); })
      .catch(err => {
        // eslint-disable-next-line no-console
        console.warn('[risk-engine] computeSensTableRowsRemote failed:', err);
        if (!cancelled) setRows(null);
      });
    return () => { cancelled = true; };
  }, [open, equityMV, cash, haircut10d, blendedLTV, prevDayUtil]);

  return (
    <div className="section-card">
      <div className="collapsible-header" onClick={() => setOpen(o => !o)}>
        <span className="section-title" style={{ marginBottom: 0, borderBottom: 'none', paddingBottom: 0 }}>
          Credit Sensitivity
        </span>
        <span className="collapsible-chevron">{open ? '▴' : '▾'}</span>
      </div>

      {open && (
        <div style={{ marginTop: '.75rem' }}>
          <div style={{ overflowX: 'auto' }}>
            <table className="sens-table">
              <thead>
                <tr>
                  <th>Scenario</th>
                  <th>Equity MV</th>
                  <th>10d CVaR(99%) Haircut</th>
                  <th>Eff. Collateral</th>
                  <th>Unadj. LTV</th>
                  <th>Adj. LTV</th>
                  <th>Credit Limit</th>
                </tr>
              </thead>
              <tbody>
                {(rows ?? []).map((r, i) => {
                  const cls = r.isCurrent ? 'sens-row-current'
                    : r.isTierChange ? 'sens-row-tier-change'
                    : '';
                  return (
                    <tr key={i} className={cls}>
                      <td>
                        {r.label}
                        {r.isTierChange && r.prevLTV != null && r.unadjLTV != null && (
                          <span className="tier-change-lbl">
                            {r.unadjLTV < r.prevLTV ? '↓' : '↑'} LTV {(r.prevLTV * 100).toFixed(0)}%
                            →{(r.unadjLTV * 100).toFixed(0)}%
                          </span>
                        )}
                      </td>
                      <td>{r.scenEqMV != null ? fmt$(r.scenEqMV) : '—'}</td>
                      <td className="c-red">{r.varHcut != null ? fmt$(r.varHcut) : '—'}</td>
                      <td>{r.effColl != null ? fmt$(r.effColl) : '—'}</td>
                      <td>{r.unadjLTV != null ? `${(r.unadjLTV * 100).toFixed(0)}%` : '—'}</td>
                      <td>{r.adjLTV   != null ? `${(r.adjLTV   * 100).toFixed(1)}%` : '—'}</td>
                      <td style={{ color: '#4ade80', fontWeight: 600 }}>{r.credLim != null ? fmt$(r.credLim) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="info-note" style={{ marginTop: '.45rem' }}>
            Equity MV scaled ±30%; cash held fixed. 10d CVaR(99%) haircut (= 1d ES99 × √10, capped 50%)
            held fixed at current value. Unadj. LTV = MV-size tier ceiling. Adj. LTV applies per-position
            blended LTV and utilization multiplier. Credit Limit uses Adj. LTV. Highlighted rows mark
            MV-tier transitions.
          </p>
        </div>
      )}
    </div>
  );
}
