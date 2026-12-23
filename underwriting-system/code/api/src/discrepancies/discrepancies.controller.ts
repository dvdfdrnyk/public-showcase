import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { DiscrepanciesService } from './discrepancies.service';
import { CurrentUser, type AuthPrincipal } from '../auth/current-user.decorator';
import { ResolveDiscrepancyDto } from './dto/resolve-discrepancy.dto';

/**
 * DiscrepanciesController (Plan 10.5-05, REQ-4, D-04). The per-deal Discrepancy Review surface.
 * NOT @Public() — the global JwtAuthGuard requires a verified JWT and attaches req.user; orgId
 * comes from the verified TOKEN, never the URL/body (D-19). REP OR ADMIN can resolve: there is NO
 * @Roles restriction beyond org membership (D-04).
 *
 *   - GET  /deals/:id/discrepancies                      org-scoped list of EVERY open discrepancy
 *                                                        for the deal (both §9 + §10 kinds)
 *   - POST /deals/:id/discrepancies/:discrepancyId/resolve   approve (one-click) | disqualify
 *                                                        (reason required); append-only audited;
 *                                                        a cross-org id -> 403 (no existence leak)
 */
@Controller()
export class DiscrepanciesController {
  constructor(private readonly discrepancies: DiscrepanciesService) {}

  /**
   * List every OPEN discrepancy for a deal, REGARDLESS of kind (§9 consistency + §10 statistical).
   * Org-scoped: orgId from the verified token IS in the WHERE (D-19).
   */
  @Get('deals/:id/discrepancies')
  async list(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    return this.discrepancies.listForDeal({ orgId: user.orgId, dealId: id });
  }

  /**
   * Resolve one discrepancy (approve | disqualify with reason). The DTO enforces a reason on a
   * disqualify (422 without one). Org-scoped: a cross-org discrepancy id -> 403 (no existence
   * leak). Every resolution is append-only audited inside the service.
   */
  @Post('deals/:id/discrepancies/:discrepancyId/resolve')
  @HttpCode(HttpStatus.OK)
  async resolve(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
    @Param('discrepancyId') discrepancyId: string,
    @Body() dto: ResolveDiscrepancyDto,
  ) {
    return this.discrepancies.resolve({
      orgId: user.orgId,
      dealId: id,
      discrepancyId,
      actorId: user.userId,
      action: dto.action,
      reason: dto.reason,
    });
  }
}
