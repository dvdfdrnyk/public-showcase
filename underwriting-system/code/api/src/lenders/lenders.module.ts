import { Module } from '@nestjs/common';
import { LendersController } from './lenders.controller';
import { LendersRepository } from './lenders.repository';
import { LenderCriteriaService } from './lender-criteria.service';

/**
 * LendersModule (Plan 10-10, req 9). Wires the lender-management + versioned
 * criteria controller + the org-scoped lender repository + the criteria
 * versioning service. PrismaModule + AuditModule are @Global (Wave 0 / 10-04) so
 * PrismaService + AuditService inject without an explicit import.
 *
 * Exports the repository + criteria service so the 10-11 matching engine (next
 * wave) can read the active criteria version / lender status without re-querying
 * Prisma directly.
 */
@Module({
  controllers: [LendersController],
  providers: [LendersRepository, LenderCriteriaService],
  exports: [LendersRepository, LenderCriteriaService],
})
export class LendersModule {}
