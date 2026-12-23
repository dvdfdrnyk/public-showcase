import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { LenderCriteriaService } from '../lenders/lender-criteria.service';
import { evaluateKnockouts } from './knockouts';
import { fitScore } from './fit-score';
import { perLenderCapacity } from './per-lender-capacity';
import { AFFINITY_TIERS, type AffinityTier } from './scoring.config';
import { DupGuardService } from './dup-guard.service';
import { MerchantProfileService } from '../profile/merchant-profile.service';
import type {
  CriterionDetail,
  DetectedPositionInput,
  FitWeights,
  KnockoutReason,
  LenderCriteria,
  PerLenderCapacity,
} from './types';

/**
 * MatchingService — the knockout-then-fit orchestration (Plan 10-11, Task 3 — req 10;
 * RESEARCH "Architecture Pattern 4"; T-10-49/50/51/52).
 *
 * `run({ orgId, dealId })` for each ACTIVE lender in the org:
 *   1. fetches the lender's ACTIVE criteria version (+ its versionId, 10-10),
 *   2. runs Stage-1 evaluateKnockouts over the deal's scrub snapshot + detected positions,
 *   3. survivors get the deterministic Stage-2 fitScore; disqualified carry the
 *      plain-English knockout reason; an in-resubmission-window lender is flagged locked
 *      with its unlock date (DupGuardService),
 *   4. persists ONE MatchRun (criteriaSnapshot) + one MatchResult per lender pinning
 *      criteriaVersionId / qualified / fitScore / perCriterion / knockoutReason (req 10
 *      dispute reproducibility, T-10-49).
 * Qualified results are ranked by fitScore descending.
 *
 * Everything is org-scoped (orgId IN every WHERE — D-19/T-10-52): a deal that is not the
 * caller's org throws ForbiddenException (no existence leak) BEFORE any work.
 *
 * The scrub snapshot is assembled from the worker-written ScrubMetric rows
 * (true_revenue / average_daily_balance / negative_days / nsf_count) + the Deal intake
 * fields (timeInBusinessMonths / naics / state) + the merchantInfo blob (provided FICO +
 * requested advance). The matching engine itself stays a PURE, DETERMINISTIC function
 * over this snapshot.
 */

/**
 * Coerce a Lender.affinity column value (a free String in Prisma) to a valid AffinityTier,
 * defaulting to 'none' for any unrecognized / legacy value so a bad row never throws and never
 * inflates a score (a positive-only bonus only applies for a recognized preferred/strong tier).
 */
function normalizeAffinity(value: string | null | undefined): AffinityTier {
  return AFFINITY_TIERS.includes(value as AffinityTier) ? (value as AffinityTier) : 'none';
}

export interface MatchResultView {
  lenderId: string;
  lenderName: string;
  criteriaVersionId: string;
  qualified: boolean;
  fitScore: number | null;
  perCriterion: unknown[];
  /**
   * The full per-axis actual-vs-required breakdown (a CriterionDetail per evaluated criterion,
   * passing AND failing) for this lender (lender-qualification-demo legibility). Surfaced on BOTH
   * qualified and disqualified rows so Review & send can show WHY a lender qualified or was
   * disqualified, per axis. Built by evaluateKnockouts; mapped to the FE perCriterion in
   * matches-view.ts. NOT persisted — recomputed from the scrub snapshot + the pinned criteria on
   * the read path (`latest`), the same way perLenderCapacity is.
   */
  criteriaDetails: CriterionDetail[];
  knockoutReason: string | null;
  knockoutReasons: KnockoutReason[];
  locked: boolean;
  unlockDate: string | null;
  /**
   * The §12 per-lender capacity/headroom for this lender (REQ-7 "per-lender headroom in the
   * matching results", Plan 10.5-07). Populated for a SCORED lender (computed from the
   * MerchantProfile's revenue/ADB + the lender's active criteria via perLenderCapacity, plan 06);
   * `null` for a lender that was skipped/unscored (no active criteria).
   */
  perLenderCapacity: PerLenderCapacity | null;
}

export interface MatchRunView {
  matchRunId: string;
  dealId: string;
  results: MatchResultView[];
}

