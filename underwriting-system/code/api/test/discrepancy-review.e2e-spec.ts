import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Discrepancy Review + third send-gate e2e (Plan 10.5-05, Tasks 2 + 3 — REQ-4, D-04/D-05/D-06).
 *
 * Runs against the live SUS DB on :5434 (explicit ephemeral SUS_DATABASE_URL — project memory:
 * NEVER unset / :5432 / :5433). Proves end-to-end:
 *
 *   Task 2 (the Review):
 *   - GET /deals/:id/discrepancies lists EVERY open discrepancy REGARDLESS of kind — both a §9
 *     (kind='consistency') and a worker-written §10 (kind='statistical') row — org-scoped
 *   - approve (one-click, no body) marks status=approved and writes an audit row
 *   - disqualify WITHOUT a reason -> 422 (DTO); WITH a reason marks status=disqualified + audits
 *   - countUnresolved (proven via the send-gate) counts open rows of ALL kinds
 *   - a cross-org resolve of another org's discrepancy -> 403 (no existence leak)
 *   - rep OR admin can resolve (org membership only, no role restriction)
 *
 *   Task 3 (the send-gate):
 *   - send() -> 409 while >= 1 discrepancy (of either kind) is open + a
 *     'send-blocked-open-discrepancies' audit row
 *   - after every discrepancy is approved/disqualified, send() is permitted
 *   - all three gates compose (consent + dup-guard + discrepancy-resolution)
 *
 * For Test 1/the count, BOTH a §9 and a §10 row are seeded so the list + count include both kinds.
 *
 * CLEANUP: every row this suite seeds is deleted in afterAll so the shared :5434 DB leaks zero rows.
 */
const SEED_ORG_IDS = ['org_aaaa1111', 'org_bbbb2222'];

