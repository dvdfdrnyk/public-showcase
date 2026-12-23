import { Module } from '@nestjs/common';
import { RiskEngineService } from './risk-engine.service';
import { RiskBusService } from './risk-bus.service';
import { RiskInputAdapter } from './risk-input.adapter';
import { RiskComputeService } from './risk-compute.service';
import { MarketDataModule } from '../market-data/market-data.module';
import { SimModule } from './sim.module';

@Module({
  // SimModule (plan 08-04 engine lift) is imported + re-exported so the
  // control-surface plan (08-05) can consume the sim surface through the
  // RiskEngineModule.
  //
  // 08-06: RiskBusService (DB-as-bus NOTIFY emitter + dedicated pg.Client
  // LISTEN) is provided HERE — RiskEngineService injects it to publish() after
  // each verdict write. It's exported so RiskBusModule's @Sse stream controller
  // can subscribe to `updates$`. Provided here (not in RiskBusModule) to avoid a
  // circular import: RiskBusModule imports RiskEngineModule for findLatest.
  imports: [MarketDataModule, SimModule],
  providers: [RiskEngineService, RiskBusService, RiskInputAdapter, RiskComputeService],
  exports: [
    RiskEngineService,
    RiskBusService,
    RiskInputAdapter,
    RiskComputeService,
    SimModule,
  ],
})
export class RiskEngineModule {}
