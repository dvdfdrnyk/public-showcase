// Beta 6 lines 1782-1842 (markup) + updateCreditDash (line 6823). Hero with
// available credit limit + LTV breakdown row + credit breakdown table.

import { fmt$, fmtPct2 } from '../../lib/utils/format.js';
import { arcPath } from '../../lib/utils/svg.js';
import { useTickPayload } from './TickContext.jsx';
import { ProfilerWrap } from '../../lib/profile/reconcilerAttribution.jsx';

// Per-tick payload now comes from the shared <TickProvider> (Slice 18 (a),
// 2026-05-26). See TickContext.jsx + DashboardTab.jsx for the rationale;
// MetricCards / PositionMonitor / VaRSummary follow the same pattern.

// Beta 6 lines 1797-1800 (markup) + _updateCreditHero (line 6781). Three
// segments overlay a static track:
//   orange (#f97316)  loan utilised vs credit line
//   amber  (#f59e0b)  buffer between current util and the call threshold
//   green  (#16a34a)  remaining headroom
// When the sim is idle / creditLine is 0, only the static track shows.
/**
 * Per-sim-day credit-limit movement: how much the headline credit limit
 * (`sim.smoothedCredit`) has moved since the current day opened
 * (`sim.clDayOpenCredit`, the day-open baseline the engine snapshots at each
 * day boundary — backend engine.js:350). Returns the signed dollar delta, or
 * `null` when either endpoint is unavailable (sim idle, or before the first
 * day boundary has set a baseline) so the caller can render the no-data state.
 *
 * Both inputs ship on the ~1Hz `var_update` SSE frame (backend
 * risk/listeners.js buildVarUpdatePayload) and are part of the session
 * snapshot, so the delta is reconnect/refetch-robust — it never depends on a
 * frontend-accumulated running diff.
 *
 * New v1 addition — Beta-6's `#credit-trend-arrow` tracked tick-over-tick
 * AVAILABLE-credit movement, not a per-sim-day CREDIT-LIMIT delta; see
 * DEVIATIONS.md "Credit Dashboard — per-sim-day credit-limit delta".
 */
export function creditDayDelta(smoothedCredit, clDayOpenCredit) {
  if (smoothedCredit == null || clDayOpenCredit == null) return null;
  if (!Number.isFinite(smoothedCredit) || !Number.isFinite(clDayOpenCredit)) return null;
  return smoothedCredit - clDayOpenCredit;
}

function CreditArcGauge({ creditLine, loanBalance, callThreshold }) {
  let a1 = 0, buf = 0, a3 = 0;
  if (creditLine > 0) {
    a1 = Math.min(1, Math.max(0, loanBalance / creditLine));
    buf = callThreshold > loanBalance
      ? Math.min(1 - a1, (callThreshold - loanBalance) / creditLine)
      : 0;
    a3 = Math.max(0, 1 - a1 - buf);
  }
  return (
    <svg
      width="160" height="90" viewBox="0 0 160 90"
      style={{ display: 'block', margin: '.35rem auto 0' }}
    >
      <path
        d="M 20 80 A 60 60 0 0 1 140 80"
        fill="none" stroke="rgba(255,255,255,.06)" strokeWidth="10" strokeLinecap="round"
      />
      {a1  > 0.001 && <path d={arcPath(80, 80, 60, 0,        a1)}         fill="none" stroke="#f97316" strokeWidth="10" />}
      {buf > 0.001 && <path d={arcPath(80, 80, 60, a1,       a1 + buf)}   fill="none" stroke="#f59e0b" strokeWidth="10" />}
      {a3  > 0.001 && <path d={arcPath(80, 80, 60, a1 + buf, 1)}          fill="none" stroke="#16a34a" strokeWidth="10" />}
    </svg>
  );
}

