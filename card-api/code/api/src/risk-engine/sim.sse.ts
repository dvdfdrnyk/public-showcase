// Sim SSE tick stream — NestJS port of the Express `GET /api/sim/:id/stream`
// (`4. Code/risk-engine/backend/src/routes/sim.js:501-624`, C.3b Pattern B).
//
// PATH + PAYLOAD PARITY (08-RESEARCH A8/Open-Q3, SPEC Req 8): the dev/ops monitor
// frontend (`4. Code/risk-engine/frontend/src/hooks/useSimulation.js`) opens an
// `EventSource` against `/api/sim/:id/stream` and `addEventListener`s on the
// NAMED events `tick`, `day_boundary`, `orders_update`, `risk_update`,
// `lifecycle`, `error`, `var_update`, `conc_update`, `day_update`, `resync`, parsing each
// `ev.data` as JSON. This stream reproduces those named events + JSON payloads
// VERBATIM so the monitor repoints by base-URL only.
//
// PATTERN B RECONNECT (preserved from sim.js:507-564):
//   - no Last-Event-ID                          → synthetic lifecycle frame, no replay
//   - Last-Event-ID found in ring buffer (fresh)→ synthetic lifecycle + replay-from-after
//   - Last-Event-ID present + buffer non-empty + NOT found → STALE → single `resync` frame
//   - Last-Event-ID present + buffer empty      → treat as fresh-no-replay
//
// NestJS @Sse() returns Observable<MessageEvent> and owns the SSE framing +
// heartbeat (it sends periodic comment pings — the Express manual 15s `: ping`
// at sim.js:609 is therefore NOT re-implemented; Nest's built-in keepalive
// covers reverse-proxy idle timeouts equivalently). Each MessageEvent maps to
// the wire format: `{ id }` → `id:`, `{ type }` → `event:`, `{ data }` →
// `data: <JSON.stringify(data)>` (Nest stringifies objects automatically).
//
// AUTH (T-08-12 / T-08-13 / D-11 / T-08-23): the stream is devops-gated at the
// class level — the global BearerAuthGuard (08-03) 403s any cardholder token
// before the handler runs, so cardholders never reach `/api/sim/*` (the whole
// monitor is devops-only). The guard reads the bearer ONLY from the
// `Authorization` header (auth.guard.ts) — there is NO `?token=` query fallback
// (locked threat model, T-08-23). The native browser `EventSource` cannot set
// request headers, so the monitor MUST NOT open this stream with raw
// `EventSource`. The frontend opens it with a header-authenticated
// `fetch`+`ReadableStream` reader (`HeaderEventSource`, the same pattern as
// `/risk/stream`'s `openHeaderSse`) that carries `Authorization: Bearer` in the
// header and resends `Last-Event-ID` on reconnect to drive the Pattern-B
// replay/resync below. (08 REVIEW CR-01.)

import { Controller, MessageEvent, Param, Req, Sse } from '@nestjs/common';
import type { Request } from 'express';
import { Observable } from 'rxjs';
import { Roles } from '../auth/roles.decorator';
import { SimService } from './sim/sim.service';
import { sessionGone } from './sim/error-mapping';
import { SessionNotFoundError } from './sessionstore/contract';
import type { RingBufferEntry } from './sessionstore/contract';

/**
 * Derive the on-connect synthetic-lifecycle frame from the session's sim flags.
 * Transient — NEVER enters the ring buffer (Phase B Decision 4). Verbatim port of
 * buildSyntheticLifecycleFrame (sim.js:126-136). The `synthetic-${Date.now()}` id
 * can never collide with a `${week}-${day}-${tick}` engine id; clients MUST NOT
 * use it as a Last-Event-ID.
 */
function buildSyntheticLifecycleFrame(sim: any): RingBufferEntry {
  let data: { event: string; seed?: number | null };
  if (sim?.running && !sim?.paused) {
    data = { event: 'started', seed: sim.seed ?? null };
  } else if (sim?.paused) {
    data = { event: 'paused' };
  } else {
    data = { event: 'stopped' };
  }
  return { id: `synthetic-${Date.now()}`, event: 'lifecycle', data };
}

/** Map a ring-buffer entry to a NestJS MessageEvent (preserves id + named event + data). */
function toMessageEvent(entry: RingBufferEntry): MessageEvent {
  return { id: entry.id, type: entry.event, data: entry.data as object };
}

