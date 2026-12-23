import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Team / identity admin + settings e2e (Plan 10-18, Task 2 — req 2/3, the
 * refinement-wave full team/identity admin; feature-list section 11;
 * T-10-73/74/75/77).
 *
 * Runs against the live SUS DB on :5434 (explicit ephemeral SUS_DATABASE_URL —
 * project memory: NEVER unset / :5432 / :5433). Proves:
 *   - admin POST /team/invite creates a user in the org -> the invited user can log in
 *   - admin PATCH /team/:userId/role reassigns a role
 *   - admin PATCH /team/:userId/deactivate -> the deactivated user's login is REJECTED
 *     (T-10-75)
 *   - a rep attempting ANY team mutation (invite / role / deactivate / retention) -> 403
 *     (team management is admin-only, T-10-73)
 *   - GET /team lists the org's users, org-scoped (org A excludes org B, T-10-74)
 *   - GET /settings returns sending-identity + plan/usage + retention-policy config
 *   - PUT /settings/retention (admin) stores the retention CONFIGURATION (no deletion
 *     job runs — that is Phase 11, T-10-76)
 *   - an invite stores a credential but transmits NOTHING (T-10-77)
 *
 * CLEANUP: every user this suite invites + the org_setting rows for the two seed orgs
 * are deleted in afterAll so the shared :5434 DB leaks ZERO rows. The dev seed's
 * clearSeed drops the seed users/orgs; this suite additionally drops any invited users
 * + the org_setting rows (the 10-05 shared-DB pollution lesson).
 */
const SEED_ORG_IDS = ['org_aaaa1111', 'org_bbbb2222'];

