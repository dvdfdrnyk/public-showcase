// Error-mapping helpers for the sim control surface.
//
// 1:1 port of the two error mappers in the Express sim router
// (`4. Code/risk-engine/backend/src/routes/sim.js`):
//   - `wrap()` SessionNotFoundError → HTTP 410 Gone (sim.js:176-185)
//   - `orderErrorToStatus` business-error-code → HTTP status (sim.js:107-124)
//
// The Express `wrap()` was an async-handler decorator that caught
// SessionNotFoundError and returned `410 { error: 'SESSION_GONE', message }`.
// In NestJS the equivalent is a per-throw mapping: the controller catches
// SessionNotFoundError and throws an HttpException carrying the 410 body so the
// frontend's `withRecovery` 410-recovery (lib/api/client.js) keeps working
// VERBATIM. We expose it as `gone(err)` (build the 410 HttpException) plus a
// `mapSessionError(err)` guard, instead of an exception filter, because the
// store reads are synchronous and a small number of call sites need the catch —
// keeping it explicit mirrors the Express handler shape 1:1.

import { HttpException, HttpStatus } from '@nestjs/common';
import { SessionNotFoundError } from '../sessionstore/contract';

/**
 * Map a portfolio/orders.ts business error code to an HTTP status. Verbatim port
 * of `orderErrorToStatus` (sim.js:107-124). D.2 design Q1 α (semantic mapping):
 *   - 400 BAD_TAB / BAD_LMT_PRICE / EMPTY_FIELDS  → caller input is malformed
 *   - 404 POSITION_NOT_FOUND                      → URL points at no resource
 *   - 409 NO_SIM                                  → session exists but sim isn't running/paused
 *   - 422 INSUFFICIENT_CASH / NEED_FULL_CLOSE / TRIM_TOO_LARGE → valid input+state, business reject
 *
 * The default 400 covers any future code added to orders.ts — fail closed
 * (client-side error) rather than silently 500.
 */
export function orderErrorToStatus(code: string): number {
  switch (code) {
    case 'BAD_TAB':
    case 'BAD_LMT_PRICE':
    case 'EMPTY_FIELDS':
    case 'INVALID_ORDER_ID': // route-layer pre-validation, 400 (sim.js:421)
      return 400;
    case 'NO_SIM':
      return 409;
    case 'POSITION_NOT_FOUND':
    case 'ORDER_NOT_FOUND': // route-layer pre-validation, 404 (sim.js:429)
    case 'RISKLOG_ENTRY_NOT_FOUND': // route-layer pre-validation, 404 (sim.js:478)
      return 404;
    case 'INSUFFICIENT_CASH':
    case 'NEED_FULL_CLOSE':
    case 'TRIM_TOO_LARGE':
      return 422;
    default:
      return 400;
  }
}

/**
 * Build the 410 Gone HttpException for an evicted/unknown session. Body shape is
 * VERBATIM from sim.js:181 — `{ error: 'SESSION_GONE', message }` — because the
 * frontend `withRecovery` HOF (lib/api/client.js) keys its single-retry
 * re-bootstrap off the 410 status. Diverging here breaks zero-regression.
 */
export function sessionGone(err: SessionNotFoundError): HttpException {
  return new HttpException(
    { error: 'SESSION_GONE', message: err.message },
    HttpStatus.GONE, // 410
  );
}

/**
 * Run `fn`; if it throws SessionNotFoundError, re-throw as the 410 SESSION_GONE
 * HttpException (the Express `wrap()` equivalent, sim.js:176-185). Any other
 * error propagates unchanged (Nest's exception layer maps it). Synchronous —
 * the lifted store reads/writes are sync.
 */
export function mapSessionError<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (err instanceof SessionNotFoundError) {
      throw sessionGone(err);
    }
    throw err;
  }
}

/**
 * Async sibling of {@link mapSessionError}. `/start` is now async (it fetches
 * per-ticker historical returns from the market-data layer before building the
 * correlation matrix + repopulating per-position csvReturns server-side), so the
 * sync try/catch can't catch a SessionNotFoundError that surfaces as a rejected
 * promise. AWAIT inside the try so the catch sees it, then map to 410 verbatim.
 */
export async function mapSessionErrorAsync<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof SessionNotFoundError) {
      throw sessionGone(err);
    }
    throw err;
  }
}

/** Build the semantic-status HttpException for a placeOrder/trim business error code. */
export function orderError(code: string): HttpException {
  return new HttpException(
    { error: code, message: `order rejected: ${code}` },
    orderErrorToStatus(code),
  );
}

/**
 * Build the 400 lifecycle-reject HttpException for a failed startSim
 * (NO_POSITIONS / INSUFFICIENT_BACKTEST_DATA). Body shape is VERBATIM from
 * sim.js:285 — `{ error, message }` with the lifecycle's own message string —
 * which the monitor surfaces to the dev/ops user. Always 400 (client must add
 * positions / supply backtest data before retrying).
 */
export function lifecycleReject(code: string, message: string): HttpException {
  return new HttpException({ error: code, message }, HttpStatus.BAD_REQUEST);
}
