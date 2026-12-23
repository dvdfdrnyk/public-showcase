// C.4 + C.4 refinement (2026-05-21): session-bootstrap singleton extracted
// out of useSimulation.js so the REST helpers in `lib/api/sim.js` can drive
// recovery without a cyclic import.
//
// Slice 26 (2026-05-27): EventSource lifecycle hoisted into this singleton
// alongside the session id. Pre-Slice-26 the EventSource lived in a per-mount
// `useEffect` inside `useSimulation.js`, and `withRecovery`'s `reBootstrap()`
// only rotated the REST-side session id — the EventSource stayed bound to
// the old `/stream` URL with no way for the REST recovery path to signal it.
// The Slice-25 smoke session captured the bug live (stale `?session=<A>` →
// REST cascade swapped to id B → EventSource never rotated, never fired
// CLOSED → frozen live UI until hard refresh). Slice 26 unifies REST + SSE
// behind ONE singleton: `reBootstrap()` now closes the current EventSource,
// awaits a fresh `bootstrapSession()`, opens a new EventSource against the
// new id, and re-attaches every registered handler. REST + SSE share one
// identity-of-record.
//
// Slice 27 (2026-05-28): cross-tab session-rotation signaling via
// BroadcastChannel. Pre-Slice-27 the singleton owned REST + SSE identity-
// of-record FOR ONE TAB; cross-tab coordination did not exist. The break:
// Tab A clicks "New Sim" → mints id Y → `history.replaceState` updates
// Tab A's URL → Tab B still has stale `?session=X` → Tab B's next REST
// call returns 410 → Tab B's `withRecovery` re-bootstraps → mints a THIRD
// session id Z. Tabs silently bifurcate. Slice 27 extends the same
// single-source-of-truth pattern to a second cross-context coordination
// channel (same-origin cross-tab): `bootstrapSession()`'s mint branch
// broadcasts the new id via BroadcastChannel; other tabs receive, close
// their current ES, swap to the new id, `replaceState` the URL, reopen
// the ES on the new id (re-attaching every registered handler verbatim),
// and reconcile via a fresh snapshot fetch. Race resolution is by
// `mintedAt` timestamp — symmetric concurrent mints converge by adopting
// the higher mintedAt (cross-tab clock skew on the same machine is zero).
// BroadcastChannel does NOT deliver messages back to the same execution
// context that posted them, so no self-filter is needed.
//
// The bootstrap singleton resolves a backend session id ONCE per page load.
// Two phases:
//
//   1. **Cold bootstrap** (mount, no session id in URL):
//        POST /api/sim/session → `history.replaceState` writes ?session=<id>
//        → GET /api/sim/:id for initial snapshot → store.applySimSnapshot
//        → store.setSessionId(id)
//
//   2. **Warm bootstrap** (URL has ?session=<uuid>):
//        GET /api/sim/:id  → store.applySimSnapshot + store.setSessionId
//        On 410 SESSION_GONE, fall through to the cold-bootstrap path
//        (stale URL session, backend lost it).
//
// `reBootstrap()` (added for the 410-from-REST recovery path) wipes the
// cached singleton + the store's sessionId AND rotates the EventSource,
// then re-runs the cold-bootstrap path unconditionally. REST helpers wrap
// themselves with `withRecovery` (lib/api/sim.js) so a 410 SESSION_GONE
// response from a Reset / Pause / Resume / etc. transparently re-bootstraps,
// rotates the stream, and retries the original call with the new session
// id — the user sees the session refresh instead of a "Session not found:
// <uuid>" error.
//
// Module-level singleton state is intentional — StrictMode dev double-
// mount calls bootstrapSession() twice in quick succession; the cached
// in-flight promise prevents two POST /session calls. The EventSource
// singleton survives the StrictMode unmount/remount cycle (cleanup only
// removes handlers from the registry; the underlying stream stays open
// across the brief registry-empty interval).
//
// 23-street NestJS lift carry-forward: the apps/api EventSource bootstrap
// shares this exact dual-channel coupling problem (REST + SSE pointing at
// the same SessionId). The discipline captured here — REST recovery owns
// stream rotation through one singleton — ports verbatim to a service-
// owned session-bootstrap module on the NestJS side. See DEVIATIONS.md
// "REST + SSE session identity-of-record".
//
// Slice-27 cross-tab discipline ALSO carries: the principle (single source
// of truth for session identity across consumers) is the same, but the
// mechanism diverges by topology. Cross-tab is browser-local — the 23-street
// frontend reuses BroadcastChannel verbatim. Cross-pod is server-local —
// the 23-street NestJS backend coordinates via Redis pub-sub or Postgres
// `LISTEN/NOTIFY` per arch-lock 2c9c27c Decision #10. The two channels
// are orthogonal: BroadcastChannel resolves browser-tab races on the same
// origin; pub-sub resolves pod-to-pod races. Both are extensions of the
// same identity-of-record discipline.

