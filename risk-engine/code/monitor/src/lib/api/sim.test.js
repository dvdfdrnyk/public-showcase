// C.4 refinement (2026-05-21) — 410 SESSION_GONE auto-recovery wrapper.
//
// Scope: validates the `withRecovery` higher-order wrapper exported from
// `lib/api/sim.js`. The wrapper catches one 410 SESSION_GONE response from
// any session-scoped REST helper, calls `reBootstrap()` (mocked here for
// isolation), and retries the original call against the new session id.
//
// Non-410 errors propagate immediately. A second 410 (after recovery)
// propagates with the original SessionNotFoundError shape — the wrapper
// doesn't retry indefinitely.
//
// Bootstrap-singleton-level behaviour is exercised in `useSimulation.test.js`
// (which mocks `lib/api/client.js` directly). This file inverts the mock
// surface: mocks client.js raw to drive HTTP responses, AND mocks
// `lib/sim/sessionBootstrap.js` so `reBootstrap` is observable. The two
// test files validate the two halves of the recovery dance (bootstrap
// path + wrapper-driven recovery).

import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./client.js', () => {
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

vi.mock('../sim/sessionBootstrap.js', () => {
  return {
    reBootstrap: vi.fn(),
    bootstrapSession: vi.fn(),
    resetBootstrap: vi.fn(),
    __resetSimulationBootstrapForTests: vi.fn(),
    __bootstrapSessionForTests: vi.fn(),
    __reBootstrapForTests: vi.fn(),
  };
});

import { apiGet, apiPost } from './client.js';
import { reBootstrap } from '../sim/sessionBootstrap.js';
import * as simApi from './sim.js';

class ApiError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

beforeEach(() => {
  apiGet.mockReset();
  apiPost.mockReset();
  reBootstrap.mockReset();
});

describe('withRecovery — 410 SESSION_GONE retry path', () => {
  it('pause: 410 on stale id → reBootstrap → retry with new id → success', async () => {
    const snap = { sim: { running: false, paused: true }, params: {}, positions: [], cache: {} };
    apiPost
      .mockRejectedValueOnce(new ApiError('Session not found: stale', { status: 410, code: 'SESSION_GONE' }))
      .mockResolvedValueOnce(snap);
    reBootstrap.mockResolvedValueOnce('new-uuid');

    const result = await simApi.pause('stale');
    expect(result).toBe(snap);
    expect(apiPost).toHaveBeenNthCalledWith(1, '/sim/stale/pause', {});
    expect(reBootstrap).toHaveBeenCalledOnce();
    expect(apiPost).toHaveBeenNthCalledWith(2, '/sim/new-uuid/pause', {});
  });

  it('resume + reset + start + stop + step + getSession + setParams all auto-recover the same way', async () => {
    const snap = { sim: {}, params: {}, positions: [], cache: {} };
    const setups = [
      { fn: () => simApi.resume('old'),    method: apiPost, path: '/sim/old/resume', retryPath: '/sim/new/resume', body: {} },
      { fn: () => simApi.reset('old'),     method: apiPost, path: '/sim/old/reset',  retryPath: '/sim/new/reset',  body: {} },
      { fn: () => simApi.start('old', { seedInput: 42 }), method: apiPost, path: '/sim/old/start',  retryPath: '/sim/new/start',  body: { seedInput: 42 } },
      { fn: () => simApi.stop('old'),      method: apiPost, path: '/sim/old/stop',   retryPath: '/sim/new/stop',   body: {} },
      { fn: () => simApi.step('old'),      method: apiPost, path: '/sim/old/step',   retryPath: '/sim/new/step',   body: {} },
      { fn: () => simApi.setParams('old', { params: { speed: 5 } }), method: apiPost, path: '/sim/old/params', retryPath: '/sim/new/params', body: { params: { speed: 5 } } },
      { fn: () => simApi.getSession('old'),  method: apiGet,  path: '/sim/old', retryPath: '/sim/new' },
    ];

    for (const setup of setups) {
      apiPost.mockReset();
      apiGet.mockReset();
      reBootstrap.mockReset();
      setup.method
        .mockRejectedValueOnce(new ApiError('gone', { status: 410, code: 'SESSION_GONE' }))
        .mockResolvedValueOnce(snap);
      reBootstrap.mockResolvedValueOnce('new');

      const result = await setup.fn();
      expect(result).toBe(snap);
      expect(reBootstrap).toHaveBeenCalledOnce();
      if (setup.body !== undefined) {
        expect(setup.method).toHaveBeenNthCalledWith(1, setup.path,      setup.body);
        expect(setup.method).toHaveBeenNthCalledWith(2, setup.retryPath, setup.body);
      } else {
        expect(setup.method).toHaveBeenNthCalledWith(1, setup.path);
        expect(setup.method).toHaveBeenNthCalledWith(2, setup.retryPath);
      }
    }
  });
});

