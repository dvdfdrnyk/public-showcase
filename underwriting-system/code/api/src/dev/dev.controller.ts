// dev.controller.ts — the NODE_ENV-gated SUS seed/probe surface (Plan 10-04).
//
// Reimplemented standalone from the b2b-api dev.controller analog (D-04). Two jobs:
//
//   1. SEED the two-org fixture (org A + org B, each with a rep + an admin user +
//      one deal) so the tenancy/roles e2e suites have data. The shape mirrors the
//      Python conftest two_org_seed (10-03): non-overlapping org ids + deal ids,
//      synthetic merchants (D-23 — test-only, never carries to Ph11).
//
//   2. Expose the PROBE routes the structural e2e exercises against the global
//      guards + the OwnedRepository tenancy base:
//        - GET /dev/whoami      (any authenticated principal)
//        - GET /dev/admin-only  (@Roles('admin') — rep -> 403)
//        - GET /dev/deals/:id   (org-scoped findOwned -> 403 on cross-tenant; D-19)
//        - GET /dev/boom        (throws -> exercises the sanitizing 500 path)
//
// EVERY route is gated: the controller is registered in the AppModule graph only
// outside production (app.module DevModule conditional) AND requireDev() is the
// runtime belt-and-suspenders. The seed/reset routes are @Public() (no token
// needed to bootstrap); the probe routes are NOT @Public() so the guards apply.

import {
  BadRequestException,
  Controller,
  Get,
  InternalServerErrorException,
  Param,
  Post,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from '../auth/auth.service';
import { Public } from '../auth/public.decorator';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser, type AuthPrincipal } from '../auth/current-user.decorator';
import {
  OwnedRepository,
  notFoundOrForbidden,
} from '../common/owned.repository';

/** Stable synthetic ids mirroring the Python conftest two_org_seed (10-03). */
const SEED = {
  orgA: {
    orgId: 'org_aaaa1111',
    name: 'Northgate Holdings',
    dealId: 'deal_a0001',
    rep: { email: 'rep.a@example.test', password: 'rep-a-pw-1234' },
    admin: { email: 'admin.a@example.test', password: 'admin-a-pw-1234' },
    deal: { legalName: 'Northgate Provisions LLC', dba: 'Northgate Cafe', state: 'NY' },
  },
  orgB: {
    orgId: 'org_bbbb2222',
    name: 'Westbrook Holdings',
    dealId: 'deal_b0001',
    rep: { email: 'rep.b@example.test', password: 'rep-b-pw-1234' },
    admin: { email: 'admin.b@example.test', password: 'admin-b-pw-1234' },
    deal: { legalName: 'Westbrook Auto Works Inc', dba: 'Westbrook Auto', state: 'TX' },
  },
} as const;

interface SeedResult {
  orgA: SeededOrg;
  orgB: SeededOrg;
}
interface SeededOrg {
  orgId: string;
  dealId: string;
  rep: { email: string; password: string };
  admin: { email: string; password: string };
}

