// Slice 26 (2026-05-27) — EventSource singleton lifecycle specs.
//
// Scope: covers the post-Slice-26 stream-coupling discipline in
// `sessionBootstrap.js`. The existing bootstrap-id specs (URL/POST paths,
// snapshot apply, 410 fallback) live in `hooks/useSimulation.test.js` for
// historical reasons (singleton was lifted out of useSimulation pre-C.4);
// keeping those there avoids re-shuffling test fixtures and the two files
// exercise inverse mock surfaces.
//
// What these specs lock in:
//   1. First `subscribeEventSource` kicks bootstrap + opens one EventSource
//      against `/api/sim/<id>/stream`.
//   2. Idempotent — repeated subscribes attach handlers to the same ES (no
//      duplicate stream opens).
//   3. **Regression anchor for the first-open render race (TODO § State +
//      engine extensions, hypothesis 5):** `reBootstrap()` closes the
//      current ES and opens a new one bound to the new session id; every
//      handler in the registry rides through the rotation. Without this,
//      withRecovery's 410 cascade left the EventSource bound to the old
//      session id forever (Slice 25 smoke session evidence).
//   4. StrictMode double-mount during the bootstrap window collapses to
//      one EventSource (singleton dedupes the in-flight bootstrap).
//   5. Handler unsubscribe removes the listener but leaves the underlying
//      stream open for other subscribers + future re-subscribes.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('../api/client.js', () => {
  const apiGet  = vi.fn();
  const apiPost = vi.fn();
  class ApiError extends Error {
    constructor(message, { status, code } = {}) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.code = code;
    }
  }
  return { apiGet, apiPost, apiPut: vi.fn(), apiDelete: vi.fn(), ApiError };
});

import { apiGet, apiPost } from '../api/client.js';
import { useStore } from '../../store/index.js';
import {
  subscribeEventSource,
  reBootstrap,
  __resetSimulationBootstrapForTests,
  __getCurrentEventSourceForTests,
  __ensureBroadcastChannelForTests,
  __getCrossTabChannelForTests,
  __getCrossTabMintedAtForTests,
  __setEventSourceImplForTests,
  __resetEventSourceImplForTests,
} from './sessionBootstrap.js';

// ── MockEventSource ─────────────────────────────────────────────────────────
//
// Models the native EventSource surface used by sessionBootstrap.js:
//   - constructor(url) — captures url
//   - addEventListener(name, handler) — per-name handler set
//   - removeEventListener(name, handler)
//   - close() — sets readyState to CLOSED + clears handlers
//   - onerror — assignable callback fired by simulateBackendClose()
//   - readyState — CONNECTING (0) / OPEN (1) / CLOSED (2)
//
// Test helpers:
//   - dispatch(name, payload) — fires handlers for `name` with {data: JSON}
//   - simulateBackendClose() — sets CLOSED + fires onerror (matches the
//     backend-evicted-session transition the production code branches on)
//   - MockEventSource.instances — accumulator across the test
//   - MockEventSource.reset() — clears the instances array between specs

class MockEventSource {
  static CONNECTING = 0;
  static OPEN       = 1;
  static CLOSED     = 2;
  static instances  = [];
  static reset()    { this.instances = []; }

  constructor(url) {
    this.url = url;
    this.readyState = MockEventSource.OPEN;
    this.onerror = null;
    this._listeners = Object.create(null);
    MockEventSource.instances.push(this);
  }
  addEventListener(name, handler) {
    if (!this._listeners[name]) this._listeners[name] = new Set();
    this._listeners[name].add(handler);
  }
  removeEventListener(name, handler) {
    this._listeners[name]?.delete(handler);
  }
  close() {
    this.readyState = MockEventSource.CLOSED;
    this._listeners = Object.create(null);
  }
  // Test-only.
  dispatch(name, payload) {
    const set = this._listeners[name];
    if (!set) return;
    const ev = { data: JSON.stringify(payload) };
    for (const handler of set) handler(ev);
  }
  simulateBackendClose() {
    this.readyState = MockEventSource.CLOSED;
    if (typeof this.onerror === 'function') this.onerror();
  }
}

