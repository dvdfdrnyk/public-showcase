// Phase C.4 (2026-05-21) — bootstrap + REST/snapshot smoke tests.
//
// Scope: covers the testable seams of useSimulation.js — the bootstrap
// singleton in `lib/sim/sessionBootstrap.js` (re-exported by
// `useSimulation.js`) + `applySimSnapshot` / `setSessionId` on the store.
// The hook itself (useEffect-bound EventSource attach + handlers) is NOT
// exercised here because vitest's default node env lacks DOM globals; that
// path lands in the manual smoke walkthrough (TESTING.md). The 410-retry
// wrapper logic lives in `lib/api/sim.test.js` (a separate file because
// these two test the inverse mock surfaces — bootstrap mocks client.js
// raw; wrapper tests mock client.js + sessionBootstrap.reBootstrap).
//
// vi.mock is hoisted above imports — the client.js stub below is what
// `lib/sim/sessionBootstrap.js` sees when it `import { apiGet, apiPost }
// from '../api/client.js'`. Bootstrap calls client.js directly (NOT
// `lib/api/sim.js`) to avoid recursive recovery loops (the wrappers in
// sim.js call reBootstrap on 410; if bootstrap went through them, a stale
// URL session would recurse).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('../lib/api/client.js', () => {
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

import { apiGet, apiPost } from '../lib/api/client.js';
import { useStore } from '../store/index.js';
import {
  __resetSimulationBootstrapForTests,
  __bootstrapSessionForTests,
} from './useSimulation.js';
import { startNewSession } from '../lib/sim/sessionBootstrap.js';

// Minimal ApiError shape matching lib/api/client.js's class. Tests only need
// `.status` for the 410 branch — every other field is informational.
class ApiError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

// ── Browser-globals harness ─────────────────────────────────────────────────
//
// The bootstrap touches `window.location.search` + `URLSearchParams` (Node
// has the latter natively) + `window.history.replaceState`. Node test env
// has none of `window` / `document` / `history`. We stub them on globalThis
// surgically so the bootstrap thinks it's running in a browser tab.

function installBrowserGlobals({ search = '' } = {}) {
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
  // Some code paths read `history` / `location` unqualified (resolved as
  // window.history / window.location in the browser).
  globalThis.history  = globalThis.window.history;
  globalThis.location = globalThis.window.location;
  return globalThis.window.history.replaceState;
}

function uninstallBrowserGlobals() {
  delete globalThis.window;
  delete globalThis.history;
  delete globalThis.location;
}

// ── Fixture ────────────────────────────────────────────────────────────────

function makeSnapshot(overrides = {}) {
  return {
    positions: overrides.positions ?? [{ _id: 1, ticker: 'AAPL', entryPrice: 100, shares: 10 }],
    params:    { speed: 1, simMode: 'forward', cash: 0, ...(overrides.params ?? {}) },
    sim:       { running: false, paused: false, tick: 0, week: 1, dayInWeek: 1, ...(overrides.sim ?? {}) },
    cache:     { mv: 1000, equityMV: 1000, ...(overrides.cache ?? {}) },
  };
}

// ── Test cases ─────────────────────────────────────────────────────────────

beforeEach(() => {
  __resetSimulationBootstrapForTests();
  useStore.setState((s) => {
    s.positions = [];
    s.sessionId = null;
  });
  apiGet.mockReset();
  apiPost.mockReset();
});

afterEach(() => {
  uninstallBrowserGlobals();
});

describe('bootstrapSession — URL query-param branch', () => {
  it('reads ?session=<uuid>, GETs /:id, applies snapshot, no POST', async () => {
    installBrowserGlobals({ search: 'session=abc-123' });
    const snap = makeSnapshot({ sim: { running: true, paused: false }, positions: [{ _id: 9, ticker: 'TSLA', entryPrice: 200, shares: 5 }] });
    apiGet.mockResolvedValueOnce(snap);

    const id = await __bootstrapSessionForTests();
    expect(id).toBe('abc-123');
    expect(apiGet).toHaveBeenCalledWith('/sim/abc-123');
    expect(apiPost).not.toHaveBeenCalled();

    const state = useStore.getState();
    expect(state.sessionId).toBe('abc-123');
    expect(state.sim.running).toBe(true);
    expect(state.positions).toEqual(snap.positions);
  });
});

