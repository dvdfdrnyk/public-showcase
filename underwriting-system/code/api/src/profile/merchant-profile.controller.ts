import { Controller, Get, Param } from '@nestjs/common';
import { MerchantProfileService } from './merchant-profile.service';
import { CurrentUser, type AuthPrincipal } from '../auth/current-user.decorator';

/**
 * MerchantProfileController (Plan 10.5-07, REQ-6, D-13). The §11 consolidated profile read.
 * NOT @Public() — orgId comes from the verified token, never the URL/body (D-19). Org-scoped in
 * the service (a cross-org deal id -> 403, no existence leak).
 *
 *   - GET /deals/:id/profile   the consolidated MerchantProfile: per-field provenance
 *                              {computed|stated|unavailable} + inputs, merged §9 + §12.
 *   - GET /deals/:id/scrub     the FRONTEND screen-5 MerchantProfile view-model (ExplainedMetric
 *                              headline metrics + revenue bars + detected positions + obligations/
 *                              capacity). READ-ONLY (does NOT run §9, writes no discrepancy rows).
 */
@Controller()
export class MerchantProfileController {
  constructor(private readonly profile: MerchantProfileService) {}

  @Get('deals/:id/profile')
  async get(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    return this.profile.build({ orgId: user.orgId, dealId: id });
  }

  /** The FE screen-5 merchant scrub profile (seedData.ts MerchantProfile shape). */
  @Get('deals/:id/scrub')
  async scrub(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    return this.profile.scrub({ orgId: user.orgId, dealId: id });
  }
}
