import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { TrackingService } from './tracking.service';
import { CurrentUser, type AuthPrincipal } from '../auth/current-user.decorator';
import { LogResponseDto } from './dto/log-offer.dto';

/**
 * TrackingController (Plan 10-14, req 12). The submission-tracking surface — the spine's final
 * stage (sends -> tracked outcomes + comparable offers). NOT @Public(), so the global
 * JwtAuthGuard requires a verified JWT and attaches req.user; orgId comes from the verified
 * token, NEVER the URL/body (D-19). Every route is org-scoped in the service (a non-owned
 * deal/lender -> 403, no existence leak — T-10-60).
 *
 *   - POST /deals/:id/responses   log a manual lender response (approved | declined+reason |
 *                                 offer with amount/factor/term/cadence). Audited (req 3). 201.
 *   - GET  /deals/:id/timeline    the merged sent + response event stream, time-ordered.
 *   - GET  /deals/:id/offers      the multi-offer comparison (Task 2).
 *
 * READS + the response-log WRITE are open to any authenticated principal in the org — a rep
 * works the deal's outcomes (logging a response is the rep's job, not an admin-gated mutation
 * like lender criteria).
 */
@Controller()
export class TrackingController {
  constructor(private readonly tracking: TrackingService) {}

  /**
   * Log a manual lender response on a deal (req 12). The body is validated by the global
   * ValidationPipe (malformed -> 422). orgId + actorId come from the verified JWT. The service
   * proves deal + lender ownership (cross-tenant -> 403) and writes the immutable Offer row +
   * an audit entry. Returns the persisted response (default 201).
   */
  @Post('deals/:id/responses')
  async logResponse(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Body() dto: LogResponseDto,
  ) {
    return this.tracking.logResponse(
      { orgId: user.orgId, dealId: id, actorId: user.userId },
      dto,
    );
  }

  /** The per-deal response timeline (sent + response events, time-ordered, org-scoped). */
  @Get('deals/:id/timeline')
  async timeline(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    return this.tracking.getTimeline({ orgId: user.orgId, dealId: id });
  }

  /**
   * The multi-offer COMPARISON for a deal (req 12, the fifth selling state). Returns the
   * logged OFFERS (declined / approved-without-offer excluded) side by side with
   * amount/factor/term/cadence + a deterministic bestOfferId and bestOfferCriterion (the
   * owner-confirmed rule = lowest factor rate; documented in the service). org-scoped
   * (a non-owned deal -> 403).
   */
  @Get('deals/:id/offers')
  async offers(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    return this.tracking.compareOffers({ orgId: user.orgId, dealId: id });
  }
}
