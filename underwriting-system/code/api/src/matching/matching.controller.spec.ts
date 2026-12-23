import { MatchingController } from './matching.controller';
import type { MatchingService, MatchRunView } from './matching.service';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuthPrincipal } from '../auth/current-user.decorator';

/**
 * MatchingController unit spec (Stream C — C1 POST return shape + C2 lazy auto-surface). Pure
 * controller logic: MatchingService / AuditService / PrismaService are mocked, but the REAL
 * toMatchesView mapping runs, so this asserts the exact wire shape the FE consumes. No DB, no
 * Nest DI — the controller is constructed directly. Runs in the fast `jest` runner (src/*.spec.ts).
 */

const USER: AuthPrincipal = { userId: 'u1', orgId: 'o1', role: 'admin' };

/** A representative engine run: one qualified lender (with capacity) + one disqualified lender. */
function makeRun(): MatchRunView {
  return {
    matchRunId: 'run_1',
    dealId: 'deal_1',
    results: [
      {
        lenderId: 'l1',
        lenderName: 'Alpha Capital',
        criteriaVersionId: 'v1',
        qualified: true,
        fitScore: 88,
        perCriterion: [{ criterion: 'revenue', headroom: 0.5, contribution: 10 }],
        knockoutReason: null,
        knockoutReasons: [],
        locked: false,
        unlockDate: null,
        perLenderCapacity: {
          supportableAdvance: 120_000,
          revenueHeadroom: 0.4,
          balanceHeadroom: 0.3,
          inputs: {},
        },
      },
      {
        lenderId: 'l2',
        lenderName: 'Beta Funding',
        criteriaVersionId: 'v2',
        qualified: false,
        fitScore: null,
        perCriterion: [],
        knockoutReason: 'Monthly revenue below $75k minimum',
        knockoutReasons: [],
        locked: false,
        unlockDate: null,
        perLenderCapacity: null,
      },
    ],
  } as unknown as MatchRunView;
}

describe('MatchingController (unit)', () => {
  let controller: MatchingController;
  let matching: { run: jest.Mock; latest: jest.Mock };
  let audit: { record: jest.Mock };
  let prisma: { scrubMetric: { count: jest.Mock }; parseJob: { count: jest.Mock } };

  beforeEach(() => {
    matching = { run: jest.fn(), latest: jest.fn() };
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    prisma = { scrubMetric: { count: jest.fn() }, parseJob: { count: jest.fn() } };
    controller = new MatchingController(
      matching as unknown as MatchingService,
      audit as unknown as AuditService,
      prisma as unknown as PrismaService,
    );
  });

  // ── C1: POST /deals/:id/match returns the FE MatchesView (NOT the engine-native run) ─────────
  describe('POST match()', () => {
    it('returns the { dealId, qualified, disqualified } MatchesView shape, not the raw run', async () => {
      matching.run.mockResolvedValue(makeRun());

      const res = await controller.match(USER, 'deal_1');

      expect(matching.run).toHaveBeenCalledWith({ orgId: 'o1', dealId: 'deal_1' });
      // MatchesView shape — split buckets, NOT the engine MatchRunView.
      expect(res).toHaveProperty('dealId', 'deal_1');
      expect(Array.isArray(res.qualified)).toBe(true);
      expect(Array.isArray(res.disqualified)).toBe(true);
      expect(res).not.toHaveProperty('results');
      expect(res).not.toHaveProperty('matchRunId');
      // The qualified/disqualified rows are the FE view rows (keyed by lenderName + reason). Assert
      // only the C-relevant fields (toMatchObject) — the per-criterion breakdown is Stream B's shape.
      expect(res.qualified[0].lenderName).toBe('Alpha Capital');
      expect(res.qualified[0].fitScore).toBe(88);
      expect(res.disqualified[0]).toMatchObject({
        lenderName: 'Beta Funding',
        reason: 'Monthly revenue below $75k minimum',
      });
    });

    it('writes exactly one `match` audit row on the deal target (req 3)', async () => {
      matching.run.mockResolvedValue(makeRun());

      await controller.match(USER, 'deal_1');

      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: 'u1',
          action: 'match',
          targetType: 'deal',
          targetId: 'deal_1',
          orgId: 'o1',
        }),
      );
    });
  });

  // ── C2: GET /deals/:id/matches lazily materializes the first run once parsing is done ─────────
  describe('GET matches() auto-surface', () => {
    it('returns the latest run when one exists — no auto-run, no readiness probe', async () => {
      matching.latest.mockResolvedValue(makeRun());

      const res = await controller.matches(USER, 'deal_1');

      expect(res.qualified[0].lenderName).toBe('Alpha Capital');
      expect(matching.run).not.toHaveBeenCalled();
      expect(prisma.scrubMetric.count).not.toHaveBeenCalled();
      expect(prisma.parseJob.count).not.toHaveBeenCalled();
    });

    it('auto-runs + persists when there is no run yet AND the deal is parse-ready (scrub present, no in-flight job)', async () => {
      matching.latest.mockResolvedValue(null);
      prisma.scrubMetric.count.mockResolvedValue(4);
      prisma.parseJob.count.mockResolvedValue(0);
      matching.run.mockResolvedValue(makeRun());

      const res = await controller.matches(USER, 'deal_1');

      expect(matching.run).toHaveBeenCalledWith({ orgId: 'o1', dealId: 'deal_1' });
      expect(res.qualified[0].lenderName).toBe('Alpha Capital');
      // org-scoped readiness probe
      expect(prisma.scrubMetric.count).toHaveBeenCalledWith({
        where: { orgId: 'o1', dealId: 'deal_1' },
      });
      expect(prisma.parseJob.count).toHaveBeenCalledWith({
        where: { orgId: 'o1', dealId: 'deal_1', status: { in: ['queued', 'in_progress'] } },
      });
    });

    it('returns the empty view and does NOT persist a run when no scrub has landed yet', async () => {
      matching.latest.mockResolvedValue(null);
      prisma.scrubMetric.count.mockResolvedValue(0);
      prisma.parseJob.count.mockResolvedValue(0);

      const res = await controller.matches(USER, 'deal_1');

      expect(res).toEqual({ dealId: 'deal_1', qualified: [], disqualified: [] });
      expect(matching.run).not.toHaveBeenCalled();
    });

    it('does NOT auto-run while a parse job is still in flight (scrub present but a queued job) — avoids a partial run', async () => {
      matching.latest.mockResolvedValue(null);
      prisma.scrubMetric.count.mockResolvedValue(4);
      prisma.parseJob.count.mockResolvedValue(1);

      const res = await controller.matches(USER, 'deal_1');

      expect(res).toEqual({ dealId: 'deal_1', qualified: [], disqualified: [] });
      expect(matching.run).not.toHaveBeenCalled();
    });
  });
});
