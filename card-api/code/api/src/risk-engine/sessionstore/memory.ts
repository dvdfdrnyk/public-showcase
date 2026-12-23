// In-memory implementation of the SessionStore contract.
//
// 1:1 port of `4. Code/risk-engine/backend/src/sim/store/memory.js`
// (Phase 8 engine lift; 08-PATTERNS § "Engine lift"). Logic carried verbatim:
// in-memory Map + immer `produce` + node:events EventEmitter + ring buffer.
//
// No direct Beta-6 analog. Beta-6's state container is a single Zustand+immer
// store in a browser tab; this multiplexes that pattern across many concurrent
// sessions in a single Node process. Design locked in Phase B (2026-05-19):
//   4. Code/risk-engine/REFACTOR-JOURNAL.md
//   ## Phase B — Decision 3 (in-memory Map + immer + node:events EventEmitter).
//
// 08-RESEARCH Open-Q2: cross-restart session resume is explicitly OUT of scope
// this phase. NO postgres-backed store / `risk_engine_state` table here — the
// in-memory substrate is the documented design scope.

import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { produce } from 'immer';

import {
  IDLE_TTL_MS,
  RING_BUFFER_SIZE,
  SessionNotFoundError,
  type RingBufferEntry,
  type SessionProducer,
  type SessionStore,
} from './contract';

const DEFAULT_SWEEP_INTERVAL_MS = 60_000;

interface SessionRecord {
  state: any;
  emitter: EventEmitter;
  lastActivityAt: number;
  ringBuffer: RingBufferEntry[];
  _eventCounter: number;
}

export interface InMemorySessionStoreOpts {
  /** Override IDLE_TTL_MS (mainly for tests). */
  idleTtlMs?: number;
  /** Override RING_BUFFER_SIZE (mainly for tests). */
  ringBufferSize?: number;
  /** Eviction-sweep cadence. 0 disables the sweep (callers drive `_sweep`). */
  sweepIntervalMs?: number;
  /** Wall-clock source. Injectable so tests can drive idle-TTL eviction. */
  now?: () => number;
}

export interface InMemorySessionStore extends SessionStore {
  _sweep(): number;
  _stop(): void;
  _size(): number;
  /** Dev/demo-only: drop every in-memory sim session (08-10 POST /dev/reset). */
  _clearAll(): void;
}

/**
 * Build an in-memory SessionStore. Factory pattern matches the Express tree so
 * the NestJS SimModule can DI it as a provider (see sim.module.ts).
 */
export function createInMemorySessionStore(
  opts: InMemorySessionStoreOpts = {},
): InMemorySessionStore {
  const idleTtlMs = opts.idleTtlMs ?? IDLE_TTL_MS;
  const ringBufferSize = opts.ringBufferSize ?? RING_BUFFER_SIZE;
  const sweepIntervalMs = opts.sweepIntervalMs ?? DEFAULT_SWEEP_INTERVAL_MS;
  const now = opts.now ?? (() => Date.now());

  const sessions = new Map<string, SessionRecord>();

  const requireRecord = (id: string): SessionRecord => {
    const record = sessions.get(id);
    if (!record) throw new SessionNotFoundError(id);
    return record;
  };

  const createSession = (): string => {
    const id = randomUUID();
    sessions.set(id, {
      state: {},
      emitter: new EventEmitter(),
      lastActivityAt: now(),
      ringBuffer: [],
      _eventCounter: 0,
    });
    return id;
  };

  const getSession = (id: string): any => {
    const record = requireRecord(id);
    // State is always a plain JS object post-immer-produce. structuredClone()
    // gives a defensive copy that is safe to JSON-serialize and to mutate
    // without touching store state.
    return structuredClone(record.state);
  };

  const withSession = (id: string, producer: SessionProducer): void => {
    const record = requireRecord(id);

    // Queue events recorded inside the producer; drain AFTER immer commit so the
    // draft proxy is already revoked. Prevents the "Cannot perform 'get' on a
    // proxy that has been revoked" bug class (design rule: don't capture immer
    // draft references for use after setState).
    const queued: RingBufferEntry[] = [];
    const recordEvent = (event: string, data: unknown, eventId?: string): void => {
      const entryId = eventId ?? `auto-${++record._eventCounter}`;
      queued.push({ id: entryId, event, data });
    };

    record.state = produce(record.state, (draft: any) => {
      producer(draft, recordEvent);
    });
    record.lastActivityAt = now();

    for (const entry of queued) {
      record.ringBuffer.push(entry);
      if (record.ringBuffer.length > ringBufferSize) {
        record.ringBuffer.splice(0, record.ringBuffer.length - ringBufferSize);
      }
      record.emitter.emit(entry.event, entry);
    }
  };

  const destroySession = (id: string): boolean => {
    const record = sessions.get(id);
    if (!record) return false;
    record.emitter.removeAllListeners();
    sessions.delete(id);
    return true;
  };

  const on = (id: string, eventName: string, fn: (data: any) => void): (() => void) => {
    const record = requireRecord(id);
    record.emitter.on(eventName, fn);
    return () => {
      const current = sessions.get(id);
      if (current) current.emitter.off(eventName, fn);
    };
  };

  const emit = (id: string, eventName: string, data: unknown): void => {
    const record = requireRecord(id);
    record.emitter.emit(eventName, data);
  };

  // Idle-TTL eviction sweep. Returns the count of sessions evicted on this pass.
  const sweep = (): number => {
    const cutoff = now() - idleTtlMs;
    let evicted = 0;
    for (const [id, record] of sessions) {
      if (record.lastActivityAt < cutoff) {
        record.emitter.removeAllListeners();
        sessions.delete(id);
        evicted++;
      }
    }
    return evicted;
  };

  let sweepTimer: ReturnType<typeof setInterval> | null = null;
  if (sweepIntervalMs > 0) {
    sweepTimer = setInterval(sweep, sweepIntervalMs);
    // Don't keep the Node process alive just for eviction.
    if (typeof sweepTimer.unref === 'function') sweepTimer.unref();
  }

  const getRingBuffer = (id: string): RingBufferEntry[] => {
    const record = requireRecord(id);
    return record.ringBuffer.slice();
  };

  return {
    createSession,
    getSession,
    withSession,
    destroySession,
    on,
    emit,
    getRingBuffer,

    // Internals exposed for tests + graceful shutdown.
    _sweep: sweep,
    _stop: () => {
      if (sweepTimer !== null) {
        clearInterval(sweepTimer);
        sweepTimer = null;
      }
    },
    _size: () => sessions.size,
    _clearAll: () => {
      sessions.clear();
    },
  };
}