@Injectable()
export class MatchingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly criteria: LenderCriteriaService,
    private readonly dupGuard: DupGuardService,
    private readonly merchantProfile: MerchantProfileService,
  ) {}

  /**
   * Run matching for a deal and persist the MatchRun + MatchResult rows. Org-scoped: a
   * non-owned dealId -> ForbiddenException. Returns the run view (ranked results).
   */
  async run(scope: { orgId: string; dealId: string }): Promise<MatchRunView> {
    const deal = await this.prisma.deal.findFirst({
      where: { id: scope.dealId, orgId: scope.orgId },
    });
    if (!deal) throw new ForbiddenException('You do not have access to this resource.');

    // REQ-6: matching reads the consolidated MerchantProfile as its SOLE source — it no longer
    // reads raw ScrubMetric rows directly. profileToScrubSnapshot yields byte-identical values for
    // the five selling-state fields (parity guard in merchant-profile.spec.ts, Pitfall 3).
    const { snapshot: scrub, profile } = await this.merchantProfile.buildScrubSnapshot({
      orgId: scope.orgId,
      dealId: scope.dealId,
    });
    const capacityMerchant = {
      monthlyRevenue: profile.monthlyRevenue.value,
      averageDailyBalance: profile.averageDailyBalance.value,
    };
    const positions = await this.activePositions(scope.orgId, scope.dealId);

    const lenders = await this.prisma.lender.findMany({
      where: { orgId: scope.orgId, status: 'active' },
      orderBy: { createdAt: 'asc' },
    });

    const results: MatchResultView[] = [];
    const criteriaSnapshot: Record<string, string> = {};

    for (const lender of lenders) {
      const active = await this.criteria.getActiveCriteria(scope.orgId, lender.id);
      // A lender with no criteria version yet cannot be scored — skip it (it never
      // entered a MatchResult; the rep saves criteria first).
      if (!active) continue;

      const criteria = active.criteria as unknown as LenderCriteria;
      const weights = (active.weights ?? undefined) as FitWeights | undefined;
      criteriaSnapshot[lender.id] = active.id;

      const knockout = evaluateKnockouts(scrub, positions, criteria);
      const lock = await this.dupGuard.isLocked({
        orgId: scope.orgId,
        dealId: scope.dealId,
        lenderId: lender.id,
      });

      // REQ-7 (per-lender headroom in the matching results): every SCORED lender (one with active
      // criteria — an unscored lender is `continue`d above and never reaches a MatchResult) carries
      // its §12 per-lender capacity, computed from the profile's revenue/ADB + the lender's criteria
      // (the pure fn from plan 06). It is surfaced on BOTH qualified and disqualified rows.
      const capacity: PerLenderCapacity = perLenderCapacity(capacityMerchant, criteria);

      if (knockout.passed) {
        // The broker<->lender relationship tier (D-13/D-14) is part of the lender profile;
        // it feeds the positive-only affinity bonus on the fit score. Defaults to 'none'.
        const affinity = normalizeAffinity(lender.affinity);
        const score = fitScore(
          scrub,
          criteria,
          weights,
          { existingPositions: positions.length },
          affinity,
        );
        results.push({
          lenderId: lender.id,
          lenderName: lender.name,
          criteriaVersionId: active.id,
          qualified: true,
          fitScore: score.score,
          perCriterion: score.contributions,
          criteriaDetails: knockout.details,
          knockoutReason: null,
          knockoutReasons: [],
          locked: lock.locked,
          unlockDate: lock.unlockDate ? lock.unlockDate.toISOString() : null,
          perLenderCapacity: capacity,
        });
      } else {
        results.push({
          lenderId: lender.id,
          lenderName: lender.name,
          criteriaVersionId: active.id,
          qualified: false,
          fitScore: null,
          // the headline plain-English reason (first failed criterion) + the full set
          perCriterion: [],
          criteriaDetails: knockout.details,
          knockoutReason: knockout.reasons[0]?.reason ?? 'Disqualified',
          knockoutReasons: knockout.reasons,
          locked: lock.locked,
          unlockDate: lock.unlockDate ? lock.unlockDate.toISOString() : null,
          perLenderCapacity: capacity,
        });
      }
    }

    // Rank qualified by fit score descending; disqualified after, stable by name.
    results.sort((a, b) => {
      if (a.qualified !== b.qualified) return a.qualified ? -1 : 1;
      if (a.qualified && b.qualified) return (b.fitScore ?? 0) - (a.fitScore ?? 0);
      return a.lenderName.localeCompare(b.lenderName);
    });

    // Persist the MatchRun + one MatchResult per scored lender (criteriaVersionId pinned).
    const matchRun = await this.prisma.matchRun.create({
      data: {
        orgId: scope.orgId,
        dealId: scope.dealId,
        criteriaSnapshot: criteriaSnapshot as never,
      },
    });
    for (const r of results) {
      await this.prisma.matchResult.create({
        data: {
          orgId: scope.orgId,
          matchRunId: matchRun.id,
          lenderId: r.lenderId,
          criteriaVersionId: r.criteriaVersionId,
          qualified: r.qualified,
          fitScore: r.fitScore,
          perCriterion: r.perCriterion as never,
          knockoutReason: r.knockoutReason,
        },
      });
    }

    return { matchRunId: matchRun.id, dealId: scope.dealId, results };
  }

  /**
   * Read the LATEST MatchRun's results for a deal (org-scoped). A non-owned deal ->
   * ForbiddenException. Returns the run view re-hydrated from the persisted rows (with the
   * live dup-guard lock re-evaluated so the lock reflects "now", not run time).
   */
  async latest(scope: { orgId: string; dealId: string }): Promise<MatchRunView | null> {
    const deal = await this.prisma.deal.findFirst({
      where: { id: scope.dealId, orgId: scope.orgId },
    });
    if (!deal) throw new ForbiddenException('You do not have access to this resource.');

    const run = await this.prisma.matchRun.findFirst({
      where: { orgId: scope.orgId, dealId: scope.dealId },
      orderBy: { createdAt: 'desc' },
    });
    if (!run) return null;

    const rows = await this.prisma.matchResult.findMany({
      where: { orgId: scope.orgId, matchRunId: run.id },
    });

    // Re-derive the §12 per-lender capacity AND the per-axis criteria details from the consolidated
    // profile so the re-hydrated rows also surface them (REQ-7 + lender-qualification-demo). Both are
    // recomputed against the PINNED criteria version each row used (criteriaVersionId), so the figures
    // stay consistent with what that run scored. The scrub snapshot + active positions feed the
    // criteria-details recompute (evaluateKnockouts is pure); neither capacity nor details is
    // persisted, so this read-path recompute is the single source for both on GET /deals/:id/matches.
    const { snapshot: scrub, profile } = await this.merchantProfile.buildScrubSnapshot({
      orgId: scope.orgId,
      dealId: scope.dealId,
    });
    const positions = await this.activePositions(scope.orgId, scope.dealId);
    const capacityMerchant = {
      monthlyRevenue: profile.monthlyRevenue.value,
      averageDailyBalance: profile.averageDailyBalance.value,
    };

    const results: MatchResultView[] = [];
    for (const row of rows) {
      const lender = await this.prisma.lender.findFirst({
        where: { id: row.lenderId, orgId: scope.orgId },
        select: { name: true },
      });
      const lock = await this.dupGuard.isLocked({
        orgId: scope.orgId,
        dealId: scope.dealId,
        lenderId: row.lenderId,
      });
      // Recompute capacity + per-axis criteria details from the pinned criteria version (org-scoped
      // read); both empty/null if the pinned version is gone.
      const pinned = await this.prisma.lenderCriteriaVersion.findFirst({
        where: { id: row.criteriaVersionId, orgId: scope.orgId },
      });
      const pinnedCriteria = pinned
        ? (pinned.criteria as unknown as LenderCriteria)
        : null;
      const capacity: PerLenderCapacity | null = pinnedCriteria
        ? perLenderCapacity(capacityMerchant, pinnedCriteria)
        : null;
      const criteriaDetails: CriterionDetail[] = pinnedCriteria
        ? evaluateKnockouts(scrub, positions, pinnedCriteria).details
        : [];
      results.push({
        lenderId: row.lenderId,
        lenderName: lender?.name ?? '',
        criteriaVersionId: row.criteriaVersionId,
        qualified: row.qualified,
        fitScore: row.fitScore ?? null,
        perCriterion: (row.perCriterion as unknown[]) ?? [],
        criteriaDetails,
        knockoutReason: row.knockoutReason ?? null,
        knockoutReasons: [],
        locked: lock.locked,
        unlockDate: lock.unlockDate ? lock.unlockDate.toISOString() : null,
        perLenderCapacity: capacity,
      });
    }
    results.sort((a, b) => {
      if (a.qualified !== b.qualified) return a.qualified ? -1 : 1;
      if (a.qualified && b.qualified) return (b.fitScore ?? 0) - (a.fitScore ?? 0);
      return a.lenderName.localeCompare(b.lenderName);
    });

    return { matchRunId: run.id, dealId: scope.dealId, results };
  }

  // The ad-hoc buildScrubSnapshot (raw ScrubMetric reads) was REMOVED in Plan 10.5-07 (REQ-6):
  // matching now derives its ScrubSnapshot from the consolidated MerchantProfile
  // (MerchantProfileService.buildScrubSnapshot -> profileToScrubSnapshot), byte-identical for the
  // five selling-state fields (the parity guard in merchant-profile.spec.ts). The matcher no longer
  // touches scrub_metric rows directly.

  /** The ACTIVE detected positions for a deal (detected | confirmed; dismissed excluded). */
  private async activePositions(
    orgId: string,
    dealId: string,
  ): Promise<DetectedPositionInput[]> {
    const rows = await this.prisma.detectedPosition.findMany({
      where: { orgId, dealId, status: { not: 'dismissed' } },
    });
    return rows.map((r) => ({
      funderGuess: r.funderGuess,
      cadence: r.cadence === 'weekly' ? 'weekly' : 'daily',
      status: r.status === 'confirmed' ? 'confirmed' : 'detected',
    }));
  }
}
