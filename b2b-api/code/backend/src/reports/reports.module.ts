import { Module } from '@nestjs/common';
import { ReportsController } from './reports.controller';
import { ReportsRepository } from './reports.repository';
import { AuditModule } from '../audit/audit.module';
import { MeteringModule } from '../metering/metering.module';
import { AuthModule } from '../auth/auth.module';

/**
 * ReportsModule (Plan 05, Req 10/11 / D-07/08).
 *
 * Owns the BOLA reports repository + the GET /v1/reports/:id controller.
 *   - AuditModule    — the controller writes one append-only audit row per fetch.
 *   - MeteringModule — REQUIRED so MeteringService injects; the controller meters
 *     once per successful fetch (Req 11).
 *   - AuthModule     — the global ApiKeyGuard resolves the principal the
 *     controller reads (req.account/{apiKeyId,outputTier}).
 *
 * PrismaModule is @Global (Plan 01), so PrismaService injects into the repository
 * without an explicit import. ReportsRepository is exported for the Plan-06
 * underwrite write path + the Plan-13 dashboard report browser.
 */
@Module({
  imports: [AuthModule, AuditModule, MeteringModule],
  controllers: [ReportsController],
  providers: [ReportsRepository],
  exports: [ReportsRepository],
})
export class ReportsModule {}
