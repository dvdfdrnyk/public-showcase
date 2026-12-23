// metering.spec.ts — per-deal parse metering + the 5-min terminal-state surface
// (Plan 10-12, Task 1 — req 13b/13c; T-10-53/54/55). Runs in the FAST unit runner
// (jest.config.js roots include test/; testRegex excludes *.e2e-spec). No live DB:
// MeteringService is exercised against a Prisma double so the four guarantees are
// asserted directly without seeding/leaking rows.
//
// The acceptance bar (10-12 Task 1):
//   - recordParse then queryByDeal returns the recorded latency + a RESOURCE figure
//     (and NO dollar/cost field — req 13c, parsing is local);
//   - a deal whose parse_job is still in_progress past the 5-min visibility window reads
//     as a TERMINAL still-processing/timed-out indicator, never an indefinite in_progress
//     (req 13b — no infinite spinner);
//   - a thrown persist error does NOT propagate (fire-and-forget, T-10-53 — a metering
//     fault never blocks the parse/request hot path).
import { MeteringService, STILL_PROCESSING_BOUND_MS } from '../src/metering/metering.service';

/** A minimal Prisma double exposing only the parse_job delegate the meter touches. */
function makePrismaDouble(opts: {
  jobs?: Array<Record<string, unknown>>;
  updateThrows?: boolean;
} = {}) {
  const updateManyArgs: Array<Record<string, unknown>> = [];
  const findManyArgs: Array<Record<string, unknown>> = [];
  return {
    parseJob: {
      findMany: jest.fn((arg: Record<string, unknown>) => {
        findManyArgs.push(arg);
        return Promise.resolve(opts.jobs ?? []);
      }),
      updateMany: jest.fn((arg: Record<string, unknown>) => {
        updateManyArgs.push(arg);
        if (opts.updateThrows) return Promise.reject(new Error('db down'));
        return Promise.resolve({ count: 1 });
      }),
    },
    _updateManyArgs: updateManyArgs,
    _findManyArgs: findManyArgs,
  };
}

const ORG = 'org_aaaa1111';
const DEAL = 'deal_a0001';