import { useStore } from '../../store/index.js';
import { apiGet, apiPost } from '../api/client.js';
import { HeaderEventSource } from './headerEventSource.js';

// 08 REVIEW CR-01 (2026-05-29): the sim tick stream is `@Roles('devops')`-gated
// server-side, so the connection MUST carry `Authorization: Bearer` in the
// HEADER. The native browser `EventSource` cannot set headers (and the guard has
// no `?token=` fallback — T-08-23), so every connection 401/403'd and the live
// monitor stream was unreachable. `HeaderEventSource` is a drop-in shim with the
// EventSource surface this singleton relies on (url / addEventListener /
// removeEventListener / close / onerror / readyState + static CLOSED), backed by
// the same header-authenticated `fetch`+`ReadableStream` reader used for
// `/risk/stream`. The impl is injectable purely so specs can substitute a mock.
let EventSourceImpl = HeaderEventSource;
export function __setEventSourceImplForTests(impl) { EventSourceImpl = impl; }
export function __resetEventSourceImplForTests() { EventSourceImpl = HeaderEventSource; }

// NOTE: bootstrap DELIBERATELY uses the raw `apiGet` / `apiPost` from
// client.js instead of the wrapped helpers in `lib/api/sim.js`. The wrapped
// helpers call `reBootstrap()` on 410 — if bootstrap itself went through
// the wrappers, a stale URL session id would recursively re-enter bootstrap
// every time the URL-validation GET threw 410. Direct client.js calls keep
// the recovery path one-way: REST helpers can trigger bootstrap, bootstrap
// never triggers itself.

let bootstrapPromise = null;

// Slice 26 — EventSource singleton state.
// `currentEventSource` is the live stream; `null` between session rotations
// and on cold start before the first `subscribeEventSource` call.
// `handlerRegistry` is the per-event-name set of subscriber callbacks; it
// survives session rotation so that re-opening the stream after a swap
// re-attaches every registered handler. `eventSourcePromise` debounces
// concurrent first-subscribes during the bootstrap window.
let currentEventSource = null;
let eventSourcePromise = null;
const SSE_EVENT_NAMES = [
  'tick',
  'day_boundary',
  'lifecycle',
  'error',
  'resync',
  'var_update',
  'conc_update',
  'orders_update',
  'risk_update',
  // `day_update` (2026-06-17 Fix 3): per-day day-close state (annual paths +
  // cumulative day counter + portLog) the engine's day_boundary frame can't
  // carry. Emitted by the analytics day_boundary handler after lockPortLogDay.
  'day_update',
];
const handlerRegistry = Object.fromEntries(
  SSE_EVENT_NAMES.map((name) => [name, new Set()]),
);

