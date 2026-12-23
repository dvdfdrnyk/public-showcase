import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OwnedRepository } from '../common/owned.repository';
import type { PaymentCadence, ResponseType } from './dto/log-offer.dto';

/**
 * TrackingRepository — the org-scoped submission-tracking data layer (Plan 10-14, req 12,
 * D-19, T-10-60). Extends the 10-04 OwnedRepository so every read/write carries orgId IN the
 * Prisma WHERE clause (never fetch-by-id-then-compare). Constructed with the prisma.offer
 * delegate (the logged-response model, 10-02).
 *
 * THE INVARIANT (T-10-60): a cross-tenant deal id resolves to an empty result set; the
 * service maps a non-owned deal -> 403 (notFoundOrForbidden) so an opaque id leaks no
 * existence (proven by the tracking + offer-comparison e2e suites).
 *
 * Two surfaces:
 *   - createResponse / listResponsesForDeal — the manual-response log (Offer rows).
 *   - timeline — merges SendRecord (sent, 10-13) + Offer (response) events into one
 *     time-ordered, org-scoped stream per deal (the design-prompt screen 9 response timeline).
 */

/** A persisted logged-response row (the Offer projection the timeline + comparison read). */
export interface OfferRow {
  id: string;
  lenderId: string;
  responseType: ResponseType;
  declineReason: string | null;
  amount: number | null;
  factorRate: number | null;
  termMonths: number | null;
  paymentCadence: PaymentCadence | null;
  loggedAt: Date;
}

/** A single timeline entry — either a `sent` (SendRecord) or a `response` (Offer) event. */
export type TimelineEvent =
  | {
      kind: 'sent';
      id: string;
      lenderId: string;
      at: Date;
      contentsHash: string;
    }
  | {
      kind: 'response';
      id: string;
      lenderId: string;
      at: Date;
      responseType: ResponseType;
      declineReason: string | null;
      amount: number | null;
      factorRate: number | null;
      termMonths: number | null;
      paymentCadence: PaymentCadence | null;
    };

/** The data needed to log a manual response (orgId stamped server-side, never client-trusted). */
export interface CreateResponseInput {
  orgId: string;
  dealId: string;
  lenderId: string;
  responseType: ResponseType;
  declineReason?: string;
  amount?: number;
  factorRate?: number;
  termMonths?: number;
  paymentCadence?: PaymentCadence;
}

/** Prisma Decimal arrives as a Decimal-like object; coerce to a plain number (or null). */
function toNum(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  return Number(v as never);
}

@Injectable()
export class TrackingRepository extends OwnedRepository {
  constructor(private readonly prisma: PrismaService) {
    super(prisma.offer as never);
  }

  /**
   * Persist a logged response as an immutable Offer row (req 12, the dispute trail T-10-62).
   * orgId is stamped from the verified token — never client-trusted. Only the offer-shape
   * fields are written for an 'offer' response; declineReason only for 'declined'.
   */
  async createResponse(input: CreateResponseInput): Promise<OfferRow> {
    const row = await this.prisma.offer.create({
      data: {
        orgId: input.orgId,
        dealId: input.dealId,
        lenderId: input.lenderId,
        responseType: input.responseType,
        ...(input.declineReason !== undefined ? { declineReason: input.declineReason } : {}),
        ...(input.amount !== undefined ? { amount: input.amount } : {}),
        ...(input.factorRate !== undefined ? { factorRate: input.factorRate } : {}),
        ...(input.termMonths !== undefined ? { termMonths: input.termMonths } : {}),
        ...(input.paymentCadence !== undefined ? { paymentCadence: input.paymentCadence } : {}),
      },
    });
    return this.toOfferRow(row);
  }

  /** Org-scoped list of every logged response for a deal (orgId + dealId IN the WHERE). */
  async listResponsesForDeal(scope: { orgId: string; dealId: string }): Promise<OfferRow[]> {
    const rows = await this.prisma.offer.findMany({
      where: { orgId: scope.orgId, dealId: scope.dealId },
      orderBy: { loggedAt: 'asc' },
    });
    return rows.map((r) => this.toOfferRow(r));
  }

  /**
   * The per-deal RESPONSE TIMELINE (req 12): merge the SendRecord (sent) events + the Offer
   * (response) events into ONE list, ordered by time ascending. orgId + dealId are IN both
   * WHERE clauses (D-19) so a caller only ever sees its own org's events; a non-owned deal
   * yields an empty list (the service has already proven ownership and 403s a non-owned deal).
   */
  async timeline(scope: { orgId: string; dealId: string }): Promise<TimelineEvent[]> {
    const [sends, offers] = await Promise.all([
      this.prisma.sendRecord.findMany({
        where: { orgId: scope.orgId, dealId: scope.dealId },
        orderBy: { sentAt: 'asc' },
      }),
      this.prisma.offer.findMany({
        where: { orgId: scope.orgId, dealId: scope.dealId },
        orderBy: { loggedAt: 'asc' },
      }),
    ]);

    const sentEvents: TimelineEvent[] = sends.map((s) => ({
      kind: 'sent',
      id: s.id,
      lenderId: s.lenderId,
      at: s.sentAt,
      contentsHash: s.contentsHash,
    }));

    const responseEvents: TimelineEvent[] = offers.map((o) => ({
      kind: 'response',
      id: o.id,
      lenderId: o.lenderId,
      at: o.loggedAt,
      responseType: o.responseType as ResponseType,
      declineReason: o.declineReason,
      amount: toNum(o.amount),
      factorRate: toNum(o.factorRate),
      termMonths: o.termMonths,
      paymentCadence: o.paymentCadence as PaymentCadence | null,
    }));

    return [...sentEvents, ...responseEvents].sort(
      (a, b) => a.at.getTime() - b.at.getTime(),
    );
  }

  /** Coerce a raw Prisma Offer row to the plain OfferRow projection (Decimal -> number). */
  private toOfferRow(row: {
    id: string;
    lenderId: string;
    responseType: string;
    declineReason: string | null;
    amount: unknown;
    factorRate: unknown;
    termMonths: number | null;
    paymentCadence: string | null;
    loggedAt: Date;
  }): OfferRow {
    return {
      id: row.id,
      lenderId: row.lenderId,
      responseType: row.responseType as ResponseType,
      declineReason: row.declineReason,
      amount: toNum(row.amount),
      factorRate: toNum(row.factorRate),
      termMonths: row.termMonths,
      paymentCadence: row.paymentCadence as PaymentCadence | null,
      loggedAt: row.loggedAt,
    };
  }
}
