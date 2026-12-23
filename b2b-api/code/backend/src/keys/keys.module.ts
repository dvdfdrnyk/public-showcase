import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AccountsModule } from '../accounts/accounts.module';
import { KeysService } from './keys.service';

/**
 * Key-lifecycle domain (Plan 03, Req 5 / D-06). Imports AuthModule for the
 * ApiKeyRegistry (mint) and AccountsModule for the tier/cap invariant. The
 * API_KEY_REPO provider is bound by the consuming app module (Plan 08).
 *
 * SECURITY (CR-01, 09-REVIEW): this module exposes NO controller. Key
 * generation / rotation / revocation is a DASHBOARD subscriber-auth concern and
 * is served ONLY by SubscriberController behind SubscriberAuthGuard, which
 * derives the accountId from the authenticated session (never the request
 * body). The former @Public() `v1/keys` controller — an unauthenticated,
 * body-supplied-accountId key-mint surface — was removed. KeysService is
 * exported for SubscriberController to consume.
 */
@Module({
  imports: [AuthModule, AccountsModule],
  providers: [KeysService],
  exports: [KeysService],
})
export class KeysModule {}
