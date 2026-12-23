import { BadRequestException } from '@nestjs/common';
import { LiveSimService } from './live-sim.service';

// LiveSimService is a pure orchestrator over five injected collaborators, so we
// drive it with hand-rolled mocks (no Nest DI container needed) and assert the
// wiring: real holdings + market-data → engine positions → lifecycle calls, the
// userId↔session map, single-active preemption, the denial gate, and speed
// normalization.

interface FakeDraft {
  positions: any[];
  params: { cash: number; speed: number; rho: number };
  sim: Record<string, any>;
  cache: Record<string, any>;
}

interface TickerFixture {
  drift: number;
  vol: number;
  lastClose: number;
  logReturns: number[];
}

const TICKERS: Record<string, TickerFixture> = {
  KO: { drift: 0.13, vol: 0.16, lastClose: 78.76, logReturns: [0.01, -0.02] },
  MSFT: { drift: 0.02, vol: 0.25, lastClose: 427.34, logReturns: [0.03, 0.01] },
};

function makeSimMock() {
  const drafts = new Map<string, FakeDraft>();
  let counter = 0;

  // Capture the day_boundary subscriptions + their unsubscribe fns so tests can
  // fire a boundary and assert teardown (S2-2 verdict emission).
  const dayBoundaryHandlers: Array<(data?: any) => void> = [];
  const unsubs: jest.Mock[] = [];

  const sessionStore = {
    withSession: jest.fn((id: string, cb: (draft: FakeDraft) => void) => {
      cb(drafts.get(id)!);
    }),
    on: jest.fn((_id: string, event: string, fn: (data: any) => void) => {
      if (event === 'day_boundary') dayBoundaryHandlers.push(fn);
      const unsub = jest.fn();
      unsubs.push(unsub);
      return unsub;
    }),
    emit: jest.fn(),
  };

  const sim = {
    sessionStore,
    // Mirror the real createSession: mint an id + seed the initial shape.
    createSession: jest.fn((): string => {
      const id = `sess-${++counter}`;
      drafts.set(id, {
        positions: [],
        params: { cash: 0, speed: 1, rho: 0.3 },
        sim: { running: false },
        cache: {},
      });
      return id;
    }),
    getSession: jest.fn(),
    start: jest.fn(() => ({ ok: true, seed: 42 })),
    startDriver: jest.fn(),
    rescheduleDriver: jest.fn(() => true),
    stop: jest.fn(),
    stopDriver: jest.fn(),
  };

  return { sim, drafts, dayBoundaryHandlers, unsubs };
}

function makeDeps(overrides: {
  findLatest?: any;
  holdings?: Array<{ symbol: string; quantity: number; marketValue: number }>;
  cashValue?: number;
} = {}) {
  const { sim, drafts, dayBoundaryHandlers, unsubs } = makeSimMock();

  const riskEngine = {
    findLatest: jest.fn(async () => overrides.findLatest ?? null),
  };
  const inputAdapter = {
    buildInput: jest.fn(async () => ({
      input: {
        holdings: overrides.holdings ?? [
          { symbol: 'KO', quantity: 190, marketValue: 14_964 },
          { symbol: 'MSFT', quantity: 49, marketValue: 20_939 },
        ],
      },
    })),
  };
  const marketData = {
    getTicker: jest.fn(async (sym: string) => TICKERS[sym]),
  };
  const portfolio = {
    getSummary: jest.fn(async () => ({
      cashValue: overrides.cashValue ?? 1_000,
      totalValue: 36_904,
      activeItemCount: 1,
    })),
  };

  // Constructor order: (sim, inputAdapter, riskEngine, marketData, portfolio).
  const service = new LiveSimService(
    sim as any,
    inputAdapter as any,
    riskEngine as any,
    marketData as any,
    portfolio as any,
  );

  return {
    service,
    sim,
    drafts,
    dayBoundaryHandlers,
    unsubs,
    riskEngine,
    inputAdapter,
    marketData,
    portfolio,
  };
}

