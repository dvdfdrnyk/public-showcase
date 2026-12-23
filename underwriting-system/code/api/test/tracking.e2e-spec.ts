import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Submission-tracking e2e (Plan 10-14, Task 1 — req 12; T-10-60/61/62).
 *
 * Runs against the live SUS DB on :5434 (explicit ephemeral SUS_DATABASE_URL —
 * project memory: NEVER unset / :5432 / :5433). Proves end-to-end:
 *   - GET /deals/:id/timeline merges sent (SendRecord) + response (Offer) events,
 *     time-ordered, org-scoped
 *   - POST /deals/:id/responses logs an approved response -> it lands on the timeline
 *   - logging a declined response records its decline reason on the timeline
 *   - logging an offer records amount / factorRate / termMonths / paymentCadence
 *   - a malformed offer payload (negative amount) -> 422 (not 500)
 *   - a cross-org timeline read -> 403 (no existence leak)
 *   - every logged response writes an append-only audit row (req 3)
 *
 * CLEANUP: every row this suite seeds (offers, send records, deals, lenders, audit) for
 * the two seed orgs is deleted in afterAll so the shared :5434 DB leaks ZERO rows.
 */
const SEED_ORG_IDS = ['org_aaaa1111', 'org_bbbb2222'];

describe('submission tracking — timeline + manual responses (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let seed: {
    orgA: { orgId: string; dealId: string; rep: { email: string; password: string }; admin: { email: string; password: string } };
    orgB: { orgId: string; dealId: string; rep: { email: string; password: string }; admin: { email: string; password: string } };
  };

  async function login(email: string, password: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.token as string;
  }

  async function createLender(adminToken: string, name: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/lenders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name })
      .expect(201);
    return res.body.id as string;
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
  });

  afterAll(async () => {
    await prisma.offer.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.sendRecord.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.auditEvent.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.lender.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.deal.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await app?.close();
  });

  it('POST /deals/:id/responses logs an approved response that lands on the timeline', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const lenderId = await createLender(adminA, 'Approve Funding LLC');

    const res = await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/responses`)
      .set('Authorization', `Bearer ${repA}`)
      .send({ lenderId, responseType: 'approved' })
      .expect(201);

    expect(res.body.responseType).toBe('approved');
    expect(res.body.lenderId).toBe(lenderId);

    // an Offer row was persisted (org-scoped).
    const row = await prisma.offer.findFirst({
      where: { orgId: seed.orgA.orgId, dealId: seed.orgA.dealId, lenderId, responseType: 'approved' },
    });
    expect(row).not.toBeNull();

    // it lands on the per-deal timeline as a response event.
    const timeline = await request(app.getHttpServer())
      .get(`/deals/${seed.orgA.dealId}/timeline`)
      .set('Authorization', `Bearer ${repA}`)
      .expect(200);
    const events = timeline.body as Array<{ kind: string; responseType?: string; lenderId: string }>;
    expect(events.some((e) => e.kind === 'response' && e.responseType === 'approved' && e.lenderId === lenderId)).toBe(true);

    // the logged response is audited (req 3, T-10-62).
    const audit = await prisma.auditEvent.findFirst({
      where: { orgId: seed.orgA.orgId, targetId: seed.orgA.dealId, action: 'log-response' },
    });
    expect(audit).not.toBeNull();
  });

  it('logging a declined response records its decline reason on the timeline', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const lenderId = await createLender(adminA, 'Decline Funding LLC');
    const reason = 'Insufficient time in business';

    await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/responses`)
      .set('Authorization', `Bearer ${repA}`)
      .send({ lenderId, responseType: 'declined', declineReason: reason })
      .expect(201);

    const timeline = await request(app.getHttpServer())
      .get(`/deals/${seed.orgA.dealId}/timeline`)
      .set('Authorization', `Bearer ${repA}`)
      .expect(200);
    const events = timeline.body as Array<{ kind: string; responseType?: string; declineReason?: string; lenderId: string }>;
    const declined = events.find((e) => e.kind === 'response' && e.responseType === 'declined' && e.lenderId === lenderId);
    expect(declined).toBeDefined();
    expect(declined!.declineReason).toBe(reason);
  });

  it('logging an offer records amount, factor rate, term, payment cadence', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const lenderId = await createLender(adminA, 'Offer Funding LLC');

    await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/responses`)
      .set('Authorization', `Bearer ${repA}`)
      .send({
        lenderId,
        responseType: 'offer',
        amount: 45000,
        factorRate: 1.32,
        termMonths: 8,
        paymentCadence: 'daily',
      })
      .expect(201);

    const timeline = await request(app.getHttpServer())
      .get(`/deals/${seed.orgA.dealId}/timeline`)
      .set('Authorization', `Bearer ${repA}`)
      .expect(200);
    const events = timeline.body as Array<{
      kind: string;
      responseType?: string;
      lenderId: string;
      amount?: number;
      factorRate?: number;
      termMonths?: number;
      paymentCadence?: string;
    }>;
    const offer = events.find((e) => e.kind === 'response' && e.responseType === 'offer' && e.lenderId === lenderId);
    expect(offer).toBeDefined();
    expect(Number(offer!.amount)).toBe(45000);
    expect(Number(offer!.factorRate)).toBe(1.32);
    expect(offer!.termMonths).toBe(8);
    expect(offer!.paymentCadence).toBe('daily');
  });

  it('GET /deals/:id/timeline merges sent + response events, time-ordered', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const lenderId = await createLender(adminA, 'Timeline Funding LLC');

    // seed a SENT event (SendRecord) at a fixed earlier time, then log a response (now).
    const sentAt = new Date('2026-03-01T00:00:00Z');
    await prisma.sendRecord.create({
      data: {
        orgId: seed.orgA.orgId,
        dealId: seed.orgA.dealId,
        packageId: 'pkg_timeline',
        lenderId,
        recipients: ['timeline-funding-llc@lenders.sus.local'] as never,
        contentsHash: 'timeline_hash',
        emailBody: 'addressed but unsent',
        sentAt,
      },
    });

    await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/responses`)
      .set('Authorization', `Bearer ${repA}`)
      .send({ lenderId, responseType: 'approved' })
      .expect(201);

    const timeline = await request(app.getHttpServer())
      .get(`/deals/${seed.orgA.dealId}/timeline`)
      .set('Authorization', `Bearer ${repA}`)
      .expect(200);
    const events = timeline.body as Array<{ kind: string; at: string; lenderId: string }>;

    // both kinds present for this lender.
    expect(events.some((e) => e.kind === 'sent' && e.lenderId === lenderId)).toBe(true);
    expect(events.some((e) => e.kind === 'response' && e.lenderId === lenderId)).toBe(true);

    // time-ordered (ascending by `at`).
    for (let i = 1; i < events.length; i++) {
      expect(new Date(events[i - 1].at).getTime()).toBeLessThanOrEqual(
        new Date(events[i].at).getTime(),
      );
    }
    // the sent event (2026-03-01) precedes the just-logged response (now).
    const sent = events.find((e) => e.kind === 'sent' && e.lenderId === lenderId)!;
    const resp = events.find((e) => e.kind === 'response' && e.lenderId === lenderId)!;
    expect(new Date(sent.at).getTime()).toBeLessThan(new Date(resp.at).getTime());
  });

  it('a malformed offer payload (negative amount) -> 422 (not 500)', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const lenderId = await createLender(adminA, 'Bad Offer Funding LLC');

    const res = await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/responses`)
      .set('Authorization', `Bearer ${repA}`)
      .send({
        lenderId,
        responseType: 'offer',
        amount: -100,
        factorRate: 1.3,
        termMonths: 8,
        paymentCadence: 'daily',
      })
      .expect(422);
    expect(res.body.code).toBe('validation_failed');

    // a declined response WITHOUT a reason -> 422 too.
    await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/responses`)
      .set('Authorization', `Bearer ${repA}`)
      .send({ lenderId, responseType: 'declined' })
      .expect(422);

    // no Offer row was written for either malformed attempt.
    const count = await prisma.offer.count({
      where: { orgId: seed.orgA.orgId, dealId: seed.orgA.dealId, lenderId },
    });
    expect(count).toBe(0);
  });

  it('a cross-org timeline read -> 403 (no existence leak)', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    // org A cannot read org B's deal timeline.
    await request(app.getHttpServer())
      .get(`/deals/${seed.orgB.dealId}/timeline`)
      .set('Authorization', `Bearer ${repA}`)
      .expect(403);

    // org A cannot log a response on org B's deal.
    await request(app.getHttpServer())
      .post(`/deals/${seed.orgB.dealId}/responses`)
      .set('Authorization', `Bearer ${repA}`)
      .send({ lenderId: 'whatever', responseType: 'approved' })
      .expect(403);
  });
});
