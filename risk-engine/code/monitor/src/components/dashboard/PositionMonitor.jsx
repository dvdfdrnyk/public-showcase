// Beta 6 lines 1652-1675 (markup) + updateMonitor (line 6349). Live position
// table — current price, MV, weight, P&L, day high/low. Cash row appended
// when params.cash > 0. Click a position row to open the order panel on
// the Trim tab for that position (Beta 6 line 6349 row click → openOrderPanel).
//
// Slice 2 of the per-component reconciler attribution work (2026-05-25 later +
// 2026-05-26 ship) identified PositionMonitor as the dominant single React
// component contributor at 3.74 ms/sec — ~10x the next wrapped contributor.
// 50-row table with per-row delta/color/weight recompute on every commit.
//
// Slice 18 (a) 2026-05-26 folds this component's per-mount
// subscribeTickHzCapped wrapper into the shared <TickProvider>; the
// POSITION_MONITOR_HZ_CAP_MS = 250 constant from Slice 2 lives at the
// provider as DEFAULT_TICK_HZ_CAP_MS now.
//
// Slice 21a 2026-05-26 — useRef + textContent imperative bypass. Pre-Slice-21a
// chrome-devtools-mcp reconciler-attribution measurement attributed 2.07
// ms/sec (0.90 ms/commit × 309 Hz-cap fires/window) — still the dominant
// single React component after Slice 18 (a) collapsed the quartet onto
// TickProvider. The component's commit cost is React reconciling 50 rows
// × 9 cells per Hz-cap fire (text content + per-cell color + row background).
//
// Slice 21a's hybrid pattern (Q2 = C from discuss-phase): structural
// reactivity (row count, cash row mount, idle/havePrices guards, click
// handlers) stays on React's commit cycle via useStore selectors;
// per-tick cell content + colors flow through an imperative writer
// (hzCappedSubscribe @ 250ms → writePositionRowCells per row) so the
// component drops out of the per-Hz-cap-fire React commit phase entirely.
// JSX rows mount with refs only — no textContent, no inline style for
// reactive properties; the imperative writer fills cells in on the first
// fire after mount.
//
// Predicted reduction (falsification target for the post-Slice-21a chrome-
// devtools-mcp re-measurement at canonical 50pos/speed=10/line/grid-closed):
// 2.07 → ~0.10 ms/sec (~95% at the component); component commits only on
// structural change (portfolio mutation, lifecycle transition, cash > 0
// toggle). App actualDuration drops by ~1.9 ms/sec absolute (component
// contribution removed; structural reconciliation cost at DashboardTab
// unchanged per Slice 21's wrap-expand diagnostic).
//
// Slice does NOT lift to 23-street NestJS — pure React rendering pattern
// (useRef + DOM textContent) with no NestJS analog. The architectural
// principle (collapse per-tick rendering work into one shared imperative
// path) maps loosely to NestJS's service-event-emitter consumer design
// but the production cadence on backend is 1Hz per varCadence with no
// per-tick rendering.

import { useEffect, useRef } from 'react';
import { useStore, subscribeTick } from '../../store/index.js';
import { hzCappedSubscribe } from '../../lib/utils/hzCappedSubscribe.js';
import {
  writePositionRowCells,
  writeCashRowCells,
} from '../../lib/utils/imperativeRowWriter.js';
import { DEFAULT_TICK_HZ_CAP_MS } from './TickContext.jsx';
import { ProfilerWrap } from '../../lib/profile/reconcilerAttribution.jsx';