// ── MockBroadcastChannel ────────────────────────────────────────────────────
//
// Slice 27 — models the BroadcastChannel surface used by sessionBootstrap.js:
//   - constructor(name) — captures name
//   - postMessage(data)  — fans out to every OTHER instance with the same name
//                         (BroadcastChannel does NOT deliver to the posting context)
//   - close()            — flags as closed; subsequent post is no-op
//   - onmessage          — assignable callback fired by sibling posts
//
// Test helpers:
//   - MockBroadcastChannel.instances — accumulator
//   - MockBroadcastChannel.reset()   — clears the accumulator between specs
//   - simulateReceive(data)          — pushes a message INTO this instance
//                                      as if a sibling tab had posted it
//                                      (bypasses self-filter so the spec
//                                       can drive the receive path directly).

class MockBroadcastChannel {
  static instances = [];
  static reset()   { this.instances = []; }

  constructor(name) {
    this.name = name;
    this.onmessage = null;
    this._closed = false;
    MockBroadcastChannel.instances.push(this);
  }
  postMessage(data) {
    if (this._closed) return;
    // Real BroadcastChannel: deliver to every OTHER instance with the same
    // name. Same-instance self-delivery does NOT happen — that's the
    // load-bearing spec guarantee Slice 27 relies on for self-filter.
    for (const other of MockBroadcastChannel.instances) {
      if (other === this || other._closed || other.name !== this.name) continue;
      if (typeof other.onmessage === 'function') {
        // Real implementation dispatches async via the event loop. Mirror
        // that by deferring through a microtask so consumer code that
        // awaits the next microtask after posting sees the receive.
        Promise.resolve().then(() => {
          if (other._closed) return;
          other.onmessage({ data });
        });
      }
    }
  }
  close() {
    this._closed = true;
    this.onmessage = null;
  }
  // Test-only — push a message as if from a sibling tab. Bypasses the
  // postMessage no-self-deliver filter so specs can drive the receive
  // path without spinning up a second instance.
  simulateReceive(data) {
    if (this._closed) return;
    if (typeof this.onmessage === 'function') this.onmessage({ data });
  }
}

// ── Browser-globals harness ─────────────────────────────────────────────────

function installBrowserGlobals({ search = '', broadcastChannel = MockBroadcastChannel } = {}) {
  let currentUrl = search ? `http://localhost/?${search.replace(/^\?/, '')}` : 'http://localhost/';

  globalThis.window = globalThis.window || {};
  globalThis.window.location = {
    get href()   { return currentUrl; },
    get search() { return search ? `?${search.replace(/^\?/, '')}` : ''; },
    set href(v)  { currentUrl = v; },
  };
  globalThis.window.history = {
    replaceState: vi.fn((_, __, nextUrl) => {
      if (typeof nextUrl === 'string') currentUrl = new URL(nextUrl, currentUrl).toString();
    }),
  };
  globalThis.history  = globalThis.window.history;
  globalThis.location = globalThis.window.location;
  // 08 REVIEW CR-01: the singleton now opens the sim stream via the injectable
  // `HeaderEventSource` impl (header-authenticated fetch reader) instead of the
  // native global `EventSource`. Inject the MockEventSource through the test
  // seam so these lifecycle specs drive the same surface (url / addEventListener
  // / close / onerror / readyState) without a real network reader. The global
  // assignment is retained as a harmless belt-and-suspenders for any code path
  // that still reads `globalThis.EventSource`.
  globalThis.EventSource = MockEventSource;
  __setEventSourceImplForTests(MockEventSource);
  if (broadcastChannel) {
    globalThis.BroadcastChannel = broadcastChannel;
  } else {
    delete globalThis.BroadcastChannel;
  }
}

function uninstallBrowserGlobals() {
  delete globalThis.window;
  delete globalThis.history;
  delete globalThis.location;
  delete globalThis.EventSource;
  delete globalThis.BroadcastChannel;
  __resetEventSourceImplForTests();
}

// ── Fixtures ────────────────────────────────────────────────────────────────

function makeSnapshot(overrides = {}) {
  return {
    positions: overrides.positions ?? [],
    params:    { speed: 1, simMode: 'forward', cash: 0, ...(overrides.params ?? {}) },
    sim:       { running: false, paused: false, tick: 0, week: 1, dayInWeek: 1, ...(overrides.sim ?? {}) },
    cache:     { mv: 1000, equityMV: 1000, ...(overrides.cache ?? {}) },
  };
}

