import { forwardRef, Module } from '@nestjs/common';
import { plaidClientProvider } from './plaid-client.provider';
import { HostedLinkService } from './hosted-link.service';
import { IngestService } from './ingest.service';
import { PlaidWebhookGuard } from './plaid-webhook.guard';
import { PlaidWebhookController } from './plaid-webhook.controller';
import { UnderwriteModule } from '../underwrite/underwrite.module';
import { AuditModule } from '../audit/audit.module';

/**
 * PlaidModule (Plan 09, Modes B/C — Req 1 / D-17/18/19).
 *
 * Owns the sandbox Plaid client + the Hosted Link mint (Mode B) + the
 * delegated-token / exchange ingest (Modes B/C) + the verified SESSION_FINISHED
 * webhook controller.
 *
 *   - plaidClientProvider — the ConfigService-driven sandbox PlaidApi (PLAID_CLIENT).
 *   - HostedLinkService    — Mode B mint + tenant-context recovery.
 *   - IngestService        — exchange (Mode B) / fromAccessToken (Mode C) → internal shape.
 *   - PlaidWebhookGuard    — ES256 JWT + body-hash + replay (provided so it injects PLAID_CLIENT).
 *   - PlaidWebhookController— POST /v1/plaid/webhook (SESSION_FINISHED ingest).
 *
 * Imports UnderwriteModule (exports UnderwriteService — the shared
 * underwriteFromPortfolio compute path) + AuditModule. HostedLinkService +
 * IngestService are exported so the underwrite controller's Mode B/C endpoints
 * (Plan 09 Task 2) can call them.
 */
@Module({
  // forwardRef(UnderwriteModule): the webhook controller injects UnderwriteService
  // while UnderwriteController injects this module's HostedLink/Ingest services
  // (mutual reference; see UnderwriteModule).
  imports: [forwardRef(() => UnderwriteModule), AuditModule],
  controllers: [PlaidWebhookController],
  providers: [plaidClientProvider, HostedLinkService, IngestService, PlaidWebhookGuard],
  exports: [HostedLinkService, IngestService, plaidClientProvider],
})
export class PlaidModule {}
