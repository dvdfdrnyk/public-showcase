import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { EligibilityService } from './eligibility.service';
import { EligibilityEventsService } from './eligibility-events.service';

/**
 * Phase 5.1 D-06: peer NestJS module at apps/api/src/eligibility/.
 *
 * EligibilityModule is consumed BY PortfolioModule (so PortfolioRefreshService
 * can call EligibilityService.evaluate(userId) after each refresh). It must
 * NOT import PortfolioModule (would create a circular dependency).
 *
 * RiskEngineModule also does NOT import EligibilityModule — the gate runs
 * upstream at the controller; engine stays a leaf under the ported-math guard.
 *
 * Phase 5.1 Plan 05 D-09: EligibilityEventsService is the EventBridge publisher
 * for EligibilityOutcomeChanged events. EligibilityService.evaluate invokes
 * it AFTER persisting the eligibility_evaluations row (best-effort emit).
 */
@Module({
  imports: [PrismaModule],
  providers: [EligibilityService, EligibilityEventsService],
  exports: [EligibilityService, EligibilityEventsService],
})
export class EligibilityModule {}
