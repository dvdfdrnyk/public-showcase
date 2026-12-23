import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { KeyEnv } from '../auth/api-key.decorator';

/**
 * ReportsRepository — the load-bearing BOLA boundary (OWASP API #1, Req 10 /
 * D-07/08). The CISO advisory's strictest authorization surface.
 *
 * findOwned puts OWNERSHIP IN THE WHERE CLAUSE (account_id + env [+ access
 * group]) — it is NEVER a fetch-by-id-then-compare. The query returns the row only
 * when it belongs to the calling tenant in the calling env; otherwise null. The
 * controller then throws 403 for BOTH not-found and not-yours, so an opaque
 * non-enumerable UUID id leaks no existence information.
 *
 * Generalizes apps/api roles.decorator.ts:46-51 (assertOwnScope) from userId to
 * account+env+access-group, UPGRADING param-equality → WHERE-clause scoping.
 */

/** The ownership scope of a report fetch — every field is part of the query. */
export interface OwnedReportQuery {
  /** Opaque, non-enumerable report UUID (client-supplied). */
  id: string;
  /** The owning account (from the guard-attached principal). */
  accountId: string;
  /** The env the principal's key is scoped to (sandbox/live isolation, D-07). */
  env: KeyEnv;
  /** Optional access-group narrowing ON TOP OF the account+env default (D-07). */
  accessGroup?: string;
}

/** The fields needed to persist a report (Plan 06 writes via create). */
export interface CreateReportInput {
  accountId: string;
  env: KeyEnv;
  subjectRef: string;
  schemaVersion: string;
  decisionStatus: string;
  aprTier: string;
  aprBps?: number | null;
  creditLimit: number;
  ltv?: number | null;
  reasonCodes: string[];
  /** Input SUMMARY ONLY (counts/masked aggregates) — never the raw portfolio. */
  inputsSummary?: Record<string, unknown> | null;
  /**
   * COMPUTED analytics blob (Phase-9 expansion / DEP-1): VaR/CVaR + concentration
   * + portfolio value, captured from the otherwise-discarded runRiskCompute()
   * result. Derived OUTPUT, never raw input (Req 8 holds). Nullable — omitted on
   * the denial/ineligible path.
   */
  analytics?: Record<string, unknown> | null;
  computedAt: Date;
}

@Injectable()
export class ReportsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * BOLA-scoped fetch: ONE query with ownership in the WHERE clause. Returns the
   * report row or null. The caller (controller) maps null → 403.
   */
  async findOwned(scope: OwnedReportQuery) {
    return this.prisma.report.findFirst({
      where: {
        id: scope.id,
        accountId: scope.accountId,
        env: scope.env,
        // Access-group narrowing is layered ON TOP OF the mandatory account+env
        // default (never widens it). Membership is resolved upstream; when a
        // group is supplied we additionally constrain to that account's groups.
        ...(scope.accessGroup
          ? { account: { accessGroups: { some: { id: scope.accessGroup } } } }
          : {}),
      },
    });
  }

  /** Persist a freshly computed report (Plan 06 underwrite path). */
  async create(input: CreateReportInput) {
    return this.prisma.report.create({
      data: {
        accountId: input.accountId,
        env: input.env,
        subjectRef: input.subjectRef,
        schemaVersion: input.schemaVersion,
        decisionStatus: input.decisionStatus,
        aprTier: input.aprTier,
        aprBps: input.aprBps ?? null,
        creditLimit: input.creditLimit,
        ltv: input.ltv ?? null,
        reasonCodes: input.reasonCodes,
        inputsSummary: (input.inputsSummary ?? undefined) as never,
        analytics: (input.analytics ?? undefined) as never,
        computedAt: input.computedAt,
      },
    });
  }

  /**
   * Tenant-scoped report list (the dashboard report browser, Plan 13). Ownership
   * (account_id + env) is again IN the WHERE clause — never a post-filter.
   */
  async listForAccount(scope: { accountId: string; env: KeyEnv }) {
    return this.prisma.report.findMany({
      where: { accountId: scope.accountId, env: scope.env },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Account-scoped single-report fetch for the dashboard detail view (F-9).
   * Ownership (account_id) is IN the WHERE clause — env-agnostic because a
   * subscriber owns both of its envs; the controller maps null → 403 so a
   * cross-tenant id leaks no existence (same BOLA discipline as findOwned).
   */
  async findOwnedByAccount(scope: { id: string; accountId: string }) {
    return this.prisma.report.findFirst({
      where: { id: scope.id, accountId: scope.accountId },
    });
  }

  /**
   * Account-scoped report deletion for the dashboard list cleanup (F-10). Uses
   * deleteMany with account_id IN the WHERE clause — a cross-tenant id deletes
   * nothing (count 0, no throw, no existence leak). The append-only audit row for
   * the original access is intentionally NOT touched.
   */
  async deleteOwnedByAccount(scope: { id: string; accountId: string }): Promise<number> {
    const res = await this.prisma.report.deleteMany({
      where: { id: scope.id, accountId: scope.accountId },
    });
    return res.count;
  }
}
