import { Module } from '@nestjs/common';
import { DevController } from './dev.controller';
import { SimModule } from '../risk-engine/sim.module';
import { EligibilityModule } from '../eligibility/eligibility.module';
import { PortfolioModule } from '../portfolio/portfolio.module';
import { RiskEngineModule } from '../risk-engine/risk-engine.module';
import { MarketDataModule } from '../market-data/market-data.module';
import { LiveSimModule } from '../risk-engine/live-sim/live-sim.module';

// SimModule is imported so DevController can @Inject(SESSION_STORE) for the
// 08-10 POST /dev/reset engine-state clear. EligibilityModule is imported so
// the seed can evaluate eligibility per user (so demo-ineligible actually
// hard-rejects through the live pipeline instead of falling through to a
// placeholder verdict). PortfolioModule (exports PortfolioService + PLAID_CLIENT)
// + RiskEngineModule (exports RiskEngineService) are imported for the dev-only
// POST /dev/seed-plaid-sandbox, which mints a Plaid custom-user public token and
// runs the SAME exchange+reassess path a live connect uses. DevModule itself is
// only registered outside production (app.module.ts), so the dev surface never
// reaches a prod build (T-08-28).
@Module({
  imports: [
    SimModule,
    EligibilityModule,
    PortfolioModule,
    RiskEngineModule,
    MarketDataModule, // real closes for the live roster seeder (qty = targetMV×weight/close)
    LiveSimModule, // Chart Stage 2 (S2-1): POST /dev/sim-live/* drives LiveSimService
  ],
  controllers: [DevController],
})
export class DevModule {}
