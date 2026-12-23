// Phase 09 Plan 08 — NODE_ENV-gated B2B subscriber seeding controller.
//
// Materializes the all-paths subscriber roster (seed-roster.ts) — accounts +
// hash-at-rest keys — so the dashboard (Plan 13) and the BOLA/tenancy isolation
// e2e (Task 3) have >=2 sandbox tenants to exercise. Mirrors apps/api/src/dev/
// dev.controller.ts: every route is @Public() (opted out of the global
// ApiKeyGuard so fixtures/CLI hit them without an sk_* key) AND env-gated so the
// surface never exists in a live build (the routes seed/clear DB state).

import { BadRequestException, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { DevOriginGuard } from './dev-origin.guard';
import { ApiExcludeController } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../auth/api-key.decorator';
import { ApiKeyRegistry } from '../auth/api-key.registry';
import { mintSessionToken } from '../subscriber/subscriber-auth.guard';
import { randomUUID } from 'node:crypto';
import {
  SEED_ROSTER,
  type RosterRow,
  type SeedAccountSpec,
  type SeededAccount,
  type SeededKey,
} from './seed-roster';
import type { KeyEnv } from '../auth/api-key.decorator';

// Excluded from the public OpenAPI surface (T-09-42): the dev seed/reset routes are
// NODE_ENV-gated internal infra and never part of the product API surface.
@ApiExcludeController()
@Public()
// Browsers only from the dashboard's origin (no cross-site POST, no rebinding).
@UseGuards(DevOriginGuard)
@Controller('dev')
export class DevController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: ApiKeyRegistry,
  ) {}

  /**
   * POST /dev/seed-roster — materialize the all-paths roster into Postgres.
   * Idempotent: each account is upserted by its stable id and its keys are
   * cleared + re-minted so a re-run lands a clean roster. Returns the minted
   * full secrets (in-process only) so the isolation tests can present real keys.
   */
  @Post('seed-roster')
  async seedRoster(): Promise<{ seeded: number; roster: SeededAccount[] }> {
    this.requireDev();
    const roster: SeededAccount[] = [];
    for (const spec of SEED_ROSTER) {
      roster.push(await this.materializeAccount(spec));
    }
    return { seeded: roster.length, roster };
  }

  /**
   * GET /dev/roster — the dashboard + isolation-test enumeration. Returns each
   * seeded account with its ACTIVE key count + the distinct key envs. NO secrets.
   */
  @Get('roster')
  async getRoster(): Promise<RosterRow[]> {
    this.requireDev();
    const accounts = await this.prisma.account.findMany({
      orderBy: { createdAt: 'asc' },
      include: { apiKeys: true },
    });
    return accounts.map((a) => ({
      accountId: a.id,
      subscriptionTier: a.subscriptionTier as RosterRow['subscriptionTier'],
      keyCount: a.apiKeys.filter((k) => k.status === 'active').length,
      envs: [...new Set(a.apiKeys.map((k) => k.env as KeyEnv))],
      // Signed session token (CR-04) — the dashboard signs in with THIS, not the
      // bare accountId. Handed out only by this NODE_ENV-gated demo route.
      sessionToken: mintSessionToken(a.id),
    }));
  }

  /**
   * POST /dev/reset — clear the roster accounts (cascade drops their keys +
   * reports + access groups) then re-seed. The explicit demo-rewind path.
   */
  @Post('reset')
  async reset(): Promise<{ reset: true; cleared: number; reseeded: number }> {
    this.requireDev();
    const ids = SEED_ROSTER.map((s) => s.accountId);
    // Cascade (schema onDelete: Cascade) drops api_keys/reports/access_groups.
    const cleared = await this.prisma.account.deleteMany({
      where: { id: { in: ids } },
    });
    const seed = await this.seedRoster();
    return { reset: true, cleared: cleared.count, reseeded: seed.seeded };
  }

  // ── helpers ────────────────────────────────────────────────────────────────

  /** Upsert one account + (re)mint its keys; returns the in-process secrets. */
  private async materializeAccount(spec: SeedAccountSpec): Promise<SeededAccount> {
    await this.prisma.account.upsert({
      where: { id: spec.accountId },
      create: {
        id: spec.accountId,
        name: spec.label,
        subscriptionTier: spec.subscriptionTier,
      },
      update: { name: spec.label, subscriptionTier: spec.subscriptionTier },
    });

    // Clean re-seed: drop any prior keys for this account so a re-run is idempotent.
    await this.prisma.apiKey.deleteMany({ where: { accountId: spec.accountId } });

    const keys: SeededKey[] = [];
    for (const keySpec of spec.keys) {
      const minted = this.registry.mintKey(keySpec.env);
      const apiKeyId = randomUUID();
      await this.prisma.apiKey.create({
        data: {
          id: apiKeyId,
          accountId: spec.accountId,
          displayPrefix: minted.displayPrefix,
          hash: minted.hash,
          env: keySpec.env,
          outputTier: keySpec.outputTier,
          rateTier: keySpec.rateTier,
          status: keySpec.status,
        },
      });
      keys.push({
        label: keySpec.label,
        apiKeyId,
        full: minted.full,
        displayPrefix: minted.displayPrefix,
        env: keySpec.env,
        outputTier: keySpec.outputTier,
        rateTier: keySpec.rateTier,
        status: keySpec.status,
      });
    }

    return {
      accountId: spec.accountId,
      label: spec.label,
      subscriptionTier: spec.subscriptionTier,
      keys,
    };
  }

  /**
   * Env gate (mirrors apps/api WR-04): these unauthenticated, DESTRUCTIVE routes
   * (reset/seed wipe + re-create account rows) are enabled ONLY under automated
   * tests (NODE_ENV=test) or an explicit DEV_ENDPOINTS_ENABLED=true opt-in, and
   * NEVER in production. A plain non-production deploy does not expose them.
   */
  private requireDev() {
    const enabled =
      process.env.NODE_ENV === 'test' ||
      process.env.DEV_ENDPOINTS_ENABLED === 'true';
    if (process.env.NODE_ENV === 'production' || !enabled) {
      throw new BadRequestException(
        'dev endpoints disabled — set DEV_ENDPOINTS_ENABLED=true to enable in non-production',
      );
    }
  }
}
