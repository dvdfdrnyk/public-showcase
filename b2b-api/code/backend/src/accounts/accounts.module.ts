import { Module } from '@nestjs/common';
import { AccountsService } from './accounts.service';

/**
 * Account / subscription-tier domain (Plan 03, D-03/16). The API_KEY_REPO
 * provider is bound by the consuming app module (in-memory fake for tests, the
 * Prisma impl in Plan 08), so this module stays persistence-agnostic.
 */
@Module({
  providers: [AccountsService],
  exports: [AccountsService],
})
export class AccountsModule {}
