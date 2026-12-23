import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { LenderCriteriaService } from '../lenders/lender-criteria.service';
import { perLenderCapacity } from '../matching/per-lender-capacity';
import type { LenderCriteria } from '../matching/types';
import { CrossReferenceService } from './cross-reference.service';
import {
  assembleProfile,
  profileToScrubSnapshot,
  type CrossReferenceResult,
  type MerchantProfile,
  type MerchantProfileSource,
  type PerLenderCapacityEntry,
  type ScrubMetricRow,
} from './merchant-profile.assembly';
import type { ScrubSnapshot } from '../matching/types';
import { scrubToFeProfile, type FeMerchantProfile } from './scrub-view';
import { mergeStatementScrub, type RawScrubRow } from './statement-scrub-merge';

/**
 * MerchantProfileService — assembles the consolidated §11 MerchantProfile (Plan 10.5-07, REQ-6,
 * D-13). The NestJS api OWNS the per-merchant aggregate (D-13): the worker computes + persists the
 * per-account scrub as ScrubMetric rows; this service reads those rows (org-scoped), the Deal
 * intake fields, and the §9 cross-reference + §12 per-lender capacity, and assembles ONE profile
 * object with per-field provenance + explanation inputs.
 *
 * It REPLACES MatchingService.buildScrubSnapshot's ad-hoc assembly: the matcher, the summary PDF,
 * and the FE all read this single object. The pure assembly + the parity-preserving ScrubSnapshot
 * derivation live in merchant-profile.assembly.ts (Prisma-free, unit-tested); this service is the
 * thin org-scoped Prisma + merge layer.
 *
 * ORG-SCOPED (D-19): every read carries orgId IN the WHERE (findFirst / findMany); a cross-org
 * deal id resolves to nothing and throws ForbiddenException (no existence leak).
 */