// Slice 27 — BroadcastChannel cross-tab coordination state.
// `crossTabChannel` is lazily opened on first use (defensive against SSR /
// older test envs that lack the API). `crossTabMintedAt` is the last-known
// mintedAt timestamp this tab has seen — receives older broadcasts get
// dropped, newer ones get adopted. Cross-tab clock skew on the same
// machine is zero (Q4=A), so `Date.now()` is sufficient for race
// resolution; multi-pod backend clocks do not enter this calculation
// because the race participants are tabs, not pods.
const BROADCAST_CHANNEL_NAME = 'risk-engine-session';
let crossTabChannel = null;
let crossTabMintedAt = -Infinity;
let crossTabReconcileInFlight = null;

/**
 * Resolve a backend session id. Idempotent — concurrent callers share the
 * same in-flight promise, repeated callers see the cached result.
 *
 * @returns {Promise<string>} resolved session id
 */
export function bootstrapSession() {
  if (bootstrapPromise) return bootstrapPromise;
  // Slice 27 — wire the cross-tab receive handler early so even tabs that
  // never mint (adopt-existing on URL path) still listen for rotations
  // from sibling tabs. Idempotent — the channel singleton dedupes.
  ensureBroadcastChannel();
  bootstrapPromise = (async () => {
    const existing = useStore.getState().sessionId;
    if (existing) return existing;

    // 1. URL query param path — `?session=<uuid>` survives refresh / share.
    const fromUrl = new URLSearchParams(window.location.search).get('session');
    if (fromUrl) {
      try {
        const snap = await apiGet(`/sim/${encodeURIComponent(fromUrl)}`);
        useStore.getState().applySimSnapshot(snap);
        useStore.getState().setSessionId(fromUrl);
        return fromUrl;
      } catch (err) {
        // 410 SESSION_GONE → URL id is stale; create fresh. Any other error
        // is logged but also falls through (defensive — better to recover
        // than freeze the demo on first-load network blip).
        if (err?.status !== 410) {
          // eslint-disable-next-line no-console
          console.warn('[risk-engine] URL session GET failed; creating fresh session:', err);
        }
      }
    }

    // 2. Fresh session — POST /session, write URL, fetch initial snapshot.
    // Capture priorId for the Slice-27 cross-tab broadcast filter (Q2=D).
    // `existing` was null when we reached this branch (early return at the
    // top of the IIFE catches the truthy case), so priorId is null on cold
    // bootstrap + on any `reBootstrap()` path that ran `resetBootstrap()`
    // first. The explicit re-capture defends against a future third bootstrap
    // branch that mutates store.sessionId between the top-of-IIFE read and
    // the mint POST.
    const priorId = useStore.getState().sessionId;
    const { id } = await apiPost('/sim/session', {});
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('session', id);
      // replaceState (not pushState) so Back doesn't unwind session creation.
      history.replaceState({}, '', url.toString());
    } catch {
      // history API unavailable (jsdom defaults are fine; some test harnesses lack it).
    }

    const snap = await apiGet(`/sim/${encodeURIComponent(id)}`);
    useStore.getState().applySimSnapshot(snap);
    useStore.getState().setSessionId(id);

    // Slice 27 — Q2=D filter: broadcast cross-tab on new id (mint), suppress
    // on adopt-existing (URL path returned early at line 109). The `id !==
    // priorId` guard is defensive — it's always true today (priorId === null
    // when this branch runs) but survives a future third-branch addition
    // that could set sessionId between the IIFE-top read and the POST.
    if (id !== priorId) {
      broadcastSessionRotation(id);
    }

    return id;
  })();
  // If bootstrap fails, the rejected promise stays cached. Callers that
  // catch it (subscribeEventSource / withRecovery) can call
  // resetBootstrap() to force a retry.
  return bootstrapPromise;
}

/**
 * Wipe the cached singleton + the store's sessionId. The next
 * `bootstrapSession()` call will run a full cold bootstrap. Does NOT touch
 * the EventSource — use `reBootstrap()` for the full REST + SSE rotation.
 */
export function resetBootstrap() {
  bootstrapPromise = null;
  useStore.getState().setSessionId(null);
}

