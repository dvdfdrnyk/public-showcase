// Beta 6 lines 1565-1575 (markup) + _renderLmtQueue (line 8470). Pending
// limit-order queue, hidden when empty. Cancel button calls cancelLmtOrder
// (refunds reserved cash for buy / add-onto orders; Beta 6 line 8511).
// For buy / add-onto orders the "Current" column shows the ghost price
// (Beta 6 line 8484); for trim / close it shows the live position price.
//
// Slice 20 2026-05-26 — narrowed the prior whole-slice `useStore(s => s.sim)`
// to a conditional primitive selector `useStore(s => s.sim.lmtOrders.length
// > 0 ? s.sim.prices : null)`. Queue-empty case returned null (stable
// across renders → 0 per-tick fires); queue-non-empty case returned the
// prices ref (fired per tick during the brief order-pending window).
//
// Slice 22b-ii (2026-05-26) — useRef + textContent imperative bypass for
// the per-row "Current" column. Pre-Slice-22b-ii the per-tick reactivity
// came from the conditional prices selector (fired per tick when queue
// was non-empty → React reconciled the orders.map subtree on each tick).
// Post-Slice-22b-ii the same UX (per-row cur refresh per Hz-cap fire)
// lands via imperative writes; React commits only on structural change
// (order add / remove / cancel).
//
// Single writer (`writeLmtQueueRowCells`) handles both action branches
// per order — buy/add-onto reads stable o.ghostPrice from the order
// object; trim/close reads live prices[posIdx] from the tick payload.
// Initial JSX leaves all "Current" cells empty; the one-shot sync useEffect
// writes immediately on mount (covers paused-sim + post-fill structural
// changes); the subscribeTick useEffect writes per Hz-cap fire while
// the queue is non-empty.

import { useEffect, useRef } from 'react';
import { useStore, subscribeTick } from '../../store/index.js';
import * as simApi from '../../lib/api/sim.js';
import { fmt$ } from '../../lib/utils/format.js';
import { hzCappedSubscribe } from '../../lib/utils/hzCappedSubscribe.js';
import { writeLmtQueueRowCells } from '../../lib/utils/imperativeRowWriter.js';
import { DEFAULT_TICK_HZ_CAP_MS } from './TickContext.jsx';
import { ProfilerWrap } from '../../lib/profile/reconcilerAttribution.jsx';

const ACTION_LBL = {
  'buy':       'BUY',
  'add-onto':  'ADD',
  'trim':      'TRIM',
  'close':     'CLOSE',
};

export default function LmtQueue() {
  const orders    = useStore(s => s.sim.lmtOrders);
  const positions = useStore(s => s.positions);

  // cellRefs: Map<orderId, HTMLTableCellElement | null> — one ref per row's
  // "Current" column TD. React ref callbacks fire with the DOM element on
  // mount and with null on unmount. The writer iterates orders + bails
  // per-order when the ref isn't yet populated (mid-mount race after a
  // fresh order-add).
  const cellRefs = useRef(new Map());

  const setRowRef = (orderId) => (el) => {
    if (el == null) cellRefs.current.delete(orderId);
    else            cellRefs.current.set(orderId, el);
  };

  // One-shot sync on structural change (mount, orders array change). Writes
  // immediately from useStore.getState() — covers the paused-sim case
  // where no ticks fire after a new order is queued, and the just-mounted
  // case where the queue transitions from empty to non-empty (React
  // mounts LmtQueue → cell refs populate → this effect writes before the
  // first Hz-cap fire arrives, avoiding the 250ms initial-paint gap).
  useEffect(() => {
    if (orders.length === 0) return;
    const state = useStore.getState();
    writeLmtQueueRowCells(cellRefs.current, {
      orders:    state.sim.lmtOrders,
      prices:    state.sim.prices,
      positions: state.positions,
    });
  }, [orders]);

  // Per-tick subscribeTick — gated on orders.length > 0 (matches Slice 20's
  // conditional-selector predicate). When queue is empty, LmtQueue returns
  // null below; this effect's early return + subscription teardown means
  // zero per-tick cost (no tickSubscribers Set entry). The dep on
  // `orders.length === 0` (boolean) means the subscription re-mounts only
  // on the empty↔non-empty transition — content changes within the queue
  // don't churn the subscription.
  useEffect(() => {
    if (orders.length === 0) return;
    const sub = hzCappedSubscribe(subscribeTick, (payload) => {
      const { sim, positions: emitPositions } = payload;
      writeLmtQueueRowCells(cellRefs.current, {
        orders:    sim.lmtOrders,
        prices:    sim.prices,
        positions: emitPositions,
      });
    }, DEFAULT_TICK_HZ_CAP_MS);
    return () => sub.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders.length === 0]);

  if (!orders.length) return null;

  return (
    <ProfilerWrap id="LmtQueue">
    <div className="lmt-queue-section">
      <div className="lmt-queue-title">◢ Pending Limit Orders</div>
      <table className="lmt-queue-table">
        <thead>
          <tr>
            <th>Ticker</th>
            <th>Action</th>
            <th>Qty</th>
            <th>Limit</th>
            <th>Current</th>
            <th>Status</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {orders.map(o => {
            const actionColor = (o.action === 'buy' || o.action === 'add-onto') ? '#4ade80' : '#f87171';
            return (
              <tr key={o.id}>
                <td>{o.ticker}</td>
                <td style={{ color: actionColor, fontWeight: 700 }}>{ACTION_LBL[o.action] ?? o.action}</td>
                <td>{o.shares}</td>
                <td>{fmt$(o.limitPrice)}</td>
                {/* Slice 22b-ii — "Current" cell filled imperatively by
                    writeLmtQueueRowCells per Hz-cap fire. JSX leaves it
                    empty so React's fiber state matches across renders;
                    imperative textContent writes persist undisturbed. */}
                <td ref={setRowRef(o.id)} />
                <td>{o.status ?? 'Pending'}</td>
                <td>
                  <button
                    className="btn-lmt-cancel"
                    type="button"
                    onClick={async () => {
                      const { sessionId, applySimSnapshot } = useStore.getState();
                      if (!sessionId) return;
                      try {
                        const snap = await simApi.cancelLmtOrder(sessionId, o.id);
                        applySimSnapshot(snap);
                      } catch (err) {
                        // eslint-disable-next-line no-console
                        console.warn('[risk-engine] cancelLmtOrder failed:', err);
                      }
                    }}
                  >Cancel</button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    </ProfilerWrap>
  );
}
