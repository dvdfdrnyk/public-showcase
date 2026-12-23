// Order placement + per-tick limit-order matcher + alter-modal trim.
//
// 1:1 port of `4. Code/risk-engine/backend/src/portfolio/orders.js` (Phase 8
// engine lift). Store-coupled order surface — no pure-compute analog, ports
// here alongside the portfolio listener that calls `checkLmtOrders` per tick.
//
// Beta-6 source line refs: _handleOrderConfirm 8244, _checkLmtOrders 8405,
// closePosition 3679, _logClosed 3742, cancel-with-refund 8505, alter-trim 7774.
//
// Substrate adaptation (Zustand+immer → SessionStore):
//   useStore.getState()       → store.getSession(sessionId)
//   useStore.setState(d => …)  → store.withSession(sessionId, (draft) => …)
//   newPositionId()           → draft.sim._nextPosId++ (per-session, see sim/state.ts)
//
// Design rule, "cross-slice mutations in one transaction": every multi-slice
// mutation lives in a single withSession commit so subscribers never see
// intermediate `positions.length !== sim.prices.length` shapes.

import { current } from 'immer';
import { randN01 } from '@23-street/risk-core/math/prng';
import type { SessionStore, RecordEvent } from '../sessionstore/contract';

// ── ID counter for limit orders (Beta-6 line 8252 — module-level monotonic) ──
let _lmtOrderId = 0;
const newLmtId = (): number => ++_lmtOrderId;

// Ghost price step for queued buy / add-onto orders (Beta-6 line 8414).
const GHOST_DRIFT = 0.08;
const GHOST_VOL = 0.25;

export interface OrderInput {
  tab: 'add' | 'trim' | 'close';
  orderType: 'mkt' | 'lmt';
  ticker?: string;
  entryPrice?: number;
  shares?: number;
  posId?: number | null;
  trimShares?: number;
  lmtPrice?: number;
}

export type OrderResult = { ok: true } | { ok: false; error: string };

// ── PUBLIC API ───────────────────────────────────────────────────────────

export function placeOrder(store: SessionStore, sessionId: string, input: OrderInput): OrderResult {
  const state = store.getSession(sessionId);
  const isActive = state.sim.running || state.sim.paused;

  // Limit orders only work mid-sim — Beta-6 line 8274/8320.
  if (!isActive && input.orderType === 'lmt') {
    return { ok: false, error: 'NO_SIM' };
  }
  // Buy / trim / close mid-sim require an active sim too.
  if (!isActive) {
    return { ok: false, error: 'NO_SIM' };
  }

  switch (input.tab) {
    case 'add':
      return _placeAdd(store, sessionId, input, state);
    case 'trim':
      return _placeTrim(store, sessionId, input, state);
    case 'close':
      return _placeClose(store, sessionId, input, state);
    default:
      return { ok: false, error: 'BAD_TAB' };
  }
}

/**
 * Cancel a queued limit order. For buy / add-onto orders, refunds the reserved
 * cash that was deducted at order placement (Beta-6 line 8511).
 */
export function cancelLmtOrder(store: SessionStore, sessionId: string, orderId: number): void {
  store.withSession(sessionId, (draft, recordEvent: RecordEvent) => {
    const idx = draft.sim.lmtOrders.findIndex((o: any) => o.id === orderId);
    if (idx === -1) return;
    const order = draft.sim.lmtOrders[idx];
    if (order.action === 'buy' || order.action === 'add-onto') {
      draft.params.cash += order.entryPrice * order.shares;
    }
    draft.sim.lmtOrders.splice(idx, 1);
    recordEvent(
      'orders_update',
      _buildOrdersUpdatePayload(draft, {
        source: 'userAction',
        action: 'cancel',
        orderId,
        fill: null,
      }),
    );
  });
}

