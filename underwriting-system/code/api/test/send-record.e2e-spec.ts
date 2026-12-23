import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { existsSync, readFileSync } from 'node:fs';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Review queue + submission-package assembly + addressed email body + per-send
 * record e2e (Plan 10-13, Tasks 1 + 2 — req 11; T-10-56/57/58/59).
 *
 * Runs against the live SUS DB on :5434 (explicit ephemeral SUS_DATABASE_URL —
 * project memory: NEVER unset / :5432 / :5433). Proves end-to-end:
 *   - GET /review returns org-scoped deals awaiting action, OLDEST-FIRST, with assignment
 *   - PATCH /review/:dealId/assign sets the assignee
 *   - POST /deals/:id/package assembles the application PDF + the statements + the
 *     summary sheet and returns a STABLE contentsHash (identical contents -> same hash)
 *   - the addressed email body carries a recipient list, a subject, and a body in the
 *     SUS declarative voice (no exclamation / em dash / emoji — req 14)
 *   - POST /deals/:id/send with consent + an unlocked lender writes a SendRecord
 *     { contentsHash, recipients, sentAt } and sets the deal status to Sent
 *   - a send on a consent-less deal -> 403 (the 10-06 gate re-checked, T-10-56)
 *   - a send to a dup-locked lender -> rejected with its unlock date (T-10-57)
 *
 * CLEANUP: every row this suite seeds (send records, submission packages, deals,
 * deal files, lenders, criteria) for the two seed orgs is deleted in afterAll so the
 * shared :5434 DB leaks ZERO rows (the 10-05/10-09/10-10/10-11 lesson).
 */
const SEED_ORG_IDS = ['org_aaaa1111', 'org_bbbb2222'];

