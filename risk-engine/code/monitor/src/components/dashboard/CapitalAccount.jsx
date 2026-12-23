// Beta 6 lines 1846-1882 (markup) + updateCapitalAccount (line 6431).
// Collapsible Capital Account section. Default collapsed; values only
// computed when expanded (Beta 6 line 6433 short-circuits the same way).
//
// Slice 19 2026-05-26 — folded onto the shared <TickProvider> (Slice 18 (a))
// because CapitalAccount's `cache.mv` useStore subscriber was the dominant
// remaining per-tick commit channel inside DashboardTab (526 commits / 527
// ticks at the Slice 18 measurement — ~100% of ticks). Migrating to
// `useTickPayload()` collapses that channel into the Hz-capped (250ms)
// TickProvider commit phase, predicted to drop DashboardTab/tick from 1.50
// to ~1.00. All 7 prior useStore reads (sim.running/paused,
// sim.initialCapital, params.{capitalAdded, capitalWithdrawn, realizedPnL,
// cash}, cache.mv, positions) live inside the TickPayload {sim, params,
// cache, positions} shape; settled-by-reads at discuss.

import { useState } from 'react';
import { fmt$ } from '../../lib/utils/format.js';
import { useTickPayload } from './TickContext.jsx';
import { ProfilerWrap } from '../../lib/profile/reconcilerAttribution.jsx';

export default function CapitalAccount() {
  const [open, setOpen] = useState(false);
  const { sim, params, cache, positions } = useTickPayload();

  const isActive         = sim.running || sim.paused;
  const initialCapital   = sim.initialCapital;
  const capitalAdded     = params.capitalAdded;
  const capitalWithdrawn = params.capitalWithdrawn;
  const realizedPnL      = params.realizedPnL;
  const cash             = params.cash;
  const mv               = cache.mv;

  // Unrealized P&L = current equity MV − entry MV.
  const equityMV = mv != null ? mv - cash : null;
  const entryMV  = positions.reduce((s, p) => s + (p.entryPrice || 0) * (p.shares || 0), 0);
  const unrealized = (equityMV != null && entryMV > 0) ? equityMV - entryMV : null;

  // Hide the section entirely until sim has started — initialCapital is
  // only set in startSim.
  if (!isActive && (initialCapital ?? 0) === 0) return null;

  return (
    <ProfilerWrap id="CapitalAccount">
    <div className="section-card" style={{ marginTop: '.9rem' }}>
      <div
        className="section-title"
        style={{ cursor: 'pointer', userSelect: 'none', display: 'flex', alignItems: 'center', gap: '.4rem' }}
        onClick={() => setOpen(o => !o)}
      >
        Capital Account
        <span style={{ fontSize: 9, color: 'var(--muted)', lineHeight: 1, transform: open ? 'rotate(90deg)' : 'none' }}>▶</span>
      </div>

      {open && (
        <div style={{ marginTop: '.45rem' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 10.5 }}>
            <tbody>
              <Row label="Initial Capital"   value={fmt$(initialCapital || 0)} />
              <Row label="Capital Added"     value={fmt$(capitalAdded)} />
              <Row label="Capital Withdrawn" value={fmt$(capitalWithdrawn)} />
              <Row label="Realized P&L"      value={fmt$(realizedPnL)}
                   color={realizedPnL >= 0 ? '#4ade80' : '#f87171'} />
              <Row label="Unrealized P&L"    value={unrealized != null ? fmt$(unrealized) : '—'}
                   color={unrealized != null ? (unrealized >= 0 ? '#4ade80' : '#f87171') : undefined} />
              <Row label="Cash Balance"      value={fmt$(cash)} topBorder />
            </tbody>
          </table>
        </div>
      )}
    </div>
    </ProfilerWrap>
  );
}

function Row({ label, value, color, topBorder = false }) {
  return (
    <tr style={topBorder ? { borderTop: '1px solid var(--border2)' } : undefined}>
      <td style={{ fontFamily: 'var(--serif)', color: 'var(--muted)', padding: '.2rem 0' }}>{label}</td>
      <td style={{ textAlign: 'right', color: color || 'var(--text)' }}>{value}</td>
    </tr>
  );
}
