import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { notFoundOrForbidden } from '../common/owned.repository';
import { AuditService } from '../audit/audit.service';
import {
  TrackingRepository,
  type OfferRow,
  type TimelineEvent,
} from './tracking.repository';
import type { LogResponseDto } from './dto/log-offer.dto';

/**
 * A single comparable offer in the FE OffersView shape (frontend/src/seed/seedData.ts -> Offer):
 * the four comparison terms plus the lender NAME (resolved from the lenderId) and `cadence`
 * (renamed from the persisted paymentCadence; daily | weekly).
 */
export interface OfferView {
  id: string;
  lenderId: string;
  lenderName: string;
  amount: number;
  factorRate: number;
  termMonths: number;
  cadence: 'daily' | 'weekly';
  /**
   * The stipulations (required package contents) this offer's LENDER asks for, resolved from the
   * lender's active criteria and denormalized onto the offer so the FE Submissions screen shows them
   * per selected lender and Closing collects them. Empty when the lender has none on file.
   */
  stipulations: string[];
}

/**
 * The full FE OffersView (frontend/src/seed/seedData.ts): the comparable offers, the merged
 * sent + response `timeline` as readable { event, at } rows, the deterministic best-offer
 * id + criterion, and the dealId. bestOfferId/Criterion are null only when there are no offers.
 */
export interface OffersView {
  dealId: string;
  offers: OfferView[];
  timeline: { event: string; at: string }[];
  bestOfferId: string | null;
  bestOfferCriterion: string | null;
}

/**
 * TrackingService — the per-deal response timeline + manual response logging (Plan 10-14,
 * req 12). The spine's final stage: turning sends into TRACKED OUTCOMES.
 *
 *   - logResponse — record a manual lender response (approved | declined+reason | offer with
 *     amount/factorRate/termMonths/paymentCadence) as an immutable Offer row + an append-only
 *     audit entry (req 3, T-10-62). The lender must belong to the caller's org (D-19).
 *   - getTimeline — the merged sent (SendRecord, 10-13) + response (Offer) event stream,
 *     time-ordered, org-scoped.
 *
 * Everything is org-scoped (orgId IN every WHERE — D-19, T-10-60). Ownership of the DEAL is
 * proven FIRST (a scoped findFirst on prisma.deal); a non-owned deal -> 403 BEFORE any row is
 * read or written, so an opaque deal id leaks no existence.
 */