/**
 * Per-tick limit-order matcher. Steps each pending buy/add-onto order's ghost
 * price by simple GBM (no jumps), and checks cross thresholds for trim/close
 * orders against the live sim.prices. Beta-6 line 8405.
 */
export function checkLmtOrders(store: SessionStore, sessionId: string): void {
  const state = store.getSession(sessionId);
  if (state.sim.lmtOrders.length === 0) return;

  const tpd = state.params.tickSize === 5 ? 4680 : 390;
  const dt = 1 / (tpd * 252);

  store.withSession(sessionId, (draft, recordEvent: RecordEvent) => {
    const orders = draft.sim.lmtOrders;
    if (orders.length === 0) return;

    // Walk in reverse so splice indices stay valid as we remove.
    for (let i = orders.length - 1; i >= 0; i--) {
      const order = orders[i];

      if (order.action === 'buy') {
        order.ghostPrice *= Math.exp(
          (GHOST_DRIFT - 0.5 * GHOST_VOL * GHOST_VOL) * dt + GHOST_VOL * Math.sqrt(dt) * randN01(),
        );
        if (order.ghostPrice <= order.limitPrice) {
          _executeBuyNew(draft, {
            ticker: order.ticker,
            execPx: order.limitPrice,
            shares: order.shares,
            cashAlreadyReserved: true,
          });
          orders.splice(i, 1);
          recordEvent(
            'orders_update',
            _buildOrdersUpdatePayload(draft, {
              source: 'matcherFill',
              action: 'buy',
              orderId: order.id,
              fill: { ticker: order.ticker, execPx: order.limitPrice, shares: order.shares },
            }),
          );
        }
        continue;
      }

      if (order.action === 'add-onto') {
        const pos = draft.positions.find((p: any) => p._id === order.posId);
        if (!pos) {
          orders.splice(i, 1);
          continue;
        }
        order.ghostPrice *= Math.exp(
          (GHOST_DRIFT - 0.5 * GHOST_VOL * GHOST_VOL) * dt + GHOST_VOL * Math.sqrt(dt) * randN01(),
        );
        if (order.ghostPrice <= order.limitPrice) {
          // Weighted-average entry + share add — cash already reserved.
          pos.entryPrice =
            (pos.shares * pos.entryPrice + order.shares * order.limitPrice) /
            (pos.shares + order.shares);
          pos.shares += order.shares;
          orders.splice(i, 1);
          recordEvent(
            'orders_update',
            _buildOrdersUpdatePayload(draft, {
              source: 'matcherFill',
              action: 'add-onto',
              orderId: order.id,
              fill: { ticker: order.ticker, execPx: order.limitPrice, shares: order.shares },
            }),
          );
        }
        continue;
      }

      // trim / close: check live sim.prices against the limit.
      if (order.action === 'trim' || order.action === 'close') {
        const idx = draft.positions.findIndex((p: any) => p._id === order.posId);
        if (idx === -1) {
          orders.splice(i, 1);
          continue;
        }
        const curPx = draft.sim.prices[idx];
        if (curPx == null || curPx < order.limitPrice) continue;

        if (order.action === 'trim') {
          const pos = draft.positions[idx];
          const trimQty = Math.min(order.shares, pos.shares - 1);
          if (trimQty > 0) {
            draft.params.realizedPnL += (curPx - pos.entryPrice) * trimQty;
            pos.shares -= trimQty;
            draft.params.cash += trimQty * curPx;
          }
          orders.splice(i, 1);
          recordEvent(
            'orders_update',
            _buildOrdersUpdatePayload(draft, {
              source: 'matcherFill',
              action: 'trim',
              orderId: order.id,
              fill: { ticker: order.ticker, execPx: curPx, shares: trimQty },
            }),
          );
        } else {
          _executeClose(draft, idx, curPx);
          orders.splice(i, 1);
          recordEvent(
            'orders_update',
            _buildOrdersUpdatePayload(draft, {
              source: 'matcherFill',
              action: 'close',
              orderId: order.id,
              fill: { ticker: order.ticker, execPx: curPx, shares: order.shares },
            }),
          );
        }
      }
    }
  });
}