// Drive a day_boundary: stub the next getSession snapshot (advanced day +
// populated credit cache), then invoke the captured handler.
function fireBoundary(
  sim: any,
  handler: () => void,
  cache: { mv: number; equityMV?: number; adjustedLTV: number | null },
  simState: { day: number; _lastCreditRaw: number | null; smoothedCredit?: number | null },
) {
  (sim.getSession as jest.Mock).mockReturnValue({
    sim: { prices: [80, 430], ...simState },
    cache: { blendedLTV: 0.35, ...cache },
    params: { speed: 100 },
  });
  handler();
}

describe('LiveSimService', () => {
  describe('startForUser — happy path', () => {
    it('builds engine positions from real holdings + market data and runs the lifecycle', async () => {
      const { service, sim, drafts } = makeDeps();

      const res = await service.startForUser('user-1', 50);

      // createSession → withSession → start → startDriver, in order.
      expect(sim.createSession).toHaveBeenCalledTimes(1);
      expect(sim.start).toHaveBeenCalledTimes(1);
      expect(sim.startDriver).toHaveBeenCalledWith(res.sessionId, 50);

      // Positions written to the session draft carry the full engine field set.
      const draft = drafts.get(res.sessionId)!;
      expect(draft.positions).toEqual([
        { _id: 1, ticker: 'KO', symbol: 'KO', name: 'KO', shares: 190, entryPrice: 78.76, drift: 0.13, vol: 0.16 },
        { _id: 2, ticker: 'MSFT', symbol: 'MSFT', name: 'MSFT', shares: 49, entryPrice: 427.34, drift: 0.02, vol: 0.25 },
      ]);
      expect(draft.params.cash).toBe(1_000);
      expect(draft.params.speed).toBe(50);

      // Returned summary: startEquityMV = Σ entryPrice×shares; +cash = total.
      expect(res.startEquityMV).toBeCloseTo(190 * 78.76 + 49 * 427.34, 2);
      expect(res.startTotalMV).toBeCloseTo(res.startEquityMV + 1_000, 2);
      expect(res.seed).toBe(42);

      // The session is keyed to the user.
      expect(service.sessionIdFor('user-1')).toBe(res.sessionId);
      expect(service.activeUser()).toBe('user-1');
    });

    it('passes a ticker-keyed getLogReturns lookup into start (real corr matrix)', async () => {
      const { service, sim } = makeDeps();
      await service.startForUser('user-1');

      const startOpts = (sim.start as jest.Mock).mock.calls[0][1];
      const getLogReturns = startOpts.getLogReturns as (t: string) => number[] | null;
      expect(getLogReturns('KO')).toEqual([0.01, -0.02]);
      expect(getLogReturns('MSFT')).toEqual([0.03, 0.01]);
      expect(getLogReturns('UNKNOWN')).toBeNull();
    });

    it('normalizes an unsupported speed to the default (10) and defaults when omitted', async () => {
      const { service, sim, drafts } = makeDeps();

      const a = await service.startForUser('user-1', 7); // 7 is not an allowed multiplier
      expect(drafts.get(a.sessionId)!.params.speed).toBe(10);
      expect(a.speed).toBe(10);

      const b = await service.startForUser('user-2'); // omitted → default
      expect(b.speed).toBe(10);
      expect(sim.startDriver).toHaveBeenLastCalledWith(b.sessionId, 10);
    });
  });

  describe('startForUser — refusals', () => {
    it('rejects a denied account (eligibility_hard_reject) before creating a session', async () => {
      const { service, sim, riskEngine } = makeDeps({
        findLatest: { reasonCodes: ['eligibility_hard_reject', 'naked_short_call'] },
      });

      await expect(service.startForUser('demo-ineligible')).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.startForUser('demo-ineligible')).rejects.toThrow(/denied/);
      expect(riskEngine.findLatest).toHaveBeenCalledWith('demo-ineligible');
      expect(sim.createSession).not.toHaveBeenCalled();
    });

    it('allows an eligible verdict (no denial reason code) through', async () => {
      const { service, sim } = makeDeps({
        findLatest: { reasonCodes: ['engine_v1_blended_ltv', 'plaid_connected'] },
      });
      await service.startForUser('user-1');
      expect(sim.createSession).toHaveBeenCalledTimes(1);
    });

    it('rejects an account with no priceable holdings (unconnected / fully excluded)', async () => {
      const { service, sim } = makeDeps({ holdings: [] });
      await expect(service.startForUser('demo-unconnected')).rejects.toThrow(
        /no priceable holdings/,
      );
      expect(sim.createSession).not.toHaveBeenCalled();
    });
  });

  describe('single-active scope (PRNG caveat)', () => {
    it('preempts every other live session when a new one starts', async () => {
      const { service, sim } = makeDeps();

      const a = await service.startForUser('user-A');
      const b = await service.startForUser('user-B');

      // Starting B stopped A's session (driver + sim) and dropped it from the map.
      expect(sim.stopDriver).toHaveBeenCalledWith(a.sessionId);
      expect(sim.stop).toHaveBeenCalledWith(a.sessionId);
      expect(service.sessionIdFor('user-A')).toBeNull();
      expect(service.sessionIdFor('user-B')).toBe(b.sessionId);
      expect(service.activeUser()).toBe('user-B');
    });
  });

  describe('stopForUser', () => {
    it('stops + forgets a running sim and is idempotent', async () => {
      const { service, sim } = makeDeps();
      const a = await service.startForUser('user-1');

      expect(service.stopForUser('user-1')).toBe(true);
      expect(sim.stopDriver).toHaveBeenCalledWith(a.sessionId);
      expect(sim.stop).toHaveBeenCalledWith(a.sessionId);
      expect(service.sessionIdFor('user-1')).toBeNull();

      // Second stop: nothing to do.
      expect(service.stopForUser('user-1')).toBe(false);
    });

    it('returns false for a user with no live sim', () => {
      const { service } = makeDeps();
      expect(service.stopForUser('nobody')).toBe(false);
    });
  });

  describe('snapshotFor', () => {
    it('returns a trimmed snapshot of the active session', async () => {
      const { service, sim } = makeDeps();
      const a = await service.startForUser('user-1', 20);

      sim.getSession.mockReturnValueOnce({
        sim: { running: true, day: 2, tick: 137, prices: [80.1, 430.2] },
        params: { speed: 20 },
        cache: { mv: 36_500, equityMV: 35_500, adjustedLTV: 0.31, blendedLTV: 0.34 },
      });

      const snap = service.snapshotFor('user-1')!;
      expect(snap).toMatchObject({
        userId: 'user-1',
        sessionId: a.sessionId,
        running: true,
        day: 2,
        tick: 137,
        speed: 20,
        mv: 36_500,
        equityMV: 35_500,
        adjustedLTV: 0.31,
        blendedLTV: 0.34,
        prices: [80.1, 430.2],
      });
    });

    it('returns null when the user has no live sim', () => {
      const { service } = makeDeps();
      expect(service.snapshotFor('nobody')).toBeNull();
    });
  });

  describe('verdict-per-sim-day (S2-2)', () => {
    it('attaches a day_boundary listener on start', async () => {
      const { service, dayBoundaryHandlers } = makeDeps();
      await service.startForUser('user-1', 100);
      expect(dayBoundaryHandlers).toHaveLength(1);
    });

    it('maps the credit cache to a verdict frame, accumulates + emits it', async () => {
      const { service, sim, dayBoundaryHandlers } = makeDeps();
      const a = await service.startForUser('user-1', 100);

      fireBoundary(
        sim,
        dayBoundaryHandlers[0],
        { mv: 36_500, equityMV: 35_500, adjustedLTV: 0.32 },
        { day: 2, _lastCreditRaw: 18_000, smoothedCredit: 17_500 },
      );

      const fwd = service.getForward('user-1');
      expect(fwd).toHaveLength(1);
      expect(fwd[0]).toMatchObject({
        day: 2,
        mv: 36_500,
        equityMV: 35_500,
        creditLimit: 18_000, // clampCreditLimit(18000) — floor-only, no upper cap
        smoothedCreditLimit: 17_500,
        ltv: 0.32,
        aprTier: 'connected_12pct',
        aprBps: 1200,
      });
      expect(typeof fwd[0].simDate).toBe('string');
      expect(sim.sessionStore.emit).toHaveBeenCalledWith(a.sessionId, 'verdict', fwd[0]);
      expect(service.latestVerdict('user-1')).toEqual(fwd[0]);
    });

    it('floors the per-day credit at 1000 with no upper cap', async () => {
      const { service, sim, dayBoundaryHandlers } = makeDeps();
      await service.startForUser('user-1', 100);

      fireBoundary(
        sim,
        dayBoundaryHandlers[0],
        { mv: 5_000_000, adjustedLTV: 0.1 },
        { day: 3, _lastCreditRaw: 300_000, smoothedCredit: 280_000 },
      );
      expect(service.latestVerdict('user-1')).toMatchObject({
        creditLimit: 300_000, // raw passes through — no upper cap
        smoothedCreditLimit: 280_000,
      });
    });

    it('skips a frame before the credit pipeline has produced a number', async () => {
      const { service, sim, dayBoundaryHandlers } = makeDeps();
      await service.startForUser('user-1', 100);

      fireBoundary(
        sim,
        dayBoundaryHandlers[0],
        { mv: 36_500, adjustedLTV: null },
        { day: 1, _lastCreditRaw: null },
      );
      expect(service.getForward('user-1')).toHaveLength(0);
      expect(sim.sessionStore.emit).not.toHaveBeenCalled();
    });

    it('reflects the forward count + latest verdict in the snapshot', async () => {
      const { service, sim, dayBoundaryHandlers } = makeDeps();
      await service.startForUser('user-1', 100);
      fireBoundary(
        sim,
        dayBoundaryHandlers[0],
        { mv: 36_500, adjustedLTV: 0.3 },
        { day: 2, _lastCreditRaw: 12_000, smoothedCredit: 12_000 },
      );

      sim.getSession.mockReturnValueOnce({
        sim: { running: true, day: 2, tick: 0, prices: [80, 430] },
        params: { speed: 100 },
        cache: { mv: 36_500, equityMV: 35_500, adjustedLTV: 0.3, blendedLTV: 0.33 },
      });
      const snap = service.snapshotFor('user-1')!;
      expect(snap.forwardCount).toBe(1);
      expect(snap.latestVerdict).toMatchObject({ day: 2, creditLimit: 12_000 });
    });

    it('tears down the subscription + clears the forward series on stop', async () => {
      const { service, sim, dayBoundaryHandlers, unsubs } = makeDeps();
      await service.startForUser('user-1', 100);
      fireBoundary(
        sim,
        dayBoundaryHandlers[0],
        { mv: 1_000, adjustedLTV: 0.2 },
        { day: 2, _lastCreditRaw: 5_000, smoothedCredit: 5_000 },
      );
      expect(service.getForward('user-1')).toHaveLength(1);

      service.stopForUser('user-1');
      expect(unsubs[0]).toHaveBeenCalled();
      expect(service.getForward('user-1')).toEqual([]);
      expect(service.latestVerdict('user-1')).toBeNull();
    });

    it('clears the preempted user forward series on single-active takeover', async () => {
      const { service, sim, dayBoundaryHandlers } = makeDeps();
      await service.startForUser('user-A', 100);
      fireBoundary(
        sim,
        dayBoundaryHandlers[0],
        { mv: 1_000, adjustedLTV: 0.2 },
        { day: 2, _lastCreditRaw: 5_000, smoothedCredit: 5_000 },
      );
      expect(service.getForward('user-A')).toHaveLength(1);

      await service.startForUser('user-B', 100); // preempts A
      expect(service.getForward('user-A')).toEqual([]);
    });
  });

  describe('mode + lifecycle (S2-4)', () => {
    it('isSimulated flips with start/stop', async () => {
      const { service } = makeDeps();
      expect(service.isSimulated('user-1')).toBe(false);
      await service.startForUser('user-1', 10);
      expect(service.isSimulated('user-1')).toBe(true);
      service.stopForUser('user-1');
      expect(service.isSimulated('user-1')).toBe(false);
    });

    it('setSpeed reschedules the driver + updates params.speed without restarting', async () => {
      const { service, sim, drafts } = makeDeps();
      const a = await service.startForUser('user-1', 10);
      sim.start.mockClear(); // prove no restart
      sim.createSession.mockClear();

      const res = service.setSpeed('user-1', 50);
      expect(res).toEqual({ changed: true, speed: 50 });
      expect(sim.rescheduleDriver).toHaveBeenCalledWith(a.sessionId, 50);
      expect(drafts.get(a.sessionId)!.params.speed).toBe(50);
      expect(sim.start).not.toHaveBeenCalled();
      expect(sim.createSession).not.toHaveBeenCalled();
    });

    it('setSpeed normalizes an invalid speed', async () => {
      const { service } = makeDeps();
      await service.startForUser('user-1', 10);
      expect(service.setSpeed('user-1', 7).speed).toBe(10);
    });

    it('setSpeed is a no-op when the user has no live sim', () => {
      const { service, sim } = makeDeps();
      expect(service.setSpeed('nobody', 50)).toEqual({ changed: false, speed: 50 });
      expect(sim.rescheduleDriver).not.toHaveBeenCalled();
    });

    it('listActive enumerates running sims with speed/day/forwardCount', async () => {
      const { service, sim, dayBoundaryHandlers } = makeDeps();
      expect(service.listActive()).toEqual([]);

      const a = await service.startForUser('user-1', 50);
      fireBoundary(
        sim,
        dayBoundaryHandlers[0],
        { mv: 36_500, adjustedLTV: 0.3 },
        { day: 2, _lastCreditRaw: 12_000, smoothedCredit: 12_000 },
      );
      (sim.getSession as jest.Mock).mockReturnValue({
        sim: { day: 2 },
        params: { speed: 50 },
        cache: {},
      });

      expect(service.listActive()).toEqual([
        { userId: 'user-1', sessionId: a.sessionId, speed: 50, day: 2, forwardCount: 1 },
      ]);
    });
  });

  describe('cardholderState (S2-3)', () => {
    it('reports inactive with an empty forward series when no sim is running', () => {
      const { service } = makeDeps();
      expect(service.cardholderState('nobody')).toEqual({
        active: false,
        sessionId: null,
        speed: null,
        day: null,
        latestVerdict: null,
        forward: [],
        intraday: [],
      });
    });

    it('reports active state + speed/day from the session + the forward series', async () => {
      const { service, sim, dayBoundaryHandlers } = makeDeps();
      const a = await service.startForUser('user-1', 50);
      fireBoundary(
        sim,
        dayBoundaryHandlers[0],
        { mv: 36_500, adjustedLTV: 0.3 },
        { day: 2, _lastCreditRaw: 12_000, smoothedCredit: 12_000 },
      );

      (sim.getSession as jest.Mock).mockReturnValue({
        sim: { day: 2, running: true },
        params: { speed: 50 },
        cache: {},
      });
      const state = service.cardholderState('user-1');
      expect(state).toMatchObject({ active: true, sessionId: a.sessionId, speed: 50, day: 2 });
      expect(state.forward).toHaveLength(1);
      expect(state.latestVerdict).toMatchObject({ day: 2, creditLimit: 12_000 });
    });
  });
});
