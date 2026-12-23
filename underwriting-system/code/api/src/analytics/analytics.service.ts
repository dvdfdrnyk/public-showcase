import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * AnalyticsService — the org-scoped analytics dashboard aggregation (Plan 10-18,
 * Task 1, refinement-wave; feature-list section 10; T-10-74). Reads the spine's
 * persisted rows (Deal / SendRecord / Offer / ParseJob) and computes the dashboard
 * (screen 1), lender-performance, and operational metrics.
 *
 * THE D-19 INVARIANT (T-10-74): EVERY aggregate puts orgId IN the Prisma WHERE /
 * groupBy. There is no cross-org read path — org A's numbers always exclude org B,
 * proven by the two-org e2e. All computation is plain TS over org-scoped Prisma
 * aggregates / groupBy (no new dependency; Cohort/CSV export is P2, out of scope).
 *
 * Money/Decimal note: Offer.factorRate arrives as a Prisma Decimal-like; coerced to
 * a plain number for the averages. All rates are returned as 0..1 fractions (the FE
 * formats the percentage); a denominator of zero yields 0 (never NaN/Infinity).
 */

/** A terminal deal status — a deal here is no longer "active" work (Funded or Declined). */
const TERMINAL_STATUSES = ['Funded', 'Declined'] as const;

/** A parse-job status that counts as a failure for the operational failure rate (req 7). */
const FAILED_PARSE_STATUSES = ['failed', 'needs_attention'] as const;

/**
 * Is this parse_job the SYNCHRONOUS application parse-at-upload outcome (DealsService →
 * ParseJobsService.recordApplicationOutcome) rather than an async statement parse? Application
 * jobs are tagged with a `warnings.applicationParse` marker; statement jobs never carry it. The
 * operational parseFailureRate is the statement-worker's rate, so these are excluded from it.
 */
function isApplicationParseJob(warnings: unknown): boolean {
  return typeof warnings === 'object' && warnings !== null && 'applicationParse' in warnings;
}

/** The dashboard headline stats (screen 1) — the FE DashboardSummary shape (seedData.ts). */
export interface AnalyticsSummary {
  /** Deals NOT in a terminal status (Funded | Declined) — open work. */
  activeDeals: number;
  /** Deals in the NeedsReview status (the review queue depth). */
  needsReview: number;
  /** Distinct deals with at least one SendRecord in the last 7 days. */
  sentThisWeek: number;
  /** Funded-among-sent / distinct-sent (0..1); 0 when nothing has been sent. */
  placementRate: number;
  /** Count of deals by status as an ARRAY (FE statusBreakdown: {status, count}[]). */
  statusBreakdown: Array<{ status: string; count: number }>;
  /** The org-scoped activity feed (FE activityFeed: {id, kind, text, at}[]). */
  activityFeed: Array<{ id: string; kind: string; text: string; at: string }>;
}

/** The audit action -> FE activity `kind` vocab (parse/sent/funded/flag/match/response/view…). */
function actionToKind(action: string): string {
  switch (action) {
    case 'upload':
    case 'parse':
      return 'parse';
    case 'send':
      return 'sent';
    case 'match':
      return 'match';
    case 'create':
      return 'create';
    case 'view':
      return 'view';
    case 'login':
      return 'login';
    case 'log-offer':
    case 'offer':
      return 'response';
    default:
      if (action.startsWith('discrepancy')) return 'flag';
      if (action.startsWith('send-blocked')) return 'flag';
      return action;
  }
}

