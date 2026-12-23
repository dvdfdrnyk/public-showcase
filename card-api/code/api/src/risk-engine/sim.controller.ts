// Sim REST control surface — NestJS port of the Express sim router
// (`4. Code/risk-engine/backend/src/routes/sim.js`, C.3a + D.2).
//
// PATH + PAYLOAD PARITY IS A LIFT ACCEPTANCE CRITERION (08-RESEARCH A8/Open-Q3,
// SPEC Req 8). The dev/ops monitor frontend (`4. Code/risk-engine/frontend/
// src/lib/api/sim.js`) targets these `/api/sim/*` paths; this controller
// reproduces them VERBATIM so the monitor repoints with a base-URL change only.
// Cross-checked against lib/api/sim.js (08-11 will consume this surface):
//
//   POST /api/sim/session                          → 201 { id }
//   GET  /api/sim/:id                              → 200 <snapshot>
//   POST /api/sim/:id/params                       → 200 <snapshot>   body { positions?, params? }
//   POST /api/sim/:id/start                        → 200 <snapshot>   body { seedInput? }
//   POST /api/sim/:id/pause                        → 200 <snapshot>
//   POST /api/sim/:id/resume                       → 200 <snapshot>
//   POST /api/sim/:id/stop                         → 200 <snapshot>
//   POST /api/sim/:id/reset                        → 200 <snapshot>
//   POST /api/sim/:id/step                         → 200 <snapshot>
//   POST /api/sim/:id/orders                       → 200 <snapshot>
//   POST /api/sim/:id/orders/:orderId/cancel       → 200 <snapshot>
//   POST /api/sim/:id/positions/:posId/trim        → 200 <snapshot>   body { sharesToTrim }
//   POST /api/sim/:id/risklog/:entryId/address     → 200 <snapshot>   body { action }
//   POST /api/sim/:id/credit/ack                   → 200 <snapshot>
//
// AUTH (T-08-12 / D-24): the whole monitor surface is devops-gated (D-11), so
// the controller carries a class-level `@Roles('devops')`. The global
// BearerAuthGuard (08-03) 403s any cardholder token. NO `@Public()` here — the
// Express original used "session id as credential, no middleware" (sim.js Q18),
// but 23-street adds the devops bearer gate per the locked threat model.
//
// ERROR MAPPING: SessionNotFoundError → 410 SESSION_GONE (the frontend
// withRecovery contract); placeOrder/trim business codes → semantic 400/404/
// 409/422 via orderError(). See sim/error-mapping.ts.
//
// DEVIATION (Rule 3): the Express `/start` handler fired a fire-and-forget RFR
// refresh via `rfrFetcher.fetchRFR()` (sim.js:305-316) and looked up historical
// log-returns via `tickerCache.getCachedLogReturns` (sim.js:279). Neither the
// tickerCache nor the rfrFetcher service was lifted into apps/api (08-04 lifted
// the engine internals only). Both are NON-FATAL enhancements: startSim's
// `getLogReturns` defaults to `() => null` (equicorrelation fallback via
// params.rho — lifecycle.ts:86) and the RFR refresh only nudges params.rfr off
// its 0.05 default. The sim runs correctly without them, so they are omitted
// here and tracked in the SUMMARY rather than blocking the lift. When the
// market-data layer (massive/yahoo, plan 08-07) exposes a cached-log-returns +
// RFR seam inside apps/api, wire it into `/start` to restore full parity.

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { SimService } from './sim/sim.service';
import { mapSessionError, mapSessionErrorAsync, orderError, lifecycleReject } from './sim/error-mapping';
import { placeOrder, cancelLmtOrder, trimRiskyPosition } from './portfolio/orders';
import { markRiskLogEntryAddressed } from './risk/alerts';
import { snapshotCreditAck, updateCredit } from './risk/credit';
import { computeVaR } from './risk/var';
import { updateConcentration } from './analytics/concentration';
import type { SessionStore } from './sessionstore/contract';