/**
 * Force a fresh session bootstrap AND rotate the EventSource. Used by:
 *   - `subscribeEventSource`'s `onerror` CLOSED branch (stream-level
 *     recovery — backend explicitly closed the connection, e.g. session
 *     evicted by idle-TTL).
 *   - `lib/api/sim.js` `withRecovery` wrappers (REST-level recovery — a
 *     410 SESSION_GONE response from a control endpoint).
 *
 * Concurrent re-bootstrap calls collapse into one (the singleton's
 * `bootstrapPromise` is shared). The stream rotation is keyed off the
 * eventual id resolution, so two reBootstrap calls landing in quick
 * succession converge on a single ES per resolved id (last-writer-wins
 * on `currentEventSource`).
 *
 * @returns {Promise<string>} fresh session id (also the new ES's id)
 */
export function reBootstrap() {
  resetBootstrap();
  closeCurrentEventSource();
  const promise = bootstrapSession();
  return promise.then((id) => {
    // openEventSourceFor is a no-op if the registry has no handlers yet
    // (subscribeEventSource may not have been called — e.g. tests that
    // exercise the bootstrap singleton without the stream layer).
    openEventSourceFor(id);
    return id;
  });
}

/**
 * Start a completely new session. Drops `?session=…` from the URL and
 * navigates to the clean URL, which triggers a full page reload — the
 * bootstrap then takes the cold-POST path against a fresh backend session.
 *
 * Rationale for the full-reload approach (vs reBootstrap + EventSource
 * reattach): the current page has stateful module-level resources outside
 * the store (Plotly trace state on chart components, in-flight RFR
 * fetches, etc.). A full reload guarantees a clean slate without
 * enumerating every resource; tradeoff is a ~1-second flash. UX-wise that
 * flash IS the affordance — the user clicked "start a new session" and
 * SHOULD see the page reset.
 *
 * For programmatic same-page recovery (e.g. backend lost the session
 * mid-call), use `reBootstrap()` instead — it preserves the page state
 * machine, rotates the EventSource through this singleton, and only
 * touches store + URL.
 *
 * **Orphan-cleanup beacon (C.4 refinement, 2026-05-21):** before
 * navigating, fire a best-effort `POST /api/sim/<oldId>/stop` so the
 * backend halts the driver loop on the session we're abandoning. Without
 * this, an actively-running session keeps ticking forever — every tick
 * bumps `lastActivityAt` so the 30-min idle-TTL never elapses (see the
 * "Orphaned-running-session auto-pause" TODO). Uses `fetch` with
 * `keepalive: true` — the spec-blessed mechanism for "send this even
 * during page unload" (sendBeacon's API equivalent without the Blob
 * boilerplate). Fire-and-forget; if it fails for any reason, the backend
 * TODO's eventual subscriber-count fix covers the residual.
 */
export function startNewSession() {
  const oldId = useStore.getState().sessionId;
  if (oldId) {
    try {
      fetch(`/api/sim/${encodeURIComponent(oldId)}/stop`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
        keepalive: true,
      }).catch(() => {});
    } catch {
      // Best-effort. If `fetch` itself throws (very rare; some test envs
      // lack a global fetch), swallow and let the backend's idle-TTL +
      // future subscriber-count fix handle cleanup.
    }
  }
  const url = new URL(window.location.href);
  url.searchParams.delete('session');
  // location.assign triggers a full navigation; location.reload() would
  // keep the stale ?session= in the URL on the new page. assign(url) is
  // the cleanest way to get "fresh load, no session id."
  window.location.assign(url.toString());
}

// ── Slice 26: EventSource singleton ──────────────────────────────────────

function closeCurrentEventSource() {
  if (currentEventSource) {
    try { currentEventSource.close(); } catch { /* best-effort */ }
    currentEventSource = null;
  }
}

/**
 * Open a fresh EventSource on the given session id, wire every handler
 * from `handlerRegistry`, and install an `onerror` that re-bootstraps on
 * the CLOSED transition. Idempotent — closes any prior ES first. No-op if
 * the registry is empty (no subscribers means nothing to feed).
 */
