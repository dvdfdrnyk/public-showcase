import { Controller, Get, Param } from '@nestjs/common';
import { MeteringService } from './metering.service';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, type AuthPrincipal } from '../auth/current-user.decorator';

/**
 * MeteringController (Plan 10-12, req 13b/13c). The per-deal metering read surface.
 * NOT @Public(), so the global JwtAuthGuard requires a verified JWT and attaches req.user;
 * orgId comes from the verified token, NEVER the URL/body (D-19/T-10-52). The read is
 * org-scoped in the service (a non-owned deal sees the same `not_found` terminal shape, no
 * existence leak).
 *
 *   - GET /deals/:id/metering  the per-deal parse latency + resource figure + terminal status
 *     (in_progress past the 5-min window surfaces as `timed_out` — req 13b, no infinite spinner).
 *
 * The read writes ONE append-only audit row (req 3): a `view` action on the deal target.
 */
@Controller('deals')
export class MeteringController {
  constructor(
    private readonly metering: MeteringService,
    private readonly audit: AuditService,
  ) {}

  /** Read the per-deal parse metering (org-scoped). Latency + resource + terminal status. */
  @Get(':id/metering')
  async getByDeal(@CurrentUser() user: AuthPrincipal, @Param('id') id: string) {
    const result = await this.metering.queryByDeal({ orgId: user.orgId, dealId: id });
    await this.audit.record({
      actorId: user.userId,
      action: 'view',
      targetType: 'deal',
      targetId: id,
      orgId: user.orgId,
    });
    return result;
  }
}
