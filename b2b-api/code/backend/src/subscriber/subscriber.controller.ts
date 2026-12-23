import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import { Public, type KeyEnv, type Tier } from '../auth/api-key.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { KeysService } from '../keys/keys.service';
import { AccountsService } from '../accounts/accounts.service';
import { UsageCallRepository } from '../metering/usage-call.repository';
import { ReportsRepository } from '../reports/reports.repository';
import { toFullReportRow } from '../underwrite/underwrite.service';
import { serialize } from '../underwrite/report.serializer';
import {
  SubscriberAuthGuard,
  type SubscriberRequest,
} from './subscriber-auth.guard';
import {
  ActiveSetDto,
  CreateAccessGroupDto,
  GenerateKeyDto,
  SetTierDto,
} from './subscriber.dto';

/**
 * SubscriberController (Plan 13, Req 11/12 / D-15/16) — the self-service
 * developer-dashboard backend surface.
 *
 * Every route is:
 *   - @Public() w.r.t. the global B2B ApiKeyGuard (a holder of an sk_* key is
 *     NOT what authenticates here — D-15, T-09-49), and
 *   - guarded by SubscriberAuthGuard (the pre-seeded demo subscriber session),
 *   - SCOPED to req.subscriber.accountId — NO cross-tenant access anywhere
 *     (T-09-50; the same BOLA discipline as the reports repository).
 *
 * The dashboard human-subscriber path is distinct from the machine B2B-key
 * path. Key generation is never exposed to an sk_* caller.
 */