function openEventSourceFor(id) {
  closeCurrentEventSource();
  if (!id) return null;
  const registryEmpty = SSE_EVENT_NAMES.every(
    (name) => handlerRegistry[name].size === 0,
  );
  if (registryEmpty) return null;

  const es = new EventSourceImpl(`/api/sim/${encodeURIComponent(id)}/stream`);
  for (const eventName of SSE_EVENT_NAMES) {
    for (const handler of handlerRegistry[eventName]) {
      es.addEventListener(eventName, handler);
    }
  }
  es.onerror = () => {
    // The reader auto-retries on transient disconnect (network blip / idle-
    // proxy drop). When the backend STRUCTURALLY rejects/closes the connection
    // (401/403 scope, 410 session evicted, restart), readyState transitions to
    // CLOSED — retries stop and we re-bootstrap from scratch.
    //
    // Guard against stale `onerror` fires from prior ES instances after
    // a reBootstrap swap: only the active `currentEventSource` should
    // drive recovery; older ES instances racing through their close
    // sequence post-rotation are ignored.
    if (es === currentEventSource && es.readyState === EventSourceImpl.CLOSED) {
      // eslint-disable-next-line no-console
      console.warn('[risk-engine] session stream closed; re-bootstrapping');
      reBootstrap().catch((err) => {
        // eslint-disable-next-line no-console
        console.error('[risk-engine] re-bootstrap after stream close failed:', err);
      });
    }
  };
  currentEventSource = es;
  return es;
}

/**
 * Subscribe a bundle of SSE event handlers to the singleton's
 * EventSource. The first call triggers `bootstrapSession()` + ES open;
 * subsequent calls reuse the open stream. Each handler is added via
 * `addEventListener` so multiple subscribers per event name compose
 * (matches the native EventSource contract).
 *
 * The returned function removes JUST the handlers registered by this
 * call — the underlying stream stays open as long as the singleton
 * exists. This keeps StrictMode dev unmount/remount cycles cheap (the
 * registry briefly empties between mounts but no ES open/close flap).
 *
 * **Stream rotation:** on `reBootstrap()`, the old ES is closed and a
 * new ES is opened against the new id; every handler currently in
 * `handlerRegistry` is re-attached to the new ES. Subscribers do NOT
 * need to re-subscribe — their handlers ride through the rotation.
 *
 * @param {Object<string, (ev: MessageEvent) => void>} handlerMap
 *        Map of SSE event name → handler. Unknown event names are
 *        ignored (defensive — keeps API forgiving for typos).
 * @returns {() => void} unsubscribe function
 */
export function subscribeEventSource(handlerMap) {
  const attached = [];
  for (const eventName of SSE_EVENT_NAMES) {
    const handler = handlerMap?.[eventName];
    if (typeof handler !== 'function') continue;
    handlerRegistry[eventName].add(handler);
    attached.push([eventName, handler]);
    if (currentEventSource) {
      currentEventSource.addEventListener(eventName, handler);
    }
  }

  // First-subscribe path — kick off bootstrap + ES open. Debounce
  // concurrent first-subscribes through `eventSourcePromise` so multiple
  // mounts during the same bootstrap window don't fire parallel
  // openEventSourceFor calls.
  if (!currentEventSource && !eventSourcePromise && attached.length > 0) {
    eventSourcePromise = (async () => {
      try {
        const id = await bootstrapSession();
        openEventSourceFor(id);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error('[risk-engine] session bootstrap failed:', err);
      } finally {
        eventSourcePromise = null;
      }
    })();
  }

  return () => {
    for (const [eventName, handler] of attached) {
      handlerRegistry[eventName].delete(handler);
      if (currentEventSource) {
        currentEventSource.removeEventListener(eventName, handler);
      }
    }
  };
}

// ── Slice 27: BroadcastChannel cross-tab coordination ────────────────────