/**
 * Build the `orders_update` SSE frame payload from a post-fill draft state.
 * Event-style schema: `source` + `action` + `orderId` + `fill` header, followed
 * by a `state` sub-tree carrying the post-mutation snapshot. Uses immer
 * `current()` to materialize draft sub-trees into plain-JS objects.
 */
function _buildOrdersUpdatePayload(draft: any, header: Record<string, unknown>): any {
  const s = draft.sim;
  return {
    ...header,
    state: {
      positions: current(draft.positions),
      sim: {
        prices: s.prices.slice(),
        openPrices: s.openPrices.slice(),
        dailyHigh: s.dailyHigh.slice(),
        dailyLow: s.dailyLow.slice(),
        prevDayPrices: s.prevDayPrices.slice(),
        closedLog: current(s.closedLog),
        closedIds: s.closedIds.slice(),
        lmtOrders: current(s.lmtOrders),
        riskLog: current(s.riskLog),
        dailyLogReturns: s.dailyLogReturns ? current(s.dailyLogReturns) : null,
        concTier: s.concTier ? s.concTier.slice() : null,
        volTier: s.volTier ? s.volTier.slice() : null,
      },
      params: {
        cash: draft.params.cash,
        realizedPnL: draft.params.realizedPnL,
      },
    },
  };
}

// ── ADD TAB ──────────────────────────────────────────────────────────────

function _placeAdd(
  store: SessionStore,
  sessionId: string,
  input: OrderInput,
  state: any,
): OrderResult {
  const { posId, ticker, entryPrice, shares, orderType, lmtPrice } = input;

  // ADD-ONTO existing position
  if (posId != null) {
    const pos = state.positions.find((p: any) => p._id === posId);
    if (!pos) return { ok: false, error: 'POSITION_NOT_FOUND' };
    if (!(entryPrice! > 0) || !(shares! > 0)) return { ok: false, error: 'EMPTY_FIELDS' };

    if (orderType === 'mkt') {
      const idx = state.positions.indexOf(pos);
      const execPx = state.sim.prices[idx] ?? entryPrice;
      const cost = execPx * shares!;
      if (cost > state.params.cash) {
        return { ok: false, error: 'INSUFFICIENT_CASH' };
      }
      store.withSession(sessionId, (draft, recordEvent: RecordEvent) => {
        const p = draft.positions.find((q: any) => q._id === posId);
        if (!p) return;
        p.entryPrice = (p.shares * p.entryPrice + shares! * execPx) / (p.shares + shares!);
        p.shares += shares!;
        draft.params.cash -= cost;
        recordEvent(
          'orders_update',
          _buildOrdersUpdatePayload(draft, {
            source: 'userAction',
            action: 'add-onto',
            orderId: null,
            fill: { ticker: p.ticker, execPx, shares },
          }),
        );
      });
      return { ok: true };
    }
    // LMT add-onto — reserve cash + queue
    if (!(lmtPrice! > 0)) return { ok: false, error: 'BAD_LMT_PRICE' };
    const cost = entryPrice! * shares!;
    if (cost > state.params.cash) {
      return { ok: false, error: 'INSUFFICIENT_CASH' };
    }
    const newOrderId = newLmtId();
    store.withSession(sessionId, (draft, recordEvent: RecordEvent) => {
      draft.params.cash -= cost;
      draft.sim.lmtOrders.push({
        id: newOrderId,
        action: 'add-onto',
        posId,
        ticker: pos.ticker,
        entryPrice,
        shares,
        limitPrice: lmtPrice,
        ghostPrice: entryPrice,
      });
      recordEvent(
        'orders_update',
        _buildOrdersUpdatePayload(draft, {
          source: 'userAction',
          action: 'lmtQueued',
          orderId: newOrderId,
          fill: null,
        }),
      );
    });
    return { ok: true };
  }

  // BUY-NEW position
  const t = (ticker || '').trim().toUpperCase();
  if (!t || !(entryPrice! > 0) || !(shares! > 0)) return { ok: false, error: 'EMPTY_FIELDS' };

  if (orderType === 'mkt') {
    const cost = entryPrice! * shares!;
    if (cost > state.params.cash) {
      return { ok: false, error: 'INSUFFICIENT_CASH' };
    }
    store.withSession(sessionId, (draft, recordEvent: RecordEvent) => {
      _executeBuyNew(draft, { ticker: t, execPx: entryPrice!, shares: shares!, cashAlreadyReserved: false });
      recordEvent(
        'orders_update',
        _buildOrdersUpdatePayload(draft, {
          source: 'userAction',
          action: 'buy',
          orderId: null,
          fill: { ticker: t, execPx: entryPrice, shares },
        }),
      );
    });
    return { ok: true };
  }

  // LMT buy-new — reserve cash + queue
  if (!(lmtPrice! > 0)) return { ok: false, error: 'BAD_LMT_PRICE' };
  const cost = entryPrice! * shares!;
  if (cost > state.params.cash) {
    return { ok: false, error: 'INSUFFICIENT_CASH' };
  }
  const newOrderId = newLmtId();
  store.withSession(sessionId, (draft, recordEvent: RecordEvent) => {
    draft.params.cash -= cost;
    draft.sim.lmtOrders.push({
      id: newOrderId,
      action: 'buy',
      posId: null,
      ticker: t,
      entryPrice,
      shares,
      limitPrice: lmtPrice,
      ghostPrice: entryPrice,
    });
    recordEvent(
      'orders_update',
      _buildOrdersUpdatePayload(draft, {
        source: 'userAction',
        action: 'lmtQueued',
        orderId: newOrderId,
        fill: null,
      }),
    );
  });
  return { ok: true };
}