/**
 * Recompute portfolio risk metrics after a mid-sim position mutation (add /
 * trim / close) so the snapshot the D.2 routes return reflects the NEW position
 * set immediately rather than carrying stale cache (computed against the
 * pre-mutation portfolio) until the next cadence tick. Fix 2, backport of the
 * Express 1598a13 recomputeRiskAfterAction (routes/sim.js). Beta-6 parity:
 * _handleOrderConfirm / closePosition / the alter-modal trim handler each call
 * computeAndDisplayVaR synchronously after the mutation.
 *
 * Recompute order matches the listener attach order (risk → analytics):
 * computeVaR writes cache.pVar99 + cache.haircut10d; updateCredit reads
 * cache.haircut10d; updateConcentration reads cache.pVar99. Each is a no-op on
 * an empty / zero-MV book (e.g. the last position was just closed), so a full
 * close leaves the prior cache intact — matching Beta-6, where
 * computeAndDisplayVaR early-returns on an empty book.
 *
 * equityMV is recomputed fresh from the post-mutation positions/prices rather
 * than reusing the stale cache.equityMV, so the VaR weights sum to 1 over the
 * current position set.
 *
 * Also repairs a latent crash: params.corrMatrix is sized to the position set
 * at sim start, so a mid-sim add grows the book and computeVaR → portVol indexes
 * corrMatrix[n-1] out of bounds (500). When the matrix dimension no longer
 * matches the position count we drop it to null so VaR / MC / hist /
 * concentration all fall back to the rho equicorrelation path (var.ts /
 * concentration.ts honor a null corrMatrix) — matching Beta-6's
 * _buildCorrMatrix rebuild-on-position-change. Correlation MATH is untouched;
 * this only repairs a stale dimension.
 *
 * Called AFTER the order function's withSession commit returns — never nested
 * inside a producer (would re-enter immer). SessionNotFoundError propagates to
 * the route's mapSessionError → 410.
 */
function recomputeRiskAfterAction(store: SessionStore, sessionId: string): void {
  const snap = store.getSession(sessionId);
  const n = snap.positions.length;
  if (!n) return; // full close → nothing to recompute

  const cm = snap.params.corrMatrix;
  if (cm && (cm.length !== n || (cm[0] && cm[0].length !== n))) {
    store.withSession(sessionId, (draft: any) => {
      draft.params.corrMatrix = null;
    });
  }

  let equityMV = 0;
  for (let i = 0; i < n; i++) {
    equityMV += (snap.sim.prices[i] ?? snap.positions[i].entryPrice) * snap.positions[i].shares;
  }
  if (equityMV <= 0) return;
  computeVaR(store, sessionId, equityMV);
  updateCredit(store, sessionId, equityMV);
  updateConcentration(store, sessionId);
}

@Roles('devops')
@Controller('api/sim')
export class SimController {
  constructor(private readonly sim: SimService) {}

  /** POST /api/sim/session — create + seed an empty session, return { id }. */
  @Post('session')
  @HttpCode(201)
  createSession(): { id: string } {
    // SimService.createSession seeds buildInitialSessionState() + does the single
    // explicit listener attach (risk → portfolio → analytics), reproducing the
    // Express POST /session attach site (sim.js:191-222) verbatim.
    const id = this.sim.createSession();
    return { id };
  }

  /** GET /api/sim/:id — full snapshot. */
  @Get(':id')
  getSession(@Param('id') id: string): unknown {
    return mapSessionError(() => this.sim.getSession(id));
  }

  /**
   * POST /api/sim/:id/params — populate positions and/or merge params. Doubles as
   * the mid-session update endpoint: a `params.speed` change while a driver is
   * running reschedules the driver in-place (sim.js:264-268).
   */
  @Post(':id/params')
  @HttpCode(200)
  setParams(
    @Param('id') id: string,
    @Body() body: { positions?: any[]; params?: Record<string, any> } | undefined,
  ): unknown {
    return mapSessionError(() => {
      const { positions, params } = body || {};
      const before = this.sim.getSession(id);
      const oldSpeed = before?.params?.speed;

      this.sim.sessionStore.withSession(id, (draft: any) => {
        if (Array.isArray(positions)) {
          draft.positions = positions;
          // C.5c: hydrate the per-session position-id counter past the max client
          // _id so backend-minted ids (mid-sim limit-order buy) can't collide.
          let maxId = 0;
          for (const p of positions) {
            if (typeof p?._id === 'number' && p._id > maxId) maxId = p._id;
          }
          if (maxId + 1 > (draft.sim._nextPosId ?? 1)) {
            draft.sim._nextPosId = maxId + 1;
          }
        }
        if (params && typeof params === 'object') Object.assign(draft.params, params);
      });

      const after = this.sim.getSession(id);
      const newSpeed = after?.params?.speed;
      if (oldSpeed !== newSpeed) {
        this.sim.rescheduleDriver(id, newSpeed);
      }
      return after;
    });
  }

