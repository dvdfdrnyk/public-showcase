import { Global, Module } from '@nestjs/common';
import { MeteringController } from './metering.controller';
import { MeteringService } from './metering.service';

/**
 * MeteringModule (Plan 10-12, req 13b/13c). Wires the per-deal metering controller +
 * service. PrismaModule + AuditModule are @Global (Wave 0 / 10-04) so PrismaService +
 * AuditService inject without an explicit import.
 *
 * @Global + exports MeteringService so the enqueue/terminal-write paths (and any future
 * caller that wants to fold a parse event into the per-deal accumulator) can inject the
 * SAME singleton meter without re-importing the module — mirroring the AuditModule shape.
 * The meter is the single per-deal latency + resource accumulator (NO dollar model, req 13c).
 */
@Global()
@Module({
  controllers: [MeteringController],
  providers: [MeteringService],
  exports: [MeteringService],
})
export class MeteringModule {}
