import { Module } from '@nestjs/common';
import { RiskEngineModule } from './risk-engine.module';
import { RiskStreamController } from './risk-stream.controller';
import { RiskReadController } from './risk-read.controller';

/**
 * DB-as-bus surface module (SPEC Req 6/7/11).
 *
 * Imports RiskEngineModule (which provides + exports RiskBusService and
 * RiskEngineService.findLatest) and registers the two consumer-facing
 * controllers:
 *   - RiskStreamController: @Sse('stream') scoped push (registered FIRST so the
 *     literal `stream` segment resolves before the `:userId` param route).
 *   - RiskReadController:   GET /risk/:userId own-scope snapshot read (incl. ltv).
 *
 * RiskBusService is exported via the RiskEngineModule re-export so the app graph
 * resolves the bus from here. ConfigModule is global (app.module) — no explicit
 * import needed for RiskBusService's DATABASE_URL read.
 */
@Module({
  imports: [RiskEngineModule],
  controllers: [RiskStreamController, RiskReadController],
  exports: [RiskEngineModule],
})
export class RiskBusModule {}
