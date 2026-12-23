import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OwnedRepository } from '../common/owned.repository';

/**
 * DealsRepository — the org-scoped deal data layer (Plan 10-06, req 4, D-19,
 * T-10-30). Extends the 10-04 OwnedRepository so every read/write carries orgId
 * IN the Prisma WHERE clause (never fetch-by-id-then-compare). Constructed with
 * the prisma.deal delegate.
 *
 * THE INVARIANT: a cross-tenant id resolves to null/count-0; the controller maps
 * null -> 403 (notFoundOrForbidden) so an opaque id leaks no existence (proven by
 * the deals + tenancy e2e suites).
 */

/** The fields persisted to a Deal row (the orgId is stamped by the base.create). */
export interface CreateDealData {
  legalName: string;
  dba?: string | null;
  ein?: string | null;
  naics?: string | null;
  state?: string | null;
  timeInBusinessMonths?: number | null;
  entityType?: string | null;
  /** The full intake payload (merchant + business) preserved as a Json blob. */
  merchantInfo: Record<string, unknown>;
  /** The editable record (owners + business extras) persisted at intake; null when none supplied. */
  recordDetails?: unknown;
}

/** The org-scoped list filter (status chip + free-text search). */
export interface ListDealsScope {
  orgId: string;
  status?: string;
  search?: string;
}

@Injectable()
export class DealsRepository extends OwnedRepository {
  constructor(private readonly prisma: PrismaService) {
    super(prisma.deal as never);
  }

  /**
   * Persist a new deal, status defaulting to 'Processing' (req 4). orgId is
   * stamped into the data by the OwnedRepository.create base — never client-trusted.
   */
  async createDeal(scope: { orgId: string }, data: CreateDealData) {
    return this.prisma.deal.create({
      data: {
        orgId: scope.orgId,
        legalName: data.legalName,
        dba: data.dba ?? null,
        ein: data.ein ?? null,
        naics: data.naics ?? null,
        state: data.state ?? null,
        timeInBusinessMonths: data.timeInBusinessMonths ?? null,
        entityType: data.entityType ?? null,
        merchantInfo: data.merchantInfo as never,
        recordDetails: (data.recordDetails ?? null) as never,
        status: 'Processing',
      },
    });
  }