@Injectable()
export class MerchantProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crossReference: CrossReferenceService,
    private readonly criteria: LenderCriteriaService,
  ) {}

  /**
   * Build the consolidated MerchantProfile for a deal (org-scoped). A non-owned deal id ->
   * ForbiddenException. Reads the persisted ScrubMetric rows + the Deal intake, runs the §9
   * cross-reference (advisory; never auto-DQ), and computes the §12 per-lender capacity for each
   * active lender, merging all three into one provenance-tagged profile.
   */
  async build(scope: { orgId: string; dealId: string }): Promise<MerchantProfile> {
    const source = await this.loadSource(scope);

    // §9 cross-reference (advisory consistency checks). Re-uses the deal's createdAt as the
    // as-of input (no wall-clock in the compute path). It also emits discrepancies as a side
    // effect (idempotent per-run); here we only need the check results for the profile.
    const crossReference = await this.safeCrossReference(scope);

    // §12 per-lender capacity — one entry per ACTIVE lender with an active criteria version.
    const perLender = await this.buildPerLenderCapacity(scope, source);

    return assembleProfile(source, { crossReference, perLenderCapacity: perLender });
  }

  /**
   * Build the FRONTEND screen-5 MerchantProfile view-model (FE seedData.ts shape). Org-scoped: a
   * non-owned deal id -> ForbiddenException (loadSource). READ-ONLY: unlike build(), this does NOT
   * run the §9 cross-reference (no discrepancy rows are written on a profile page load) — it maps
   * the persisted ScrubMetric rows + DetectedPosition rows + the §8/§12 figures (via the pure
   * assembleProfile) directly to the view-model. A deal with no scrub data resolves to a valid
   * zeroed/empty view-model (never a throw beyond the 403).
   */
  async scrub(scope: { orgId: string; dealId: string }): Promise<FeMerchantProfile> {
    const source = await this.loadSource(scope);
    const positions = await this.prisma.detectedPosition.findMany({
      where: { orgId: scope.orgId, dealId: scope.dealId },
      orderBy: { funderGuess: 'asc' },
      select: { funderGuess: true, cadence: true, estimatedPayment: true },
    });
    return scrubToFeProfile({
      source,
      detectedPositions: positions.map((p) => ({
        funderGuess: p.funderGuess,
        cadence: p.cadence,
        estimatedPayment: p.estimatedPayment,
      })),
    });
  }

  /**
   * Derive the matcher's ScrubSnapshot from the assembled profile. The matcher calls this so it
   * reads the PROFILE, never raw ScrubMetric rows (REQ-6). Byte-identical to the old path for the
   * five selling-state fields (Pitfall 3) — the parity is proven in merchant-profile.spec.ts.
   */
  async buildScrubSnapshot(scope: { orgId: string; dealId: string }): Promise<{
    snapshot: ScrubSnapshot;
    profile: MerchantProfile;
  }> {
    const profile = await this.build(scope);
    return { snapshot: profileToScrubSnapshot(profile), profile };
  }

  /** Org-scoped load of the Deal intake fields + the persisted ScrubMetric rows. */
  private async loadSource(scope: {
    orgId: string;
    dealId: string;
  }): Promise<MerchantProfileSource> {
    // Load the deal + its statements/files (for the exclude filter + period order) + the
    // per-statement scrub rows, in one round of org-scoped reads.
    const [deal, statements, files, metrics] = await Promise.all([
      this.prisma.deal.findFirst({ where: { id: scope.dealId, orgId: scope.orgId } }),
      this.prisma.statement.findMany({
        where: { orgId: scope.orgId, dealId: scope.dealId },
        select: { id: true, dealFileId: true, periodStart: true },
      }),
      this.prisma.dealFile.findMany({
        where: { orgId: scope.orgId, dealId: scope.dealId },
        select: { id: true, excludedAt: true },
      }),
      this.prisma.scrubMetric.findMany({
        where: { orgId: scope.orgId, dealId: scope.dealId },
        select: { name: true, value: true, inputs: true, statementId: true },
      }),
    ]);
    if (!deal) throw new ForbiddenException('You do not have access to this resource.');

    // File-removal feature: a statement whose deal_file is soft-excluded (excludedAt != null) is
    // dropped before the merge, so its parsed output stops counting toward every headline metric.
    const excludedFileIds = new Set(
      files.filter((f) => f.excludedAt != null).map((f) => f.id),
    );
    const periodByStatement = new Map<string, number>();
    const includedStatementIds = new Set<string>();
    for (const s of statements) {
      periodByStatement.set(s.id, s.periodStart ? s.periodStart.getTime() : 0);
      if (!excludedFileIds.has(s.dealFileId)) includedStatementIds.add(s.id);
    }

    // Merge the per-statement scrub on the spot (Approach A): the worker computes each statement's
    // metrics; here we combine the NON-excluded ones (avg revenue, day-weighted ADB, summed counts).
    // A pre-migration deal carries one deal-wide set (null statementId) and passes through unchanged.
    const allRows: RawScrubRow[] = metrics.map((m) => ({
      name: m.name,
      value: m.value as unknown,
      inputs: m.inputs as unknown,
      statementId: m.statementId,
    }));
    const hasPerStatement = allRows.some((r) => r.statementId != null);
    const countingRows = hasPerStatement
      ? allRows.filter((r) => r.statementId != null && includedStatementIds.has(r.statementId))
      : allRows;
    const merged = mergeStatementScrub(countingRows, periodByStatement);
    const rows: ScrubMetricRow[] = merged.map((m) => ({
      name: m.name,
      value: m.value as unknown,
      inputs: m.inputs as unknown,
    }));

    return {
      dealId: scope.dealId,
      merchantInfo: deal.merchantInfo,
      // The editable record (business.requestedAmount lives here) — the assembly parses the
      // requested advance the matcher scores from this (merchant-profile.assembly.ts).
      recordDetails: deal.recordDetails,
      timeInBusinessMonths: deal.timeInBusinessMonths,
      naics: deal.naics,
      state: deal.state,
      perAccount: [{ account: deal.id, metrics: rows }],
    };
  }

  /** Run the §9 cross-reference checks for the deal (advisory; never auto-DQ). */
  private async safeCrossReference(
    scope: { orgId: string; dealId: string },
  ): Promise<CrossReferenceResult> {
    const result = await this.crossReference.runChecks({
      orgId: scope.orgId,
      dealId: scope.dealId,
    });
    return { checks: result.checks, raised: result.raised };
  }

  /** Compute the §12 per-lender capacity for each active lender with active criteria. */
  private async buildPerLenderCapacity(
    scope: { orgId: string; dealId: string },
    source: MerchantProfileSource,
  ): Promise<PerLenderCapacityEntry[]> {
    // Read the computed monthly revenue + ADB straight off the assembled (un-merged) profile so
    // the capacity uses the SAME aggregated figures the matcher will score.
    const base = assembleProfile(source);
    const merchant = {
      monthlyRevenue: base.monthlyRevenue.value,
      averageDailyBalance: base.averageDailyBalance.value,
    };

    const lenders = await this.prisma.lender.findMany({
      where: { orgId: scope.orgId, status: 'active' },
      orderBy: { createdAt: 'asc' },
    });

    const entries: PerLenderCapacityEntry[] = [];
    for (const lender of lenders) {
      const active = await this.criteria.getActiveCriteria(scope.orgId, lender.id);
      if (!active) continue; // an unscored lender (no criteria) carries no capacity here.
      const criteria = active.criteria as unknown as LenderCriteria;
      entries.push({ lenderId: lender.id, capacity: perLenderCapacity(merchant, criteria) });
    }
    return entries;
  }
}
