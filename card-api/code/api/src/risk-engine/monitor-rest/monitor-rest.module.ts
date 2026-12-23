// MonitorRestModule — the dev/ops monitor's non-sim REST surfaces, ported for
// 08-11 zero-regression. 08-05 lifted only `/api/sim/*`; the repointed monitor
// also calls `/api/analytics/*` (on-demand cards), `/api/portfolios` (saved-
// portfolio CRUD), and `/api/portfolio/generate-*` (Generate modal). This
// module restores those VERBATIM so the monitor stops 404ing.
//
// All three controllers are devops-gated (class-level @Roles('devops')); the
// global BearerAuthGuard 403s cardholders. Always-on (the monitor is a real
// ops surface, not a NODE_ENV-gated dev helper).

import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller';
import { PortfoliosController } from './portfolios.controller';
import { PortfolioGenController } from './portfolio-gen.controller';
import { TickersController } from './tickers.controller';
import { SavedPortfolioStore } from './saved-portfolio.store';
import { MarketDataModule } from '../../market-data/market-data.module';

@Module({
  // MarketDataModule exports MarketDataService — injected by TickersController to
  // alias /api/tickers + /api/rfr onto the existing Yahoo→Massive market-data seam.
  imports: [MarketDataModule],
  controllers: [AnalyticsController, PortfoliosController, PortfolioGenController, TickersController],
  providers: [SavedPortfolioStore],
})
export class MonitorRestModule {}