// ── TRIM TAB ─────────────────────────────────────────────────────────────

function _placeTrim(
  store: SessionStore,
  sessionId: string,
  input: OrderInput,
  state: any,
): OrderResult {
  const { posId, trimShares, orderType, lmtPrice } = input;
  const pos = state.positions.find((p: any) => p._id === posId);
  if (!pos) return { ok: false, error: 'POSITION_NOT_FOUND' };
  if (!(trimShares! > 0)) return { ok: false, error: 'EMPTY_FIELDS' };
  if (trimShares! >= pos.shares) return { ok: false, error: 'NEED_FULL_CLOSE' };

  if (orderType === 'mkt') {
    const idx = state.positions.indexOf(pos);
    const curPx = state.sim.prices[idx] ?? pos.entryPrice;
    store.withSession(sessionId, (draft, recordEvent: RecordEvent) => {
      const p = draft.positions.find((q: any) => q._id === posId);
      if (!p) return;
      draft.params.realizedPnL += (curPx - p.entryPrice) * trimShares!;
      p.shares -= trimShares!;
      draft.params.cash += trimShares! * curPx;
      recordEvent(
        'orders_update',
        _buildOrdersUpdatePayload(draft, {
          source: 'userAction',
          action: 'trim',
          orderId: null,
          fill: { ticker: p.ticker, execPx: curPx, shares: trimShares },
        }),
      );
    });
    return { ok: true };
  }

  if (!(lmtPrice! > 0)) return { ok: false, error: 'BAD_LMT_PRICE' };
  const newOrderId = newLmtId();
  store.withSession(sessionId, (draft, recordEvent: RecordEvent) => {
    draft.sim.lmtOrders.push({
      id: newOrderId,
      action: 'trim',
      posId,
      ticker: pos.ticker,
      entryPrice: pos.entryPrice,
      shares: trimShares,
      limitPrice: lmtPrice,
      ghostPrice: null,
    });
    recordEvent(
      'orders_update',
      _buildOrdersUpdatePayload(draft, {
        source: 'userAction',
        action: 'lmtQueued',
        orderId: newOrderId,
        fill: null,
      }),
    );
  });
  return { ok: true };
}