/**
 * Lazy-open the BroadcastChannel singleton on first need. Idempotent —
 * repeated calls reuse the same instance. Defensive against environments
 * lacking the API (SSR / older test harnesses): if `BroadcastChannel` is
 * undefined, returns null and every broadcast becomes a no-op. The
 * onmessage handler is attached exactly once (StrictMode double-invoke
 * remains idempotent because the singleton itself dedupes).
 *
 * @returns {BroadcastChannel | null}
 */
function ensureBroadcastChannel() {
  if (crossTabChannel) return crossTabChannel;
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    crossTabChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    crossTabChannel.onmessage = handleCrossTabMessage;
  } catch {
    // Pathological environments where the constructor throws — degrade to
    // no-op gracefully (cross-tab coordination becomes unavailable but
    // the rest of the singleton still functions for the single tab).
    crossTabChannel = null;
  }
  return crossTabChannel;
}

/**
 * Post a `session-rotation` event to other tabs with the freshly-minted
 * id and a `mintedAt` timestamp for race resolution. Updates the local
 * `crossTabMintedAt` watermark first so any concurrent receive on this
 * tab (which can't happen — BroadcastChannel doesn't deliver to the
 * posting context — but defensive) sees the latest minted timestamp.
 *
 * No-op when BroadcastChannel is unavailable.
 *
 * @param {string} id  newly minted session id
 */
function broadcastSessionRotation(id) {
  const channel = ensureBroadcastChannel();
  if (!channel) return;
  // Monotonic advance — emit `max(Date.now(), crossTabMintedAt + 1)` so a
  // local broadcast is NEVER stale relative to the last-known watermark.
  // Same-machine cross-tab clock skew is zero in production (Q4=A), so
  // this collapses to `Date.now()` in the steady state. The guard only
  // matters when this tab has ALREADY received a sibling's broadcast
  // (then minted locally with reBootstrap-after-410): the new emit must
  // exceed the receive watermark, otherwise other tabs would ignore it
  // as stale and the cluster would silently bifurcate.
  const mintedAt = Math.max(Date.now(), crossTabMintedAt + 1);
  crossTabMintedAt = mintedAt;
  try {
    channel.postMessage({ type: 'session-rotation', id, mintedAt });
  } catch {
    // Browser may throw `InvalidStateError` if the channel was closed
    // between the lazy-open and this post (Page Lifecycle freeze, dev
    // hot-reload churn). Best-effort; the next mint will reopen.
  }
}

/**
 * Cross-tab receive handler. Guards (in order):
 *
 *   1. Wrong event type (not 'session-rotation') → ignore.
 *   2. Missing fields (no id, no mintedAt) → ignore (defensive against
 *      future protocol additions from a different in-flight tab version).
 *   3. mintedAt <= crossTabMintedAt → stale; ignore (Q4=A race resolution).
 *      Strict `<=` matches "same tab posts and somehow receives back" never
 *      acts on its own broadcast even if it did receive (BroadcastChannel
 *      spec says it won't, but belt-and-suspenders).
 *   4. id === current store sessionId → already on this id; idempotent
 *      receive (e.g. two tabs minted exact same id by birthday-paradox
 *      collision; vanishingly small with UUIDs but cheap to filter).
 *
 * Else: adopt the new id. Mirror the same shape as `reBootstrap()` —
 * close current ES, swap store + URL, reopen ES with all registered
 * handlers re-attached, fetch a fresh snapshot, dispatch via
 * `applySimSnapshot`. The cached `bootstrapPromise` is reset so any
 * future `bootstrapSession()` caller resolves the new id (not the stale
 * one).
 *
 * Snapshot fetch uses raw `apiGet` (not the `withRecovery`-wrapped
 * `getSession` from `lib/api/sim.js`) for the same reason the bootstrap
 * itself does — `withRecovery` calls `reBootstrap()` on 410, which would
 * broadcast again and could cascade. Direct `apiGet` keeps the cross-tab
 * receive path one-way.
 *
 * @param {MessageEvent} event
 */