  /**
   * POST /api/sim/:id/start — invoke startSim, attach the driver. Returns the full
   * post-op snapshot (sim.js:275-299). On a lifecycle reject (NO_POSITIONS /
   * INSUFFICIENT_BACKTEST_DATA) returns 400 { error, message } VERBATIM.
   *
   * DEVIATION: the Express handler's fire-and-forget RFR refresh + tickerCache
   * log-returns lookup are omitted (not lifted to apps/api) — see file header.
   */
  @Post(':id/start')
  @HttpCode(200)
  async start(
    @Param('id') id: string,
    @Body() body: { seedInput?: string | number } | undefined,
  ): Promise<unknown> {
    return mapSessionErrorAsync(async () => {
      const { seedInput } = body || {};
      // Async: SimService.start fetches per-ticker historical returns from the
      // market-data layer (correlation matrix + csvReturns reconstruction) before
      // the lifecycle transaction commits.
      const result = await this.sim.start(id, { seedInput });
      if (!result.ok) {
        // Lifecycle reject → 400 { error, message } (sim.js:285) verbatim.
        throw lifecycleReject(result.error, result.message);
      }

      const snapshot = this.sim.getSession(id);
      // Driver attaches after startSim returns ok so the first tick never observes
      // a half-initialised session (sim.js:291-297).
      this.sim.startDriver(id, snapshot.params.speed);
      return snapshot;
    });
  }

  /** POST /api/sim/:id/pause. */
  @Post(':id/pause')
  @HttpCode(200)
  pause(@Param('id') id: string): unknown {
    return mapSessionError(() => {
      this.sim.pause(id);
      this.sim.stopDriver(id);
      return this.sim.getSession(id);
    });
  }

  /** POST /api/sim/:id/resume — re-attach the driver if not already running. */
  @Post(':id/resume')
  @HttpCode(200)
  resume(@Param('id') id: string): unknown {
    return mapSessionError(() => {
      this.sim.resume(id);
      const snapshot = this.sim.getSession(id);
      // resumeSim is a no-op state change when already running; startDriver is
      // idempotent (driver registry no-ops if already started). sim.js:338-345.
      this.sim.startDriver(id, snapshot.params.speed);
      return this.sim.getSession(id);
    });
  }

  /** POST /api/sim/:id/stop. */
  @Post(':id/stop')
  @HttpCode(200)
  stop(@Param('id') id: string): unknown {
    return mapSessionError(() => {
      this.sim.stop(id);
      this.sim.stopDriver(id);
      return this.sim.getSession(id);
    });
  }

  /** POST /api/sim/:id/reset — back to idle; user explicitly /start to run again. */
  @Post(':id/reset')
  @HttpCode(200)
  reset(@Param('id') id: string): unknown {
    return mapSessionError(() => {
      this.sim.reset(id);
      this.sim.stopDriver(id);
      return this.sim.getSession(id);
    });
  }

  /** POST /api/sim/:id/step — deterministic single-tick driver bypass (dev/E2E). */
  @Post(':id/step')
  @HttpCode(200)
  step(@Param('id') id: string): unknown {
    return mapSessionError(() => {
      this.sim.step(id);
      return this.sim.getSession(id);
    });
  }

  // ── D.2 user-action routes (sim.js:394-499) ──────────────────────────────