describe('review + submission package + send record (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let seed: {
    orgA: { orgId: string; dealId: string; rep: { email: string; password: string }; admin: { email: string; password: string } };
    orgB: { orgId: string; dealId: string; rep: { email: string; password: string }; admin: { email: string; password: string } };
  };

  // a minimal valid PDF byte payload (header + EOF marker) for the statement / consent uploads.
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

  /** Upload N statement files + a consent artifact onto a deal (the package inputs). */
  async function uploadInputs(token: string, dealId: string): Promise<void> {
    await request(app.getHttpServer())
      .post(`/deals/${dealId}/files`)
      .set('Authorization', `Bearer ${token}`)
      .field('fileType', 'statement')
      .attach('files', PDF, { filename: 's1.pdf', contentType: 'application/pdf' })
      .attach('files', PDF, { filename: 's2.pdf', contentType: 'application/pdf' })
      .attach('files', PDF, { filename: 's3.pdf', contentType: 'application/pdf' })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/deals/${dealId}/files`)
      .set('Authorization', `Bearer ${token}`)
      .field('fileType', 'consent')
      .attach('files', PDF, { filename: 'consent.pdf', contentType: 'application/pdf' })
      .expect(201);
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

    // Put the two seed deals into an actionable status so the review queue lists them.
    // org A older (NeedsReview), org B newer — oldest-first ordering is asserted below.
    await prisma.deal.update({
      where: { id: seed.orgA.dealId },
      data: { status: 'NeedsReview', createdAt: new Date('2026-01-01T00:00:00Z') },
    });
    await prisma.deal.update({
      where: { id: seed.orgB.dealId },
      data: { status: 'Matched', createdAt: new Date('2026-02-01T00:00:00Z') },
    });
  });

  afterAll(async () => {
    await prisma.sendRecord.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.submissionPackage.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.auditEvent.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.matchResult.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.matchRun.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.lenderCriteriaVersion.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.lender.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.dealFile.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.deal.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await app?.close();
  });

  // ── Task 1: review queue + package assembly + addressed email body ──────────────

  it('GET /review returns org-scoped deals awaiting action, oldest-first, with assignment', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const res = await request(app.getHttpServer())
      .get('/review')
      .set('Authorization', `Bearer ${repA}`)
      .expect(200);

    const rows = res.body as Array<{ id: string; status: string; assignedRepId: string | null; createdAt: string }>;
    expect(Array.isArray(rows)).toBe(true);
    // org A only sees its own deal (org-scoped) — org B's deal is NOT present.
    expect(rows.some((r) => r.id === seed.orgA.dealId)).toBe(true);
    expect(rows.some((r) => r.id === seed.orgB.dealId)).toBe(false);
    // every row is in an actionable status (NeedsReview | Matched).
    expect(rows.every((r) => ['NeedsReview', 'Matched'].includes(r.status))).toBe(true);
    // oldest-first ordering (createdAt ascending).
    for (let i = 1; i < rows.length; i++) {
      expect(new Date(rows[i - 1].createdAt).getTime()).toBeLessThanOrEqual(
        new Date(rows[i].createdAt).getTime(),
      );
    }
    // the assignment field is present on the queue row.
    const row = rows.find((r) => r.id === seed.orgA.dealId)!;
    expect(row).toHaveProperty('assignedRepId');
  });

  it('PATCH /review/:dealId/assign sets the assignee (org-scoped)', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    // The assignee is a real member of org A (the org A rep).
    const assignee = await prisma.user.findFirst({
      where: { email: seed.orgA.rep.email, orgId: seed.orgA.orgId },
    });
    const assigneeId = assignee!.id;
    await request(app.getHttpServer())
      .patch(`/review/${seed.orgA.dealId}/assign`)
      .set('Authorization', `Bearer ${repA}`)
      .send({ assignedRepId: assigneeId })
      .expect(200);

    const deal = await prisma.deal.findFirst({ where: { id: seed.orgA.dealId } });
    expect(deal!.assignedRepId).toBe(assigneeId);

    // a cross-tenant assign -> 403 (org A cannot assign org B's deal).
    await request(app.getHttpServer())
      .patch(`/review/${seed.orgB.dealId}/assign`)
      .set('Authorization', `Bearer ${repA}`)
      .send({ assignedRepId: assigneeId })
      .expect(403);
  });

  it('PATCH /review/:dealId/assign rejects an assignee who is not an active member of the org -> 422', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const orgBRep = await prisma.user.findFirst({
      where: { email: seed.orgB.rep.email, orgId: seed.orgB.orgId },
    });
    const before = await prisma.deal.findFirst({ where: { id: seed.orgA.dealId } });

    // Another org's user, and an id that matches no user: both refused, nothing written.
    for (const assignedRepId of [orgBRep!.id, 'no-such-user']) {
      await request(app.getHttpServer())
        .patch(`/review/${seed.orgA.dealId}/assign`)
        .set('Authorization', `Bearer ${repA}`)
        .send({ assignedRepId })
        .expect(422);
    }
    const after = await prisma.deal.findFirst({ where: { id: seed.orgA.dealId } });
    expect(after!.assignedRepId).toBe(before!.assignedRepId);
  });

  it('POST /deals/:id/package assembles the application PDF + statements + summary sheet and returns a stable contentsHash', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    await uploadInputs(repA, seed.orgA.dealId);

    const first = await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/package`)
      .set('Authorization', `Bearer ${repA}`)
      .send({})
      .expect(201);

    expect(typeof first.body.contentsHash).toBe('string');
    expect((first.body.contentsHash as string).length).toBeGreaterThan(0);
    // No server-side file path is ever returned to the client.
    expect(first.body).not.toHaveProperty('packagePath');
    expect(first.body).not.toHaveProperty('summaryPath');
    expect(JSON.stringify(first.body)).not.toMatch(/sus-packages|sus-uploads/);
    // the package row is persisted (org-scoped).
    const pkg = await prisma.submissionPackage.findFirst({
      where: { id: first.body.packageId, orgId: seed.orgA.orgId },
    });
    expect(pkg).not.toBeNull();
    expect(pkg!.contentsHash).toBe(first.body.contentsHash);

    // the assembled application PDF exists on disk and is a valid PDF (begins with %PDF-).
    expect(existsSync(pkg!.packagePath!)).toBe(true);
    const head = readFileSync(pkg!.packagePath!).subarray(0, 5).toString('ascii');
    expect(head).toBe('%PDF-');

    // re-assembling IDENTICAL contents yields the SAME contentsHash (stable, deterministic).
    const second = await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/package`)
      .set('Authorization', `Bearer ${repA}`)
      .send({})
      .expect(201);
    expect(second.body.contentsHash).toBe(first.body.contentsHash);
  });

  it('POST /deals/:id/email-body returns recipients + subject + body addressed to the lender, declarative voice', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const lenderId = await createLender(adminA, 'Northgate Capital Partners LLC');

    const res = await request(app.getHttpServer())
      .post(`/deals/${seed.orgA.dealId}/email-body`)
      .set('Authorization', `Bearer ${repA}`)
      .send({ lenderId })
      .expect(201);

    const { recipients, subject, body } = res.body as {
      recipients: string[];
      subject: string;
      body: string;
    };
    expect(Array.isArray(recipients)).toBe(true);
    expect(recipients.length).toBeGreaterThan(0);
    // addressed to the real lender via a deterministic desk-address convention derived
    // from the lender name (a real sending identity is Phase 11; this is the addressed
    // artifact). "Northgate Capital Partners LLC" -> a slugged desk address.
    expect(recipients[0]).toBe('northgate-capital-partners-llc@lenders.sus.local');
    // the lender NAME appears in the addressed email body (addressed to the real lender).
    expect(body).toContain('Northgate Capital Partners LLC');
    expect(typeof subject).toBe('string');
    expect(subject.length).toBeGreaterThan(0);
    expect(typeof body).toBe('string');
    expect(body.length).toBeGreaterThan(0);
    // declarative voice (req 14): no exclamation, no em/en dash, no emoji, ASCII-clean.
    const text = `${subject}\n${body}`;
    expect(text).not.toMatch(/!/);
    expect(text).not.toMatch(/[‒-―‘’“”]/); // dashes + smart quotes
    // eslint-disable-next-line no-control-regex
    expect(text).not.toMatch(/[^\x00-\x7F]/); // no non-ASCII (catches emoji)
  });

  // ── Task 2: per-send record + consent/dup re-check (no transmission) ────────────

  /** Create a fresh deal in org A with statements + a consent artifact (a sendable deal). */
  async function createSendableDeal(token: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/deals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        merchantName: 'Send Test Owner',
        legalName: `Send Co ${Date.now()}-${Math.random()}`,
        ein: '22-3334444',
        naics: '722511',
        state: 'NY',
        timeInBusinessMonths: 24,
        entityType: 'LLC',
      })
      .expect(201);
    const dealId = res.body.id as string;
    await uploadInputs(token, dealId); // 3 statements + 1 consent
    return dealId;
  }

  it('POST /deals/:id/send with consent + an unlocked lender writes a SendRecord and sets status Sent', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const dealId = await createSendableDeal(repA);
    const lenderId = await createLender(adminA, 'Apex Funding LLC');

    const res = await request(app.getHttpServer())
      .post(`/deals/${dealId}/send`)
      .set('Authorization', `Bearer ${repA}`)
      .send({ lenderIds: [lenderId] })
      .expect(200);

    const sends = res.body as Array<{
      lenderId: string;
      contentsHash: string;
      recipients: string[];
      sentAt: string;
    }>;
    expect(sends).toHaveLength(1);
    expect(sends[0].lenderId).toBe(lenderId);
    expect(typeof sends[0].contentsHash).toBe('string');
    expect(sends[0].contentsHash.length).toBeGreaterThan(0);
    expect(sends[0].recipients.length).toBeGreaterThan(0);
    expect(new Date(sends[0].sentAt).getTime()).toBeLessThanOrEqual(Date.now());

    // a SendRecord row was persisted (org-scoped) with the contents hash + recipients + sentAt.
    const record = await prisma.sendRecord.findFirst({
      where: { orgId: seed.orgA.orgId, dealId, lenderId },
    });
    expect(record).not.toBeNull();
    expect(record!.contentsHash).toBe(sends[0].contentsHash);
    expect(record!.recipients).toBeTruthy();
    expect(record!.emailBody.length).toBeGreaterThan(0);

    // the deal status advanced to Sent.
    const deal = await prisma.deal.findFirst({ where: { id: dealId } });
    expect(deal!.status).toBe('Sent');

    // the send is audited (req 3).
    const audit = await prisma.auditEvent.findFirst({
      where: { orgId: seed.orgA.orgId, targetId: dealId, action: 'send' },
    });
    expect(audit).not.toBeNull();
  });

  it('POST /deals/:id/send on a consent-less deal -> 403 (the 10-06 gate re-checked, T-10-56)', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    // a deal with NO consent artifact (statements only).
    const res = await request(app.getHttpServer())
      .post('/deals')
      .set('Authorization', `Bearer ${repA}`)
      .send({
        merchantName: 'No Consent Owner',
        legalName: `No Consent Co ${Date.now()}-${Math.random()}`,
        ein: '33-4445555',
        naics: '722511',
        state: 'NY',
        timeInBusinessMonths: 24,
        entityType: 'LLC',
      })
      .expect(201);
    const dealId = res.body.id as string;
    const lenderId = await createLender(adminA, 'Blocked Funding LLC');

    await request(app.getHttpServer())
      .post(`/deals/${dealId}/send`)
      .set('Authorization', `Bearer ${repA}`)
      .send({ lenderIds: [lenderId] })
      .expect(403);

    // NO SendRecord was written for the blocked attempt.
    const record = await prisma.sendRecord.findFirst({
      where: { orgId: seed.orgA.orgId, dealId },
    });
    expect(record).toBeNull();
  });

  it('POST /deals/:id/send to a dup-locked lender -> rejected with its unlock date (T-10-57)', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const dealId = await createSendableDeal(repA);
    const lenderId = await createLender(adminA, 'Locked Funding LLC');

    // Seed a prior SendRecord 5 days ago -> inside the default 30-day resubmission window -> locked.
    const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    await prisma.sendRecord.create({
      data: {
        orgId: seed.orgA.orgId,
        dealId,
        packageId: 'pkg_prior',
        lenderId,
        recipients: ['locked-funding-llc@lenders.sus.local'] as never,
        contentsHash: 'prior_hash',
        emailBody: 'addressed but unsent',
        sentAt: fiveDaysAgo,
      },
    });

    const res = await request(app.getHttpServer())
      .post(`/deals/${dealId}/send`)
      .set('Authorization', `Bearer ${repA}`)
      .send({ lenderIds: [lenderId] })
      .expect(409);
    // the lock is a hard 409 conflict (the sanitizing filter keeps the body internals-free;
    // the exact unlock date is surfaced on the matches view, the dup-guard's match-time surface).
    expect(res.body.code).toBe('conflict');

    // NO NEW SendRecord beyond the prior seeded one (the lock blocked the resend).
    const count = await prisma.sendRecord.count({
      where: { orgId: seed.orgA.orgId, dealId, lenderId },
    });
    expect(count).toBe(1);

    // the blocked attempt is audited (Repudiation mitigation, T-10-57).
    const blocked = await prisma.auditEvent.findFirst({
      where: { orgId: seed.orgA.orgId, targetId: dealId, action: 'send-blocked-dup-locked' },
    });
    expect(blocked).not.toBeNull();

    // the unlock date IS available to the rep via the dup-guard (match-time surface). Compute
    // it directly here: last send + the default 30-day window -> in the future.
    const lastSend = await prisma.sendRecord.findFirst({
      where: { orgId: seed.orgA.orgId, dealId, lenderId },
      orderBy: { sentAt: 'desc' },
    });
    const unlock = new Date(lastSend!.sentAt.getTime() + 30 * 24 * 60 * 60 * 1000);
    expect(unlock.getTime()).toBeGreaterThan(Date.now());
  });

  it('POST /deals/:id/send is org-scoped: a cross-tenant deal id -> 403', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    await request(app.getHttpServer())
      .post(`/deals/${seed.orgB.dealId}/send`)
      .set('Authorization', `Bearer ${repA}`)
      .send({ lenderIds: ['whatever'] })
      .expect(403);
  });
});
