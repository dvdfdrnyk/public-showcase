import { Module } from '@nestjs/common';
import { AuditService } from './audit.service';

/**
 * AuditModule (Plan 05, Req 9 / D-09). Exports the append-only AuditService so
 * the access-producing paths can write one row per request:
 *   - ReportsModule    (Plan 05) — GET /v1/reports/:id audits each fetch.
 *   - UnderwriteModule (Plan 06) — audits each underwrite.
 *   - Dashboard audit view (Plan 13) — reads queryByAccount (tenant-scoped).
 *
 * PrismaModule is @Global (Plan 01), so PrismaService injects without an
 * explicit import; declared here for clarity of the dependency.
 */
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
