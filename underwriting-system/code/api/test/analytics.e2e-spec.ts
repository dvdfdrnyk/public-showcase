import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Analytics dashboard e2e (Plan 10-18, Task 1 — req 1/3, the refinement-wave
 * analytics dashboard; feature-list section 10; T-10-74).
 *
 * Runs against the live SUS DB on :5434 (explicit ephemeral SUS_DATABASE_URL —
 * project memory: NEVER unset / :5432 / :5433). Proves the analytics aggregates:
 *   - GET /analytics/summary returns active deals, needs-review count, sent-this-week
 *     volume, placement rate, status breakdown, and recent activity — ORG-SCOPED
 *   - GET /analytics/lenders returns per-lender approval rate, avg response time,
 *     offer quality — ORG-SCOPED
 *   - GET /analytics/operational returns time intake->first send, parse failure rate,
 *     fraud flag rate — ORG-SCOPED
 *   - the placement rate computes correctly (Funded / Sent)
 *   - every aggregate is org-scoped: org A's numbers EXCLUDE org B (T-10-74)
 *
 * CLEANUP: every row this suite seeds (deals, send records, offers, lenders, parse
 * jobs, audit) for the two seed orgs is deleted in afterAll so the shared :5434 DB
 * leaks ZERO rows (the 10-05 shared-DB pollution lesson).
 */
const SEED_ORG_IDS = ['org_aaaa1111', 'org_bbbb2222'];