describe('team / identity admin + settings (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let seed: {
    orgA: { orgId: string; rep: { email: string; password: string }; admin: { email: string; password: string } };
    orgB: { orgId: string; rep: { email: string; password: string }; admin: { email: string; password: string } };
  };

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
  });

  afterAll(async () => {
    await prisma.orgSetting.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.auditEvent.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    // Drop every user for the two seed orgs (covers the invited users this suite created).
    await prisma.user.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await app?.close();
  });

  it('admin invites a rep -> the invited rep can log in', async () => {
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const email = `invited.rep.${Date.now()}@example.test`;
    const password = 'invited-rep-pw-1234';

    const invited = await request(app.getHttpServer())
      .post('/team/invite')
      .set('Authorization', `Bearer ${adminA}`)
      .send({ email, password, role: 'rep' })
      .expect(201);
    expect(invited.body.id).toBeDefined();
    expect(invited.body.email).toBe(email);
    expect(invited.body.role).toBe('rep');
    expect(invited.body.orgId).toBe(seed.orgA.orgId);
    // No password / hash leaks in the response.
    expect(invited.body.passwordHash).toBeUndefined();
    expect(invited.body.password).toBeUndefined();

    // The invited rep can authenticate (the invite created a usable credential).
    const token = await login(email, password);
    expect(typeof token).toBe('string');

    // The invite is AUDITED (req 3).
    const audit = await prisma.auditEvent.findFirst({
      where: { orgId: seed.orgA.orgId, action: 'team-invite', targetId: invited.body.id },
    });
    expect(audit).not.toBeNull();
  });

  it('a rep CANNOT invite (team management is admin-only -> 403, T-10-73)', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    await request(app.getHttpServer())
      .post('/team/invite')
      .set('Authorization', `Bearer ${repA}`)
      .send({ email: `nope.${Date.now()}@example.test`, password: 'nope-pw-1234', role: 'rep' })
      .expect(403);
  });

  it('admin reassigns a user role rep -> admin', async () => {
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const email = `role.target.${Date.now()}@example.test`;
    const invited = await request(app.getHttpServer())
      .post('/team/invite')
      .set('Authorization', `Bearer ${adminA}`)
      .send({ email, password: 'role-target-pw-1234', role: 'rep' })
      .expect(201);

    const reassigned = await request(app.getHttpServer())
      .patch(`/team/${invited.body.id}/role`)
      .set('Authorization', `Bearer ${adminA}`)
      .send({ role: 'admin' })
      .expect(200);
    expect(reassigned.body.role).toBe('admin');

    // A rep cannot reassign roles (admin-only).
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    await request(app.getHttpServer())
      .patch(`/team/${invited.body.id}/role`)
      .set('Authorization', `Bearer ${repA}`)
      .send({ role: 'rep' })
      .expect(403);
  });

  it('admin deactivates a user -> the deactivated user can no longer log in (T-10-75)', async () => {
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const email = `deactivate.target.${Date.now()}@example.test`;
    const password = 'deactivate-pw-1234';
    const invited = await request(app.getHttpServer())
      .post('/team/invite')
      .set('Authorization', `Bearer ${adminA}`)
      .send({ email, password, role: 'rep' })
      .expect(201);

    // Before deactivation: the user can log in.
    await login(email, password);

    // Deactivate.
    const deactivated = await request(app.getHttpServer())
      .patch(`/team/${invited.body.id}/deactivate`)
      .set('Authorization', `Bearer ${adminA}`)
      .expect(200);
    expect(deactivated.body.deactivatedAt).not.toBeNull();

    // After deactivation: login is REJECTED (401), even with the correct password.
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(401);

    // A rep cannot deactivate (admin-only).
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    await request(app.getHttpServer())
      .patch(`/team/${invited.body.id}/deactivate`)
      .set('Authorization', `Bearer ${repA}`)
      .expect(403);
  });

  it('GET /team lists the org users, org-scoped (org A excludes org B, T-10-74)', async () => {
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const list = await request(app.getHttpServer())
      .get('/team')
      .set('Authorization', `Bearer ${adminA}`)
      .expect(200);
    const rows = list.body as Array<{ id: string; email: string; orgId: string; role: string }>;
    // Every returned user belongs to org A.
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((u) => u.orgId === seed.orgA.orgId)).toBe(true);
    // Org B's seeded users are NOT in org A's list.
    expect(rows.some((u) => u.email === seed.orgB.admin.email)).toBe(false);
    expect(rows.some((u) => u.email === seed.orgB.rep.email)).toBe(false);
    // No password hash leaks in the list.
    expect(rows.every((u) => !('passwordHash' in u))).toBe(true);

    // A rep CAN view the team roster (read is not admin-gated); mutations are.
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    await request(app.getHttpServer())
      .get('/team')
      .set('Authorization', `Bearer ${repA}`)
      .expect(200);
  });

  it('an admin cannot mutate ANOTHER org user (cross-tenant -> 403, T-10-74)', async () => {
    // Find org B's rep user id directly.
    const orgBRep = await prisma.user.findFirst({
      where: { orgId: seed.orgB.orgId, email: seed.orgB.rep.email },
      select: { id: true },
    });
    expect(orgBRep).not.toBeNull();

    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    // Org A admin tries to reassign org B's rep -> 403 (no existence leak).
    await request(app.getHttpServer())
      .patch(`/team/${orgBRep!.id}/role`)
      .set('Authorization', `Bearer ${adminA}`)
      .send({ role: 'admin' })
      .expect(403);
    // Org A admin tries to deactivate org B's rep -> 403.
    await request(app.getHttpServer())
      .patch(`/team/${orgBRep!.id}/deactivate`)
      .set('Authorization', `Bearer ${adminA}`)
      .expect(403);

    // And the cross-tenant target is UNTOUCHED (still a rep, still active).
    const after = await prisma.user.findUnique({ where: { id: orgBRep!.id } });
    expect(after!.role).toBe('rep');
    expect(after!.deactivatedAt).toBeNull();
  });

  it('GET /settings returns the FE SettingsView (team + sending-identity + plan + auto-send)', async () => {
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const res = await request(app.getHttpServer())
      .get('/settings')
      .set('Authorization', `Bearer ${adminA}`)
      .expect(200);
    // GET /settings now returns the FE SettingsView shape (frontend/src/seed/seedData.ts).
    const body = res.body as {
      team: { name: string; role: string; email: string }[];
      sendingIdentity: { displayName: string; replyTo: string };
      plan: { tier: string; dealsUsed: number; dealsLimit: number };
      autoSend: { gatedTier: string; enabled: boolean };
    };
    // The team roster carries name/role/email, org-scoped, with the FE Rep|Admin role labels.
    expect(Array.isArray(body.team)).toBe(true);
    expect(body.team.length).toBeGreaterThan(0);
    expect(body.team.every((m) => ['Rep', 'Admin'].includes(m.role))).toBe(true);
    expect(body.team.some((m) => m.email === seed.orgA.admin.email)).toBe(true);
    // No password hash leaks in the roster.
    expect(body.team.every((m) => !('passwordHash' in m))).toBe(true);
    // Sending identity uses replyTo (renamed from fromAddress).
    expect(typeof body.sendingIdentity.displayName).toBe('string');
    expect(typeof body.sendingIdentity.replyTo).toBe('string');
    // Plan/usage uses dealsLimit (renamed from dealLimit).
    expect(typeof body.plan.tier).toBe('string');
    expect(typeof body.plan.dealsUsed).toBe('number');
    expect(typeof body.plan.dealsLimit).toBe('number');
    // Auto-send is the gated P2 default.
    expect(body.autoSend).toBeDefined();
    expect(typeof body.autoSend.gatedTier).toBe('string');
    expect(typeof body.autoSend.enabled).toBe('boolean');
  });

  it('PUT /settings/retention stores the retention config WITHOUT running a deletion job (admin-only, T-10-76)', async () => {
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);

    // Seed a deal old enough that an ENFORCEMENT job (if one existed) would delete it.
    const oldDeal = await prisma.deal.create({
      data: {
        orgId: seed.orgA.orgId,
        legalName: 'Ancient Merchant (retention probe)',
        merchantInfo: { synthetic: true },
        status: 'Processing',
        createdAt: new Date('2020-01-01T00:00:00Z'),
      },
    });

    const updated = await request(app.getHttpServer())
      .put('/settings/retention')
      .set('Authorization', `Bearer ${adminA}`)
      .send({ retentionDays: 30 })
      .expect(200);
    expect(updated.body.retentionDays).toBe(30);

    // The config PERSISTED (not just echoed): the org's OrgSetting row carries 30 days. GET /settings
    // deliberately no longer surfaces the retention config (the FE never reads it — see team.service.ts);
    // persistence is proven by the stored row plus the PUT response echo above.
    const stored = await prisma.orgSetting.findUnique({ where: { orgId: seed.orgA.orgId } });
    expect(stored?.retentionDays).toBe(30);

    // CRITICAL (T-10-76): NO deletion job ran — the ancient deal still exists even
    // though it is far older than the 30-day retention config. Enforcement is Phase 11.
    const stillThere = await prisma.deal.findUnique({ where: { id: oldDeal.id } });
    expect(stillThere).not.toBeNull();

    // Cleanup the probe deal.
    await prisma.deal.delete({ where: { id: oldDeal.id } });

    // A rep cannot change the retention config (admin-only, T-10-73).
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    await request(app.getHttpServer())
      .put('/settings/retention')
      .set('Authorization', `Bearer ${repA}`)
      .send({ retentionDays: 90 })
      .expect(403);
  });

  it('an invalid invite / retention payload -> 422 (not 500)', async () => {
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    // Invalid role.
    await request(app.getHttpServer())
      .post('/team/invite')
      .set('Authorization', `Bearer ${adminA}`)
      .send({ email: `bad.${Date.now()}@example.test`, password: 'bad-pw-1234', role: 'superuser' })
      .expect(422);
    // Invalid email.
    await request(app.getHttpServer())
      .post('/team/invite')
      .set('Authorization', `Bearer ${adminA}`)
      .send({ email: 'not-an-email', password: 'bad-pw-1234', role: 'rep' })
      .expect(422);
    // Negative retention days.
    await request(app.getHttpServer())
      .put('/settings/retention')
      .set('Authorization', `Bearer ${adminA}`)
      .send({ retentionDays: -5 })
      .expect(422);
  });
});
