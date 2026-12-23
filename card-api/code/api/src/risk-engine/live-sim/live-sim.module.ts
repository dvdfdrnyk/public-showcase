// LiveSimModule — Chart Stage 2 home (S2-1+).
//
// Owns LiveSimService (seed + run a forward sim from a user's real portfolio).
// It pulls together three existing surfaces:
//   • RiskEngineModule  → RiskInputAdapter (real holdings → symbols/shares) +
//                         SimService (re-exported via SimModule).
//   • MarketDataModule  → getTicker drift/vol/lastClose/log-returns.
//   • PortfolioModule   → PortfolioService.getSummary for cash.
//
// Dependency direction is one-way: LiveSimModule → PortfolioModule, never the
// reverse (PortfolioModule imports RiskEngineModule, not this), so the later
// cardholder-scoped sim controller (S2-3) can live HERE without a NestJS
// circular import. DevModule imports this for the S2-1 dev/monitor endpoints.

import { Module } from '@nestjs/common';
import { RiskEngineModule } from '../risk-engine.module';
import { MarketDataModule } from '../../market-data/market-data.module';
import { PortfolioModule } from '../../portfolio/portfolio.module';
import { LiveSimService } from './live-sim.service';
import { CardholderSimController } from './cardholder-sim.controller';

@Module({
  imports: [RiskEngineModule, MarketDataModule, PortfolioModule],
  controllers: [CardholderSimController], // S2-3 cardholder-scoped /portfolio/sim-*
  providers: [LiveSimService],
  exports: [LiveSimService],
})
export class LiveSimModule {}