/** A short human sentence for an audit event, incorporating the deal legalName where known. */
function activityText(action: string, targetType: string, legalName: string | null): string {
  const who = legalName ?? 'a deal';
  switch (action) {
    case 'upload':
      return `Files uploaded for ${who}`;
    case 'parse':
      return `Statements parsed for ${who}`;
    case 'send':
      return `Deal sent to lenders for ${who}`;
    case 'match':
      return `Lender matching run for ${who}`;
    case 'create':
      return `New deal created for ${who}`;
    case 'view':
      return `Deal opened for ${who}`;
    case 'login':
      return 'A team member signed in';
    case 'log-offer':
    case 'offer':
      return `Lender response logged for ${who}`;
    default:
      if (action === 'discrepancy-approve') return `Discrepancy approved for ${who}`;
      if (action === 'discrepancy-disqualify') return `Discrepancy disqualified for ${who}`;
      if (action.startsWith('send-blocked')) return `Send blocked for ${who}`;
      return `${action} on ${targetType === 'deal' ? who : targetType}`;
  }
}

/** Format a Date as "M/D" (the FE display convention; UTC-based). */
function formatMonthDay(date: Date): string {
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
}

/** A per-lender performance row. */
export interface LenderPerformance {
  lenderId: string;
  lenderName: string;
  /** Number of SendRecords addressed to this lender (the response-rate denominator). */
  sends: number;
  /** approved responses / sends (0..1); 0 when nothing was sent to this lender. */
  approvalRate: number;
  /**
   * Average response latency in ms (a response's loggedAt minus the matching send's
   * sentAt for the same deal+lender), or null when there is no measurable pair.
   */
  avgResponseTimeMs: number | null;
  /** Average offer factor rate (the headline MCA cost signal), or null when no offers. */
  offerQuality: number | null;
}

