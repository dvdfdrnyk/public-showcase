// SimModule — the lifted continuous-sim surface as a NestJS module.
//
// Wires the SessionStore (in-memory substrate), the DriverLoopService
// (per-session setInterval driver), and the SimService (the sim surface the
// control-surface plan 08-05 consumes). The listener attach functions are
// invoked by SimService.createSession via the single explicit attach site
// (sim/attach-listeners.ts) — DI does not own them because the attach ORDER is
// load-bearing and must stay in the one explicit site.
//
// Module-wiring shape follows portfolio.module.ts (08-PATTERNS analog).
//
// 08-05 wires the REST control surface (sim.controller.ts) + SSE tick stream
// (sim.sse.ts) into the controllers array. Both are devops-gated and preserve
// the /api/sim/* paths verbatim (08-RESEARCH A8/Open-Q3, SPEC Req 8).
//   - plan 08-06 wires its own RiskBusModule via app.module.ts.

import { Module } from '@nestjs/common';
import { sessionStoreProvider, SESSION_STORE } from './sim/session-store.provider';
import { DriverLoopService } from './sim/driver-loop.service';
import { SimService } from './sim/sim.service';
import { SimController } from './sim.controller';
import { SimSseController } from './sim.sse';
import { MarketDataModule } from '../market-data/market-data.module';

@Module({
  // MarketDataModule exports MarketDataService — injected by SimService so
  // sim-start rebuilds per-position historical returns (correlation matrix +
  // csvReturns) server-side from the Yahoo→Massive seam, keyed by ticker +
  // params.histLookback. This is what makes the live correlation matrix real
  // (was equicorrelation) AND lets the frontend drop csvReturns from the
  // /params request body (the 256 KB-cap 413 unblock for 15+ position sims).
  imports: [MarketDataModule],
  controllers: [SimController, SimSseController],
  providers: [sessionStoreProvider, DriverLoopService, SimService],
  exports: [SimService, DriverLoopService, SESSION_STORE],
})
export class SimModule {}