// Drain microtasks. Repeated awaits because bootstrap awaits multiple times
// (POST → history → GET → applySimSnapshot → resolve), and openEventSourceFor
// fires from `bootstrapPromise.then` which is one more microtask hop.
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

// ── Specs ──────────────────────────────────────────────────────────────────

beforeEach(() => {
  installBrowserGlobals({ search: '' });
  __resetSimulationBootstrapForTests();
  MockEventSource.reset();
  MockBroadcastChannel.reset();
  useStore.setState((s) => {
    s.positions = [];
    s.sessionId = null;
  });
  apiGet.mockReset();
  apiPost.mockReset();
});

afterEach(() => {
  __resetSimulationBootstrapForTests();
  uninstallBrowserGlobals();
});

describe('subscribeEventSource — first subscribe opens stream', () => {
  it('opens one EventSource against /api/sim/<id>/stream after bootstrap completes', async () => {
    apiPost.mockResolvedValueOnce({ id: 'first-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    const onTick = vi.fn();
    const unsub = subscribeEventSource({ tick: onTick });
    await flush();

    expect(MockEventSource.instances).toHaveLength(1);
    expect(MockEventSource.instances[0].url).toBe('/api/sim/first-uuid/stream');
    expect(__getCurrentEventSourceForTests()).toBe(MockEventSource.instances[0]);

    // Handler is wired — dispatch fires it.
    MockEventSource.instances[0].dispatch('tick', { tick: 1 });
    expect(onTick).toHaveBeenCalledOnce();
    expect(JSON.parse(onTick.mock.calls[0][0].data)).toEqual({ tick: 1 });

    unsub();
  });

  it('delivers the first-run `lifecycle` frame to the registered handler (first-run subscription wiring)', async () => {
    // First-run double-trace fix (2026-06-17, issue #6) depends on the
    // `lifecycle: started` frame actually reaching useSimulation's lifecycle
    // handler on the VERY FIRST run's stream — that handler clears the
    // line-mode chart accumulator so the late-mounting PortfolioChart doesn't
    // rehydrate a stale prior-run baseline. This locks the subscription wiring:
    // a `lifecycle` frame dispatched on the first opened stream must invoke the
    // handler registered at first-subscribe (no missed first-run frame).
    apiPost.mockResolvedValueOnce({ id: 'first-run-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    const onLifecycle = vi.fn();
    const unsub = subscribeEventSource({ lifecycle: onLifecycle });
    await flush();

    expect(MockEventSource.instances).toHaveLength(1);
    expect(MockEventSource.instances[0].url).toBe('/api/sim/first-run-uuid/stream');

    // Backend `startSim` emits this frame synchronously on /start.
    MockEventSource.instances[0].dispatch('lifecycle', { event: 'started', seed: 7 });
    expect(onLifecycle).toHaveBeenCalledOnce();
    expect(JSON.parse(onLifecycle.mock.calls[0][0].data)).toEqual({ event: 'started', seed: 7 });

    unsub();
  });

  it('skips opening a stream when only no-op (non-function) handlers are passed', async () => {
    apiPost.mockResolvedValueOnce({ id: 'unused' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    // No SSE_EVENT_NAMES keys are present → attached.length === 0 → no bootstrap kick.
    const unsub = subscribeEventSource({});
    await flush();

    expect(MockEventSource.instances).toHaveLength(0);
    expect(apiPost).not.toHaveBeenCalled();
    unsub();
  });
});

describe('subscribeEventSource — idempotent re-subscribe', () => {
  it('re-subscribe after unsubscribe reuses the same ES (no duplicate stream open)', async () => {
    apiPost.mockResolvedValueOnce({ id: 'sticky-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    const handler1 = vi.fn();
    const unsub1 = subscribeEventSource({ tick: handler1 });
    await flush();
    expect(MockEventSource.instances).toHaveLength(1);
    const firstEs = MockEventSource.instances[0];

    unsub1();
    // ES stays open across registry-empty interval.
    expect(__getCurrentEventSourceForTests()).toBe(firstEs);
    expect(firstEs.readyState).toBe(MockEventSource.OPEN);

    const handler2 = vi.fn();
    const unsub2 = subscribeEventSource({ tick: handler2 });
    await flush();
    expect(MockEventSource.instances).toHaveLength(1); // still one ES
    expect(__getCurrentEventSourceForTests()).toBe(firstEs);

    firstEs.dispatch('tick', { tick: 2 });
    expect(handler1).not.toHaveBeenCalled(); // unsubbed
    expect(handler2).toHaveBeenCalledOnce();

    unsub2();
  });
});

describe('reBootstrap — stream rotation (Slice 26 regression anchor)', () => {
  it('closes old ES + opens new ES against new id + re-attaches handlers', async () => {
    // First bootstrap → first-uuid.
    apiPost.mockResolvedValueOnce({ id: 'first-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    const onTick = vi.fn();
    const onVar  = vi.fn();
    const unsub  = subscribeEventSource({ tick: onTick, var_update: onVar });
    await flush();

    expect(MockEventSource.instances).toHaveLength(1);
    const oldEs = MockEventSource.instances[0];
    expect(oldEs.url).toBe('/api/sim/first-uuid/stream');

    // Second bootstrap (rotation) → second-uuid. This is the regression
    // anchor — pre-Slice-26 the EventSource stayed bound to first-uuid
    // even after withRecovery → reBootstrap minted a new id.
    apiPost.mockResolvedValueOnce({ id: 'second-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    const newId = await reBootstrap();
    expect(newId).toBe('second-uuid');

    // Old ES is closed; new ES is bound to second-uuid.
    expect(oldEs.readyState).toBe(MockEventSource.CLOSED);
    expect(MockEventSource.instances).toHaveLength(2);
    const newEs = MockEventSource.instances[1];
    expect(newEs.url).toBe('/api/sim/second-uuid/stream');
    expect(__getCurrentEventSourceForTests()).toBe(newEs);

    // Handlers ride through the rotation — dispatch on the new ES fires
    // the originally-registered callbacks. Subscribers do NOT need to
    // re-subscribe across reBootstrap.
    newEs.dispatch('tick', { tick: 99 });
    newEs.dispatch('var_update', { cache: { mv: 2000 } });
    expect(onTick).toHaveBeenCalledOnce();
    expect(onVar).toHaveBeenCalledOnce();

    // Stale dispatch on the closed old ES is a no-op (close() cleared
    // its internal listener registry).
    oldEs.dispatch('tick', { tick: 100 });
    expect(onTick).toHaveBeenCalledOnce(); // unchanged

    unsub();
  });

  it('onerror CLOSED on the current ES triggers reBootstrap automatically', async () => {
    apiPost.mockResolvedValueOnce({ id: 'first-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    const onTick = vi.fn();
    const unsub = subscribeEventSource({ tick: onTick });
    await flush();

    const oldEs = MockEventSource.instances[0];
    expect(oldEs.url).toBe('/api/sim/first-uuid/stream');

    // Backend evicts the session → ES transitions to CLOSED + fires onerror.
    apiPost.mockResolvedValueOnce({ id: 'second-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());
    oldEs.simulateBackendClose();
    await flush();

    // Singleton's onerror branch should have called reBootstrap and
    // opened a new ES on second-uuid.
    expect(MockEventSource.instances).toHaveLength(2);
    expect(MockEventSource.instances[1].url).toBe('/api/sim/second-uuid/stream');
    expect(__getCurrentEventSourceForTests()).toBe(MockEventSource.instances[1]);

    unsub();
  });
});

describe('subscribeEventSource — StrictMode double-subscribe during bootstrap', () => {
  it('mount-1 + cleanup + mount-2 inside the bootstrap window opens exactly ONE stream', async () => {
    apiPost.mockResolvedValueOnce({ id: 'strict-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    const handler1 = vi.fn();
    const handler2 = vi.fn();

    // Mount 1.
    const unsub1 = subscribeEventSource({ tick: handler1 });
    // StrictMode cleanup before bootstrap resolves.
    unsub1();
    // Mount 2.
    const unsub2 = subscribeEventSource({ tick: handler2 });

    await flush();

    // Singleton dedupes the in-flight bootstrap; openEventSourceFor fires
    // once after the bootstrap resolves and reads the registry as it
    // stands at that moment (handler2 only).
    expect(MockEventSource.instances).toHaveLength(1);
    expect(MockEventSource.instances[0].url).toBe('/api/sim/strict-uuid/stream');

    MockEventSource.instances[0].dispatch('tick', { tick: 5 });
    expect(handler1).not.toHaveBeenCalled();
    expect(handler2).toHaveBeenCalledOnce();

    unsub2();
  });
});

// ── Slice 27 specs ──────────────────────────────────────────────────────────
//
// Cross-tab session-rotation signaling via BroadcastChannel. The principle
// extends Slice 26's single-source-of-truth pattern (REST + SSE behind one
// singleton, one tab) to a second cross-context coordination channel
// (same-origin, multiple tabs). Bug class: Tab A "New Sim" mints id Y →
// `history.replaceState` updates Tab A's URL → Tab B still has stale
// `?session=X` → Tab B's next REST call 410s → Tab B mints id Z. Tabs
// silently bifurcate. Slice 27 broadcasts on mint; receivers adopt + ES
// rotate + URL replace + snapshot fetch.

describe('Slice 27 — broadcast emit on mint', () => {
  it('opens BroadcastChannel + posts session-rotation when bootstrapSession mints', async () => {
    apiPost.mockResolvedValueOnce({ id: 'mint-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    // No subscriber yet — exercise bootstrap directly through subscribeEventSource.
    const unsub = subscribeEventSource({ tick: vi.fn() });
    await flush();

    // BroadcastChannel singleton opened.
    expect(MockBroadcastChannel.instances).toHaveLength(1);
    expect(MockBroadcastChannel.instances[0].name).toBe('risk-engine-session');

    // crossTabMintedAt advanced past -Infinity (broadcast fired).
    expect(__getCrossTabMintedAtForTests()).toBeGreaterThan(-Infinity);

    unsub();
  });

  it('suppresses broadcast on adopt-existing path (URL session id GET succeeds)', async () => {
    // Reinstall with a URL query param so bootstrap takes the warm path.
    uninstallBrowserGlobals();
    installBrowserGlobals({ search: 'session=warm-uuid' });

    apiGet.mockResolvedValueOnce(makeSnapshot());

    const unsub = subscribeEventSource({ tick: vi.fn() });
    await flush();

    // BroadcastChannel was opened (defensive — receivers need to listen)
    // but no post should have been sent because URL adopt-existing
    // returned early before the mint branch.
    expect(MockBroadcastChannel.instances).toHaveLength(1);
    expect(__getCrossTabMintedAtForTests()).toBe(-Infinity);
    expect(apiPost).not.toHaveBeenCalled();

    unsub();
  });
});

describe('Slice 27 — broadcast receive triggers full rotation', () => {
  it('adopts new id + rotates ES + replaces URL + fetches snapshot on session-rotation message', async () => {
    apiPost.mockResolvedValueOnce({ id: 'tab-b-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    const onTick = vi.fn();
    const unsub = subscribeEventSource({ tick: onTick });
    await flush();

    expect(useStore.getState().sessionId).toBe('tab-b-uuid');
    expect(MockEventSource.instances).toHaveLength(1);
    const oldEs = MockEventSource.instances[0];
    expect(oldEs.url).toBe('/api/sim/tab-b-uuid/stream');

    // Simulate sibling tab posting a session-rotation with newer mintedAt.
    apiGet.mockResolvedValueOnce(makeSnapshot({ params: { speed: 5 } }));
    const channel = __getCrossTabChannelForTests();
    const newerMintedAt = Date.now() + 1000;
    channel.simulateReceive({ type: 'session-rotation', id: 'tab-a-uuid', mintedAt: newerMintedAt });

    await flush();

    // Store id swapped to broadcast id.
    expect(useStore.getState().sessionId).toBe('tab-a-uuid');
    // URL replaced.
    expect(globalThis.history.replaceState).toHaveBeenCalled();
    expect(globalThis.location.href).toContain('session=tab-a-uuid');
    // ES rotated.
    expect(oldEs.readyState).toBe(MockEventSource.CLOSED);
    expect(MockEventSource.instances).toHaveLength(2);
    expect(MockEventSource.instances[1].url).toBe('/api/sim/tab-a-uuid/stream');
    // Snapshot fetched (params.speed === 5 from the fixture above).
    expect(useStore.getState().params.speed).toBe(5);
    // Handlers ride through rotation.
    MockEventSource.instances[1].dispatch('tick', { tick: 42 });
    expect(onTick).toHaveBeenCalledOnce();

    unsub();
  });
});

describe('Slice 27 — receive race resolution', () => {
  it('ignores broadcasts with older mintedAt than the local watermark', async () => {
    apiPost.mockResolvedValueOnce({ id: 'local-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    const unsub = subscribeEventSource({ tick: vi.fn() });
    await flush();

    const localMintedAt = __getCrossTabMintedAtForTests();
    expect(localMintedAt).toBeGreaterThan(-Infinity);
    const oldEs = MockEventSource.instances[0];

    // Stale broadcast (older mintedAt).
    const channel = __getCrossTabChannelForTests();
    channel.simulateReceive({
      type: 'session-rotation',
      id: 'stale-uuid',
      mintedAt: localMintedAt - 5000,
    });
    await flush();

    // Nothing changed — store id, ES, snapshot all untouched.
    expect(useStore.getState().sessionId).toBe('local-uuid');
    expect(oldEs.readyState).toBe(MockEventSource.OPEN);
    expect(MockEventSource.instances).toHaveLength(1);
    expect(apiGet).toHaveBeenCalledTimes(1); // only the initial bootstrap GET

    unsub();
  });

  it('ignores broadcasts whose id matches the current sessionId (idempotent)', async () => {
    apiPost.mockResolvedValueOnce({ id: 'same-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    const unsub = subscribeEventSource({ tick: vi.fn() });
    await flush();

    const channel = __getCrossTabChannelForTests();
    const initialEs = MockEventSource.instances[0];

    channel.simulateReceive({
      type: 'session-rotation',
      id: 'same-uuid', // matches current
      mintedAt: Date.now() + 1000,
    });
    await flush();

    // No rotation — ES untouched, no second GET.
    expect(MockEventSource.instances).toHaveLength(1);
    expect(__getCurrentEventSourceForTests()).toBe(initialEs);
    expect(apiGet).toHaveBeenCalledTimes(1);

    unsub();
  });

  it('ignores non-session-rotation messages (defensive against future protocol additions)', async () => {
    apiPost.mockResolvedValueOnce({ id: 'unrelated-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    const unsub = subscribeEventSource({ tick: vi.fn() });
    await flush();

    const watermark = __getCrossTabMintedAtForTests();
    const channel = __getCrossTabChannelForTests();

    // Wrong type.
    channel.simulateReceive({ type: 'something-else', id: 'x', mintedAt: Date.now() + 1000 });
    await flush();
    expect(__getCrossTabMintedAtForTests()).toBe(watermark);

    // Missing fields.
    channel.simulateReceive({ type: 'session-rotation', mintedAt: Date.now() + 1000 });
    await flush();
    channel.simulateReceive({ type: 'session-rotation', id: 'x' });
    await flush();
    expect(__getCrossTabMintedAtForTests()).toBe(watermark);

    // Null / undefined payload.
    channel.simulateReceive(null);
    await flush();
    expect(__getCrossTabMintedAtForTests()).toBe(watermark);

    expect(useStore.getState().sessionId).toBe('unrelated-uuid');

    unsub();
  });
});

describe('Slice 27 — BroadcastChannel unavailable (defensive)', () => {
  it('degrades to no-op when BroadcastChannel is undefined (SSR / old env)', async () => {
    // Reinstall globals without BroadcastChannel.
    uninstallBrowserGlobals();
    installBrowserGlobals({ search: '', broadcastChannel: null });

    apiPost.mockResolvedValueOnce({ id: 'no-bc-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    const unsub = subscribeEventSource({ tick: vi.fn() });
    await flush();

    // Bootstrap still completes — single-tab session works without BC.
    expect(useStore.getState().sessionId).toBe('no-bc-uuid');
    expect(MockEventSource.instances).toHaveLength(1);
    // No channel opened.
    expect(__getCrossTabChannelForTests()).toBeNull();
    // No instances tracked (MockBroadcastChannel wasn't even installed).
    expect(MockBroadcastChannel.instances).toHaveLength(0);

    unsub();
  });
});

describe('Slice 27 — ensureBroadcastChannel idempotence', () => {
  it('repeated calls reuse the same BroadcastChannel instance', async () => {
    apiPost.mockResolvedValueOnce({ id: 'idem-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    // First touch — open channel.
    const first = __ensureBroadcastChannelForTests();
    expect(first).not.toBeNull();
    expect(MockBroadcastChannel.instances).toHaveLength(1);

    // Repeated calls — same instance.
    expect(__ensureBroadcastChannelForTests()).toBe(first);
    expect(__ensureBroadcastChannelForTests()).toBe(first);
    expect(MockBroadcastChannel.instances).toHaveLength(1);

    // Subsequent bootstrap should also reuse the same channel.
    const unsub = subscribeEventSource({ tick: vi.fn() });
    await flush();
    expect(MockBroadcastChannel.instances).toHaveLength(1);
    expect(__getCrossTabChannelForTests()).toBe(first);

    unsub();
  });
});

describe('Slice 27 — handler registry rides through cross-tab rotation', () => {
  it('post-rotation ES has every original handler attached + dispatches fire on new ES', async () => {
    apiPost.mockResolvedValueOnce({ id: 'orig-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    const onTick = vi.fn();
    const onVar  = vi.fn();
    const onConc = vi.fn();
    const unsub = subscribeEventSource({
      tick: onTick,
      var_update: onVar,
      conc_update: onConc,
    });
    await flush();

    expect(MockEventSource.instances).toHaveLength(1);

    // Cross-tab rotation.
    apiGet.mockResolvedValueOnce(makeSnapshot());
    const channel = __getCrossTabChannelForTests();
    channel.simulateReceive({
      type: 'session-rotation',
      id: 'rotated-uuid',
      mintedAt: Date.now() + 1000,
    });
    await flush();

    expect(MockEventSource.instances).toHaveLength(2);
    const newEs = MockEventSource.instances[1];
    expect(newEs.url).toBe('/api/sim/rotated-uuid/stream');

    // Every handler from the registry rides through — subscribers never
    // had to re-subscribe.
    newEs.dispatch('tick', { tick: 1 });
    newEs.dispatch('var_update', { cache: { mv: 99 } });
    newEs.dispatch('conc_update', { cache: { hhi: 0.5 } });
    expect(onTick).toHaveBeenCalledOnce();
    expect(onVar).toHaveBeenCalledOnce();
    expect(onConc).toHaveBeenCalledOnce();

    unsub();
  });
});

describe('Slice 27 — local mint after a cross-tab receive', () => {
  it('local reBootstrap broadcasts even after the tab adopted a cross-tab id', async () => {
    // Tab B initial bootstrap.
    apiPost.mockResolvedValueOnce({ id: 'tab-b-initial' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    const unsub = subscribeEventSource({ tick: vi.fn() });
    await flush();

    expect(useStore.getState().sessionId).toBe('tab-b-initial');

    // Tab A broadcasts a rotation; Tab B adopts.
    apiGet.mockResolvedValueOnce(makeSnapshot());
    const channel = __getCrossTabChannelForTests();
    channel.simulateReceive({
      type: 'session-rotation',
      id: 'from-tab-a',
      mintedAt: Date.now() + 1000,
    });
    await flush();
    expect(useStore.getState().sessionId).toBe('from-tab-a');

    // Now Tab B's withRecovery triggers its own reBootstrap (e.g. backend
    // restart killed the adopted session).
    apiPost.mockResolvedValueOnce({ id: 'tab-b-self-mint' });
    apiGet.mockResolvedValueOnce(makeSnapshot());
    const watermarkBeforeMint = __getCrossTabMintedAtForTests();

    const newId = await reBootstrap();
    expect(newId).toBe('tab-b-self-mint');

    // mintedAt advanced — broadcast fired.
    expect(__getCrossTabMintedAtForTests()).toBeGreaterThan(watermarkBeforeMint);
    expect(useStore.getState().sessionId).toBe('tab-b-self-mint');

    unsub();
  });
});