export default function PositionMonitor() {
  // Structural reactive — these all change at non-tick cadence so the
  // component commits only when row structure / lifecycle changes; per-tick
  // cell writes flow through the imperative path in useEffect below.
  // (Slice 21a — pre-Slice-21a these were derived from useTickPayload() and
  // re-evaluated on every Hz-cap fire.)
  const positions      = useStore(s => s.positions);
  const cash           = useStore(s => s.params.cash);
  const idle           = useStore(s => !s.sim.running && !s.sim.paused);
  const havePrices     = useStore(s => s.sim.prices.length === s.positions.length);
  const openOrderPanel = useStore(s => s.openOrderPanel);

  // rowRefs: Map<positionId, { row, cur, mktVal, wt, pnlUSD, pnlPct, high, low }>.
  // React ref callbacks fire with the DOM element on mount and with null on
  // unmount. The imperative writer bails out per row when the ref isn't yet
  // populated (race window: a new position landed in `positions` array but
  // React hasn't committed the new <tr> yet → subscribeTick callback fires
  // → rowRefs.current.has(p._id) is false → skip that row this tick → write
  // next tick after React commit).
  const rowRefs = useRef(new Map());
  // cashRefs: { row, mktVal, wt } — populated when the cash row is mounted
  // (cash > 0). null when the cash row isn't rendered.
  const cashRefs = useRef(null);

  useEffect(() => {
    // Hz-capped imperative writer — same 250ms cadence as TickProvider
    // (DEFAULT_TICK_HZ_CAP_MS) so the staleness contract users see is
    // unchanged from pre-Slice-21a. Per-tick fires beyond the cap are
    // coalesced via latest-wins (hzCappedSubscribe contract); writes
    // happen at most 4 Hz at speed=10.
    const sub = hzCappedSubscribe(subscribeTick, (payload) => {
      const { sim, cache, positions: emitPositions, params } = payload;
      // Structural guards — mirror the React conditional which mounts the
      // "—" placeholder. rowRefs is empty in those states so the loop below
      // would be a no-op, but the explicit guard makes the imperative path
      // symmetric with the React guard and saves the per-position bail-out
      // cost while idle.
      if (!sim.running && !sim.paused) return;
      if (sim.prices.length !== emitPositions.length) return;
      const mv = cache.mv;
      for (let i = 0; i < emitPositions.length; i++) {
        const p = emitPositions[i];
        const refs = rowRefs.current.get(p._id);
        if (refs == null) continue;  // row not yet mounted (mid-mount race)
        writePositionRowCells(refs, {
          px:         sim.prices[i],
          entryPrice: p.entryPrice,
          shares:     p.shares,
          mv:         mv,
          dailyHigh:  sim.dailyHigh[i],
          dailyLow:   sim.dailyLow[i],
        });
      }
      // Cash row: React mounts/unmounts on cash > 0 transition (rare); when
      // mounted, the imperative writer fills its two reactive cells. The
      // `params.cash > 0` guard mirrors the React conditional — when cash
      // drops to 0 between React's last commit and the next tick fire, the
      // cashRefs DOM nodes are still mounted briefly, and we skip the write
      // to avoid contradicting the about-to-unmount React state.
      if (cashRefs.current != null && params.cash > 0) {
        writeCashRowCells(cashRefs.current, { cash: params.cash, mv });
      }
    }, DEFAULT_TICK_HZ_CAP_MS);
    return () => sub.unsubscribe();
  }, []);

  // Curried ref callback for position rows. On mount React calls with the
  // DOM element; on unmount React calls with null. Identity changes on each
  // PositionMonitor render but PositionMonitor only renders on structural
  // change (rare), so the ref-fire-with-null-then-with-element churn is
  // bounded to portfolio mutations — well below tick cadence.
  const setRowRef = (posId, key) => (el) => {
    if (el == null) {
      // The row's <tr> ref fires with null on true unmount — clear the
      // whole row entry then. Per-cell unmounts (which fire when ref
      // callback identity changes between renders) leave the entry's
      // other cells intact; the next render's ref callbacks repopulate.
      if (key === 'row') rowRefs.current.delete(posId);
      return;
    }
    let row = rowRefs.current.get(posId);
    if (row == null) {
      row = {};
      rowRefs.current.set(posId, row);
    }
    row[key] = el;
  };

  const setCashRef = (key) => (el) => {
    if (el == null) {
      if (key === 'row') cashRefs.current = null;
      return;
    }
    if (cashRefs.current == null) cashRefs.current = {};
    cashRefs.current[key] = el;
  };

  return (
    <ProfilerWrap id="PositionMonitor">
    <div>
      <div className="section-card">
        <div className="section-title">Position Monitor</div>
        <table className="data-table" style={{ fontSize: 10 }}>
          <thead>
            <tr>
              <th>Ticker</th>
              <th>Entry</th>
              <th>Current</th>
              <th>Mkt Value</th>
              <th>Weight</th>
              <th>P&amp;L ($)</th>
              <th>P&amp;L (%)</th>
              <th>High</th>
              <th>Low</th>
            </tr>
          </thead>
          <tbody>
            {(positions.length === 0 || idle || !havePrices) && (
              <tr>
                <td colSpan={9} style={{
                  textAlign: 'center', color: 'var(--faint)',
                  fontFamily: 'var(--serif)', fontStyle: 'italic', padding: '1rem 0',
                }}>—</td>
              </tr>
            )}
            {!idle && havePrices && positions.map((p) => (
              <tr
                key={p._id}
                ref={setRowRef(p._id, 'row')}
                title="Click to trim or close this position"
                onClick={() => openOrderPanel({ posId: p._id, tab: 'trim' })}
              >
                <td style={{ fontFamily: 'var(--serif)', fontWeight: 700 }}>{p.ticker}</td>
                <td>${p.entryPrice.toFixed(2)}</td>
                {/* Reactive cells: textContent + style.color/background written by
                    writePositionRowCells per Hz-cap fire. JSX leaves them empty
                    so React doesn't reconcile their contents per render. */}
                <td ref={setRowRef(p._id, 'cur')} />
                <td ref={setRowRef(p._id, 'mktVal')} />
                <td ref={setRowRef(p._id, 'wt')} />
                <td ref={setRowRef(p._id, 'pnlUSD')} />
                <td ref={setRowRef(p._id, 'pnlPct')} />
                <td ref={setRowRef(p._id, 'high')} style={{ color: 'var(--muted)' }} />
                <td ref={setRowRef(p._id, 'low')}  style={{ color: 'var(--muted)' }} />
              </tr>
            ))}
            {!idle && havePrices && cash > 0 && (
              <tr ref={setCashRef('row')}>
                <td style={{ fontFamily: 'var(--serif)', fontWeight: 700, color: 'var(--faint)' }}>CASH</td>
                <td className="c-muted">—</td>
                <td className="c-muted">—</td>
                <td ref={setCashRef('mktVal')} />
                <td ref={setCashRef('wt')} />
                <td className="c-muted">—</td>
                <td className="c-muted">—</td>
                <td className="c-muted">—</td>
                <td className="c-muted">—</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
    </ProfilerWrap>
  );
}