@ApiExcludeController()
@Public()
@UseGuards(SubscriberAuthGuard)
@Controller('subscriber')
export class SubscriberController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly keys: KeysService,
    private readonly accounts: AccountsService,
    private readonly usageCalls: UsageCallRepository,
    private readonly reports: ReportsRepository,
  ) {}

  /** The accountId of the authenticated subscriber session (BOLA scope). */
  private scope(req: SubscriberRequest): string {
    const accountId = req.subscriber?.accountId;
    if (!accountId) {
      // Defense-in-depth: the guard attaches this; if it is missing the request
      // must not proceed (never fall back to an unscoped query).
      throw new ForbiddenException('no subscriber scope');
    }
    return accountId;
  }

  // ── Keys ──────────────────────────────────────────────────────────────────

  /**
   * GET /subscriber/keys — list this subscriber's keys, ACTIVE + disabled +
   * revoked, with the displayPrefix (never the secret) so the UI can render the
   * active/grayed sets. Scoped to the session accountId.
   */
  @Get('keys')
  async listKeys(@Req() req: SubscriberRequest) {
    const accountId = this.scope(req);
    const rows = await this.prisma.apiKey.findMany({
      where: { accountId },
      orderBy: { createdAt: 'desc' },
    });
    // F-14: resolve each rotated-out key's rotatedToId → the replacement key's
    // displayPrefix from the SAME rows (no extra query — the account's full key
    // set is already loaded). Lets the dashboard show "↳ rotating to <prefix>"
    // on the old row during the grace window.
    const prefixById = new Map(rows.map((k) => [k.id, k.displayPrefix]));
    return rows.map((k) => ({
      apiKeyId: k.id,
      displayPrefix: k.displayPrefix,
      env: k.env as KeyEnv,
      outputTier: k.outputTier as Tier,
      rateTier: k.rateTier as Tier,
      status: k.status as 'active' | 'disabled' | 'revoked',
      createdAt: k.createdAt,
      graceUntil: k.graceUntil ? k.graceUntil.toISOString() : null,
      rotatingToPrefix: k.rotatedToId ? prefixById.get(k.rotatedToId) ?? null : null,
      // F-18: when this key's lineage was last rotated (null → "Never").
      lastRotatedAt: k.lastRotatedAt ? k.lastRotatedAt.toISOString() : null,
    }));
  }

  /**
   * POST /subscriber/keys — generate a new key under the cap. Returns the full
   * secret ONCE (the UI surfaces it then never again — hash-at-rest, D-05).
   */
  @Post('keys')
  @HttpCode(201)
  async generateKey(@Req() req: SubscriberRequest, @Body() body: GenerateKeyDto) {
    const accountId = this.scope(req);
    return this.keys.generate(accountId, {
      env: body.env,
      outputTier: body.outputTier,
      rateTier: body.rateTier,
    });
  }

  /** POST /subscriber/keys/:id/rotate — mint a replacement (full secret once). */
  @Post('keys/:id/rotate')
  @HttpCode(201)
  async rotateKey(@Req() req: SubscriberRequest, @Param('id') id: string) {
    const accountId = this.scope(req);
    await this.assertOwned(accountId, id);
    return this.keys.rotate(id);
  }

  /** DELETE /subscriber/keys/:id — revoke immediately (non-reactivatable). */
  @Delete('keys/:id')
  @HttpCode(204)
  async revokeKey(@Req() req: SubscriberRequest, @Param('id') id: string): Promise<void> {
    const accountId = this.scope(req);
    await this.assertOwned(accountId, id);
    await this.keys.revoke(id);
  }

  /**
   * DELETE /subscriber/keys/:id/permanent — hard-delete a REVOKED key (F-2
   * cleanup so the list does not fill with dead rows). Distinct from revoke
   * (DELETE keys/:id): the service refuses unless the key is already revoked.
   * BOLA-scoped like every lifecycle mutation.
   */
  @Delete('keys/:id/permanent')
  @HttpCode(204)
  async deleteKey(@Req() req: SubscriberRequest, @Param('id') id: string): Promise<void> {
    const accountId = this.scope(req);
    await this.assertOwned(accountId, id);
    await this.keys.delete(id);
  }

  /** POST /subscriber/keys/:id/disable — gray a key (reactivatable within cap). */
  @Post('keys/:id/disable')
  @HttpCode(204)
  async disableKey(@Req() req: SubscriberRequest, @Param('id') id: string): Promise<void> {
    const accountId = this.scope(req);
    await this.assertOwned(accountId, id);
    await this.keys.disable(id);
  }

  /** POST /subscriber/keys/:id/reactivate — promote a grayed key iff under cap. */
  @Post('keys/:id/reactivate')
  @HttpCode(204)
  async reactivateKey(@Req() req: SubscriberRequest, @Param('id') id: string): Promise<void> {
    const accountId = this.scope(req);
    await this.assertOwned(accountId, id);
    await this.keys.reactivate(id);
  }

  /**
   * POST /subscriber/keys/active-set — the drag-to-activate ordering (D-16).
   *
   * The body carries the desired active key id (`promote`). Promoting a grayed
   * key when already at the cap bumps the OLDEST active key out (disables it),
   * then reactivates the promoted key — keeping the active count within the cap.
   * Idempotent if the key is already active.
   */
  @Post('keys/active-set')
  @HttpCode(200)
  async setActiveSet(@Req() req: SubscriberRequest, @Body() body: ActiveSetDto) {
    const accountId = this.scope(req);
    const promote = body?.promote;
    if (!promote) throw new BadRequestException('promote key id required');
    await this.assertOwned(accountId, promote);

    const target = await this.prisma.apiKey.findUnique({ where: { id: promote } });
    if (!target) throw new ForbiddenException('key not found');
    if (target.status === 'revoked') {
      throw new BadRequestException('cannot activate a revoked key');
    }
    if (target.status === 'active') {
      return this.listKeys(req); // already active — no-op
    }

    const tier = await this.accounts.getSubscriptionTier(accountId);
    const cap = this.accounts.capFor(tier);

    // Active keys, newest-first; if at cap, bump the OLDEST (last) one out.
    const active = await this.prisma.apiKey.findMany({
      where: { accountId, status: 'active' },
      orderBy: { createdAt: 'desc' },
    });
    if (active.length >= cap) {
      const oldest = active[active.length - 1];
      await this.keys.disable(oldest.id);
    }
    await this.keys.reactivate(promote);
    return this.listKeys(req);
  }

  // ── Tier ────────────────────────────────────────────────────────────────

  /** GET /subscriber/tier — current subscription tier + active-key cap. */
  @Get('tier')
  async getTier(@Req() req: SubscriberRequest) {
    const accountId = this.scope(req);
    const tier = await this.accounts.getSubscriptionTier(accountId);
    return { tier, cap: this.accounts.capFor(tier) };
  }

  /**
   * PUT /subscriber/tier — change subscription tier (immediate, self-serve).
   * On a downgrade below the active count, the NEWEST N stay active and the
   * excess oldest keys are DISABLED (grayed), never deleted (D-16). The UI
   * surfaces a downgrade-confirm before calling this.
   */
  @Put('tier')
  async setTier(@Req() req: SubscriberRequest, @Body() body: SetTierDto) {
    const accountId = this.scope(req);
    const tier = body?.tier;
    if (tier !== 'base' && tier !== 'standard' && tier !== 'full') {
      throw new BadRequestException('invalid tier');
    }
    await this.accounts.setSubscriptionTier(accountId, tier);
    return { tier, cap: this.accounts.capFor(tier) };
  }

  // ── Usage / cost ──────────────────────────────────────────────────────────

  /**
   * GET /subscriber/usage — the SIMULATED cost breakdown for this subscriber
   * (D-14): the count, total and per-dimension split of every metered call of the
   * account, summed from the same usage_calls rows GET /subscriber/usage/history
   * lists, so the summary and the list agree. NO real billing — the cost is a
   * computed number only.
   */
  @Get('usage')
  async getUsage(@Req() req: SubscriberRequest) {
    const accountId = this.scope(req);
    const usage = await this.usageCalls.summarizeForAccount(accountId);
    return {
      simulated: true as const,
      note: 'SIMULATED usage — no real billing or charge is made.',
      counts: usage.counts,
      simulatedCostUsd: usage.simulatedCostUsd,
      breakdown: usage.breakdown,
    };
  }

  /**
   * GET /subscriber/usage/history — the per-call SIMULATED usage feed (F-8/F-13).
   * Reads this account's metered calls from the DB-backed usage_calls store
   * (newest-first), so the feed SURVIVES backend restarts; getUsage() sums the
   * same rows. The dashboard filters by the selected time window client-side.
   * NO real charge.
   */
  @Get('usage/history')
  async getUsageHistory(@Req() req: SubscriberRequest) {
    const accountId = this.scope(req);
    // Resolve each call's apiKeyId to its display prefix (F-11). Hard-deleted keys
    // are absent from the map → null (rendered as "(deleted)" by the dashboard).
    const keys = await this.prisma.apiKey.findMany({
      where: { accountId },
      select: { id: true, displayPrefix: true },
    });
    const prefixById = new Map(keys.map((k) => [k.id, k.displayPrefix]));
    const calls = await this.usageCalls.listForAccount(accountId);
    return calls.map((c) => ({
      at: new Date(c.at).toISOString(),
      endpoint: c.endpoint,
      tier: c.tier,
      simulatedCostUsd: c.simulatedCostUsd,
      keyPrefix: prefixById.get(c.apiKeyId) ?? null,
    }));
  }

  // ── Reports ─────────────────────────────────────────────────────────────

  /**
   * GET /subscriber/reports — the env-isolated, access-group-aware report
   * browser (D-07). Ownership (account_id + env) is IN the WHERE clause via the
   * repository — a subscriber only ever sees its OWN reports (T-09-50).
   */
  @Get('reports')
  async listReports(@Req() req: SubscriberRequest) {
    const accountId = this.scope(req);
    // Both envs the subscriber owns, each env-scoped; the UI filters by env tab.
    const sandbox = await this.reports.listForAccount({ accountId, env: 'sandbox' });
    const live = await this.reports.listForAccount({ accountId, env: 'live' });
    return [...sandbox, ...live].map((r) => ({
      id: r.id,
      env: r.env as KeyEnv,
      // Masked here as in the detail view, so the raw value never leaves the server.
      subjectRef: this.maskSubjectRef(r.subjectRef),
      decisionStatus: r.decisionStatus,
      aprTier: r.aprTier,
      creditLimit: r.creditLimit,
      computedAt: r.computedAt,
    }));
  }

  /**
   * GET /subscriber/reports/:id: the report body for the dashboard detail view
   * (F-9). Account-scoped (BOLA; null → 403, no existence leak). subject_ref is
   * MASKED server-side (the only field that could carry personal data), so the
   * raw value never leaves the server even though the report is pseudonymous (D-10).
   */
  @Get('reports/:id')
  async getReport(@Req() req: SubscriberRequest, @Param('id') id: string) {
    const accountId = this.scope(req);
    const r = await this.reports.findOwnedByAccount({ id, accountId });
    if (!r) throw new ForbiddenException('report not found');
    // Trimmed to the account's subscription tier, the same FIELD_TIERS projection
    // the /v1 reads use. Every report is stored with all its fields (a webhook
    // report is computed at full, and the tier may have changed since), so
    // returning the whole row here would hand a base or standard account the
    // full-tier analytics its API keys can't get. Uses the SHARED row→FullReport
    // mapper (underwrite.service.ts) so this view can't drift from the /v1 reads.
    const tier = await this.accounts.getSubscriptionTier(accountId);
    return {
      ...serialize(toFullReportRow(r), tier),
      subject_ref: this.maskSubjectRef(r.subjectRef),
    };
  }

  /**
   * DELETE /subscriber/reports/:id — remove a report from the dashboard list
   * (F-10, QoL cleanup). Account-scoped (BOLA): a cross-tenant id deletes nothing
   * and still returns 204 (no existence leak). The append-only audit entry for the
   * original access is retained.
   */
  @Delete('reports/:id')
  @HttpCode(204)
  async deleteReport(@Req() req: SubscriberRequest, @Param('id') id: string): Promise<void> {
    const accountId = this.scope(req);
    await this.reports.deleteOwnedByAccount({ id, accountId });
  }

  // ── Access groups ─────────────────────────────────────────────────────────

  /** GET /subscriber/access-groups — list this subscriber's access groups. */
  @Get('access-groups')
  async listAccessGroups(@Req() req: SubscriberRequest) {
    const accountId = this.scope(req);
    const groups = await this.prisma.accessGroup.findMany({
      where: { accountId },
      orderBy: { createdAt: 'desc' },
    });
    return groups.map((g) => ({
      id: g.id,
      name: g.name,
      keyIds: g.keyIds,
      createdAt: g.createdAt,
    }));
  }

  /** POST /subscriber/access-groups — create an access group for this account. */
  @Post('access-groups')
  @HttpCode(201)
  async createAccessGroup(@Req() req: SubscriberRequest, @Body() body: CreateAccessGroupDto) {
    const accountId = this.scope(req);

    // BOLA (WR-01, 09-REVIEW): every supplied key id must belong to the calling
    // account before it is persisted into the group. Without this an attacker
    // could register another tenant's key ids into its own access group — an
    // unvalidated cross-tenant reference that access-group-scoped report logic
    // would then trust. Same 403-as-not-found shape as assertOwned (no leak).
    const ids = body.keyIds ?? [];
    if (ids.length) {
      const owned = await this.prisma.apiKey.findMany({
        where: { id: { in: ids }, accountId },
        select: { id: true },
      });
      if (owned.length !== new Set(ids).size) {
        throw new ForbiddenException('key not found');
      }
    }

    const group = await this.prisma.accessGroup.create({
      data: {
        id: randomUUID(),
        accountId,
        name: body.name,
        keyIds: ids,
        reportScope: {},
      },
    });
    return { id: group.id, name: group.name, keyIds: group.keyIds };
  }

  // ── helpers ───────────────────────────────────────────────────────────────

  /**
   * BOLA enforcement: confirm the key belongs to the calling subscriber BEFORE
   * any lifecycle mutation (T-09-50). A cross-tenant id resolves to a 403 with
   * the same shape as not-found, so no existence is leaked.
   */
  private async assertOwned(accountId: string, apiKeyId: string): Promise<void> {
    const key = await this.prisma.apiKey.findFirst({
      where: { id: apiKeyId, accountId },
      select: { id: true },
    });
    if (!key) throw new ForbiddenException('key not found');
  }

  /**
   * Mask the subject_ref for the dashboard detail view (F-9). It is the only
   * report field that could carry personal data — meant to be an opaque pseudonym
   * (D-10), but a subscriber could put PII there — so redact the middle, keeping a
   * short head/tail so the row is still recognizable.
   */
  private maskSubjectRef(ref: string): string {
    if (!ref) return ref;
    if (ref.length <= 6) return '***';
    return `${ref.slice(0, 3)}***${ref.slice(-2)}`;
  }
}