@Controller('dev')
export class DevController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  /**
   * POST /dev/seed-two-orgs — materialize org A + org B (each a rep + admin user +
   * one deal). Idempotent: clears the two seed orgs first, then re-creates. Returns
   * the org ids, deal ids, and plaintext creds (in-process only) so the e2e suites
   * can log in as each principal. @Public() so the suite can seed before it has a token.
   */
  @Public()
  @Post('seed-two-orgs')
  async seedTwoOrgs(): Promise<SeedResult> {
    this.requireDev();
    await this.clearSeed();
    const orgA = await this.materializeOrg(SEED.orgA);
    const orgB = await this.materializeOrg(SEED.orgB);
    return { orgA, orgB };
  }

  /** POST /dev/reset — clear the two seed orgs then re-seed. The demo-rewind path. */
  @Public()
  @Post('reset')
  async reset(): Promise<{ reset: true } & SeedResult> {
    this.requireDev();
    const seeded = await this.seedTwoOrgs();
    return { reset: true, ...seeded };
  }

  // ── probe routes (NOT @Public — the global guards apply) ──────────────────────

  /** Any authenticated principal — proves JwtAuthGuard attaches req.user. */
  @Get('whoami')
  whoami(@CurrentUser() user: AuthPrincipal): AuthPrincipal {
    this.requireDev();
    return user;
  }

  /** Admin-only — proves RolesGuard 403s a rep and passes an admin. */
  @Roles('admin')
  @Get('admin-only')
  adminOnly(@CurrentUser() user: AuthPrincipal): { ok: true; orgId: string } {
    this.requireDev();
    return { ok: true, orgId: user.orgId };
  }

  /**
   * Org-scoped deal read (D-19, T-10-13). Uses the OwnedRepository findOwned with
   * orgId from the JWT principal IN the WHERE — a deal owned by another org
   * resolves to null and maps to 403 (notFoundOrForbidden), proving cross-tenant
   * isolation. The caller's orgId comes from the verified token, never the URL.
   */
  @Get('deals/:id')
  async getDeal(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
  ): Promise<unknown> {
    this.requireDev();
    const deals = new OwnedRepository(this.prisma.deal as never);
    const row = await deals.findOwned({ id, orgId: user.orgId });
    if (!row) notFoundOrForbidden();
    return row;
  }

  /** Throws an unexpected error — exercises the sanitizing 500 path of the filter. */
  @Get('boom')
  boom(): never {
    this.requireDev();
    throw new InternalServerErrorException('synthetic boom');
  }

  // ── helpers ───────────────────────────────────────────────────────────────────

  private async materializeOrg(
    spec: (typeof SEED)['orgA'] | (typeof SEED)['orgB'],
  ): Promise<SeededOrg> {
    await this.prisma.org.create({ data: { id: spec.orgId, name: spec.name } });
    const repHash = await AuthService.hashPassword(spec.rep.password);
    const adminHash = await AuthService.hashPassword(spec.admin.password);
    await this.prisma.user.create({
      data: {
        orgId: spec.orgId,
        email: spec.rep.email,
        passwordHash: repHash,
        role: 'rep',
      },
    });
    await this.prisma.user.create({
      data: {
        orgId: spec.orgId,
        email: spec.admin.email,
        passwordHash: adminHash,
        role: 'admin',
      },
    });
    await this.prisma.deal.create({
      data: {
        id: spec.dealId,
        orgId: spec.orgId,
        legalName: spec.deal.legalName,
        dba: spec.deal.dba,
        state: spec.deal.state,
        merchantInfo: { synthetic: true },
        status: 'Processing',
      },
    });
    return {
      orgId: spec.orgId,
      dealId: spec.dealId,
      rep: { email: spec.rep.email, password: spec.rep.password },
      admin: { email: spec.admin.email, password: spec.admin.password },
    };
  }

  /**
   * Drop EVERYTHING owned by the two seed orgs, scoped by orgId, so a re-seed starts from a
   * truly clean slate. Critically this purges every org-scoped table BY orgId (not by
   * current-deal id): the schema declares ZERO foreign keys (bare scalar dealId/statementId/…),
   * so deleting a deal does NOT cascade to its parse_jobs / files / statements — they would
   * ORPHAN (orgId set, parent row gone) and linger across the shared-DB e2e run, skewing
   * org-scoped aggregates. (Concretely: leftover parse_jobs inflated analytics.parseFailureRate
   * to 1/31 in the full suite vs the seeded 1/5 in isolation.) With no FK constraints, deletion
   * order is unconstrained, so we just sweep every org-scoped table then the org rows themselves.
   */
  private async clearSeed(): Promise<void> {
    const orgIds = [SEED.orgA.orgId, SEED.orgB.orgId];
    const where = { orgId: { in: orgIds } };
    // Every org-scoped table (all carry orgId) — purged by orgId so orphaned children go too.
    await this.prisma.transaction.deleteMany({ where });
    await this.prisma.matchResult.deleteMany({ where });
    await this.prisma.reconResult.deleteMany({ where });
    await this.prisma.scrubMetric.deleteMany({ where });
    await this.prisma.discrepancy.deleteMany({ where });
    await this.prisma.detectedPosition.deleteMany({ where });
    await this.prisma.funderSignature.deleteMany({ where });
    await this.prisma.sendRecord.deleteMany({ where });
    await this.prisma.submissionPackage.deleteMany({ where });
    await this.prisma.offer.deleteMany({ where });
    await this.prisma.statement.deleteMany({ where });
    await this.prisma.matchRun.deleteMany({ where });
    await this.prisma.parseJob.deleteMany({ where });
    await this.prisma.dealFile.deleteMany({ where });
    await this.prisma.lenderCriteriaVersion.deleteMany({ where });
    await this.prisma.lender.deleteMany({ where });
    await this.prisma.orgSetting.deleteMany({ where });
    await this.prisma.auditEvent.deleteMany({ where });
    await this.prisma.deal.deleteMany({ where });
    await this.prisma.user.deleteMany({ where });
    await this.prisma.org.deleteMany({ where: { id: { in: orgIds } } });
  }

  /**
   * Runtime gate (belt-and-suspenders to the app.module conditional). These
   * unauthenticated, DESTRUCTIVE seed/reset routes are enabled ONLY under tests
   * (NODE_ENV=test) or an explicit SUS_DEV_ENDPOINTS=true opt-in, and NEVER in
   * production.
   */
  private requireDev(): void {
    const enabled =
      process.env.NODE_ENV === 'test' ||
      process.env.SUS_DEV_ENDPOINTS === 'true';
    if (process.env.NODE_ENV === 'production' || !enabled) {
      throw new BadRequestException(
        'dev endpoints disabled — set SUS_DEV_ENDPOINTS=true to enable in non-production',
      );
    }
  }
}