async function handleCrossTabMessage(event) {
  const data = event?.data;
  if (!data || data.type !== 'session-rotation') return;
  const { id, mintedAt } = data;
  if (typeof id !== 'string' || typeof mintedAt !== 'number') return;
  if (mintedAt <= crossTabMintedAt) return;
  if (id === useStore.getState().sessionId) {
    // Update watermark even on idempotent receive — we've now seen this
    // mintedAt and any earlier broadcast is stale.
    crossTabMintedAt = mintedAt;
    return;
  }

  crossTabMintedAt = mintedAt;
  crossTabReconcileInFlight = (async () => {
    // Close current ES + reset bootstrap singleton up front; the snapshot
    // fetch + URL update happen in the quiet window between old-stream
    // close and new-stream open, mirroring `reBootstrap`'s ordering
    // (state ready BEFORE the live stream starts delivering).
    bootstrapPromise = null;
    closeCurrentEventSource();

    try {
      const url = new URL(window.location.href);
      url.searchParams.set('session', id);
      history.replaceState({}, '', url.toString());
    } catch {
      // history API unavailable — degrade gracefully (store id + ES still
      // rotated; URL persistence skipped).
    }

    try {
      const snap = await apiGet(`/sim/${encodeURIComponent(id)}`);
      useStore.getState().applySimSnapshot(snap);
      useStore.getState().setSessionId(id);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[risk-engine] cross-tab snapshot fetch failed:', err);
      // If the snapshot fetch 410s, the broadcasting tab raced ahead and
      // the id we just adopted is already stale. Fall back to a fresh
      // local bootstrap; the broadcasting tab's later mint (if any) will
      // converge via the mintedAt watermark.
      if (err?.status === 410) {
        reBootstrap().catch((reErr) => {
          // eslint-disable-next-line no-console
          console.error('[risk-engine] cross-tab fallback reBootstrap failed:', reErr);
        });
        return;
      }
      // Non-410 error — still commit the adopted id so the subsequent ES
      // open is on the right session; the snapshot can be retried on the
      // next REST round-trip.
      useStore.getState().setSessionId(id);
    }

    // Reopen ES on the new id, re-attaching every registered handler.
    // No-op if registry is empty (no subscribers yet — unlikely on a tab
    // that received a cross-tab broadcast but defensive).
    openEventSourceFor(id);
  })();
  try { await crossTabReconcileInFlight; } finally { crossTabReconcileInFlight = null; }
}

// ── Test-only seams ────────────────────────────────────────────────────────

export function __resetSimulationBootstrapForTests() {
  resetBootstrap();
  closeCurrentEventSource();
  eventSourcePromise = null;
  for (const name of SSE_EVENT_NAMES) handlerRegistry[name].clear();
  // Slice 27 — wipe cross-tab state too so each spec starts from a clean
  // slate. The channel itself is closed (releasing the underlying browser
  // resource) AND nulled out so the next `ensureBroadcastChannel()` call
  // observes a fresh global BroadcastChannel (test specs install / restore
  // their own MockBroadcastChannel between cases).
  if (crossTabChannel) {
    try { crossTabChannel.close(); } catch { /* best-effort */ }
    crossTabChannel = null;
  }
  crossTabMintedAt = -Infinity;
  crossTabReconcileInFlight = null;
}
export function __bootstrapSessionForTests()         { return bootstrapSession(); }
export function __reBootstrapForTests()              { return reBootstrap(); }
export function __getCurrentEventSourceForTests()    { return currentEventSource; }
export function __getHandlerRegistryForTests()       { return handlerRegistry; }
export function __ensureBroadcastChannelForTests()   { return ensureBroadcastChannel(); }
export function __getCrossTabChannelForTests()       { return crossTabChannel; }
export function __getCrossTabMintedAtForTests()      { return crossTabMintedAt; }
export function __getCrossTabReconcileInFlightForTests() { return crossTabReconcileInFlight; }
