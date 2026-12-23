// SimService — the sim surface the control-surface plan (08-05) consumes.
//
// Thin DI wrapper over the lifted engine internals: it owns the SessionStore +
// DriverLoopService, and exposes session create (with the single explicit
// listener attach), lifecycle (start/pause/resume/stop/reset), the per-tick
// driver, and the snapshot read. The REST/SSE controllers in plan 08-05 inject
// THIS service; they do NOT re-wire the engine.
//
// Req 10 (synthetic ↔ real source): `createSession` seeds an empty positions[]
// array; the caller populates it (synthetic/seeded by default, or a real-Plaid-
// derived positions array via risk-input.adapter) BEFORE calling `start`. That
// array-source seam is preserved from the Express contract.

import { Inject, Injectable, Optional } from '@nestjs/common';
import { SESSION_STORE } from './session-store.provider';
import { DriverLoopService } from './driver-loop.service';
import type { SessionStore } from '../sessionstore/contract';
import { buildInitialSessionState } from './state';
import { attachListeners } from './attach-listeners';
import { runTick, speedToMs } from './engine';
import { MarketDataService, normalizeTickerRange } from '../../market-data/market-data.service';
import {
  startSim,
  pauseSim,
  resumeSim,
  stopSim,
  resetSim,
  type StartSimOpts,
  type StartSimResult,
} from './lifecycle';

@Injectable()
export class SimService {
  constructor(
    @Inject(SESSION_STORE) private readonly store: SessionStore,
    private readonly driver: DriverLoopService,
    // Optional so unit tests / early DI that construct SimService without the
    // market-data layer still work — the sim then falls back to the historical
    // `() => null` lookup (equicorrelation) exactly as before this seam landed.
    @Optional() private readonly marketData?: MarketDataService,
  ) {}

  /** Expose the raw store for the control surface (snapshot / withSession writes). */
  get sessionStore(): SessionStore {
    return this.store;
  }

  /**
   * Create a fresh session, seed the initial state shape, and eagerly attach the
   * three domain listeners in the load-bearing order (single explicit attach
   * site). Returns the session id. The caller populates `positions` + `params`
   * via `withSession` before `start` (the Req 10 array-source seam).
   */
  createSession(): string {
    const id = this.store.createSession();
    this.store.withSession(id, (draft) => {
      Object.assign(draft, buildInitialSessionState());
    });
    attachListeners(this.store, id);
    return id;
  }

  /** Read a deep-cloned snapshot of the session state. */
  getSession(id: string): any {
    return this.store.getSession(id);
  }

  /**
   * Start the sim on a session whose positions/params are already populated.
   * Does NOT start the driver loop — the control surface (08-05) decides when to
   * begin ticking (driver) vs. step deterministically (/step).
   *
   * Async since 2026-06-18: before delegating to startSim, build the historical
   * log-returns lookup from the market-data layer (per-ticker, at the session's
   * `histLookback`). startSim feeds it into the correlation matrix AND into
   * per-position csvReturns repopulation. Skipped when the caller already
   * supplied a lookup, in backtest mode (caller-supplied series are authoritative
   * there), or when the market-data provider is absent (tests).
   */
  async start(id: string, opts?: StartSimOpts): Promise<StartSimResult> {
    let getLogReturns = opts?.getLogReturns;

    if (!getLogReturns && this.marketData) {
      const snap = this.store.getSession(id); // throws SessionNotFoundError → 410
      const params: any = snap.params ?? {};
      const positions: Array<{ ticker?: string }> = snap.positions ?? [];
      if (params.simMode !== 'backtest' && positions.length > 0) {
        const map = await this.marketData.getReturnsByTicker(
          positions.map((p) => p.ticker ?? ''),
          normalizeTickerRange(params.histLookback),
        );
        if (map.size > 0) {
          getLogReturns = (ticker: string): number[] | null =>
            map.get((ticker ?? '').trim().toUpperCase()) ?? null;
        }
      }
    }

    return startSim(this.store, id, { ...opts, getLogReturns });
  }

  pause(id: string): void {
    pauseSim(this.store, id);
  }

  resume(id: string): void {
    resumeSim(this.store, id);
  }

  stop(id: string): void {
    stopSim(this.store, id);
  }

  reset(id: string): void {
    resetSim(this.store, id);
  }

  /** Run a single deterministic tick (the /step path; bypasses the driver loop). */
  step(id: string): void {
    runTick(this.store, id);
  }

  /** Begin the per-session driver loop at the cadence for the session's speed. */
  startDriver(id: string, speed: number): void {
    this.driver.start(id, () => runTick(this.store, id), speedToMs(speed));
  }

  /** Stop the per-session driver loop. */
  stopDriver(id: string): boolean {
    return this.driver.stop(id);
  }

  /** Reschedule the driver cadence (mid-run speed change). */
  rescheduleDriver(id: string, speed: number): boolean {
    return this.driver.reschedule(id, speedToMs(speed));
  }
}