// ── CLOSE TAB ────────────────────────────────────────────────────────────

function _placeClose(
  store: SessionStore,
  sessionId: string,
  input: OrderInput,
  state: any,
): OrderResult {
  const { posId, orderType, lmtPrice } = input;
  const idx = state.positions.findIndex((p: any) => p._id === posId);
  if (idx === -1) return { ok: false, error: 'POSITION_NOT_FOUND' };

  if (orderType === 'mkt') {
    const curPx = state.sim.prices[idx];
    store.withSession(sessionId, (draft, recordEvent: RecordEvent) => {
      const i = draft.positions.findIndex((p: any) => p._id === posId);
      if (i === -1) return;
      const closingPos = draft.positions[i];
      const fillSnap = { ticker: closingPos.ticker, execPx: curPx, shares: closingPos.shares };
      _executeClose(draft, i, curPx);
      recordEvent(
        'orders_update',
        _buildOrdersUpdatePayload(draft, {
          source: 'userAction',
          action: 'close',
          orderId: null,
          fill: fillSnap,
        }),
      );
    });
    return { ok: true };
  }

  if (!(lmtPrice! > 0)) return { ok: false, error: 'BAD_LMT_PRICE' };
  const pos = state.positions[idx];
  const newOrderId = newLmtId();
  store.withSession(sessionId, (draft, recordEvent: RecordEvent) => {
    draft.sim.lmtOrders.push({
      id: newOrderId,
      action: 'close',
      posId,
      ticker: pos.ticker,
      entryPrice: pos.entryPrice,
      shares: pos.shares,
      limitPrice: lmtPrice,
      ghostPrice: null,
    });
    recordEvent(
      'orders_update',
      _buildOrdersUpdatePayload(draft, {
        source: 'userAction',
        action: 'lmtQueued',
        orderId: newOrderId,
        fill: null,
      }),
    );
  });
  return { ok: true };
}

// ── INTERNAL EXECUTORS (called inside an existing withSession draft) ────

/**
 * Insert a new position + extend all per-position sim arrays in one shot. Mints
 * the new id off the session's `sim._nextPosId` counter (per-session, C.5c Q1).
 */
function _executeBuyNew(
  draft: any,
  {
    ticker,
    execPx,
    shares,
    cashAlreadyReserved,
  }: { ticker: string; execPx: number; shares: number; cashAlreadyReserved: boolean },
): void {
  const id = draft.sim._nextPosId++;
  draft.positions.push({
    _id: id,
    ticker,
    entryPrice: execPx,
    shares,
    drift: 0.08,
    vol: 0.25,
    csvReturns: null,
    csvTimestamps: null,
    paramLocked: false,
    fetchError: null,
  });
  draft.sim.prices.push(execPx);
  draft.sim.openPrices.push(execPx);
  draft.sim.dailyHigh.push(execPx);
  draft.sim.dailyLow.push(execPx);
  draft.sim.prevDayPrices.push(execPx);
  if (draft.sim.dailyLogReturns) draft.sim.dailyLogReturns.push([]);
  if (draft.sim.concTier) draft.sim.concTier.push(null);
  if (draft.sim.volTier) draft.sim.volTier.push(null);
  if (!cashAlreadyReserved) draft.params.cash -= execPx * shares;
}

/**
 * Close a position fully — splice from positions + all sim arrays, push cash
 * proceeds, log the close, mark related risk-log entries as Closed.
 */
