// Beta 6 lines 1275-1335. Collapsible Model Parameters card —
// rho slider, LTV tier display, tick size, speed, lookback range.
//
// C.4 wire-up note (2026-05-21): pre-C.4 the speed pills just mutated
// `params.speed` in the local Zustand store, and the frontend engine read
// that on every tick — "just worked." After C.4 the backend's driverLoop
// owns tick cadence, so mid-sim speed changes MUST roundtrip through
// `POST /api/sim/:id/params` (C.3a Q12 design — backend reschedules the
// driver in place when params.speed changes). The speed pill's onClick
// now dispatches to the backend whenever the sim is active; pre-start
// changes stay local because RunControls pushes the full params object
// at /start time anyway. See TODO.md "Mid-sim param-edit audit" for the
// broader audit of which other params need the same treatment.

import { useState } from 'react';
import { useStore } from '../../store/index.js';
import * as simApi from '../../lib/api/sim.js';
import { ltvFromMV } from '../../lib/utils/ltvTiers.js';
import { selectEntryPortfolioValue } from '../../store/selectors.js';
import { clearTickerCache, fetchPositionData } from '../../lib/api/tickers.js';

const SPEED_OPTIONS    = [1, 2, 5, 10, 20, 50, 100];
const TICK_OPTIONS     = [{v: 1, label: '1 min'}, {v: 5, label: '5 sec'}];
const LOOKBACK_OPTIONS = [
  { v: '1y', label: '1 Year'  },
  { v: '2y', label: '2 Years' },
  { v: '5y', label: '5 Years' },
];