@Injectable()
export class TrackingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: TrackingRepository,
    private readonly audit: AuditService,
  ) {}

  /**
   * Org-scoped existence check for a deal (D-19). orgId IS in the WHERE; returns the deal id
   * or null. The caller maps null -> 403 (notFoundOrForbidden) so a cross-tenant deal id is
   * indistinguishable from a non-existent one.
   */
  private async assertOwnedDeal(scope: { orgId: string; dealId: string }): Promise<void> {
    const deal = await this.prisma.deal.findFirst({
      where: { id: scope.dealId, orgId: scope.orgId },
      select: { id: true },
    });
    if (!deal) notFoundOrForbidden();
  }

  /**
   * Org-scoped existence check for a lender (D-19) — a logged response names a lender, and a
   * cross-tenant lender id must 403 (no existence leak). orgId IS in the WHERE.
   */
  private async assertOwnedLender(scope: { orgId: string; lenderId: string }): Promise<void> {
    const lender = await this.prisma.lender.findFirst({
      where: { id: scope.lenderId, orgId: scope.orgId },
      select: { id: true },
    });
    if (!lender) notFoundOrForbidden();
  }

  /**
   * Log a manual lender response on a deal (req 12). Verifies deal + lender ownership FIRST
   * (cross-tenant -> 403), writes the immutable Offer row, then records ONE append-only audit
   * entry (req 3, T-10-62). Returns the persisted response row.
   *
   * The DTO has already enforced the per-type shape (the global 422 ValidationPipe): a declined
   * response carries its reason, an offer carries the four validated terms; this service trusts
   * the validated shape and only stamps the server-owned orgId.
   */
  async logResponse(
    scope: { orgId: string; dealId: string; actorId: string },
    dto: LogResponseDto,
  ): Promise<OfferRow> {
    await this.assertOwnedDeal(scope);
    await this.assertOwnedLender({ orgId: scope.orgId, lenderId: dto.lenderId });

    const row = await this.repo.createResponse({
      orgId: scope.orgId,
      dealId: scope.dealId,
      lenderId: dto.lenderId,
      responseType: dto.responseType,
      declineReason: dto.declineReason,
      amount: dto.amount,
      factorRate: dto.factorRate,
      termMonths: dto.termMonths,
      paymentCadence: dto.paymentCadence,
    });

    await this.audit.record({
      actorId: scope.actorId,
      action: 'log-response',
      targetType: 'deal',
      targetId: scope.dealId,
      orgId: scope.orgId,
    });

    return row;
  }

  /**
   * The per-deal response timeline (req 12): sent (SendRecord) + response (Offer) events merged
   * and time-ordered, org-scoped. Deal ownership is proven FIRST (a non-owned deal -> 403, no
   * existence leak) before any event is read.
   */
  async getTimeline(scope: { orgId: string; dealId: string }): Promise<TimelineEvent[]> {
    await this.assertOwnedDeal(scope);
    return this.repo.timeline(scope);
  }

  /**
   * The multi-offer COMPARISON for a deal (req 12, the fifth selling state). Returns ONLY the
   * `responseType === 'offer'` rows (declined / approved-without-offer responses carry no terms
   * to compare and are EXCLUDED) with their four comparison fields (amount / factorRate /
   * termMonths / paymentCadence), plus a DETERMINISTIC `bestOfferId` and a machine-readable
   * `bestOfferCriterion` (the rule that picked it — drives the screen-9 highlight label).
   *
   * THE BEST-OFFER RULE (documented + deterministic — req 12 acceptance, the design-prompt
   * screen 9 best-offer emphasis):
   *   1. LOWEST FACTOR RATE first: factorRate is the headline MCA cost-per-dollar — for a
   *      classic merchant cash advance it is the honest cost-of-capital signal (more so than
   *      total payback, which just rewards smaller advances). This is the owner-confirmed rule.
   *   2. Tie -> LOWER TOTAL REPAYMENT (total = amount * factorRate; the merchant repays the
   *      least in absolute dollars).
   *   3. Still tied -> SHORTER term (the capital is freed sooner).
   *   4. Still tied -> the lexicographically smallest offer id (a STABLE final tiebreak so the
   *      result is identical across repeated calls — the e2e asserts this).
   * The comparison is a pure function of the persisted rows, so it is stable across calls.
   *
   * CONFIRMED (product review 2026-06-12): "lowest factor rate" is the LOCKED v1 rule. The review
   * weighed factor rate vs. total payback vs. APR/cost-of-capital and confirmed factor rate as
   * the honest single cost signal for a classic MCA; the screen-9 highlight is LABELLED via
   * `bestOfferCriterion` so brokers see WHY, and the full table lets them override by eye. Per-org
   * CUSTOMIZABLE weighting (factor / total payback / term / cadence / amount-fit) is deferred to
   * Phase 11 (a broker-preference config surface). The blocking review todo is resolved.
   *
   * Deal ownership is proven FIRST (a non-owned deal -> 403, no existence leak). bestOfferId is
   * null only when the deal has zero offers.
   */
  async compareOffers(scope: {
    orgId: string;
    dealId: string;
  }): Promise<OffersView> {
    await this.assertOwnedDeal(scope);
    const all = await this.repo.listResponsesForDeal(scope);
    // Only true OFFERS are comparable (declined / approved-without-offer excluded).
    const offerRows = all.filter(
      (o) =>
        o.responseType === 'offer' &&
        o.amount !== null &&
        o.factorRate !== null &&
        o.termMonths !== null,
    );

    // Resolve lender NAMES + assemble the merged sent/response timeline so the OffersView carries
    // the same data GET /deals/:id/timeline returns, mapped to readable { event, at } rows (the FE
    // OffersView merges the timeline INTO this response). Both reads are org-scoped.
    const lenderNames = await this.lenderNameMap(scope.orgId);
    const lenderStips = await this.lenderStipulationsMap(scope.orgId);
    const timeline = await this.buildTimelineView(scope, lenderNames);

    // Map each comparable OfferRow to the FE Offer shape (lender id + name + cadence + the lender's
    // stipulations). The deterministic best-offer is still computed over the raw rows so the
    // owner-confirmed rule is unchanged.
    const offers: OfferView[] = offerRows.map((o) => ({
      id: o.id,
      lenderId: o.lenderId,
      lenderName: lenderNames.get(o.lenderId) ?? '',
      amount: o.amount ?? 0,
      factorRate: o.factorRate ?? 0,
      termMonths: o.termMonths ?? 0,
      cadence: o.paymentCadence === 'weekly' ? 'weekly' : 'daily',
      stipulations: lenderStips.get(o.lenderId) ?? [],
    }));

    if (offerRows.length === 0) {
      return {
        dealId: scope.dealId,
        offers: [],
        timeline,
        bestOfferId: null,
        bestOfferCriterion: null,
      };
    }

    // DETERMINISTIC best-offer selection (the documented rule). reduce over a total ordering.
    const best = offerRows.reduce((a, b) => (this.isBetter(b, a) ? b : a));
    // The rule that picked it (owner-confirmed v1). Drives the screen-9 highlight label so a
    // broker sees WHY this row won; a Phase 11 customizable weighting would vary this key.
    return {
      dealId: scope.dealId,
      offers,
      timeline,
      bestOfferId: best.id,
      bestOfferCriterion: 'lowest_factor_rate',
    };
  }

  /**
   * An org-scoped lenderId -> name map for the deal's offers/timeline. One findMany over the org's
   * lenders (orgId IN the WHERE, D-19) so a cross-tenant lenderId never resolves to a name.
   */
  private async lenderNameMap(orgId: string): Promise<Map<string, string>> {
    const rows = await this.prisma.lender.findMany({
      where: { orgId },
      select: { id: true, name: true },
    });
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  /**
   * An org-scoped lenderId -> stipulations (requiredPackageContents) map, read from each lender's
   * LATEST criteria version (the active criteria). One findMany over the org's criteria versions
   * (orgId IN the WHERE, D-19), ordered newest-first so the first row seen per lender is the active
   * one. A lender with no criteria, or criteria with no stipulations, maps to an empty list.
   */
  private async lenderStipulationsMap(orgId: string): Promise<Map<string, string[]>> {
    const rows = await this.prisma.lenderCriteriaVersion.findMany({
      where: { orgId },
      orderBy: [{ lenderId: 'asc' }, { effectiveAt: 'desc' }, { version: 'desc' }],
      select: { lenderId: true, criteria: true },
    });
    const map = new Map<string, string[]>();
    for (const r of rows) {
      if (map.has(r.lenderId)) continue; // first row per lender is the latest (active) version
      const c = (r.criteria ?? {}) as Record<string, unknown>;
      const stips = Array.isArray(c.requiredPackageContents)
        ? (c.requiredPackageContents as unknown[]).filter(
            (s): s is string => typeof s === 'string',
          )
        : [];
      map.set(r.lenderId, stips);
    }
    return map;
  }

  /**
   * Build the FE OffersView timeline: the merged sent + response events (the SAME data the
   * GET /deals/:id/timeline endpoint returns) mapped to readable { event, at } rows. `at` is an
   * M/D string (the FE display convention); the event copy names the lender + the response type.
   */
  private async buildTimelineView(
    scope: { orgId: string; dealId: string },
    lenderNames: Map<string, string>,
  ): Promise<{ event: string; at: string }[]> {
    const events = await this.repo.timeline(scope);
    return events.map((e) => ({
      event: this.timelineEventLabel(e, lenderNames),
      at: this.toMonthDay(e.at),
    }));
  }

  /** Render a TimelineEvent as a declarative one-line label naming the lender (23 STREET register). */
  private timelineEventLabel(
    e: TimelineEvent,
    lenderNames: Map<string, string>,
  ): string {
    const lender = lenderNames.get(e.lenderId) ?? 'a lender';
    if (e.kind === 'sent') {
      return `Sent to ${lender}`;
    }
    switch (e.responseType) {
      case 'offer':
        return `Offer received from ${lender}`;
      case 'declined':
        return `Declined by ${lender}`;
      case 'approved':
        return `Approved by ${lender}`;
      default:
        return `Response from ${lender}`;
    }
  }

  /** Format a Date as the FE M/D display string (e.g. 6/2). */
  private toMonthDay(at: Date): string {
    return `${at.getMonth() + 1}/${at.getDate()}`;
  }

  /**
   * Total ordering for the best-offer rule: is `cand` strictly better than `incumbent`?
   * lower factor rate -> lower total repayment -> shorter term -> smaller id (stable final
   * tiebreak). Mirrors the owner-confirmed v1 rule on compareOffers (review closed 2026-06-12).
   */
  private isBetter(cand: OfferRow, incumbent: OfferRow): boolean {
    const candFactor = cand.factorRate ?? Number.POSITIVE_INFINITY;
    const incFactor = incumbent.factorRate ?? Number.POSITIVE_INFINITY;
    if (candFactor !== incFactor) return candFactor < incFactor;

    const candTotal = (cand.amount ?? 0) * (cand.factorRate ?? 0);
    const incTotal = (incumbent.amount ?? 0) * (incumbent.factorRate ?? 0);
    if (candTotal !== incTotal) return candTotal < incTotal;

    const candTerm = cand.termMonths ?? Number.POSITIVE_INFINITY;
    const incTerm = incumbent.termMonths ?? Number.POSITIVE_INFINITY;
    if (candTerm !== incTerm) return candTerm < incTerm;

    // Final stable tiebreak: the smaller opaque id wins (identical across repeated calls).
    return cand.id < incumbent.id;
  }
}