describe('withRecovery — non-410 errors propagate immediately', () => {
  it('400 NO_POSITIONS does not trigger reBootstrap', async () => {
    apiPost.mockRejectedValueOnce(new ApiError('Add positions first', { status: 400, code: 'NO_POSITIONS' }));
    await expect(simApi.start('sess-id', { seedInput: '' })).rejects.toMatchObject({
      status: 400,
      code:   'NO_POSITIONS',
    });
    expect(reBootstrap).not.toHaveBeenCalled();
    expect(apiPost).toHaveBeenCalledOnce();
  });

  it('500 network error does not trigger reBootstrap', async () => {
    apiPost.mockRejectedValueOnce(new ApiError('Internal error', { status: 500, code: 'UNKNOWN' }));
    await expect(simApi.pause('sess-id')).rejects.toMatchObject({ status: 500 });
    expect(reBootstrap).not.toHaveBeenCalled();
    expect(apiPost).toHaveBeenCalledOnce();
  });
});

describe('withRecovery — second 410 propagates without further recovery', () => {
  it('retry also 410 → throws SessionNotFoundError; no recursive reBootstrap', async () => {
    apiPost
      .mockRejectedValueOnce(new ApiError('gone-1', { status: 410, code: 'SESSION_GONE' }))
      .mockRejectedValueOnce(new ApiError('gone-2', { status: 410, code: 'SESSION_GONE' }));
    reBootstrap.mockResolvedValueOnce('new-uuid');

    await expect(simApi.pause('stale')).rejects.toMatchObject({
      status: 410,
      message: 'gone-2',
    });
    expect(reBootstrap).toHaveBeenCalledOnce();
    expect(apiPost).toHaveBeenCalledTimes(2);
  });
});

describe('createSession — NOT wrapped', () => {
  it('createSession never invokes reBootstrap (no session id to recover from)', async () => {
    apiPost.mockResolvedValueOnce({ id: 'fresh-uuid' });
    const result = await simApi.createSession();
    expect(result).toEqual({ id: 'fresh-uuid' });
    expect(reBootstrap).not.toHaveBeenCalled();
  });
});

describe('200 responses', () => {
  it('do not trigger reBootstrap', async () => {
    apiPost.mockResolvedValueOnce({ sim: { running: false, paused: true } });
    await simApi.pause('sess-id');
    expect(reBootstrap).not.toHaveBeenCalled();
    expect(apiPost).toHaveBeenCalledOnce();
  });
});