describe('MeteringService — per-deal latency + resource (no dollar model) [Plan 10-12]', () => {
  it('recordParse then queryByDeal returns the recorded latency + a resource figure', async () => {
    // The completed parse_job the worker wrote (latency + resource on the row, req 13).
    const completedAt = new Date('2026-06-12T12:00:00Z');
    const prisma = makePrismaDouble({
      jobs: [
        {
          id: 'job_1',
          status: 'complete',
          latencyMs: 4200,
          resourceProxy: { peakRssMb: 312, pages: 6 },
          completedAt,
          visibleAt: null,
        },
      ],
    });
    const svc = new MeteringService(prisma as never);

    await svc.recordParse({ orgId: ORG, dealId: DEAL, latencyMs: 4200, resourceProxy: { peakRssMb: 312, pages: 6 } });
    const result = await svc.queryByDeal({ orgId: ORG, dealId: DEAL });

    expect(result.latencyMs).toBe(4200);
    expect(result.resourceProxy).toEqual({ peakRssMb: 312, pages: 6 });
    expect(result.completedAt).toEqual(completedAt);
    expect(result.status).toBe('complete');

    // queryByDeal is org-scoped: orgId + dealId are IN the WHERE clause (no cross-tenant leak).
    const where = prisma._findManyArgs[0].where as Record<string, unknown>;
    expect(where.orgId).toBe(ORG);
    expect(where.dealId).toBe(DEAL);
  });

  it('records NO dollar / cost model (resource proxy only — req 13c)', async () => {
    const prisma = makePrismaDouble({
      jobs: [{ id: 'job_1', status: 'complete', latencyMs: 1000, resourceProxy: { pages: 2 }, completedAt: new Date(), visibleAt: null }],
    });
    const svc = new MeteringService(prisma as never);
    await svc.recordParse({ orgId: ORG, dealId: DEAL, latencyMs: 1000, resourceProxy: { pages: 2 } });
    const result = await svc.queryByDeal({ orgId: ORG, dealId: DEAL });

    const keys = Object.keys(result as unknown as Record<string, unknown>);
    // No cost/dollar/billing/usd field anywhere on the surface (parsing is local — req 13c).
    expect(keys.join(',')).not.toMatch(/cost|dollar|usd|price|billing|charge/i);
    // The whole serialized result carries no money field either.
    expect(JSON.stringify(result)).not.toMatch(/"(cost|costUsd|simulatedCost|priceUsd|amountUsd)"/i);
  });

  it('a deal still in_progress past the 5-min window reads as a terminal still-processing indicator', async () => {
    // The worker leased this job > 5 min ago and never wrote a terminal state (a crashed
    // worker, the zombie case). visibleAt is in the PAST: the visibility window has elapsed.
    const stale = new Date(Date.now() - (STILL_PROCESSING_BOUND_MS + 60_000));
    const prisma = makePrismaDouble({
      jobs: [
        {
          id: 'job_1',
          status: 'in_progress',
          latencyMs: null,
          resourceProxy: null,
          completedAt: null,
          visibleAt: stale,
        },
      ],
    });
    const svc = new MeteringService(prisma as never);
    const result = await svc.queryByDeal({ orgId: ORG, dealId: DEAL });

    // NOT an indefinite in_progress — the read surfaces a terminal still-processing/timed-out
    // indicator so the FE never shows an infinite spinner (req 13b).
    expect(result.status).not.toBe('in_progress');
    expect(['timed_out', 'still_processing']).toContain(result.status);
    expect(result.timedOut).toBe(true);
  });

  it('a freshly in_progress deal (inside the window) still reads as in_progress (not timed out)', async () => {
    const fresh = new Date(Date.now() + 60_000); // lease still in the future
    const prisma = makePrismaDouble({
      jobs: [
        {
          id: 'job_1',
          status: 'in_progress',
          latencyMs: null,
          resourceProxy: null,
          completedAt: null,
          visibleAt: fresh,
        },
      ],
    });
    const svc = new MeteringService(prisma as never);
    const result = await svc.queryByDeal({ orgId: ORG, dealId: DEAL });

    expect(result.status).toBe('in_progress');
    expect(result.timedOut).toBe(false);
  });

  it('a thrown persist error does NOT propagate (fire-and-forget hot-path guard — T-10-53)', async () => {
    const prisma = makePrismaDouble({ updateThrows: true });
    const svc = new MeteringService(prisma as never);

    // recordParse must resolve cleanly even though the optional persist rejects: a metering
    // fault must never block the parse/request hot path.
    await expect(
      svc.recordParse({ orgId: ORG, dealId: DEAL, latencyMs: 100, resourceProxy: { pages: 1 } }),
    ).resolves.not.toThrow();

    // The in-memory accumulator still reflects the recorded parse (persist is best-effort only).
    const agg = svc.aggregate({ orgId: ORG, dealId: DEAL });
    expect(agg.count).toBe(1);
    expect(agg.totalLatencyMs).toBe(100);
  });

  it('aggregate accumulates latency across multiple recorded parses for a deal (per-deal metering)', async () => {
    const prisma = makePrismaDouble();
    const svc = new MeteringService(prisma as never);
    await svc.recordParse({ orgId: ORG, dealId: DEAL, latencyMs: 1000, resourceProxy: { pages: 2 } });
    await svc.recordParse({ orgId: ORG, dealId: DEAL, latencyMs: 2500, resourceProxy: { pages: 3 } });

    const agg = svc.aggregate({ orgId: ORG, dealId: DEAL });
    expect(agg.count).toBe(2);
    expect(agg.totalLatencyMs).toBe(3500);
    // The aggregate carries NO dollar/cost figure (req 13c).
    expect(JSON.stringify(agg)).not.toMatch(/cost|usd|dollar/i);
  });

  it('queryByDeal returns a not-found terminal shape for a deal with no parse_job rows', async () => {
    const prisma = makePrismaDouble({ jobs: [] });
    const svc = new MeteringService(prisma as never);
    const result = await svc.queryByDeal({ orgId: ORG, dealId: 'deal_none' });
    // No job: a defined, non-spinning terminal shape (status not_found), never null/undefined.
    expect(result.status).toBe('not_found');
    expect(result.timedOut).toBe(false);
    expect(result.latencyMs).toBeNull();
  });
});
