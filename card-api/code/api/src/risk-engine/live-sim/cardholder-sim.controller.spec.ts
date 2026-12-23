import { CardholderSimController } from './cardholder-sim.controller';

function frame(day: number) {
  return {
    day,
    simDate: `2026-06-0${day}`,
    mv: 60_000,
    equityMV: 60_000,
    creditLimit: 16_000,
    smoothedCreditLimit: 16_100,
    ltv: 0.3,
    aprTier: 'connected_12pct',
    aprBps: 1200,
  };
}

function makeLiveSim(over: { sessionId?: string | null; forward?: any[]; intraday?: any[] } = {}) {
  const verdictHandlers: Array<(d: any) => void> = [];
  const lifecycleHandlers: Array<(d: any) => void> = [];
  const intradayHandlers: Array<(d: any) => void> = [];
  const unsubs: jest.Mock[] = [];

  const liveSim = {
    cardholderState: jest.fn((userId: string) => ({
      active: over.sessionId != null,
      sessionId: over.sessionId ?? null,
      speed: 100,
      day: 3,
      latestVerdict: null,
      forward: over.forward ?? [],
      intraday: over.intraday ?? [],
      _userId: userId,
    })),
    sessionIdFor: jest.fn(() => over.sessionId ?? null),
    getForward: jest.fn(() => over.forward ?? []),
    getIntraday: jest.fn(() => over.intraday ?? []),
    onSessionEvent: jest.fn((_sid: string, event: string, fn: (d: any) => void) => {
      if (event === 'verdict') verdictHandlers.push(fn);
      if (event === 'lifecycle') lifecycleHandlers.push(fn);
      if (event === 'sim-intraday') intradayHandlers.push(fn);
      const unsub = jest.fn();
      unsubs.push(unsub);
      return unsub;
    }),
  };

  const controller = new CardholderSimController(liveSim as any);
  return { controller, liveSim, verdictHandlers, lifecycleHandlers, intradayHandlers, unsubs };
}

function subscribe(obs: any) {
  const events: any[] = [];
  let completed = false;
  const sub = obs.subscribe({
    next: (e: any) => events.push(e),
    complete: () => {
      completed = true;
    },
  });
  return { events, sub, isCompleted: () => completed };
}

describe('CardholderSimController', () => {
  describe('GET /portfolio/sim-state', () => {
    it('delegates to LiveSimService.cardholderState scoped to req.userId', () => {
      const { controller, liveSim } = makeLiveSim({ sessionId: 's1' });
      const res = controller.simState({ userId: 'user-1' } as any);
      expect(liveSim.cardholderState).toHaveBeenCalledWith('user-1');
      expect(res).toMatchObject({ active: true, sessionId: 's1' });
    });
  });

  describe('GET /portfolio/sim-stream', () => {
    it('emits sim_inactive + completes when the account has no live sim', () => {
      const { controller } = makeLiveSim({ sessionId: null });
      const { events, isCompleted } = subscribe(controller.simStream({ userId: 'user-1' } as any));
      expect(events).toEqual([{ type: 'sim_inactive', data: { active: false } }]);
      expect(isCompleted()).toBe(true);
    });

    it('replays the accumulated forward segment, then forwards live verdict frames', () => {
      const f1 = frame(2);
      const f2 = frame(3);
      const { controller, verdictHandlers } = makeLiveSim({ sessionId: 's1', forward: [f1, f2] });
      const { events } = subscribe(controller.simStream({ userId: 'user-1' } as any));

      // Replay first.
      expect(events).toEqual([
        { type: 'verdict', data: f1 },
        { type: 'verdict', data: f2 },
      ]);

      // Then a live frame.
      const f3 = frame(4);
      verdictHandlers[0](f3);
      expect(events[2]).toEqual({ type: 'verdict', data: f3 });
    });

    it('replays the intraday buffer, then forwards live sim-intraday frames (S3-5b)', () => {
      const p1 = {
        kind: 'intraday', day: 2, ts: '2026-06-05T13:30:00.000Z',
        mv: 60_100, equityMV: 60_100, creditLimit: 16_010, ltv: 0.3,
      };
      const { controller, intradayHandlers } = makeLiveSim({ sessionId: 's1', intraday: [p1] });
      const { events } = subscribe(controller.simStream({ userId: 'user-1' } as any));

      // Replayed buffer point on open.
      expect(events).toContainEqual({ type: 'sim-intraday', data: p1 });

      // Then a live intraday point.
      const p2 = {
        kind: 'intraday', day: 2, ts: '2026-06-05T14:00:00.000Z',
        mv: 60_250, equityMV: 60_250, creditLimit: 16_040, ltv: 0.3,
      };
      intradayHandlers[0](p2);
      expect(events).toContainEqual({ type: 'sim-intraday', data: p2 });
    });

    it('forwards a lifecycle frame and completes on stop', () => {
      const { controller, lifecycleHandlers } = makeLiveSim({ sessionId: 's1' });
      const { events, isCompleted } = subscribe(controller.simStream({ userId: 'user-1' } as any));

      lifecycleHandlers[0]({ event: 'stopped' });
      expect(events).toContainEqual({ type: 'lifecycle', data: { event: 'stopped' } });
      expect(isCompleted()).toBe(true);
    });

    it('unsubscribes from the session emitter on teardown', () => {
      const { controller, unsubs } = makeLiveSim({ sessionId: 's1' });
      const { sub } = subscribe(controller.simStream({ userId: 'user-1' } as any));
      sub.unsubscribe();
      expect(unsubs).toHaveLength(3); // verdict + sim-intraday + lifecycle
      for (const u of unsubs) expect(u).toHaveBeenCalled();
    });

    it('falls back to sim_inactive when the session is evicted mid-subscribe', () => {
      const { controller, liveSim } = makeLiveSim({ sessionId: 's1' });
      (liveSim.onSessionEvent as jest.Mock).mockImplementationOnce(() => {
        throw new Error('SessionNotFound');
      });
      const { events, isCompleted } = subscribe(controller.simStream({ userId: 'user-1' } as any));
      expect(events).toContainEqual({ type: 'sim_inactive', data: { active: false } });
      expect(isCompleted()).toBe(true);
    });
  });
});