// 2026-06-18 reconstruction — the backend rebuilds per-position historical
// returns server-side at sim-start, so setParams drops the heavy per-position
// csvReturns/csvTimestamps from the /params request body (the 256 KB-cap 413
// unblock for 15+ position sims), EXCEPT in backtest mode where the replay
// engine consumes the caller-supplied series directly.
describe('setParams — strips per-position returns from the /params body', () => {
  it('drops csvReturns + csvTimestamps for a non-backtest sim, preserving every other field', async () => {
    apiPost.mockResolvedValueOnce({ sim: {}, params: {}, positions: [], cache: {} });
    const positions = [
      {
        _id: 1, ticker: 'AAPL', shares: 100, entryPrice: 50, vol: 0.2, drift: 0.08,
        csvReturns: [0.01, -0.02, 0.03], csvTimestamps: [1, 2, 3],
      },
    ];
    await simApi.setParams('s1', { positions, params: { rho: 0.3, simMode: 'mc' } });

    const [path, sentBody] = apiPost.mock.calls[0];
    expect(path).toBe('/sim/s1/params');
    expect(sentBody.positions).toHaveLength(1);
    expect(sentBody.positions[0]).not.toHaveProperty('csvReturns');
    expect(sentBody.positions[0]).not.toHaveProperty('csvTimestamps');
    expect(sentBody.positions[0]).toMatchObject({
      _id: 1, ticker: 'AAPL', shares: 100, entryPrice: 50, vol: 0.2, drift: 0.08,
    });
    expect(sentBody.params).toEqual({ rho: 0.3, simMode: 'mc' });
  });

  it('PRESERVES custom CSV-uploaded returns (csvUploaded:true) as a plain array', async () => {
    apiPost.mockResolvedValueOnce({ sim: {}, params: {}, positions: [], cache: {} });
    const positions = [
      // ticker-fetched: csvReturns + csvTimestamps, csvUploaded falsey → stripped
      { _id: 1, ticker: 'AAPL', shares: 10, csvReturns: [0.01, -0.02], csvTimestamps: [100, 200], csvUploaded: false },
      // custom CSV upload: csvUploaded:true → preserved
      { _id: 2, ticker: 'CUSTOM', shares: 5, csvReturns: Float64Array.from([0.03, -0.01, 0.04]), csvUploaded: true },
    ];
    await simApi.setParams('s1', { positions, params: { rho: 0.3, simMode: 'mc' } });

    const [, sentBody] = apiPost.mock.calls[0];
    // ticker-fetched stripped
    expect(sentBody.positions[0]).not.toHaveProperty('csvReturns');
    expect(sentBody.positions[0]).not.toHaveProperty('csvTimestamps');
    // custom upload preserved, sent as a plain JSON array (not a Float64Array)
    expect(Array.isArray(sentBody.positions[1].csvReturns)).toBe(true);
    expect(sentBody.positions[1].csvReturns).toEqual([0.03, -0.01, 0.04]);
    expect(sentBody.positions[1]).not.toHaveProperty('csvTimestamps');
    expect(sentBody.positions[1]).toMatchObject({ _id: 2, ticker: 'CUSTOM', shares: 5, csvUploaded: true });
  });

  it('STRIPS server-repopulated csvReturns (csvUploaded falsey, no csvTimestamps) — the re-run 413 fix', async () => {
    // After a /start, the backend repopulates ticker-fetched csvReturns server-side
    // (no csvTimestamps) and that round-trips into the store via applySimSnapshot.
    // On the NEXT run these MUST be stripped (csvUploaded is not true) or the body
    // blows the 256 KB cap (the reported pause/reset → run 413).
    apiPost.mockResolvedValueOnce({ sim: {}, params: {}, positions: [], cache: {} });
    const bigSeries = Array.from({ length: 500 }, (_, i) => (i % 7) * 1e-4);
    const positions = [
      { _id: 1, ticker: 'AAPL', shares: 10, csvReturns: bigSeries }, // no csvUploaded, no csvTimestamps
    ];
    await simApi.setParams('s1', { positions, params: { rho: 0.3, simMode: 'mc' } });

    const [, sentBody] = apiPost.mock.calls[0];
    expect(sentBody.positions[0]).not.toHaveProperty('csvReturns');
    expect(sentBody.positions[0]).not.toHaveProperty('csvTimestamps');
    expect(sentBody.positions[0]).toMatchObject({ _id: 1, ticker: 'AAPL', shares: 10 });
  });

  it('preserves csvReturns + csvTimestamps in backtest mode (replay engine needs them)', async () => {
    apiPost.mockResolvedValueOnce({ sim: {}, params: {}, positions: [], cache: {} });
    const positions = [
      { _id: 1, ticker: 'AAPL', shares: 100, csvReturns: [0.01, -0.02], csvTimestamps: [1, 2] },
    ];
    await simApi.setParams('s1', { positions, params: { simMode: 'backtest' } });

    const [, sentBody] = apiPost.mock.calls[0];
    expect(sentBody.positions[0]).toHaveProperty('csvReturns', [0.01, -0.02]);
    expect(sentBody.positions[0]).toHaveProperty('csvTimestamps', [1, 2]);
  });

  it('passes a params-only body through unchanged (no positions to strip)', async () => {
    apiPost.mockResolvedValueOnce({ sim: {}, params: {}, positions: [], cache: {} });
    await simApi.setParams('s1', { params: { speed: 5 } });
    expect(apiPost).toHaveBeenCalledWith('/sim/s1/params', { params: { speed: 5 } });
  });
});
