// Beta 6 lines 1521-1555 (markup) + updateDashMetrics (line 6392) +
// _applyIdleState (line 2814).
//
// Six metric cards: Portfolio Value, Total P&L, Portfolio Vol, Max Drawdown,
// Sim Time, Credit Limit. Idle state styles values with .idle-card / .idle-val.

import { useStore } from '../../store/index.js';
import { selectEntryPortfolioValue } from '../../store/selectors.js';
import { fmt$, fmtPct, fmtPct2 } from '../../lib/utils/format.js';
import { useTickPayload } from './TickContext.jsx';
import { ProfilerWrap } from '../../lib/profile/reconcilerAttribution.jsx';

// Per-tick payload now comes from the shared <TickProvider> (Slice 18 (a),
// 2026-05-26). Prior to Slice 18 this component owned its own
// subscribeTickHzCapped wrapper; the wrapper folded into TickContext.jsx
// so MetricCards + CreditDashboard + PositionMonitor + VaRSummary share
// one subscription (one commit phase per notify, batched by React 18).
// Hz cap (250ms / 4 Hz) lives at the provider; staleness contract
// unchanged. selectEntryPortfolioValue stays on useStore — memoized
// selector reading positions (cadence-paced / user-action only, not
// tick-frequency).

const TICKS_PER_DAY_1MIN = 390;
const TICKS_PER_DAY_5SEC = 4680;

function tickToTime(tick, tickSize) {
  // 9:30 AM open → tickSize 1 = 1 minute, tickSize 5 = 5 seconds
  const totalSeconds = tickSize === 5 ? tick * 5 : tick * 60;
  const baseSec = 9 * 3600 + 30 * 60;     // 09:30
  const secs = baseSec + totalSeconds;
  const h = Math.floor(secs / 3600) % 24;
  const m = Math.floor((secs % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export default function MetricCards() {
  const { params, sim, cache } = useTickPayload();
  const entryPortfolio         = useStore(selectEntryPortfolioValue);

  const idle      = !sim.running && !sim.paused;
  const mv        = idle ? null : cache.mv;
  const equityMV  = idle ? null : cache.equityMV;
  const peakMV    = sim.peakMV;
  const tickSize  = params.tickSize;

  // Total P&L vs entry MV (equity only — cash has no P&L).
  const entryMV  = entryPortfolio;
  const pnlUSD   = (equityMV != null && entryMV > 0) ? equityMV - entryMV : null;
  const pnlPct   = (pnlUSD != null && entryMV > 0)   ? pnlUSD / entryMV   : null;

  // Portfolio annualised vol — pure cache read after D.3a. Backend's
  // computeVaR orchestrator writes cache.portVol per varCadence tick (C.5a).
  // Pre-sim shows "—" (consistent with the idle-state placeholders on the
  // Portfolio Value / Total P&L / Max Drawdown cards in this same row).
  const portfolioVol = cache.portVol;

  // Drawdown from peak.
  const ddPct = (equityMV != null && peakMV > 0)
    ? Math.min(0, (equityMV - peakMV) / peakMV)
    : null;

  // Sim time from tick.
  const simTime  = idle ? '—' : tickToTime(sim.tick, tickSize);
  const simDayLbl = idle
    ? 'Day —'
    : params.simMode === 'backtest'
      ? `BT Day ${sim.btDayIdx + 1} of ${sim.btMaxDays}`
      : `Wk ${sim.week} · Day ${sim.dayInWeek}`;

  // Credit limit (smoothed).
  const credit    = sim.smoothedCredit;
  const adjLTV    = cache.adjustedLTV ?? params.ltv;

  // Color helpers
  const pnlColor = pnlUSD == null ? undefined : pnlUSD >= 0 ? '#4ade80' : '#f87171';
  const ddColor  = ddPct == null  ? undefined : ddPct < -0.01 ? '#f87171' : 'inherit';

  // Portfolio Value card border glow (Beta 6 line 6422)
  const pvBoxShadow = pnlUSD == null ? undefined
    : pnlUSD >  0.01 ? 'inset 0 0 0 1px rgba(22,163,74,.5)'
    : pnlUSD < -0.01 ? 'inset 0 0 0 1px rgba(220,38,38,.5)'
    : undefined;

  return (
    <ProfilerWrap id="MetricCards">
    <div className="metrics-row">
      <div className={`metric-card ${idle ? 'idle-card' : ''}`} style={pvBoxShadow ? { boxShadow: pvBoxShadow } : undefined}>
        <span className="mc-label">Portfolio Value</span>
        <span className={`mc-val ${idle ? 'idle-val' : ''}`}>{idle ? '—' : fmt$(mv)}</span>
        <span className="mc-sub">&nbsp;</span>
      </div>

      <div className={`metric-card ${idle ? 'idle-card' : ''}`}>
        <span className="mc-label">Total P&amp;L</span>
        <span className={`mc-val ${idle ? 'idle-val' : ''}`} style={{ color: pnlColor }}>
          {pnlUSD == null ? '—' : fmt$(pnlUSD, { sign: true })}
        </span>
        <span className="mc-sub" style={{ color: pnlColor }}>
          {pnlPct == null ? ' ' : fmtPct(pnlPct)}
        </span>
      </div>

      <div className={`metric-card ${idle ? 'idle-card' : ''}`}>
        <span className="mc-label">Portfolio Vol</span>
        <span className={`mc-val ${idle ? 'idle-val' : ''}`}>{portfolioVol == null ? '—' : fmtPct2(portfolioVol)}</span>
        <span className="mc-sub">annualised</span>
      </div>

      <div className={`metric-card ${idle ? 'idle-card' : ''}`}>
        <span className="mc-label">Max Drawdown</span>
        <span className={`mc-val ${idle ? 'idle-val' : ''}`} style={{ color: ddColor }}>
          {ddPct == null ? '—' : ddPct < -0.0001 ? fmtPct(ddPct) : '0.00%'}
        </span>
        <span className="mc-sub">from day open</span>
      </div>

      <div className={`metric-card ${idle ? 'idle-card' : ''}`}>
        <span className="mc-label">Sim Time</span>
        <span className={`mc-val ${idle ? 'idle-val' : ''}`}>{simTime}</span>
        <span className="mc-sub">{simDayLbl}</span>
      </div>

      <div className={`metric-card ${idle ? 'idle-card' : ''}`} style={{ position: 'relative', overflow: 'hidden' }}>
        <span className="mc-label">Credit Limit</span>
        <span className={`mc-val c-grn ${idle ? 'idle-val' : ''}`}>{credit == null ? '—' : fmt$(credit)}</span>
        <span className="mc-sub">@ {((adjLTV || 0) * 100).toFixed(1)}% LTV</span>
      </div>
    </div>
    </ProfilerWrap>
  );
}