  /** POST /api/sim/:id/orders — place an order (mkt/lmt × add/trim/close). */
  @Post(':id/orders')
  @HttpCode(200)
  placeOrder(@Param('id') id: string, @Body() body: any): unknown {
    return mapSessionError(() => {
      const orderBody = body || {};
      const result = placeOrder(this.sim.sessionStore, id, orderBody);
      if (!result.ok) throw orderError(result.error);
      // Mid-sim market orders change the position set / share counts, so the
      // risk metrics must be recomputed before the snapshot is returned (Beta-6
      // _handleOrderConfirm recomputes on every mkt path). Lmt orders only queue
      // (no position change) — Beta-6 does NOT recompute on queue, so neither do
      // we. (Fix 2, backport of 1598a13.)
      if (orderBody.orderType === 'mkt') {
        recomputeRiskAfterAction(this.sim.sessionStore, id);
      }
      return this.sim.getSession(id);
    });
  }

  /**
   * POST /api/sim/:id/orders/:orderId/cancel — cancel a queued limit order.
   * cancelLmtOrder is void with silent no-op on missing id, so pre-validate the
   * lmtOrders index → 404 ORDER_NOT_FOUND (sim.js:416-437) verbatim.
   */
  @Post(':id/orders/:orderId/cancel')
  @HttpCode(200)
  cancelOrder(
    @Param('id') id: string,
    @Param('orderId') orderIdParam: string,
  ): unknown {
    return mapSessionError(() => {
      const orderId = Number(orderIdParam);
      if (!Number.isFinite(orderId)) {
        throw orderError('INVALID_ORDER_ID');
      }
      const state = this.sim.getSession(id); // throws → 410 SESSION_GONE
      const order = state?.sim?.lmtOrders?.find?.((o: any) => o.id === orderId);
      if (!order) {
        throw orderError('ORDER_NOT_FOUND'); // 404 via orderErrorToStatus
      }
      cancelLmtOrder(this.sim.sessionStore, id, orderId);
      return this.sim.getSession(id);
    });
  }

  /** POST /api/sim/:id/positions/:posId/trim — trim shares off a position. */
  @Post(':id/positions/:posId/trim')
  @HttpCode(200)
  trim(
    @Param('id') id: string,
    @Param('posId') posIdParam: string,
    @Body() body: { sharesToTrim?: number } | undefined,
  ): unknown {
    return mapSessionError(() => {
      const { sharesToTrim } = body || {};
      const numericId = Number(posIdParam);
      const posId = Number.isFinite(numericId) ? numericId : (posIdParam as any);
      const result = trimRiskyPosition(this.sim.sessionStore, id, posId, sharesToTrim as number);
      if (!result.ok) throw orderError(result.error);
      // Alter-modal trim is always a market action that reduces shares — Beta-6
      // (line 3806) recomputes VaR right after. Refresh risk metrics so the
      // returned snapshot reflects the reduced position. (Fix 2, backport of
      // 1598a13.)
      recomputeRiskAfterAction(this.sim.sessionStore, id);
      return this.sim.getSession(id);
    });
  }

  /**
   * POST /api/sim/:id/risklog/:entryId/address — mark a risk-log entry addressed.
   * markRiskLogEntryAddressed is void with silent no-op on missing action OR
   * entry; pre-validate both → 400 EMPTY_FIELDS / 404 RISKLOG_ENTRY_NOT_FOUND
   * (sim.js:465-485) verbatim.
   */
  @Post(':id/risklog/:entryId/address')
  @HttpCode(200)
  addressRiskLog(
    @Param('id') id: string,
    @Param('entryId') entryId: string,
    @Body() body: { action?: string } | undefined,
  ): unknown {
    return mapSessionError(() => {
      const { action } = body || {};
      if (!action) {
        throw orderError('EMPTY_FIELDS');
      }
      const state = this.sim.getSession(id); // throws → 410 SESSION_GONE
      const entry = state?.sim?.riskLog?.find?.((e: any) => e.id === entryId);
      if (!entry) {
        throw orderError('RISKLOG_ENTRY_NOT_FOUND'); // 404 via orderErrorToStatus
      }
      markRiskLogEntryAddressed(this.sim.sessionStore, id, entryId, action);
      return this.sim.getSession(id);
    });
  }

  /** POST /api/sim/:id/credit/ack — snapshot smoothedCredit as the new ack baseline. */
  @Post(':id/credit/ack')
  @HttpCode(200)
  creditAck(@Param('id') id: string): unknown {
    return mapSessionError(() => {
      snapshotCreditAck(this.sim.sessionStore, id);
      return this.sim.getSession(id);
    });
  }
}