function _executeClose(draft: any, idx: number, closePx: number): void {
  const pos = draft.positions[idx];
  if (!pos) return;
  const day = `Wk${draft.sim.week}·D${draft.sim.dayInWeek}`;
  const px = closePx ?? pos.entryPrice;

  draft.params.realizedPnL += (px - pos.entryPrice) * pos.shares;
  draft.params.cash += px * pos.shares;

  draft.sim.closedLog.unshift({
    type: 'close',
    ticker: pos.ticker,
    day,
    entryPx: pos.entryPrice,
    closePx: px,
    shares: pos.shares,
  });

  // Mark any open risk-log entries for this ticker as auto-addressed.
  for (const e of draft.sim.riskLog) {
    if (e.addressed === null && e.ticker === pos.ticker) e.addressed = 'Closed';
  }

  // Splice the per-position arrays at the same index.
  draft.positions.splice(idx, 1);
  draft.sim.prices.splice(idx, 1);
  draft.sim.openPrices.splice(idx, 1);
  draft.sim.dailyHigh.splice(idx, 1);
  draft.sim.dailyLow.splice(idx, 1);
  draft.sim.prevDayPrices.splice(idx, 1);
  if (draft.sim.dailyLogReturns) draft.sim.dailyLogReturns.splice(idx, 1);
  if (draft.sim.concTier) draft.sim.concTier.splice(idx, 1);
  if (draft.sim.volTier) draft.sim.volTier.splice(idx, 1);
  draft.sim.closedIds.push(pos._id);
}

// ── ALTER-MODAL TRIM ─────────────────────────────────────────────────────

export type TrimResult =
  | { ok: true; actualTrim: number; newShares: number }
  | { ok: false; error: string };

/**
 * Trim a risky position from the Alter Risky Positions modal. Mirrors Beta-6's
 * per-card Trim handler (line 7774): adjusts shares + cash + realized P&L,
 * pushes a `type:'trim'` row to closedLog, and marks open riskLog entries for
 * the ticker as `Trimmed N%`.
 */
export function trimRiskyPosition(
  store: SessionStore,
  sessionId: string,
  posId: number,
  sharesToTrim: number,
): TrimResult {
  let result: TrimResult = { ok: false, error: 'POSITION_NOT_FOUND' };

  store.withSession(sessionId, (draft, recordEvent: RecordEvent) => {
    const idx = draft.positions.findIndex((p: any) => p._id === posId);
    if (idx === -1) return;

    const pos = draft.positions[idx];
    // Cap at shares-1 so the position never reaches zero via Trim. Beta-6 7778.
    const actualTrim = Math.min(Math.max(0, Math.floor(sharesToTrim || 0)), pos.shares - 1);
    if (actualTrim <= 0) {
      result = { ok: false, error: 'EMPTY_FIELDS' };
      return;
    }

    const curPx = draft.sim.prices[idx] ?? pos.entryPrice;
    const newShares = pos.shares - actualTrim;
    const ticker = pos.ticker;

    draft.params.realizedPnL += (curPx - pos.entryPrice) * actualTrim;
    draft.params.cash += actualTrim * curPx;
    pos.shares = newShares;

    draft.sim.closedLog.unshift({
      type: 'trim',
      ticker,
      day: `Wk${draft.sim.week}·D${draft.sim.dayInWeek}`,
      entryPx: pos.entryPrice,
      closePx: curPx,
      shares: actualTrim,
    });

    const trimPct = Math.round((actualTrim / (actualTrim + newShares)) * 100);
    for (const e of draft.sim.riskLog) {
      if (e.addressed === null && e.ticker === ticker) {
        e.addressed = `Trimmed ${trimPct}%`;
      }
    }

    result = { ok: true, actualTrim, newShares };

    recordEvent(
      'orders_update',
      _buildOrdersUpdatePayload(draft, {
        source: 'userAction',
        action: 'alterTrim',
        orderId: null,
        fill: { ticker, execPx: curPx, shares: actualTrim },
      }),
    );
  });

  return result;
}