describe('bootstrapSession — fresh POST branch', () => {
  it('with no URL session, POSTs /session, writes URL, GETs initial snapshot', async () => {
    const replaceState = installBrowserGlobals({ search: '' });
    apiPost.mockResolvedValueOnce({ id: 'fresh-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    const id = await __bootstrapSessionForTests();
    expect(id).toBe('fresh-uuid');
    expect(apiPost).toHaveBeenCalledWith('/sim/session', {});
    expect(apiGet).toHaveBeenCalledWith('/sim/fresh-uuid');
    expect(replaceState).toHaveBeenCalledOnce();
    const [, , nextHref] = replaceState.mock.calls[0];
    expect(nextHref).toContain('session=fresh-uuid');
    expect(useStore.getState().sessionId).toBe('fresh-uuid');
  });
});

describe('bootstrapSession — 410 fallback', () => {
  it('stale URL session → 410 → POST /session takes over', async () => {
    const replaceState = installBrowserGlobals({ search: 'session=stale-uuid' });
    apiGet
      .mockRejectedValueOnce(new ApiError('Session gone', { status: 410, code: 'SESSION_GONE' }))
      .mockResolvedValueOnce(makeSnapshot());
    apiPost.mockResolvedValueOnce({ id: 'new-uuid' });

    const id = await __bootstrapSessionForTests();
    expect(id).toBe('new-uuid');
    expect(apiGet).toHaveBeenNthCalledWith(1, '/sim/stale-uuid');
    expect(apiPost).toHaveBeenCalledWith('/sim/session', {});
    expect(apiGet).toHaveBeenNthCalledWith(2, '/sim/new-uuid');
    expect(replaceState).toHaveBeenCalledOnce();
    expect(useStore.getState().sessionId).toBe('new-uuid');
  });
});

describe('bootstrapSession — singleton behaviour', () => {
  it('two concurrent calls share one POST /session (StrictMode-safe)', async () => {
    installBrowserGlobals({ search: '' });
    apiPost.mockResolvedValueOnce({ id: 'singleton-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    const [a, b] = await Promise.all([
      __bootstrapSessionForTests(),
      __bootstrapSessionForTests(),
    ]);
    expect(a).toBe('singleton-uuid');
    expect(b).toBe('singleton-uuid');
    expect(apiPost).toHaveBeenCalledOnce();
  });

  it('cached id is reused without re-POSTing', async () => {
    installBrowserGlobals({ search: '' });
    apiPost.mockResolvedValueOnce({ id: 'first-uuid' });
    apiGet.mockResolvedValueOnce(makeSnapshot());

    await __bootstrapSessionForTests();
    expect(apiPost).toHaveBeenCalledOnce();

    // Second call — no new POST, returns same id.
    const id2 = await __bootstrapSessionForTests();
    expect(id2).toBe('first-uuid');
    expect(apiPost).toHaveBeenCalledOnce();
  });
});

describe('applySimSnapshot (store action)', () => {
  it('replaces positions wholesale, merges sim/params/cache, leaves UI fields untouched', () => {
    // Seed UI-only state.
    useStore.setState((s) => {
      s.sim.alertPopupOpen = true;       // UI-only (not in backend snapshot)
      s.params.portfolioName = 'Mine';   // UI-only
      s.cache.chartIds = { portfolio: 'pid' };  // UI-only
      s.positions = [{ _id: 99, ticker: 'OLD', entryPrice: 1, shares: 1 }];
    });
    useStore.getState().applySimSnapshot(makeSnapshot({
      sim:    { running: true,  paused: false, tick: 17 },
      params: { speed: 5, simMode: 'backtest', cash: 200 },
      cache:  { mv: 5000, equityMV: 4800 },
      positions: [{ _id: 1, ticker: 'NEW', entryPrice: 50, shares: 4 }],
    }));

    const state = useStore.getState();
    expect(state.sim.running).toBe(true);
    expect(state.sim.tick).toBe(17);
    expect(state.sim.alertPopupOpen).toBe(true);             // preserved
    expect(state.params.speed).toBe(5);
    expect(state.params.portfolioName).toBe('Mine');          // preserved
    expect(state.cache.mv).toBe(5000);
    expect(state.cache.chartIds).toEqual({ portfolio: 'pid' }); // preserved
    expect(state.positions).toHaveLength(1);
    expect(state.positions[0].ticker).toBe('NEW');
  });

  it('is a no-op when called with null', () => {
    useStore.setState((s) => { s.sim.tick = 42; });
    useStore.getState().applySimSnapshot(null);
    expect(useStore.getState().sim.tick).toBe(42);
  });
});

describe('setSessionId (store action)', () => {
  it('round-trips through the store', () => {
    expect(useStore.getState().sessionId).toBe(null);
    useStore.getState().setSessionId('test-uuid');
    expect(useStore.getState().sessionId).toBe('test-uuid');
    useStore.getState().setSessionId(null);
    expect(useStore.getState().sessionId).toBe(null);
  });
});

describe('startNewSession — header New Sim handler', () => {
  it('drops ?session=… from the URL and navigates to the clean URL', () => {
    installBrowserGlobals({ search: 'session=current-uuid&foo=bar' });
    const assignSpy = vi.fn();
    globalThis.window.location.assign = assignSpy;
    globalThis.location.assign = assignSpy;
    globalThis.fetch = vi.fn(() => Promise.resolve({ ok: true }));

    startNewSession();

    expect(assignSpy).toHaveBeenCalledOnce();
    const targetUrl = assignSpy.mock.calls[0][0];
    expect(targetUrl).not.toContain('session=');
    expect(targetUrl).toContain('foo=bar'); // other params preserved
  });

  it('on a URL with no ?session= param, still navigates (no-op delete)', () => {
    installBrowserGlobals({ search: '' });
    const assignSpy = vi.fn();
    globalThis.window.location.assign = assignSpy;
    globalThis.location.assign = assignSpy;
    globalThis.fetch = vi.fn(() => Promise.resolve({ ok: true }));

    startNewSession();

    expect(assignSpy).toHaveBeenCalledOnce();
    expect(assignSpy.mock.calls[0][0]).not.toContain('session=');
  });

  it('fires POST /:id/stop on the abandoned session before navigating', () => {
    installBrowserGlobals({ search: 'session=orphan-target' });
    globalThis.window.location.assign = vi.fn();
    globalThis.location.assign = globalThis.window.location.assign;
    const fetchSpy = vi.fn(() => Promise.resolve({ ok: true }));
    globalThis.fetch = fetchSpy;

    // Set the session id in the store (simulating an active session).
    useStore.getState().setSessionId('orphan-target');

    startNewSession();

    expect(fetchSpy).toHaveBeenCalledOnce();
    const [stopUrl, opts] = fetchSpy.mock.calls[0];
    expect(stopUrl).toBe('/api/sim/orphan-target/stop');
    expect(opts.method).toBe('POST');
    expect(opts.keepalive).toBe(true);
    expect(opts.body).toBe('{}');
  });

  it('skips the stop beacon if no session id is currently set', () => {
    installBrowserGlobals({ search: '' });
    globalThis.window.location.assign = vi.fn();
    globalThis.location.assign = globalThis.window.location.assign;
    const fetchSpy = vi.fn(() => Promise.resolve({ ok: true }));
    globalThis.fetch = fetchSpy;
    // No setSessionId — store.sessionId remains null from beforeEach.

    startNewSession();

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
