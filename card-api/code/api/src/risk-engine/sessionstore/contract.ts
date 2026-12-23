// SessionStore — backend session-state container interface.
//
// 1:1 port of `4. Code/risk-engine/backend/src/sim/store/contract.js`
// (Phase 8 engine lift; 08-PATTERNS § "Engine lift"). The Express tree placed
// the store under `sim/store/`; this lift relocates it to `sessionstore/` per
// the 08-04 plan file map. Logic, constants, and the SessionNotFoundError
// contract are carried verbatim.
//
// No direct Beta-6 analog. Beta-6 is a single Zustand+immer store in a browser
// tab; the backend port multiplexes that pattern across many concurrent
// sessions. Design locked in Phase B (2026-05-19):
//   4. Code/risk-engine/REFACTOR-JOURNAL.md
//   ## Phase B — Decision 3 (state container) + Decision 4 (resume semantics).
//
// The interface below is the contract the sim engine + listeners build
// against. Substrate implementations (in-memory now; Redis/Postgres later if
// needed) must satisfy this surface verbatim. Production 23-street keeps its own
// durable substrate (Postgres + NOTIFY per arch-lock 2c9c27c decision #10 —
// the DB-as-bus, plan 08-06); cross-restart session resume is explicitly OUT
// of scope this phase (08-RESEARCH Open-Q2).

/**
 * Idle session eviction window. Sessions whose `lastActivityAt` falls more than
 * IDLE_TTL_MS behind the current time are destroyed by the periodic sweep.
 *
 * Phase B Decision 3.
 */
export const IDLE_TTL_MS = 30 * 60_000;

/**
 * Per-session ring-buffer capacity (in frames). Powers SSE Last-Event-ID resume:
 * - Hit within last RING_BUFFER_SIZE frames → replay missed frames seamlessly.
 * - Miss → server emits a `resync` frame, client refetches the full snapshot.
 *
 * 500 frames ≈ 5 sec at Beta-6 100× speed, ≈ 8 min at 1× speed. Phase B Decision 3.
 */
export const RING_BUFFER_SIZE = 500;

/**
 * Thrown by `getSession`, `withSession`, `destroySession`, `on`, and `emit` when
 * the requested session id is unknown or has been evicted by the idle-TTL sweep.
 *
 * Consumers should treat this as a 410 Gone signal at the HTTP layer
 * (see Phase B Decision 4 reconnect-protocol "Session evicted" branch).
 */
export class SessionNotFoundError extends Error {
  readonly id: string;

  constructor(id: string) {
    super(`Session not found: ${id}`);
    this.name = 'SessionNotFoundError';
    this.id = id;
  }
}

/**
 * Monotonic event id (`${week}-${day}-${tick}` for tick frames) + frame type +
 * structured payload. Serialization to SSE wire format happens at the route
 * layer (plan 08-05). Structured-tuple shape locked Phase C planning (Q1).
 */
export interface RingBufferEntry {
  id: string;
  event: string;
  data: unknown;
}

/**
 * Producer signature locked Phase C planning (Q2). The producer mutates the
 * immer `draft` directly; queued events fire AFTER the immer commit so the
 * draft proxy is already revoked — structurally prevents the "Cannot perform
 * 'get' on a proxy that has been revoked" bug class (the risk engine's design
 * rule: don't capture immer draft references for use after setState).
 *
 * The optional `id` argument lets the engine pass the monotonic
 * `${week}-${day}-${tick}` event id for tick / day_boundary frames; lifecycle /
 * error frames may omit it (the store assigns a fallback id when omitted).
 */
export type RecordEvent = (event: string, data: unknown, id?: string) => void;
export type SessionProducer = (draft: any, recordEvent: RecordEvent) => void;

/**
 * The SessionStore contract. Substrate-agnostic; the in-memory implementation
 * lives in `memory.ts`.
 */
export interface SessionStore {
  /** Mints a fresh UUID and registers an empty session record. Returns the id. */
  createSession(): string;

  /**
   * Returns a deep-cloned snapshot of `state`. Safe to JSON-serialize for the
   * `GET /api/sim/{id}` snapshot reply. Throws SessionNotFoundError if unknown.
   */
  getSession(id: string): any;

  /**
   * Runs `producer` against the session's immer-managed state. After the immer
   * commit: (1) updates `lastActivityAt`; (2) drains queued `recordEvent(...)`
   * calls — each appended to the ring buffer and emitted on the session emitter
   * in record order. Throws SessionNotFoundError if unknown/evicted.
   */
  withSession(id: string, producer: SessionProducer): void;

  /** Idempotent. Removes the session record + tears down its emitter listeners. */
  destroySession(id: string): boolean;

  /** Subscribe to events on a session emitter. Returns an unsubscribe function. */
  on(id: string, eventName: string, fn: (data: any) => void): () => void;

  /**
   * Direct emit (bypasses ring buffer). Reserved for lifecycle / error frames
   * that shouldn't replay on reconnect — Phase B Decision 4 ring-buffer policy.
   * Most callers use the producer's `recordEvent(...)` instead.
   */
  emit(id: string, eventName: string, data: unknown): void;

  /** Defensive copy of the session's ring-buffer slice. Powers SSE replay. */
  getRingBuffer(id: string): RingBufferEntry[];
}