@Roles('devops')
@Controller('api/sim')
export class SimSseController {
  constructor(private readonly sim: SimService) {}

  /**
   * GET /api/sim/:id/stream — SSE live stream + Pattern B reconnect.
   *
   * The Last-Event-ID is read off the raw Express request header (the monitor's
   * header-authenticated SSE reader resends it on reconnect) to drive the
   * replay/resync branch verbatim from sim.js:531-564.
   */
  @Sse(':id/stream')
  stream(@Param('id') id: string, @Req() req: Request): Observable<MessageEvent> {
    const store = this.sim.sessionStore;

    return new Observable<MessageEvent>((subscriber) => {
      let snapshot: any;
      try {
        snapshot = store.getSession(id); // throws SessionNotFoundError → 410
      } catch (err) {
        if (err instanceof SessionNotFoundError) {
          subscriber.error(sessionGone(err));
          return;
        }
        subscriber.error(err);
        return;
      }

      // ── Pattern B branch (sim.js:531-564) verbatim ─────────────────────────
      const lastEventId = req.header('Last-Event-ID');
      const buffer = store.getRingBuffer(id);

      let isStale = false;
      let replayFromIndex = -1;
      if (lastEventId != null && lastEventId !== '') {
        const idx = buffer.findIndex((e) => e.id === lastEventId);
        if (idx >= 0) {
          replayFromIndex = idx + 1;
        } else if (buffer.length > 0) {
          isStale = true;
        }
        // buffer empty + lastEventId provided → fall through to fresh-no-replay.
      }

      if (isStale) {
        // Single resync frame, no lifecycle, no replay. Client refetches the
        // full snapshot via GET /:id (sim.js:549-556).
        subscriber.next({
          id: `resync-${Date.now()}`,
          type: 'resync',
          data: { reason: 'last_event_id_older_than_buffer_floor' },
        });
      } else {
        subscriber.next(toMessageEvent(buildSyntheticLifecycleFrame(snapshot.sim)));
        if (replayFromIndex >= 0) {
          for (let i = replayFromIndex; i < buffer.length; i++) {
            subscriber.next(toMessageEvent(buffer[i]));
          }
        }
      }

      // ── Live listener forwarding (sim.js:589-607) ──────────────────────────
      // Ring-buffered events deliver the full RingBufferEntry {id, event, data};
      // direct-emit events deliver the raw data payload only, wrapped here with a
      // synthesized id distinguishable from engine ids.
      const unsubscribes: Array<() => void> = [];
      try {
        for (const eventName of ['tick', 'day_boundary', 'orders_update', 'risk_update']) {
          unsubscribes.push(
            store.on(id, eventName, (entry: RingBufferEntry) =>
              subscriber.next(toMessageEvent(entry)),
            ),
          );
        }
        for (const eventName of ['lifecycle', 'error', 'var_update', 'conc_update', 'day_update']) {
          unsubscribes.push(
            store.on(id, eventName, (data: unknown) =>
              subscriber.next({ id: `${eventName}-${Date.now()}`, type: eventName, data: data as object }),
            ),
          );
        }
      } catch (err) {
        // WR-07 (08 REVIEW): tear down EVERY listener accumulated so far on ANY
        // throw — not just the SessionNotFoundError branch. Previously the
        // unsubscribe loop ran only inside the `instanceof SessionNotFoundError`
        // case, so an UNEXPECTED error type left the already-registered
        // listeners attached to the session's EventEmitter (a leak that grows on
        // every reconnect and can trip MaxListenersExceededWarning / unbounded
        // growth). The teardown function at the end of the success path is never
        // wired when we throw here, so this catch is the only cleanup site.
        for (const unsub of unsubscribes) {
          try {
            unsub();
          } catch {
            /* benign — session already gone */
          }
        }
        if (err instanceof SessionNotFoundError) {
          // Session evicted between getSession and on() (idle-TTL race). End the
          // stream cleanly; the client reconnects and hits the 410 path. sim.js:601-606.
          subscriber.complete();
        } else {
          subscriber.error(err);
        }
        return;
      }

      // Teardown on unsubscribe (client disconnect) — mirrors res.on('close')
      // listener teardown (sim.js:613-622). NestJS heartbeat owns keepalive.
      return () => {
        for (const unsub of unsubscribes) {
          try {
            unsub();
          } catch (err) {
            if (!(err instanceof SessionNotFoundError)) throw err;
          }
        }
      };
    });
  }
}
