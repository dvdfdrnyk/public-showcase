import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service';

/**
 * AuditModule (Plan 10-04, req 3). @Global so every action-producing path
 * (auth.login, deal view/edit, package send, lender criteria change, …) can
 * inject the append-only AuditService without re-importing this module.
 *
 * PrismaModule is @Global (Wave 0) so PrismaService injects without an explicit
 * import; declared here only for clarity of the dependency.
 */
@Global()
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
