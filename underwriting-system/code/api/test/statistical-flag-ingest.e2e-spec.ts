import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  seedStatisticalDiscrepancy,
  STATISTICAL_CHECKS,
} from './fixtures/statistical-discrepancy.seed';

/**
 * §10 statistical-flag INGEST e2e (Plan 10.5-09 — REQ-4, REQ-5-ingest, D-06).
 *
 * This is the cross-plan PROOF of the §10-flag data contract: the WORKER (plan 10.5-04,
 * fraud/persist.py) stages a Discrepancy(kind='statistical', status='open') row; the API
 * (plan 10.5-05, discrepancies.service + review.service third gate) reads + gates it
 * KIND-AGNOSTICALLY. This spec seeds a worker-SHAPED row (via the shared fixture, which mirrors
 * persist.py exactly) and proves end-to-end:
 *
 *   Test 1 — the §10 row SURFACES in the Discrepancy Review list for its deal, org-scoped,
 *            alongside any §9 (kind='consistency') row.
 *   Test 2 — an OPEN §10 flag BLOCKS send (409) + writes a 'send-blocked-open-discrepancies'
 *            audit row (the third send-gate counts it via the kind-agnostic countUnresolved, D-06).
 *   Test 3 — APPROVING the §10 flag (one-click) resolves it (status approved, audited); with no
 *            other open discrepancy, send is then PERMITTED.
 *   Test 4 — DISQUALIFYING requires a reason (no reason -> 422 at the ValidationPipe edge); with a
 *            reason it resolves (status disqualified, reason stored, audited).
 *   Test 5 — the system NEVER auto-resolves a §10 flag: it stays 'open' and keeps blocking until a
 *            human acts (assert it still blocks before any resolve call).
 *   Test 6 — a SECOND org cannot read or resolve the first org's §10 discrepancy (403 / excluded
 *            from the list, no existence leak — D-19).
 *
 * The §10 mechanism (kind-agnostic list/count + the third gate) lives in plan 10.5-05's
 * cross-reference / discrepancies / review services and is exercised there for §9 rows; THIS spec
 * closes the loop for the worker-written §10 kind. NO new source module is added by plan 10.5-09 —
 * if a behavior fails the fix belongs in plan 04 (row shape) or plan 05 (kind-agnostic query),
 * never a §10 special-case here.
 *
 * Runs against the live SUS DB on :5434 (explicit ephemeral SUS_DATABASE_URL). CLEANUP: every row
 * this suite seeds is deleted in a finally block + afterAll, so the shared :5434 DB leaks ZERO rows
 * (it must not add to the DEFERRED-10.5-B cross-suite shared-DB debt).
 */
const SEED_ORG_IDS = ['org_aaaa1111', 'org_bbbb2222'];