/** The operational efficiency metrics. */
export interface OperationalMetrics {
  /**
   * Average ms from deal.createdAt to its FIRST SendRecord.sentAt, over deals that
   * have a send. null when no deal has been sent yet.
   */
  intakeToFirstSendMs: number | null;
  /** (failed + needs_attention) parse jobs / total parse jobs (0..1); 0 when none. */
  parseFailureRate: number;
  /** Deals in the Flagged status / total deals (0..1); 0 when none. */
  fraudFlagRate: number;
}

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The dashboard headline stats (screen 1), all org-scoped. activeDeals counts
   * non-terminal deals; needsReview is the review-queue depth; sentThisWeek is the
   * distinct deals sent in the last 7 days; placementRate is Funded-among-sent;
   * statusBreakdown is the per-status count; recentActivity is the latest audit feed.
   */
  async summary(scope: { orgId: string }): Promise<AnalyticsSummary> {
    const { orgId } = scope;
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    // Status breakdown via an org-scoped groupBy (orgId IN the WHERE — D-19).
    const grouped = await this.prisma.deal.groupBy({
      by: ['status'],
      where: { orgId },
      _count: { _all: true },
    });
    const countByStatus: Record<string, number> = {};
    for (const g of grouped) {
      countByStatus[g.status] = g._count._all;
    }
    // FE wants statusBreakdown as an ARRAY [{status, count}] (seedData.ts DashboardSummary).
    const statusBreakdown = grouped.map((g) => ({
      status: g.status,
      count: g._count._all,
    }));

    const totalDeals = grouped.reduce((acc, g) => acc + g._count._all, 0);
    const terminalCount = TERMINAL_STATUSES.reduce(
      (acc, s) => acc + (countByStatus[s] ?? 0),
      0,
    );
    const activeDeals = totalDeals - terminalCount;
    const needsReview = countByStatus['NeedsReview'] ?? 0;
    const fundedCount = countByStatus['Funded'] ?? 0;

    // sentThisWeek: DISTINCT deals with a SendRecord in the last 7 days (org-scoped).
    const recentSends = await this.prisma.sendRecord.findMany({
      where: { orgId, sentAt: { gte: weekAgo } },
      select: { dealId: true },
    });
    const sentThisWeek = new Set(recentSends.map((s) => s.dealId)).size;

    // placementRate = Funded-among-sent / distinct-sent. The denominator is the set
    // of distinct deals EVER sent (a deal can only be funded after a send); the
    // numerator is how many of those sent deals reached Funded.
    const allSends = await this.prisma.sendRecord.findMany({
      where: { orgId },
      select: { dealId: true },
    });
    const distinctSentDealIds = [...new Set(allSends.map((s) => s.dealId))];
    let fundedAmongSent = 0;
    if (distinctSentDealIds.length > 0) {
      fundedAmongSent = await this.prisma.deal.count({
        where: { orgId, id: { in: distinctSentDealIds }, status: 'Funded' },
      });
    }
    const placementRate =
      distinctSentDealIds.length === 0
        ? 0
        : fundedAmongSent / distinctSentDealIds.length;

    // activityFeed: the latest org-scoped audit events (newest-first), mapped to the FE
    // {id, kind, text, at} shape. Deal-targeted events resolve the deal legalName for the text.
    const events = await this.prisma.auditEvent.findMany({
      where: { orgId },
      orderBy: { timestamp: 'desc' },
      take: 10,
    });
    const dealTargetIds = [
      ...new Set(events.filter((e) => e.targetType === 'deal').map((e) => e.targetId)),
    ];
    const legalNameByDeal = new Map<string, string>();
    if (dealTargetIds.length > 0) {
      const dealRows = await this.prisma.deal.findMany({
        where: { orgId, id: { in: dealTargetIds } },
        select: { id: true, legalName: true },
      });
      for (const d of dealRows) legalNameByDeal.set(d.id, d.legalName);
    }
    const activityFeed = events.map((e) => ({
      id: e.id,
      kind: actionToKind(e.action),
      text: activityText(
        e.action,
        e.targetType,
        e.targetType === 'deal' ? (legalNameByDeal.get(e.targetId) ?? null) : null,
      ),
      at: formatMonthDay(e.timestamp),
    }));

    // Keep fundedCount referenced for clarity even though placement uses the
    // sent-scoped subset (a Funded deal that was never sent would not count here).
    void fundedCount;

    return {
      activeDeals,
      needsReview,
      sentThisWeek,
      placementRate,
      statusBreakdown,
      activityFeed,
    };
  }

  /**
   * Per-lender performance (org-scoped): approval rate (approved / sends), average
   * response latency (response.loggedAt - matching send.sentAt for the same
   * deal+lender), and offer quality (average offer factor rate). Every lender the
   * org owns appears, even with zero sends.
   */
  async lenderPerformance(scope: { orgId: string }): Promise<LenderPerformance[]> {
    const { orgId } = scope;

    const lenders = await this.prisma.lender.findMany({
      where: { orgId },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });

    const [sends, offers] = await Promise.all([
      this.prisma.sendRecord.findMany({
        where: { orgId },
        select: { lenderId: true, dealId: true, sentAt: true },
      }),
      this.prisma.offer.findMany({
        where: { orgId },
        select: {
          lenderId: true,
          dealId: true,
          responseType: true,
          factorRate: true,
          loggedAt: true,
        },
      }),
    ]);

    return lenders.map((lender) => {
      const lenderSends = sends.filter((s) => s.lenderId === lender.id);
      const lenderOffers = offers.filter((o) => o.lenderId === lender.id);

      // approvalRate = DISTINCT deals this lender approved / DISTINCT deals sent to
      // this lender. Counting by DEAL (not by response row) keeps the rate bounded
      // at 1.0: a single send that drew both an `approved` and a follow-up `offer`
      // is ONE positive outcome on ONE sent deal, not two.
      const sentDealIds = new Set(lenderSends.map((s) => s.dealId));
      const approvedDealIds = new Set(
        lenderOffers
          .filter(
            (o) => o.responseType === 'approved' || o.responseType === 'offer',
          )
          .map((o) => o.dealId)
          .filter((dealId) => sentDealIds.has(dealId)),
      );
      const approvalRate =
        sentDealIds.size === 0 ? 0 : approvedDealIds.size / sentDealIds.size;

      // avgResponseTimeMs: for each response, find the earliest matching send for the
      // same deal+lender and measure the gap. Average over measurable pairs.
      const gaps: number[] = [];
      for (const o of lenderOffers) {
        const matchingSends = lenderSends
          .filter((s) => s.dealId === o.dealId)
          .map((s) => s.sentAt.getTime())
          .sort((a, b) => a - b);
        if (matchingSends.length > 0) {
          const gap = o.loggedAt.getTime() - matchingSends[0];
          if (gap >= 0) gaps.push(gap);
        }
      }
      const avgResponseTimeMs =
        gaps.length === 0
          ? null
          : Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length);

      // offerQuality: average factor rate over the lender's true offers.
      const factorRates = lenderOffers
        .filter((o) => o.responseType === 'offer' && o.factorRate !== null)
        .map((o) => Number(o.factorRate));
      const offerQuality =
        factorRates.length === 0
          ? null
          : factorRates.reduce((a, b) => a + b, 0) / factorRates.length;

      return {
        lenderId: lender.id,
        lenderName: lender.name,
        sends: lenderSends.length,
        approvalRate,
        avgResponseTimeMs,
        offerQuality,
      };
    });
  }

  /**
   * Operational efficiency metrics (org-scoped): average intake-to-first-send,
   * parse failure rate, and fraud-flag rate. Each denominator-of-zero yields a 0
   * (or null for the average) rather than NaN.
   */
  async operational(scope: { orgId: string }): Promise<OperationalMetrics> {
    const { orgId } = scope;

    // intakeToFirstSendMs: for each deal that has a send, gap = firstSend - createdAt.
    const dealsWithCreatedAt = await this.prisma.deal.findMany({
      where: { orgId },
      select: { id: true, createdAt: true },
    });
    const createdAtByDeal = new Map(
      dealsWithCreatedAt.map((d) => [d.id, d.createdAt.getTime()]),
    );
    const sends = await this.prisma.sendRecord.findMany({
      where: { orgId },
      select: { dealId: true, sentAt: true },
      orderBy: { sentAt: 'asc' },
    });
    const firstSendByDeal = new Map<string, number>();
    for (const s of sends) {
      if (!firstSendByDeal.has(s.dealId)) {
        firstSendByDeal.set(s.dealId, s.sentAt.getTime());
      }
    }
    const intakeGaps: number[] = [];
    for (const [dealId, firstSend] of firstSendByDeal) {
      const createdAt = createdAtByDeal.get(dealId);
      if (createdAt !== undefined) {
        const gap = firstSend - createdAt;
        if (gap >= 0) intakeGaps.push(gap);
      }
    }
    const intakeToFirstSendMs =
      intakeGaps.length === 0
        ? null
        : Math.round(intakeGaps.reduce((a, b) => a + b, 0) / intakeGaps.length);

    // parseFailureRate: (failed + needs_attention) / total STATEMENT parse jobs. Applications
    // write a terminal parse_job too (Item 3, tagged warnings.applicationParse) but are a SEPARATE
    // synchronous parse-at-upload path — exclude them so this stays the async worker's failure rate.
    const parseJobs = await this.prisma.parseJob.findMany({
      where: { orgId },
      select: { status: true, warnings: true },
    });
    const statementJobs = parseJobs.filter((j) => !isApplicationParseJob(j.warnings));
    const totalJobs = statementJobs.length;
    const failedJobs = statementJobs.filter((j) =>
      (FAILED_PARSE_STATUSES as readonly string[]).includes(j.status),
    ).length;
    const parseFailureRate = totalJobs === 0 ? 0 : failedJobs / totalJobs;

    // fraudFlagRate: Flagged deals / total deals.
    const totalDeals = await this.prisma.deal.count({ where: { orgId } });
    const flaggedDeals = await this.prisma.deal.count({
      where: { orgId, status: 'Flagged' },
    });
    const fraudFlagRate = totalDeals === 0 ? 0 : flaggedDeals / totalDeals;

    return { intakeToFirstSendMs, parseFailureRate, fraudFlagRate };
  }
}
