// C.4 frontend → backend sim REST helpers.
//
// Thin wrappers over apiPost/apiGet that talk to the Phase C.3a control
// surface mounted at /api/sim. Each helper resolves to the backend's full
// post-op session snapshot (`{ positions, params, sim, cache }`) except
// `createSession` which returns just `{ id }`.
//
// Snapshot reconciliation is the CALLER's responsibility — after `await
// sim.start(id, body)` returns, the caller calls
// `useStore.getState().applySimSnapshot(snapshot)`. Pattern repeats across
// every lifecycle endpoint. The two-step (request → snapshot dispatch)
// instead of folding snapshot into the helper keeps the api layer free of
// store coupling, mirrors the apiPost shape of the existing analytics/portfolio
// helpers, and gives callers room to inspect the snapshot before applying
// (e.g. RunControls reads `snapshot.sim.seed` for the "Active: <seed>" label
// before the snapshot dispatch fires React renders).
//
// **410 SESSION_GONE auto-recovery (C.4 refinement, 2026-05-21):**
// Every session-scoped helper is wrapped with `withRecovery`. When the
// backend has lost the session (idle-TTL eviction, `node --watch` restart,
// Railway redeploy), REST calls return 410 SESSION_GONE — the wrapper
// catches that ONE status code, calls `reBootstrap()` (POST /session +
// fresh snapshot + URL update), and re-issues the original call against
// the new id. Single retry — if the retry itself returns 410 (genuinely
// broken backend), the error propagates. Other status codes propagate
// immediately. Non-session-scoped helpers (`createSession`) are NOT
// wrapped — they create sessions and can't recover from their own 410.
//
// Backend endpoint contract (4. Code/risk-engine/backend/src/routes/sim.js,
// C.3a Q12-Q18 + C.3b Q14+Q19):
//
//   POST /api/sim/session              → 201 { id }
//   GET  /api/sim/:id                  → 200 <snapshot>
//   POST /api/sim/:id/params           → 200 <snapshot>    body: { positions?, params? }
//   POST /api/sim/:id/start            → 200 <snapshot>    body: { seedInput? }
//   POST /api/sim/:id/pause            → 200 <snapshot>
//   POST /api/sim/:id/resume           → 200 <snapshot>
//   POST /api/sim/:id/stop             → 200 <snapshot>
//   POST /api/sim/:id/reset            → 200 <snapshot>
//   POST /api/sim/:id/step             → 200 <snapshot>    (deterministic single-tick bypass; dev/E2E only)

import { apiGet, apiPost } from './client.js';
import { reBootstrap } from '../sim/sessionBootstrap.js';
import { stripTickerReturns } from '../portfolio/returnsTransport.js';

/**
 * Higher-order wrapper that re-bootstraps on a single 410 SESSION_GONE
 * response and retries the call against the new session id. First arg is
 * always the session id (the wrapper substitutes the new id on retry).
 *
 * Any non-410 error propagates unchanged. A second 410 (retry also failed)
 * propagates with the original SessionNotFoundError shape so callers can
 * still distinguish "transient eviction recovered" from "backend
 * permanently lost ability to serve sessions."
 *
 * @template {(id: string, ...rest: any[]) => Promise<any>} F
 * @param {F} fn
 * @returns {F}
 */
function withRecovery(fn) {
  return (async (id, ...rest) => {
    try {
      return await fn(id, ...rest);
    } catch (err) {
      if (err?.status !== 410) throw err;
      // eslint-disable-next-line no-console
      console.warn('[risk-engine] REST 410 SESSION_GONE; re-bootstrapping session and retrying');
      const newId = await reBootstrap();
      return await fn(newId, ...rest);
    }
  });
}

// ── Public helpers ─────────────────────────────────────────────────────────

/**
 * Create a fresh empty sim session on the backend. Not wrapped — creating
 * a session can't fail with 410 (the id doesn't exist yet).
 *
 * @returns {Promise<{id: string}>}
 */
export function createSession() {
  return apiPost('/sim/session', {});
}

/**
 * Fetch a full session snapshot. Used after `resync` SSE event + after
 * unexpected 410 to confirm session liveness.
 *
 * @param {string} id
 * @returns {Promise<object>} full snapshot
 */
export const getSession = withRecovery((id) =>
  apiGet(`/sim/${encodeURIComponent(id)}`),
);

/**
 * Strip the heavy per-position historical-returns fields from a `/params` body.
 *
 * The backend rebuilds ticker-fetched per-position returns server-side at
 * sim-start (correlation matrix + csvReturns) from the market-data layer, keyed
 * by ticker + `params.histLookback`. So ticker-fetched `csvReturns` (~500 daily
 * values per position) + `csvTimestamps` no longer need to ride the request body
 * — dropping them keeps a 15+ position payload well under the backend's 256 KB
 * JSON cap (the 413 unblock). EXCEPTIONS preserved by `stripTickerReturns`:
 * CUSTOM CSV-uploaded returns (no market-data source) are still shipped. And
 * backtest mode is preserved verbatim here — its replay engine consumes the
 * caller-supplied csvReturns + csvTimestamps directly (aligned to historical dates).
 *
 * @param {{positions?: object[], params?: object}} body
 * @returns {object} the body, with ticker-fetched returns removed when applicable
 */
function stripPositionReturns(body) {
  if (!body || !Array.isArray(body.positions)) return body;
  if (body.params?.simMode === 'backtest') return body;
  return { ...body, positions: stripTickerReturns(body.positions) };
}