describe('§10 statistical-flag ingest (e2e)', () => {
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
        merchantName: 'Statistical Ingest Owner',
        legalName: `Stat Ingest Co ${Date.now()}-${Math.random()}`,
        ein: '47-7778888',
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

  /** Seed a §9 (consistency, api-shape) row directly so Test 1 can prove the §10 row appears beside it. */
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
    // Zero-leak teardown (DEFERRED-10.5-B): remove every row keyed to the two seed orgs.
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

  // ── Test 1: the worker-written §10 row SURFACES in the Review, org-scoped, beside any §9 row ──

  it('a worker-shaped §10 statistical row surfaces in the Discrepancy Review (kind-agnostic), beside a §9 row', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const dealId = await createSendableDeal(rep);
    const consistencyId = await seedConsistencyRow(dealId, seed.orgA.orgId);
    // worker-shaped §10 row (mirrors persist.py: kind='statistical', status='open', no compared*).
    const statisticalId = await seedStatisticalDiscrepancy(prisma, {
      orgId: seed.orgA.orgId,
      dealId,
      checkName: 'benford_deviation',
    });

    try {
      const res = await request(app.getHttpServer())
        .get(`/deals/${dealId}/discrepancies`)
        .set('Authorization', `Bearer ${rep}`)
        .expect(200);

      const rows = res.body as Array<{
        id: string;
        kind: string;
        checkName: string;
        severity: string;
        status: string;
        comparedStatement: string | null;
        similarity: number | null;
      }>;
      const stat = rows.find((r) => r.id === statisticalId);
      // the §10 row appears (the list filters on org/deal/status, NEVER on kind).
      expect(stat).toBeDefined();
      expect(stat!.kind).toBe('statistical');
      expect(stat!.checkName).toBe('benford_deviation');
      expect(stat!.severity).toBe(STATISTICAL_CHECKS.benford_deviation);
      expect(stat!.status).toBe('open');
      // worker rows carry no §9 compared* / similarity columns.
      expect(stat!.comparedStatement).toBeNull();
      expect(stat!.similarity).toBeNull();
      // it surfaces ALONGSIDE the §9 consistency row, in one register.
      const ids = rows.map((r) => r.id);
      expect(ids).toContain(consistencyId);
      expect(new Set(rows.map((r) => r.kind))).toEqual(new Set(['consistency', 'statistical']));
    } finally {
      await cleanDeal(dealId);
    }
  });

  // ── Test 2: an OPEN §10 flag BLOCKS send (409) + an audited blocked attempt (D-06) ────────────

  it('an unacknowledged §10 statistical flag blocks send (409) and audits the blocked attempt', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const dealId = await createSendableDeal(rep);
    const lenderId = await createLender(admin, 'Statistical Gate Funding LLC');
    await seedStatisticalDiscrepancy(prisma, {
      orgId: seed.orgA.orgId,
      dealId,
      checkName: 'impossible_sequence',
    });

    try {
      const res = await request(app.getHttpServer())
        .post(`/deals/${dealId}/send`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ lenderIds: [lenderId] })
        .expect(409);
      expect(res.body.code).toBe('conflict');

      // NO SendRecord written for the blocked attempt (server-side gate, T-105-20).
      const records = await prisma.sendRecord.findMany({ where: { dealId } });
      expect(records).toHaveLength(0);

      // the blocked attempt is audited (Repudiation mitigation, T-105-22).
      const blocked = await prisma.auditEvent.findFirst({
        where: {
          orgId: seed.orgA.orgId,
          targetId: dealId,
          action: 'send-blocked-open-discrepancies',
        },
      });
      expect(blocked).not.toBeNull();
    } finally {
      await cleanDeal(dealId);
    }
  });

  // ── Test 3: approve (one-click) resolves the §10 flag (audited), then send is PERMITTED ───────

  it('approving the §10 flag (one-click) resolves it (audited); send is then permitted', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const dealId = await createSendableDeal(rep);
    const lenderId = await createLender(admin, 'Statistical Permitted Funding LLC');
    const statId = await seedStatisticalDiscrepancy(prisma, {
      orgId: seed.orgA.orgId,
      dealId,
      checkName: 'rounding_anomaly',
    });

    try {
      // blocked while open.
      await request(app.getHttpServer())
        .post(`/deals/${dealId}/send`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ lenderIds: [lenderId] })
        .expect(409);

      // approve (one-click, no body beyond the action) resolves the §10 flag.
      await request(app.getHttpServer())
        .post(`/deals/${dealId}/discrepancies/${statId}/resolve`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ action: 'approve' })
        .expect(200);

      const row = await prisma.discrepancy.findFirst({ where: { id: statId } });
      expect(row!.status).toBe('approved');
      expect(row!.resolvedBy).toBeTruthy();

      const audit = await prisma.auditEvent.findFirst({
        where: { orgId: seed.orgA.orgId, targetId: dealId, action: 'discrepancy-approve' },
      });
      expect(audit).not.toBeNull();

      // now PERMITTED — a SendRecord is written + the deal advances to Sent.
      const sendRes = await request(app.getHttpServer())
        .post(`/deals/${dealId}/send`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ lenderIds: [lenderId] })
        .expect(200);
      const sends = sendRes.body as Array<{ lenderId: string }>;
      expect(sends).toHaveLength(1);
      expect(sends[0].lenderId).toBe(lenderId);

      const deal = await prisma.deal.findFirst({ where: { id: dealId } });
      expect(deal!.status).toBe('Sent');
    } finally {
      await cleanDeal(dealId);
    }
  });

  // ── Test 4: disqualify requires a reason (422 without); with a reason it resolves + audits ────

  it('disqualifying the §10 flag requires a reason (422 without); with a reason it resolves + audits', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const dealId = await createSendableDeal(rep);
    const statId = await seedStatisticalDiscrepancy(prisma, {
      orgId: seed.orgA.orgId,
      dealId,
      checkName: 'template_reuse',
    });

    try {
      // disqualify WITHOUT a reason -> 422 at the ValidationPipe edge (DTO @ValidateIf), row untouched.
      await request(app.getHttpServer())
        .post(`/deals/${dealId}/discrepancies/${statId}/resolve`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ action: 'disqualify' })
        .expect(422);
      let row = await prisma.discrepancy.findFirst({ where: { id: statId } });
      expect(row!.status).toBe('open');

      // disqualify WITH a reason -> 200, status=disqualified, reason stored, audited.
      await request(app.getHttpServer())
        .post(`/deals/${dealId}/discrepancies/${statId}/resolve`)
        .set('Authorization', `Bearer ${rep}`)
        .send({
          action: 'disqualify',
          reason: 'Reviewed; the shared template is two statements from the same bank, acceptable.',
        })
        .expect(200);
      row = await prisma.discrepancy.findFirst({ where: { id: statId } });
      expect(row!.status).toBe('disqualified');
      expect(row!.resolutionReason).toBe(
        'Reviewed; the shared template is two statements from the same bank, acceptable.',
      );

      const audit = await prisma.auditEvent.findFirst({
        where: { orgId: seed.orgA.orgId, targetId: dealId, action: 'discrepancy-disqualify' },
      });
      expect(audit).not.toBeNull();
    } finally {
      await cleanDeal(dealId);
    }
  });

  // ── Test 5: the §10 flag is NEVER auto-resolved — a human must act before it stops blocking ───

  it('the system never auto-resolves a §10 flag — it stays open and keeps blocking until a human acts', async () => {
    const rep = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const admin = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const dealId = await createSendableDeal(rep);
    const lenderId = await createLender(admin, 'Statistical NoAutoDQ Funding LLC');
    const statId = await seedStatisticalDiscrepancy(prisma, {
      orgId: seed.orgA.orgId,
      dealId,
      checkName: 'benford_deviation',
    });

    try {
      // a send attempt does NOT auto-resolve / auto-disqualify the flag — it stays open.
      await request(app.getHttpServer())
        .post(`/deals/${dealId}/send`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ lenderIds: [lenderId] })
        .expect(409);
      let row = await prisma.discrepancy.findFirst({ where: { id: statId } });
      expect(row!.status).toBe('open');

      // a SECOND send attempt still blocks — the flag never silently clears itself (D-06).
      await request(app.getHttpServer())
        .post(`/deals/${dealId}/send`)
        .set('Authorization', `Bearer ${rep}`)
        .send({ lenderIds: [lenderId] })
        .expect(409);
      row = await prisma.discrepancy.findFirst({ where: { id: statId } });
      expect(row!.status).toBe('open');
      expect(row!.resolvedBy).toBeNull();
      expect(row!.resolvedAt).toBeNull();

      // still listed as an OPEN item awaiting human action.
      const listRes = await request(app.getHttpServer())
        .get(`/deals/${dealId}/discrepancies`)
        .set('Authorization', `Bearer ${rep}`)
        .expect(200);
      const ids = (listRes.body as Array<{ id: string }>).map((r) => r.id);
      expect(ids).toContain(statId);
    } finally {
      await cleanDeal(dealId);
    }
  });

  // ── Test 6: cross-org access to a §10 flag is denied (403 / excluded, no existence leak) ──────

  it('a second org cannot read or resolve the first org §10 discrepancy (403 / excluded, no existence leak)', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const repB = await login(seed.orgB.rep.email, seed.orgB.rep.password);
    const dealId = await createSendableDeal(repA);
    const statId = await seedStatisticalDiscrepancy(prisma, {
      orgId: seed.orgA.orgId,
      dealId,
      checkName: 'impossible_sequence',
    });
    // a §10 row owned by org B (on org B's seed deal) — org A must not see it.
    const bId = await seedStatisticalDiscrepancy(prisma, {
      orgId: seed.orgB.orgId,
      dealId: seed.orgB.dealId,
    });

    try {
      // org B resolving org A's §10 row -> 403 (no existence leak); the row is untouched.
      await request(app.getHttpServer())
        .post(`/deals/${dealId}/discrepancies/${statId}/resolve`)
        .set('Authorization', `Bearer ${repB}`)
        .send({ action: 'approve' })
        .expect(403);
      const untouched = await prisma.discrepancy.findFirst({ where: { id: statId } });
      expect(untouched!.status).toBe('open');

      // org A listing its deal does NOT include org B's §10 row (and vice versa).
      const aList = await request(app.getHttpServer())
        .get(`/deals/${dealId}/discrepancies`)
        .set('Authorization', `Bearer ${repA}`)
        .expect(200);
      const aIds = (aList.body as Array<{ id: string }>).map((r) => r.id);
      expect(aIds).toContain(statId);
      expect(aIds).not.toContain(bId);
    } finally {
      await cleanDeal(dealId);
      await prisma.discrepancy.deleteMany({ where: { id: bId } });
    }
  });
});