  /**
   * Org-scoped, filterable, searchable deal list (req 4). orgId is ALWAYS in the
   * WHERE; an optional status chip narrows the set; an optional search matches
   * legalName / dba / ein (case-insensitive contains). Newest-first.
   */
  async listForOrgFiltered(scope: ListDealsScope) {
    const search = scope.search?.trim();
    return this.prisma.deal.findMany({
      where: {
        orgId: scope.orgId,
        ...(scope.status ? { status: scope.status } : {}),
        ...(search
          ? {
              OR: [
                { legalName: { contains: search, mode: 'insensitive' } },
                { dba: { contains: search, mode: 'insensitive' } },
                { ein: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Org-scoped single-deal fetch (D-19). orgId IN the WHERE; returns the row or
   * null (the controller maps null -> 403). Typed against the deal delegate so the
   * consentArtifactId / status fields are present for the consent gate (10-06 T2).
   */
  async findOwnedDeal(scope: { id: string; orgId: string }) {
    return this.prisma.deal.findFirst({
      where: { id: scope.id, orgId: scope.orgId },
    });
  }

  /**
   * Org-scoped PARTIAL update of a deal's editable record (Merchant Profile editing). orgId IS in
   * the WHERE (updateMany), so a cross-tenant id updates nothing (count 0 -> the service maps that
   * to 403, D-19). `data` carries only the caller-provided scalar columns + the already-merged
   * recordDetails JSON (the service does the merge so a partial save never wipes untouched keys).
   * Returns the affected count.
   */
  async updateDeal(
    scope: { id: string; orgId: string },
    data: {
      legalName?: string;
      dba?: string | null;
      ein?: string | null;
      naics?: string | null;
      state?: string | null;
      timeInBusinessMonths?: number | null;
      entityType?: string | null;
      recordDetails?: unknown;
    },
  ): Promise<number> {
    const res = await this.prisma.deal.updateMany({
      where: { id: scope.id, orgId: scope.orgId },
      data: data as never,
    });
    return res.count;
  }

  /**
   * Persist ONE uploaded deal-file row (Plan 10-06, Task 2). orgId + dealId are
   * stamped in (verified-token + route, never client-trusted). path is the
   * SERVER-ASSIGNED storage path (T-10-29); originalName is the client filename
   * preserved for display only.
   */
  async createFile(data: {
    orgId: string;
    dealId: string;
    fileType: string;
    path: string;
    originalName: string;
  }) {
    return this.prisma.dealFile.create({
      data: {
        orgId: data.orgId,
        dealId: data.dealId,
        fileType: data.fileType,
        path: data.path,
        originalName: data.originalName,
      },
    });
  }

  /**
   * Record the signed merchant-authorization artifact on the deal (the consent
   * hard-gate's precondition, T-10-27). orgId IS in the WHERE (updateMany), so a
   * cross-tenant id updates nothing (count 0). Returns the affected count.
   */
  async setConsentArtifact(scope: { id: string; orgId: string }, dealFileId: string): Promise<number> {
    const res = await this.prisma.deal.updateMany({
      where: { id: scope.id, orgId: scope.orgId },
      data: { consentArtifactId: dealFileId },
    });
    return res.count;
  }

  /**
   * Org-scoped deal_file rows for a deal (the DealProcessing.files source). orgId +
   * dealId IN the WHERE (D-19). Newest-first within each file (the latest upload of a
   * given type wins for status display). Returns id/fileType/originalName.
   */
  async listFiles(scope: { dealId: string; orgId: string }) {
    return this.prisma.dealFile.findMany({
      where: { dealId: scope.dealId, orgId: scope.orgId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, fileType: true, originalName: true, excludedAt: true },
    });
  }

  /**
   * Org-scoped parse_job rows for a deal (the per-statement-file parse status source).
   * orgId + dealId IN the WHERE (D-19). Newest-first so the caller can pick the latest
   * job per deal_file_id for status display.
   */
  async listParseJobs(scope: { dealId: string; orgId: string }) {
    return this.prisma.parseJob.findMany({
      where: { dealId: scope.dealId, orgId: scope.orgId },
      orderBy: { createdAt: 'desc' },
      select: { dealFileId: true, status: true },
    });
  }

  /**
   * Org-scoped recon_result rows for a deal, joined to their statement (for the
   * period month + ordering) and to the source deal_file (for the originating PDF
   * filename, so the FE can group same-month statements and title each by its file).
   * orgId + dealId IN the WHERE (D-19). The recon view is ordered by the statement's
   * period_start ascending (chronological months).
   */
  async listReconWithStatements(scope: { dealId: string; orgId: string }) {
    const recons = await this.prisma.reconResult.findMany({
      where: { dealId: scope.dealId, orgId: scope.orgId },
      select: {
        statementId: true,
        computedClosing: true,
        statedClosing: true,
        passed: true,
        inputs: true,
      },
    });
    if (recons.length === 0) return [];
    const statementIds = recons.map((r) => r.statementId);
    const statements = await this.prisma.statement.findMany({
      where: { id: { in: statementIds }, orgId: scope.orgId },
      select: { id: true, periodStart: true, dealFileId: true },
    });
    // The source deal_file per statement: its originalName titles the recon row, and its
    // excludedAt drops a soft-excluded statement (file-removal feature) so the per-month recon
    // reflects only the statements that still count. One read covers both.
    const dealFileIds = Array.from(new Set(statements.map((s) => s.dealFileId)));
    const dealFiles = await this.prisma.dealFile.findMany({
      where: { id: { in: dealFileIds }, orgId: scope.orgId },
      select: { id: true, originalName: true, excludedAt: true },
    });
    const excludedFileIds = new Set(dealFiles.filter((f) => f.excludedAt != null).map((f) => f.id));
    const nameByFile = new Map(dealFiles.map((f) => [f.id, f.originalName]));
    const periodById = new Map(statements.map((s) => [s.id, s.periodStart]));
    const fileByStatement = new Map(statements.map((s) => [s.id, s.dealFileId]));
    return recons
      .filter((r) => !excludedFileIds.has(fileByStatement.get(r.statementId) ?? ''))
      .map((r) => ({
        ...r,
        periodStart: periodById.get(r.statementId) ?? null,
        sourceFile: nameByFile.get(fileByStatement.get(r.statementId) ?? '') ?? null,
      }))
      .sort((a, b) => {
        const ta = a.periodStart ? a.periodStart.getTime() : 0;
        const tb = b.periodStart ? b.periodStart.getTime() : 0;
        return ta - tb;
      });
  }

  /**
   * Org-scoped OPEN statistical discrepancies for a deal at warning/error severity
   * (the DealProcessing.fraudFlag source). orgId + dealId IN the WHERE (D-19). An
   * info-level statistical row (e.g. a benford low-confidence note) is excluded — it
   * is not a fraud flag. Newest-first.
   */
  async listOpenStatisticalFlags(scope: { dealId: string; orgId: string }) {
    return this.prisma.discrepancy.findMany({
      where: {
        dealId: scope.dealId,
        orgId: scope.orgId,
        kind: 'statistical',
        status: 'open',
        severity: { in: ['warning', 'error'] },
      },
      orderBy: { createdAt: 'desc' },
      select: { checkName: true, severity: true, detail: true },
    });
  }

  /**
   * Org-scoped count of OPEN discrepancies for a deal across ALL kinds (the
   * send-gate discrepancyResolution.openCount source). orgId + dealId IN the WHERE
   * (D-19).
   */
  async countOpenDiscrepancies(scope: { dealId: string; orgId: string }): Promise<number> {
    return this.prisma.discrepancy.count({
      where: { dealId: scope.dealId, orgId: scope.orgId, status: 'open' },
    });
  }

  /**
   * Org-scoped average MONTHLY true-revenue per deal, for the deal-list view
   * (DealRow.monthlyRevenue). orgId + dealId IN the WHERE (D-19). Reads each deal's
   * scrub metrics in ONE query and averages the per-month revenue array
   * (month_over_month_trend.inputs.monthly_revenue), falling back to the period
   * true_revenue headline when the array is absent. A deal with no scrub data is
   * simply absent from the returned map (the caller uses the stated fallback).
   */
  async avgMonthlyRevenueByDeal(scope: {
    orgId: string;
    dealIds: string[];
  }): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    if (scope.dealIds.length === 0) return result;

    const rows = (await this.prisma.scrubMetric.findMany({
      where: {
        orgId: scope.orgId,
        dealId: { in: scope.dealIds },
        name: { in: ['true_revenue', 'month_over_month_trend'] },
      },
      select: { dealId: true, name: true, value: true, inputs: true, statementId: true },
    })) as Array<{
      dealId: string;
      name: string;
      value: unknown;
      inputs: unknown;
      statementId: string | null;
    }>;

    // File-removal feature: drop the per-statement true_revenue of any soft-excluded file so the
    // deal-list monthly revenue matches the deal's underwriting screen (one query for the excluded
    // files + one to map their statements).
    const excludedFiles = await this.prisma.dealFile.findMany({
      where: { orgId: scope.orgId, dealId: { in: scope.dealIds }, excludedAt: { not: null } },
      select: { id: true },
    });
    const excludedFileIds = new Set(excludedFiles.map((f) => f.id));
    let excludedStatementIds = new Set<string>();
    if (excludedFileIds.size > 0) {
      const stmts = await this.prisma.statement.findMany({
        where: {
          orgId: scope.orgId,
          dealId: { in: scope.dealIds },
          dealFileId: { in: [...excludedFileIds] },
        },
        select: { id: true },
      });
      excludedStatementIds = new Set(stmts.map((s) => s.id));
    }

    const num = (v: unknown): number => {
      const raw = (v as { value?: unknown })?.value ?? v;
      const n = Number(raw as never);
      return Number.isFinite(n) ? n : NaN;
    };

    // Per deal: NEW per-statement rows -> average the non-excluded statements' true_revenue;
    // pre-migration legacy rows (null statementId) -> the old monthly-array / headline fallback.
    const byDeal = new Map<
      string,
      { perStmtRev: number[]; legacyTrend?: unknown; legacyRev?: unknown }
    >();
    for (const r of rows) {
      const entry = byDeal.get(r.dealId) ?? { perStmtRev: [] };
      if (r.statementId != null) {
        if (
          r.name === 'true_revenue' &&
          !excludedStatementIds.has(r.statementId) &&
          Number.isFinite(num(r.value))
        ) {
          entry.perStmtRev.push(num(r.value));
        }
      } else {
        if (r.name === 'month_over_month_trend') entry.legacyTrend = r.inputs;
        if (r.name === 'true_revenue') entry.legacyRev = r.value;
      }
      byDeal.set(r.dealId, entry);
    }

    for (const [dealId, entry] of byDeal) {
      if (entry.perStmtRev.length > 0) {
        result.set(
          dealId,
          entry.perStmtRev.reduce((a, b) => a + b, 0) / entry.perStmtRev.length,
        );
        continue;
      }
      const trend = (entry.legacyTrend ?? {}) as Record<string, unknown>;
      const monthly = Array.isArray(trend.monthly_revenue)
        ? (trend.monthly_revenue as unknown[])
        : [];
      const nums = monthly.map((m) => Number(m as never)).filter((n) => Number.isFinite(n));
      if (nums.length > 0) {
        result.set(dealId, nums.reduce((a, b) => a + b, 0) / nums.length);
        continue;
      }
      const rev = (entry.legacyRev as { value?: unknown })?.value ?? entry.legacyRev;
      const n = Number(rev as never);
      if (Number.isFinite(n)) result.set(dealId, n);
    }

    return result;
  }

  // ── file removal (soft-exclude / recover / hard delete) ──────────────────────

  /** Org-scoped single deal_file fetch (the removal endpoints validate ownership through this). */
  async findOwnedFile(scope: { fileId: string; dealId: string; orgId: string }) {
    return this.prisma.dealFile.findFirst({
      where: { id: scope.fileId, dealId: scope.dealId, orgId: scope.orgId },
      select: { id: true, fileType: true, originalName: true, excludedAt: true, path: true },
    });
  }

  /**
   * Soft-exclude (excludedAt = a Date) or recover (excludedAt = null) a deal_file. orgId + dealId IN
   * the WHERE (D-19) so a cross-tenant id updates nothing. Returns the affected count.
   */
  async setFileExcluded(
    scope: { fileId: string; dealId: string; orgId: string },
    excludedAt: Date | null,
  ): Promise<number> {
    const res = await this.prisma.dealFile.updateMany({
      where: { id: scope.fileId, dealId: scope.dealId, orgId: scope.orgId },
      data: { excludedAt },
    });
    return res.count;
  }

  /**
   * HARD-DELETE a deal_file and ALL its parsed data in one transaction (org-scoped). There are no
   * FK cascades in the schema (plain columns, D-08), so we delete the dependents explicitly, keyed
   * on the file's statements: transactions + recon + scrub (by statementId), then the statements,
   * the parse job(s), and the file row. Idempotent / safe if some tables are empty.
   */
  async deleteFileCascade(scope: { fileId: string; dealId: string; orgId: string }): Promise<void> {
    const statements = await this.prisma.statement.findMany({
      where: { orgId: scope.orgId, dealId: scope.dealId, dealFileId: scope.fileId },
      select: { id: true },
    });
    const statementIds = statements.map((s) => s.id);
    const ops = [];
    if (statementIds.length > 0) {
      ops.push(
        this.prisma.transaction.deleteMany({
          where: { orgId: scope.orgId, statementId: { in: statementIds } },
        }),
        this.prisma.reconResult.deleteMany({
          where: { orgId: scope.orgId, statementId: { in: statementIds } },
        }),
        this.prisma.scrubMetric.deleteMany({
          where: { orgId: scope.orgId, statementId: { in: statementIds } },
        }),
        this.prisma.statement.deleteMany({
          where: { orgId: scope.orgId, dealId: scope.dealId, dealFileId: scope.fileId },
        }),
      );
    }
    ops.push(
      this.prisma.parseJob.deleteMany({
        where: { orgId: scope.orgId, dealId: scope.dealId, dealFileId: scope.fileId },
      }),
      this.prisma.dealFile.deleteMany({
        where: { id: scope.fileId, dealId: scope.dealId, orgId: scope.orgId },
      }),
    );
    await this.prisma.$transaction(ops);
  }

  /** Clear a deal's consentArtifactId when the artifact file is being deleted (org-scoped). */
  async clearConsentArtifactIfMatches(scope: {
    dealId: string;
    orgId: string;
    fileId: string;
  }): Promise<void> {
    await this.prisma.deal.updateMany({
      where: { id: scope.dealId, orgId: scope.orgId, consentArtifactId: scope.fileId },
      data: { consentArtifactId: null },
    });
  }
}