describe('Discrepancy Review + send-gate (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let seed: {
    orgA: {
      orgId: string;
      dealId: string;
      rep: { email: string; password: string };
      admin: { email: string; password: string };
    };
    orgB: {
      orgId: string;
      dealId: string;
      rep: { email: string; password: string };
      admin: { email: string; password: string };
    };
  };

  const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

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

  /** Create a sendable deal in org A (statements + consent so the consent + dup gates pass). */
  async function createSendableDeal(token: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/deals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        merchantName: 'Discrepancy Test Owner',
        legalName: `Disc Co ${Date.now()}-${Math.random()}`,
        ein: '44-5556666',
        naics: '722511',
        state: 'NY',
        timeInBusinessMonths: 24,
        entityType: 'LLC',
      })
      .expect(201);
    const dealId = res.body.id as string;
    await request(app.getHttpServer())
      .post(`/deals/${dealId}/files`)
      .set('Authorization', `Bearer ${token}`)
      .field('fileType', 'statement')
      .attach('files', PDF, { filename: 's1.pdf', contentType: 'application/pdf' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/deals/${dealId}/files`)
      .set('Authorization', `Bearer ${token}`)
      .field('fileType', 'consent')
      .attach('files', PDF, { filename: 'consent.pdf', contentType: 'application/pdf' })
      .expect(201);
    return dealId;
  }

  /** Seed a §9 (consistency, api-shape) discrepancy row directly. Returns the row id. */
  async function seedConsistencyRow(dealId: string, orgId: string): Promise<string> {
    const row = await prisma.discrepancy.create({
      data: {
        orgId,
        dealId,
        kind: 'consistency',
        checkName: 'holder_name',
        severity: 'warning',
        detail: 'The statement account-holder name is 40% similar to the application business name.',
        comparedStatement: 'Hudson Deli Corporation',
        comparedApplication: 'Riverside Catering Group LLC',
        similarity: 40,
      },
    });
    return row.id;
  }

  /**
   * Seed a §10 (statistical, worker-shape) discrepancy row directly. Returns the row id.
   * NOTE: the §10 ingest CONTRACT (a worker-written kind='statistical' row surfaces here, blocks
   * send, and is acknowledgeable) is proven end-to-end in `statistical-flag-ingest.e2e-spec.ts`
   * (Plan 10.5-09), which uses the shared `fixtures/statistical-discrepancy.seed.ts` mirroring
   * the worker's `backend/app/fraud/persist.py`. This local helper keeps plan 05's register e2e
   * self-contained; the two halves (worker write + api read/gate) connect there.
   */
  async function seedStatisticalRow(dealId: string, orgId: string): Promise<string> {
    const row = await prisma.discrepancy.create({
      data: {
        orgId,
        dealId,
        kind: 'statistical',
        checkName: 'benford_deviation',
        severity: 'warning',
        detail: 'The leading-digit distribution deviates from the Benford expectation.',
      },
    });
    return row.id;
  }

  async function cleanDeal(dealId: string): Promise<void> {
    await prisma.discrepancy.deleteMany({ where: { dealId } });
    await prisma.sendRecord.deleteMany({ where: { dealId } });
    await prisma.submissionPackage.deleteMany({ where: { dealId } });
    await prisma.dealFile.deleteMany({ where: { dealId } });
    await prisma.deal.deleteMany({ where: { id: dealId } });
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
    await prisma.discrepancy.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.sendRecord.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.submissionPackage.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.auditEvent.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.lender.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.dealFile.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.deal.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.user.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.org.deleteMany({ where: { id: { in: SEED_ORG_IDS } } });
    await app?.close();
  });

  // ── Task 2 Test 1: list includes BOTH §9 + §10 rows, kind-agnostic, org-scoped ────────────

  it('lists every open discrepancy regardless of kind (both §9 consistency + §10 statistical)', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const dealId = await createSendableDeal(rep);
    const consistencyId = await seedConsistencyRow(dealId, seed.orgA.orgId);
    const statisticalId = await seedStatisticalRow(dealId, seed.orgA.orgId);

    try {
      const res = await request(app.getHttpServer())
        .get(`/deals/${dealId}/discrepancies`)
        .set('Authorization', `Bearer ${rep}`)
        .expect(200);

      const rows = res.body as Array<{ id: string; kind: string; checkName: string }>;
      const ids = rows.map((r) => r.id);
      // BOTH kinds appear — the list filters on org/deal/status, NEVER on kind.
      expect(ids).toContain(consistencyId);
      expect(ids).toContain(statisticalId);
      const kinds = new Set(rows.map((r) => r.kind));
      expect(kinds.has('consistency')).toBe(true);
      expect(kinds.has('statistical')).toBe(true);
    } finally {
      await cleanDeal(dealId);
    }
  });

  it('list is org-scoped: org A cannot see org B rows (and vice versa)', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const dealId = await createSendableDeal(repA);
    const ownId = await seedConsistencyRow(dealId, seed.orgA.orgId);
    // seed a row on org B's seed deal.
    const bId = await seedConsistencyRow(seed.orgB.dealId, seed.orgB.orgId);

    try {
      const res = await request(app.getHttpServer())
        .get(`/deals/${dealId}/discrepancies`)
        .set('Authorization', `Bearer ${repA}`)
        .expect(200);
      const ids = (res.body as Array<{ id: string }>).map((r) => r.id);
      expect(ids).toContain(ownId);
      expect(ids).not.toContain(bId);
    } finally {
      await cleanDeal(dealId);
      await prisma.discrepancy.deleteMany({ where: { id: bId } });
    }
  });

  // ── Task 2 Test 2: approve (one-click) marks approved + audits ────────────────────────────

  it('approve (one-click, no body) marks status=approved and writes an audit row', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const dealId = await createSendableDeal(rep);
    const id = await seedConsistencyRow(dealId, seed.orgA.orgId);

    try {
      await request(app.getHttpServer())
        .post(`/deals/${dealId}/discrepancies/${id}/resolve`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ action: 'approve' })
        .expect(200);

      const row = await prisma.discrepancy.findFirst({ where: { id } });
      expect(row!.status).toBe('approved');
      expect(row!.resolvedBy).toBeTruthy();

      const audit = await prisma.auditEvent.findFirst({
        where: { orgId: seed.orgA.orgId, targetId: dealId, action: 'discrepancy-approve' },
      });
      expect(audit).not.toBeNull();
    } finally {
      await cleanDeal(dealId);
    }
  });

  // ── Task 2 Test 3: disqualify reason-required (422 without; stores reason + audits with) ──

  it('disqualify without a reason -> 422; with a reason -> disqualified + reason stored + audited', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const dealId = await createSendableDeal(rep);
    const id = await seedConsistencyRow(dealId, seed.orgA.orgId);

    try {
      // disqualify WITHOUT a reason -> 422 (DTO conditional validation).
      await request(app.getHttpServer())
        .post(`/deals/${dealId}/discrepancies/${id}/resolve`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ action: 'disqualify' })
        .expect(422);
      // still open (the invalid request changed nothing).
      let row = await prisma.discrepancy.findFirst({ where: { id } });
      expect(row!.status).toBe('open');

      // disqualify WITH a reason -> 200, status=disqualified, reason stored, audited.
      await request(app.getHttpServer())
        .post(`/deals/${dealId}/discrepancies/${id}/resolve`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ action: 'disqualify', reason: 'Name and EIN both mismatch the application.' })
        .expect(200);
      row = await prisma.discrepancy.findFirst({ where: { id } });
      expect(row!.status).toBe('disqualified');
      expect(row!.resolutionReason).toBe('Name and EIN both mismatch the application.');

      const audit = await prisma.auditEvent.findFirst({
        where: { orgId: seed.orgA.orgId, targetId: dealId, action: 'discrepancy-disqualify' },
      });
      expect(audit).not.toBeNull();
    } finally {
      await cleanDeal(dealId);
    }
  });

  // ── Task 2 Test 5: cross-org resolve denied (403, no existence leak) ──────────────────────

  it('a cross-org resolve of another org row -> 403 (no existence leak)', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    // seed a row owned by org B.
    const bId = await seedConsistencyRow(seed.orgB.dealId, seed.orgB.orgId);

    try {
      await request(app.getHttpServer())
        .post(`/deals/${seed.orgB.dealId}/discrepancies/${bId}/resolve`)
        .set('Authorization', `Bearer ${repA}`)
        .send({ action: 'approve' })
        .expect(403);
      // the row is untouched (still open).
      const row = await prisma.discrepancy.findFirst({ where: { id: bId } });
      expect(row!.status).toBe('open');
    } finally {
      await prisma.discrepancy.deleteMany({ where: { id: bId } });
    }
  });

  // ── Task 2 Test 6: rep OR admin can resolve (org membership only) ─────────────────────────

  it('rep AND admin can both resolve (no role restriction beyond org membership)', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const dealId = await createSendableDeal(rep);
    const repRow = await seedConsistencyRow(dealId, seed.orgA.orgId);
    const adminRow = await seedStatisticalRow(dealId, seed.orgA.orgId);

    try {
      await request(app.getHttpServer())
        .post(`/deals/${dealId}/discrepancies/${repRow}/resolve`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ action: 'approve' })
        .expect(200);
      await request(app.getHttpServer())
        .post(`/deals/${dealId}/discrepancies/${adminRow}/resolve`)
        .set('Authorization', `Bearer ${admin}`)
        .send({ action: 'approve' })
        .expect(200);

      const rows = await prisma.discrepancy.findMany({ where: { dealId } });
      expect(rows.every((r) => r.status === 'approved')).toBe(true);
    } finally {
      await cleanDeal(dealId);
    }
  });

  // ── Task 3: the third send-gate (all-discrepancies-resolved), composing with consent + dup ─

  it('send -> 409 while a discrepancy of EITHER kind is open + a send-blocked-open-discrepancies audit', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const dealId = await createSendableDeal(rep);
    const lenderId = await createLender(admin, 'Gate Funding LLC');
    // an OPEN §10 statistical flag (worker-written shape) blocks the send the same as a §9 flag.
    await seedStatisticalRow(dealId, seed.orgA.orgId);

    try {
      const res = await request(app.getHttpServer())
        .post(`/deals/${dealId}/send`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ lenderIds: [lenderId] })
        .expect(409);
      expect(res.body.code).toBe('conflict');

      // NO SendRecord was written for the blocked attempt.
      const records = await prisma.sendRecord.findMany({ where: { dealId } });
      expect(records).toHaveLength(0);

      // the blocked attempt is audited (Repudiation mitigation, T-105-10/11).
      const blocked = await prisma.auditEvent.findFirst({
        where: { orgId: seed.orgA.orgId, targetId: dealId, action: 'send-blocked-open-discrepancies' },
      });
      expect(blocked).not.toBeNull();
    } finally {
      await cleanDeal(dealId);
    }
  });

  it('after every discrepancy is resolved, send() is permitted', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const dealId = await createSendableDeal(rep);
    const lenderId = await createLender(admin, 'Permitted Funding LLC');
    const c = await seedConsistencyRow(dealId, seed.orgA.orgId);
    const s = await seedStatisticalRow(dealId, seed.orgA.orgId);

    try {
      // blocked while open.
      await request(app.getHttpServer())
        .post(`/deals/${dealId}/send`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ lenderIds: [lenderId] })
        .expect(409);

      // resolve BOTH (approve the §9, disqualify the §10 with a reason).
      await request(app.getHttpServer())
        .post(`/deals/${dealId}/discrepancies/${c}/resolve`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ action: 'approve' })
        .expect(200);
      await request(app.getHttpServer())
        .post(`/deals/${dealId}/discrepancies/${s}/resolve`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ action: 'disqualify', reason: 'Reviewed; statement sample is thin but acceptable.' })
        .expect(200);

      // now permitted -> a SendRecord is written + status advances to Sent.
      const res = await request(app.getHttpServer())
        .post(`/deals/${dealId}/send`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ lenderIds: [lenderId] })
        .expect(200);
      const sends = res.body as Array<{ lenderId: string }>;
      expect(sends).toHaveLength(1);
      expect(sends[0].lenderId).toBe(lenderId);

      const deal = await prisma.deal.findFirst({ where: { id: dealId } });
      expect(deal!.status).toBe('Sent');
    } finally {
      await cleanDeal(dealId);
    }
  });

  it('all three gates compose: consent-less deal -> 403 even with no open discrepancies', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    // a deal with NO consent artifact and NO discrepancies -> the consent gate still blocks (403).
    const res = await request(app.getHttpServer())
      .post('/deals')
      .set('Authorization', `Bearer ${rep}`)
      .send({
        merchantName: 'No Consent Owner',
        legalName: `No Consent Disc Co ${Date.now()}-${Math.random()}`,
        ein: '55-6667777',
        naics: '722511',
        state: 'NY',
        timeInBusinessMonths: 24,
        entityType: 'LLC',
      })
      .expect(201);
    const dealId = res.body.id as string;
    const lenderId = await createLender(admin, 'Compose Funding LLC');

    try {
      await request(app.getHttpServer())
        .post(`/deals/${dealId}/send`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ lenderIds: [lenderId] })
        .expect(403);
    } finally {
      await cleanDeal(dealId);
    }
  });
});
