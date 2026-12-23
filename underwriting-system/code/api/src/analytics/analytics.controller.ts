import { Controller, Get } from '@nestjs/common';
import { AnalyticsService } from './analytics.service';
import { CurrentUser, type AuthPrincipal } from '../auth/current-user.decorator';

/**
 * AnalyticsController (Plan 10-18, Task 1, refinement-wave; feature-list section 10).
 * The org-scoped analytics dashboard surface. NOT @Public(), so the global
 * JwtAuthGuard requires a verified JWT and attaches req.user; orgId comes from the
 * verified token, NEVER the URL/body (D-19, T-10-74).
 *
 * READS only — analytics has no mutations, so every route is open to any
 * authenticated principal in the org (a rep needs the dashboard to work deals). The
 * org scope is the only access boundary here; cross-org isolation is the service's
 * per-aggregate orgId-in-WHERE invariant, proven by the two-org e2e.
 *
 *   - GET /analytics/summary      dashboard headline stats (screen 1)
 *   - GET /analytics/lenders      per-lender approval rate / response time / quality
 *   - GET /analytics/operational  intake->first-send / parse failure / fraud flag rates
 */
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('summary')
  async summary(@CurrentUser() user: AuthPrincipal) {
    return this.analytics.summary({ orgId: user.orgId });
  }

  @Get('lenders')
  async lenders(@CurrentUser() user: AuthPrincipal) {
    return this.analytics.lenderPerformance({ orgId: user.orgId });
  }

  @Get('operational')
  async operational(@CurrentUser() user: AuthPrincipal) {
    return this.analytics.operational({ orgId: user.orgId });
  }
}