describe('analytics dashboard — summary + lender performance + operational (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let seed: {
    orgA: { orgId: string; dealId: string; rep: { email: string; password: string }; admin: { email: string; password: string } };
    orgB: { orgId: string; dealId: string; rep: { email: string; password: string }; admin: { email: string; password: string } };
  };

  // Ids of rows seeded directly via prisma (so afterAll can prove zero leak without
  // depending on the dev seed's narrower clear).
  const extraDealIds: string[] = [];

  async function login(email: string, password: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.token as string;
  }

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication({ bufferLogs: false });
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
      }),
    );
    await app.init();
    prisma = app.get(PrismaService);

    const res = await request(app.getHttpServer()).post('/dev/seed-two-orgs').expect(201);
    seed = res.body;

    // ── Seed a deterministic analytics fixture across both orgs ────────────────
    // Org A: the seed deal (deal_a0001, status Processing) PLUS a richer set so the
    // aggregates have something to compute; Org B: a contrasting set so org-scoping
    // is provable (org A numbers must exclude these).
    const now = Date.now();
    const intakeA = new Date(now - 2 * 60 * 60 * 1000); // 2h ago
    const firstSendA = new Date(now - 60 * 60 * 1000); // 1h ago -> 1h intake->send

    // Org A lenders.
    const lenderA1 = await prisma.lender.create({
      data: { orgId: seed.orgA.orgId, name: 'Atlas Capital (A)' },
    });
    const lenderA2 = await prisma.lender.create({
      data: { orgId: seed.orgA.orgId, name: 'Larkmoor Funding (A)' },
    });

    // Org A deals: one Funded, one Sent (not funded), one NeedsReview, one Flagged,
    // one Declined (terminal). The seed deal (deal_a0001) is Processing (active).
    const fundedA = await prisma.deal.create({
      data: {
        orgId: seed.orgA.orgId,
        legalName: 'Funded Merchant A',
        merchantInfo: { synthetic: true },
        status: 'Funded',
        createdAt: intakeA,
      },
    });
    const sentA = await prisma.deal.create({
      data: {
        orgId: seed.orgA.orgId,
        legalName: 'Sent Merchant A',
        merchantInfo: { synthetic: true },
        status: 'Sent',
        createdAt: intakeA,
      },
    });
    const needsReviewA = await prisma.deal.create({
      data: {
        orgId: seed.orgA.orgId,
        legalName: 'NeedsReview Merchant A',
        merchantInfo: { synthetic: true },
        status: 'NeedsReview',
      },
    });
    const flaggedA = await prisma.deal.create({
      data: {
        orgId: seed.orgA.orgId,
        legalName: 'Flagged Merchant A',
        merchantInfo: { synthetic: true },
        status: 'Flagged',
      },
    });
    const declinedA = await prisma.deal.create({
      data: {
        orgId: seed.orgA.orgId,
        legalName: 'Declined Merchant A',
        merchantInfo: { synthetic: true },
        status: 'Declined',
      },
    });
    extraDealIds.push(fundedA.id, sentA.id, needsReviewA.id, flaggedA.id, declinedA.id);

    // Org A sends: fundedA + sentA were SENT in the last 7 days (sentThisWeek = 2);
    // fundedA later Funded (placement rate = Funded-among-Sent = 1/2 = 0.5).
    await prisma.sendRecord.create({
      data: {
        orgId: seed.orgA.orgId,
        dealId: fundedA.id,
        packageId: 'pkg_a_funded',
        lenderId: lenderA1.id,
        recipients: ['atlas@lenders.sus.local'] as never,
        contentsHash: 'hash_a_funded',
        emailBody: 'addressed but unsent',
        sentAt: firstSendA,
      },
    });
    await prisma.sendRecord.create({
      data: {
        orgId: seed.orgA.orgId,
        dealId: sentA.id,
        packageId: 'pkg_a_sent',
        lenderId: lenderA2.id,
        recipients: ['larkmoor@lenders.sus.local'] as never,
        contentsHash: 'hash_a_sent',
        emailBody: 'addressed but unsent',
        sentAt: firstSendA,
      },
    });

    // Org A offers: lenderA1 approved fundedA + made an offer (factor 1.30);
    // lenderA2 declined sentA. approvalRate(lenderA1) = approved/sends = 1/1.
    await prisma.offer.create({
      data: {
        orgId: seed.orgA.orgId,
        dealId: fundedA.id,
        lenderId: lenderA1.id,
        responseType: 'approved',
        loggedAt: new Date(now - 30 * 60 * 1000), // 30m ago -> 30m response time
      },
    });
    await prisma.offer.create({
      data: {
        orgId: seed.orgA.orgId,
        dealId: fundedA.id,
        lenderId: lenderA1.id,
        responseType: 'offer',
        amount: 50000,
        factorRate: 1.3,
        termMonths: 8,
        paymentCadence: 'daily',
        loggedAt: new Date(now - 30 * 60 * 1000),
      },
    });
    await prisma.offer.create({
      data: {
        orgId: seed.orgA.orgId,
        dealId: sentA.id,
        lenderId: lenderA2.id,
        responseType: 'declined',
        declineReason: 'Insufficient revenue',
        loggedAt: new Date(now - 30 * 60 * 1000),
      },
    });

    // Org A parse jobs: 4 complete + 1 failed -> parseFailureRate = 1/5 = 0.2.
    for (let i = 0; i < 4; i++) {
      await prisma.parseJob.create({
        data: {
          orgId: seed.orgA.orgId,
          dealId: fundedA.id,
          dealFileId: `df_a_ok_${i}`,
          status: 'complete',
        },
      });
    }
    await prisma.parseJob.create({
      data: {
        orgId: seed.orgA.orgId,
        dealId: fundedA.id,
        dealFileId: 'df_a_fail',
        status: 'failed',
      },
    });

    // ── Org B contrasting fixture (must be EXCLUDED from org A aggregates) ──────
    const lenderB1 = await prisma.lender.create({
      data: { orgId: seed.orgB.orgId, name: 'Beacon Capital (B)' },
    });
    const fundedB = await prisma.deal.create({
      data: {
        orgId: seed.orgB.orgId,
        legalName: 'Funded Merchant B',
        merchantInfo: { synthetic: true },
        status: 'Funded',
      },
    });
    extraDealIds.push(fundedB.id);
    await prisma.sendRecord.create({
      data: {
        orgId: seed.orgB.orgId,
        dealId: fundedB.id,
        packageId: 'pkg_b_funded',
        lenderId: lenderB1.id,
        recipients: ['beacon@lenders.sus.local'] as never,
        contentsHash: 'hash_b_funded',
        emailBody: 'addressed but unsent',
        sentAt: new Date(now - 60 * 60 * 1000),
      },
    });
    await prisma.offer.create({
      data: {
        orgId: seed.orgB.orgId,
        dealId: fundedB.id,
        lenderId: lenderB1.id,
        responseType: 'offer',
        amount: 99000,
        factorRate: 1.9,
        termMonths: 12,
        paymentCadence: 'weekly',
        loggedAt: new Date(now - 30 * 60 * 1000),
      },
    });
  });

  afterAll(async () => {
    await prisma.offer.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.sendRecord.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.parseJob.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.auditEvent.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.lender.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.deal.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await app?.close();
  });

  it('GET /analytics/summary returns org-A headline stats (org B excluded)', async () => {
    const tokenA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const res = await request(app.getHttpServer())
      .get('/analytics/summary')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    const body = res.body as {
      activeDeals: number;
      needsReview: number;
      sentThisWeek: number;
      placementRate: number;
      statusBreakdown: Array<{ status: string; count: number }>;
      activityFeed: Array<{ id: string; kind: string; text: string; at: string }>;
    };
    // The FE statusBreakdown is an ARRAY [{status, count}]; index it for the assertions.
    const byStatus: Record<string, number> = {};
    for (const s of body.statusBreakdown) byStatus[s.status] = s.count;

    // Active = NOT in a terminal status (Funded | Declined). Org A non-terminal:
    // seed deal_a0001 (Processing) + sentA (Sent) + needsReviewA (NeedsReview) +
    // flaggedA (Flagged) = 4. fundedA + declinedA are terminal -> excluded.
    expect(body.activeDeals).toBe(4);
    expect(body.needsReview).toBe(1);
    // sentThisWeek: fundedA + sentA were sent in the last 7 days.
    expect(body.sentThisWeek).toBe(2);
    // placementRate = Funded-among-sent (1) / distinct-sent (2) = 0.5.
    expect(body.placementRate).toBeCloseTo(0.5, 5);
    // status breakdown sums to org A's deal count (6: seed + 5 extras).
    expect(byStatus.Funded).toBe(1);
    expect(byStatus.Sent).toBe(1);
    expect(byStatus.NeedsReview).toBe(1);
    expect(byStatus.Flagged).toBe(1);
    expect(byStatus.Declined).toBe(1);
    expect(byStatus.Processing).toBe(1);
    // activityFeed is the FE-shaped feed: {id, kind, text, at} items.
    expect(Array.isArray(body.activityFeed)).toBe(true);
    if (body.activityFeed.length > 0) {
      expect(body.activityFeed[0]).toEqual(
        expect.objectContaining({
          id: expect.any(String),
          kind: expect.any(String),
          text: expect.any(String),
          at: expect.any(String),
        }),
      );
    }
  });

  it('GET /analytics/lenders returns per-lender approval rate, avg response time, offer quality (org-scoped)', async () => {
    const tokenA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const res = await request(app.getHttpServer())
      .get('/analytics/lenders')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    const rows = res.body as Array<{
      lenderId: string;
      lenderName: string;
      sends: number;
      approvalRate: number;
      avgResponseTimeMs: number | null;
      offerQuality: number | null;
    }>;

    // Only org A's lenders appear (no Beacon Capital from org B).
    expect(rows.every((r) => !r.lenderName.includes('(B)'))).toBe(true);
    expect(rows.some((r) => r.lenderName.includes('Beacon'))).toBe(false);

    // Atlas (A) approved 1 of 1 sends -> approvalRate 1.0; offerQuality = avg factor 1.3.
    const atlas = rows.find((r) => r.lenderName === 'Atlas Capital (A)');
    expect(atlas).toBeDefined();
    expect(atlas!.sends).toBe(1);
    expect(atlas!.approvalRate).toBeCloseTo(1, 5);
    expect(atlas!.offerQuality).toBeCloseTo(1.3, 5);
    expect(atlas!.avgResponseTimeMs).not.toBeNull();
    expect(atlas!.avgResponseTimeMs!).toBeGreaterThan(0);

    // Larkmoor (A) declined -> approvalRate 0.
    const larkmoor = rows.find((r) => r.lenderName === 'Larkmoor Funding (A)');
    expect(larkmoor).toBeDefined();
    expect(larkmoor!.approvalRate).toBeCloseTo(0, 5);
  });

  it('GET /analytics/operational returns intake->first-send, parse failure rate, fraud flag rate (org-scoped)', async () => {
    const tokenA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const res = await request(app.getHttpServer())
      .get('/analytics/operational')
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);

    const body = res.body as {
      intakeToFirstSendMs: number | null;
      parseFailureRate: number;
      fraudFlagRate: number;
    };

    // parseFailureRate = (failed + needs_attention) / total = 1/5 = 0.2.
    expect(body.parseFailureRate).toBeCloseTo(0.2, 5);
    // fraudFlagRate = Flagged deals / total deals = 1/6.
    expect(body.fraudFlagRate).toBeCloseTo(1 / 6, 5);
    // intake->first-send averaged over deals that have a send (fundedA + sentA, ~1h each).
    expect(body.intakeToFirstSendMs).not.toBeNull();
    expect(body.intakeToFirstSendMs!).toBeGreaterThan(0);
  });

  it('analytics aggregates are org-scoped — org B sees ITS OWN numbers, not org A', async () => {
    const tokenB = await login(seed.orgB.admin.email, seed.orgB.admin.password);
    const summary = await request(app.getHttpServer())
      .get('/analytics/summary')
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(200);

    const body = summary.body as {
      statusBreakdown: Array<{ status: string; count: number }>;
      placementRate: number;
    };
    const byStatus: Record<string, number> = {};
    for (const s of body.statusBreakdown) byStatus[s.status] = s.count;
    // Org B has the seed deal_b0001 (Processing) + fundedB (Funded) = 2 deals.
    expect(byStatus.Funded).toBe(1);
    expect(byStatus.Processing).toBe(1);
    // Org B does NOT see org A's NeedsReview / Sent / Flagged / Declined deals.
    expect(byStatus.NeedsReview ?? 0).toBe(0);
    expect(byStatus.Declined ?? 0).toBe(0);
    // Org B placement: fundedB was sent + is Funded -> 1/1 = 1.0.
    expect(body.placementRate).toBeCloseTo(1, 5);

    const lenders = await request(app.getHttpServer())
      .get('/analytics/lenders')
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(200);
    const rows = lenders.body as Array<{ lenderName: string }>;
    expect(rows.every((r) => r.lenderName.includes('(B)'))).toBe(true);
  });
});
