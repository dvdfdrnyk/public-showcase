// Simulation driver loop — wall-clock cadence + per-session timer registry.
//
// Ports `4. Code/risk-engine/backend/src/sim/driverLoop.js` (Phase 8 engine
// lift). The Express tree shipped a `createDriverLoop()` factory; the NestJS
// lift wraps the same per-session setInterval registry in an `@Injectable()`
// service so the route layer (plan 08-05) can DI it. 08-RESEARCH notes
// @nestjs/schedule exists but the per-session setInterval pattern ports
// directly — no scheduler needed.
//
// State (timer handles, fn closures) lives in this service's #entries Map —
// NOT in immer-managed session state. Immer would freeze the Timeout object,
// breaking clearInterval. Per-session driver state is route-layer infra, not
// engine state.
//
// Test-determinism path: the control surface exposes POST /api/sim/{id}/step
// (plan 08-05) which bypasses the driver loop and calls engine.runTick
// directly. Production uses the loop; tests use /step. Both paths share the
// same runTick(store, id) downstream.
//
// Defensive guard (Q12.5 destroy-notification path): the tick wrapper catches
// SessionNotFoundError and self-calls stop(id). Covers the idle-TTL sweep path
// where SessionStore evicts a session whose driver is still running. One dead
// tick (≤ cadenceMs) between eviction and self-cleanup — bounded.

import { Injectable } from '@nestjs/common';
import { SessionNotFoundError } from '../sessionstore/contract';

interface DriverEntry {
  timer: ReturnType<typeof setInterval>;
  fn: () => void;
  cadenceMs: number;
}

@Injectable()
export class DriverLoopService {
  private readonly entries = new Map<string, DriverEntry>();

  // Wrap the caller-supplied tick fn in a SessionNotFoundError guard so the
  // sweep-eviction race self-heals — one dead tick at most.
  private wrap(id: string, fn: () => void): () => void {
    return () => {
      try {
        fn();
      } catch (err) {
        if (err instanceof SessionNotFoundError) {
          this.stop(id);
          return;
        }
        throw err;
      }
    };
  }

  /**
   * Begin ticking the supplied fn at `cadenceMs` for session `id`. Throws if the
   * session already has a running driver — caller must `stop` first.
   */
  start(id: string, fn: () => void, cadenceMs: number): void {
    if (this.entries.has(id)) {
      throw new Error(`DriverLoop: session ${id} is already running`);
    }
    if (typeof fn !== 'function') {
      throw new TypeError('DriverLoop.start: fn must be a function');
    }
    if (!Number.isFinite(cadenceMs) || cadenceMs <= 0) {
      throw new RangeError(`DriverLoop.start: cadenceMs must be > 0 (got ${cadenceMs})`);
    }
    const wrapped = this.wrap(id, fn);
    const timer = setInterval(wrapped, cadenceMs);
    this.entries.set(id, { timer, fn, cadenceMs });
  }

  /**
   * Stop ticking session `id`. Idempotent — returns true if a timer was cleared,
   * false if there was no entry to stop.
   */
  stop(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    clearInterval(entry.timer);
    this.entries.delete(id);
    return true;
  }

  /**
   * Update the tick cadence for an already-running session. The same fn closure
   * is preserved — only the interval changes. Returns true if the cadence
   * changed, false if the session wasn't running. Used by POST /api/sim/{id}/
   * params when `params.speed` changes mid-run.
   */
  reschedule(id: string, cadenceMs: number): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    if (!Number.isFinite(cadenceMs) || cadenceMs <= 0) {
      throw new RangeError(`DriverLoop.reschedule: cadenceMs must be > 0 (got ${cadenceMs})`);
    }
    if (entry.cadenceMs === cadenceMs) return false;
    clearInterval(entry.timer);
    const wrapped = this.wrap(id, entry.fn);
    entry.timer = setInterval(wrapped, cadenceMs);
    entry.cadenceMs = cadenceMs;
    return true;
  }

  /** True iff a driver is currently running for the session. */
  has(id: string): boolean {
    return this.entries.has(id);
  }

  /** Stop every running driver. Returns the count stopped. */
  stopAll(): number {
    let n = 0;
    for (const id of [...this.entries.keys()]) {
      if (this.stop(id)) n++;
    }
    return n;
  }

  /** Internal — running driver count (tests + graceful shutdown). */
  _size(): number {
    return this.entries.size;
  }
}