/**
 * Push positions and/or merge params into the backend session. Mid-sim
 * `params.speed` changes get a driver reschedule for free (handled in the
 * backend route).
 *
 * @param {string} id
 * @param {{positions?: object[], params?: object}} body
 * @returns {Promise<object>} full snapshot
 */
export const setParams = withRecovery((id, body) =>
  apiPost(`/sim/${encodeURIComponent(id)}/params`, stripPositionReturns(body || {})),
);

/**
 * Start the sim. Backend invokes lifecycle.startSim (C.2b) which builds the
 * correlation matrix + embedded returns + per-position arrays + (for
 * backtest) pre-generates day-0 tick returns. Driver attaches after startSim
 * returns ok. RFR fetch fires-and-forgets.
 *
 * @param {string} id
 * @param {{seedInput?: string|number}} [body]
 * @returns {Promise<object>} full snapshot (NO_POSITIONS / INSUFFICIENT_BACKTEST_DATA → 400)
 */
export const start = withRecovery((id, body) =>
  apiPost(`/sim/${encodeURIComponent(id)}/start`, body || {}),
);

/** @param {string} id */
export const pause  = withRecovery((id) => apiPost(`/sim/${encodeURIComponent(id)}/pause`,  {}));
/** @param {string} id */
export const resume = withRecovery((id) => apiPost(`/sim/${encodeURIComponent(id)}/resume`, {}));
/** @param {string} id */
export const stop   = withRecovery((id) => apiPost(`/sim/${encodeURIComponent(id)}/stop`,   {}));
/** @param {string} id */
export const reset  = withRecovery((id) => apiPost(`/sim/${encodeURIComponent(id)}/reset`,  {}));

/**
 * Deterministic single-tick bypass. Production frontend never uses this —
 * it exists for dev / E2E paths that need predictable tick advancement
 * without the timing variance of the backend's setInterval driver.
 *
 * @param {string} id
 */
export const step = withRecovery((id) => apiPost(`/sim/${encodeURIComponent(id)}/step`, {}));

// ── D.2 user-action helpers (2026-05-22) ─────────────────────────────────
//
// Wrap the 5 backend user-action REST routes shipped in D.2. Each helper
// follows the C.4 contract: takes (sessionId, ...args), returns the full
// post-op session snapshot, wrapped in withRecovery for 410 SESSION_GONE
// auto-recovery. Caller dispatches `applySimSnapshot(snapshot)` to reconcile.
//
// Backend semantic HTTP error mapping (D.2 Q1 α):
//   400 BAD_TAB / BAD_LMT_PRICE / EMPTY_FIELDS / INVALID_ORDER_ID
//   404 POSITION_NOT_FOUND / ORDER_NOT_FOUND / RISKLOG_ENTRY_NOT_FOUND
//   409 NO_SIM
//   422 INSUFFICIENT_CASH / NEED_FULL_CLOSE / TRIM_TOO_LARGE
//   410 SESSION_GONE  (handled by withRecovery)
// Callers catch ApiError and branch on err.status / err.body.error.

/**
 * Place an order — discriminated by `{ tab: 'add'|'trim'|'close', orderType: 'mkt'|'lmt' }`.
 * See backend portfolio/orders.js placeOrder JSDoc for the OrderInput shape.
 *
 * @param {string} id
 * @param {object} input  OrderInput discriminated shape
 * @returns {Promise<object>} full snapshot
 */
export const placeOrder = withRecovery((id, input) =>
  apiPost(`/sim/${encodeURIComponent(id)}/orders`, input),
);

/**
 * Cancel a queued limit order. Refunds reserved cash for buy / add-onto
 * orders (route delegates to backend cancelLmtOrder).
 *
 * @param {string} id
 * @param {number} orderId  numeric lmt order id
 * @returns {Promise<object>} full snapshot
 */
export const cancelLmtOrder = withRecovery((id, orderId) =>
  apiPost(`/sim/${encodeURIComponent(id)}/orders/${encodeURIComponent(orderId)}/cancel`, {}),
);

/**
 * Trim shares off a position. Backend caps trim at shares-1 (Beta-6 line 7778)
 * — full close requires the placeOrder({ tab: 'close' }) path.
 *
 * @param {string} id
 * @param {number|string} posId      position _id (numeric for backend-minted, string for client-carried)
 * @param {number} sharesToTrim
 * @returns {Promise<object>} full snapshot
 */
export const trimRiskyPosition = withRecovery((id, posId, sharesToTrim) =>
  apiPost(`/sim/${encodeURIComponent(id)}/positions/${encodeURIComponent(posId)}/trim`, { sharesToTrim }),
);

/**
 * Mark a risk-log entry as addressed. Action is a free-form string ("Trimmed 25%",
 * "Acked", etc.) appearing in the entry's `addressed` field. Snapshots
 * `sim.clAckSnapshot` as a side effect (preserves existing function behavior).
 *
 * @param {string} id
 * @param {string} entryId
 * @param {string} action  human-readable annotation
 * @returns {Promise<object>} full snapshot
 */
export const markRiskLogEntryAddressed = withRecovery((id, entryId, action) =>
  apiPost(`/sim/${encodeURIComponent(id)}/risklog/${encodeURIComponent(entryId)}/address`, { action }),
);

/**
 * Snapshot current `sim.smoothedCredit` as the new ack baseline. Clears
 * `sim.clAckWarnedToday`. Used by the credit-warning ack button in the
 * dashboard surface.
 *
 * @param {string} id
 * @returns {Promise<object>} full snapshot
 */
export const snapshotCreditAck = withRecovery((id) =>
  apiPost(`/sim/${encodeURIComponent(id)}/credit/ack`, {}),
);