export default function CreditDashboard() {
  const { cache, sim, params } = useTickPayload();

  const idle = !sim.running && !sim.paused;

  const totalMV     = cache.mv;
  const equityMV    = cache.equityMV ?? (totalMV != null ? totalMV - params.cash : null);
  const haircut     = cache.haircut10d ?? cache.pES99pct ?? cache.pVar99pct;
  const haircutUSD  = (equityMV != null && haircut != null) ? equityMV * haircut : null;
  const effColl     = (equityMV != null && haircut != null) ? equityMV * (1 - haircut) + params.cash : null;
  const display     = sim.smoothedCredit;
  const adjLTV      = cache.adjustedLTV;

  // Per-sim-day credit-limit movement (founder ask: "note how much credit
  // limit moved for the sim day"). Delta of the headline credit limit vs the
  // day-open baseline the engine snapshots at each day boundary. Hidden when
  // idle / before the first baseline (creditDayDelta returns null).
  const dayDelta = idle ? null : creditDayDelta(display, sim.clDayOpenCredit);

  const loanBalance = (sim.running || sim.paused)
    ? (sim.loanUtil || 0) * (sim.smoothedCredit || 0)
    : 0;

  return (
    <ProfilerWrap id="CreditDashboard">
    <div>
      <div className="section-card">
        <div className="section-title">SBLOC Credit Dashboard</div>

        {/* Hero */}
        <div className="credit-hero" id="credit-hero-card">
          <span className="credit-hero-label">Available Credit Limit</span>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: '.4rem', flexWrap: 'wrap' }}>
            <span className={`credit-hero-val ${display == null ? 'ph' : ''}`}>
              {display == null ? 'Simulation not started' : fmt$(display)}
            </span>
            {/* Per-sim-day credit-limit movement (founder ask). Sign + dashboard
                $ formatting + c-grn/c-red design tokens; hidden when no delta. */}
            {dayDelta != null && (
              <span
                className={dayDelta >= 0 ? 'c-grn' : 'c-red'}
                style={{ fontFamily: 'var(--serif)', fontSize: 11, fontWeight: 600 }}
              >
                {fmt$(dayDelta, { sign: true })} today
              </span>
            )}
          </div>
          {/* LTV breakdown row */}
          <div style={{ fontSize: 10, color: 'var(--muted)', textAlign: 'center', margin: '.25rem 0 .1rem', letterSpacing: '.02em' }}>
            Blended: <span>{cache.blendedLTV   != null ? fmtPct2(cache.blendedLTV)   : '—'}</span>
            &ensp;→&ensp;
            Ceiling: <span>{cache.effectiveLTV != null ? fmtPct2(cache.effectiveLTV) : '—'}</span>
            &ensp;→&ensp;
            Adjusted: <span>{cache.adjustedLTV != null ? fmtPct2(cache.adjustedLTV) : '—'}</span>
          </div>
          <CreditArcGauge
            creditLine={display ?? 0}
            loanBalance={loanBalance}
            callThreshold={cache.callThreshold ?? 0}
          />
          <div style={{
            display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '.05rem .4rem',
            textAlign: 'center', marginTop: '.25rem',
          }}>
            <span style={{ fontSize: 9, color: 'var(--muted)' }}>Loan Drawn</span>
            <span style={{ fontSize: 9, color: 'var(--muted)' }}>Utilization</span>
            <span style={{ fontSize: 11, color: '#fff', fontWeight: 600 }}>
              {idle ? '—' : fmt$(loanBalance)}
            </span>
            <span style={{ fontSize: 11, color: '#fff', fontWeight: 600 }}>
              {idle ? '—' : `${((sim.loanUtil || 0) * 100).toFixed(1)}%`}
            </span>
          </div>
        </div>

        {/* Breakdown */}
        <div className="credit-breakdown">
          <div className="credit-row">
            <span className="credit-lbl">Gross Portfolio Value</span>
            <span className="credit-val">{totalMV != null ? fmt$(totalMV) : '—'}</span>
          </div>
          <div className="credit-row">
            <span className="credit-lbl">10d CVaR(99%) (%)</span>
            <span className="credit-val c-red">{haircut != null ? fmtPct2(haircut) : '—'}</span>
          </div>
          <div className="credit-row">
            <span className="credit-lbl">10d CVaR(99%) Haircut ($)</span>
            <span className="credit-val c-red">{haircutUSD != null ? '−' + fmt$(haircutUSD) : '—'}</span>
          </div>
          <div className="credit-row" style={{ borderBottom: '1px solid var(--border2)', paddingBottom: '.35rem', marginBottom: '.1rem' }}>
            <span className="credit-lbl" style={{ fontWeight: 600, color: 'var(--text)' }}>Effective Collateral</span>
            <span className="credit-val" style={{ fontWeight: 700, color: '#fff' }}>{effColl != null ? fmt$(effColl) : '—'}</span>
          </div>
          <div className="credit-row">
            <span className="credit-lbl">× Adj. LTV Rate</span>
            <span className="credit-val">{adjLTV != null ? fmtPct2(adjLTV) : '—'}</span>
          </div>
          <div className="credit-row sum-row">
            <span className="credit-lbl">= Credit Limit</span>
            <span className="credit-val">{display != null ? fmt$(display) : '—'}</span>
          </div>
          {params.cash > 0 && (
            <div className="credit-row" style={{ borderTop: '1px solid var(--border)', marginTop: '.25rem', paddingTop: '.25rem' }}>
              <span className="credit-lbl" style={{ color: 'var(--muted)', fontStyle: 'italic' }}>Cash (eligible at 100% of gross)</span>
              <span className="credit-val c-grn">{fmt$(params.cash)}</span>
            </div>
          )}
        </div>
      </div>
    </div>
    </ProfilerWrap>
  );
}