export default function ModelParamsCard() {
  const [open, setOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const rho           = useStore(s => s.params.rho);
  const speed         = useStore(s => s.params.speed);
  const tickSize      = useStore(s => s.params.tickSize);
  const lookback      = useStore(s => s.params.histLookback);
  const setParam      = useStore(s => s.setParam);
  const positionsLen  = useStore(s => s.positions.length);
  const totalEntry    = useStore(selectEntryPortfolioValue);
  const cash          = useStore(s => s.params.cash);

  // Beta 6 line 2997: floor on rho slider widens as N shrinks.
  const rhoFloor = positionsLen <= 1 ? -0.99 : -1 / (positionsLen - 1);
  const rhoFloorPct = Math.ceil(rhoFloor * 100);

  const ltv = ltvFromMV(totalEntry + cash);

  // Refresh All — drops the ticker cache then re-fetches every position
  // at the currently selected lookback. Sequential, ignoring failures so
  // one bad ticker doesn't stop the rest.
  const onRefreshAll = async () => {
    if (refreshing) return;
    const positions = useStore.getState().positions
      .filter(p => (p.ticker || '').trim() !== '');
    if (positions.length === 0) return;
    setRefreshing(true);
    clearTickerCache();
    try {
      for (const p of positions) {
        try { await fetchPositionData(p._id, p.ticker, lookback); }
        catch (_) { /* per-row fetchError already set by fetchPositionData */ }
      }
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="section-card">
      <div
        className="section-title"
        style={{ cursor: 'pointer', userSelect: 'none', display: 'flex', alignItems: 'center', gap: '.4rem' }}
        onClick={() => setOpen(o => !o)}
      >
        Model Parameters
        <span style={{ fontSize: 9, color: 'var(--muted)', lineHeight: 1, transform: open ? 'rotate(90deg)' : 'none' }}>▶</span>
      </div>

      {open && (
        <div style={{ marginTop: '.45rem' }}>
          {/* ρ slider */}
          <div className="slider-row">
            <span className="sr-label">Avg Correlation ρ<span className="sr-unit">(pairwise)</span></span>
            <input
              type="range"
              min={rhoFloorPct}
              max="99"
              step="1"
              value={Math.round(rho * 100)}
              onChange={(e) => setParam('rho', parseInt(e.target.value, 10) / 100)}
            />
            <span className="sr-val">{rho.toFixed(2)}</span>
          </div>
          <div style={{
            fontFamily: 'var(--serif)', fontSize: 9, color: 'var(--faint)',
            fontStyle: 'italic', marginTop: '-.1rem', marginBottom: '.35rem', paddingLeft: '.1rem',
          }}>
            {positionsLen <= 1
              ? 'Valid range: −1 to +1. ρ has no effect for n = 1.'
              : `Min correlation for ${positionsLen} positions: −1/(n−1) = ${rhoFloor.toFixed(2)}.`}
          </div>

          {/* LTV tier readout (computed from current portfolio MV) */}
          <div className="slider-row">
            <span className="sr-label">LTV Tier</span>
            <span style={{
              fontFamily: 'var(--serif)', fontSize: 10, fontStyle: 'italic',
              color: 'var(--faint)', paddingLeft: '.3rem',
            }}>auto-computed from portfolio value</span>
            <span className="sr-val">{(ltv * 100).toFixed(0)}%</span>
          </div>

          <div className="divider" />

          {/* Tick size + Speed */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '.6rem', alignItems: 'start', marginBottom: '.35rem' }}>
            <div>
              <div style={{ marginBottom: '.3rem' }}>
                <span style={{ fontFamily: 'var(--serif)', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.1em', color: 'var(--faint)' }}>Tick Size</span>
              </div>
              <div className="speed-group">
                {TICK_OPTIONS.map(t => (
                  <button
                    key={t.v}
                    type="button"
                    className={`speed-btn ${tickSize === t.v ? 'active' : ''}`}
                    onClick={() => setParam('tickSize', t.v)}
                  >{t.label}</button>
                ))}
              </div>
            </div>

            <div>
              <div style={{ marginBottom: '.3rem' }}>
                <span style={{ fontFamily: 'var(--serif)', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.1em', color: 'var(--faint)' }}>Speed</span>
              </div>
              <div className="speed-group">
                {SPEED_OPTIONS.map(s => (
                  <button
                    key={s}
                    type="button"
                    className={`speed-btn ${speed === s ? 'active' : ''}`}
                    onClick={async () => {
                      // Optimistic local update — pill highlight is instant.
                      setParam('speed', s);
                      // If the sim is active (running OR paused), the backend
                      // driverLoop needs to know about the change so it can
                      // reschedule (or, for paused sims, take effect on
                      // resume). Idle pre-start: skip the roundtrip; RunControls
                      // will push the full params object on /start.
                      const { sessionId, sim, applySimSnapshot } = useStore.getState();
                      if (!sessionId || !(sim.running || sim.paused)) return;
                      try {
                        const snap = await simApi.setParams(sessionId, { params: { speed: s } });
                        applySimSnapshot(snap);
                      } catch (err) {
                        // eslint-disable-next-line no-console
                        console.warn('[risk-engine] mid-sim speed change failed:', err);
                      }
                    }}
                  >{s}×</button>
                ))}
              </div>
            </div>
          </div>
          <p className="info-note">
            {tickSize === 5
              ? '5-sec mode · 4,680 ticks/day · full session 09:30–16:00'
              : '1-min mode · 390 ticks/day · full session 09:30–16:00'}
          </p>

          <div className="divider" />

          {/* Historical lookback */}
          <div style={{ marginBottom: '.3rem' }}>
            <span style={{ fontFamily: 'var(--serif)', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.1em', color: 'var(--faint)' }}>Historical Data Lookback</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '.4rem', flexWrap: 'wrap' }}>
            <div className="speed-group">
              {LOOKBACK_OPTIONS.map(l => (
                <button
                  key={l.v}
                  type="button"
                  className={`speed-btn ${lookback === l.v ? 'active' : ''}`}
                  onClick={() => setParam('histLookback', l.v)}
                >{l.label}</button>
              ))}
            </div>
            <button
              className="btn-sm"
              type="button"
              onClick={onRefreshAll}
              disabled={refreshing || positionsLen === 0}
              style={{ fontSize: 9, padding: '2px 6px' }}
              title="Re-fetch all positions at selected lookback"
            >
              {refreshing ? 'Refreshing…' : 'Refresh All'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
