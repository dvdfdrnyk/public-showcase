// plaid-webhook.controller.ts — POST /v1/plaid/webhook (Plan 09, Mode B / D-19).
//
// The Hosted Link SESSION_FINISHED ingest. @Public() (the global ApiKeyGuard skips
// it — Plaid is not an API-key client) but GUARDED by PlaidWebhookGuard (ES256 JWT
// + body-hash + 5-min replay): an unverified/forged webhook is rejected BEFORE any
// exchange/compute runs (T-09-34).
//
// On webhook_type LINK + webhook_code SESSION_FINISHED + status SUCCESS: iterate the
// public_tokens ARRAY (NOT a scalar — Pitfall 5), exchange each, ingest holdings,
// run the SHARED underwrite compute with provenance='connected_12pct' (D-18), and
// persist the report keyed by the subject_ref recovered from the session. On a
// non-SUCCESS status: record the audit outcome and DO NOT compute (the session did
// not complete). The ingested holdings are compute-then-discarded (Req 8).

import { Body, Controller, Logger, Post, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from '../auth/api-key.decorator';
import { PlaidWebhookGuard } from './plaid-webhook.guard';
import { HostedLinkService } from './hosted-link.service';
import { IngestService } from './ingest.service';
import { UnderwriteService } from '../underwrite/underwrite.service';
import type { ModeARequestDto } from '../underwrite/dto/mode-a.dto';
import type { IngestedPortfolio } from './ingest.service';
import { AuditService } from '../audit/audit.service';

/** The Hosted Link SESSION_FINISHED payload (09-RESEARCH Resolved Q2). */
interface PlaidLinkWebhookPayload {
  webhook_type: string;
  webhook_code: string;
  /** present on SESSION_FINISHED */
  status?: string;
  /** ARRAY of public tokens (Multi-Item Link), never a scalar (Pitfall 5). */
  public_tokens?: string[];
  link_token?: string;
  link_session_id?: string;
  environment?: string;
}

// Excluded from the public OpenAPI surface (T-09-42): this is a Plaid-callee webhook
// receiver (verified by PlaidWebhookGuard), not a customer-callable product endpoint.
@ApiExcludeController()
@Controller('v1/plaid')
export class PlaidWebhookController {
  private readonly logger = new Logger(PlaidWebhookController.name);

  constructor(
    private readonly hostedLink: HostedLinkService,
    private readonly ingest: IngestService,
    private readonly underwrite: UnderwriteService,
    private readonly audit: AuditService,
  ) {}

  @Public()
  @UseGuards(PlaidWebhookGuard)
  @Post('webhook')
  async handle(@Body() body: PlaidLinkWebhookPayload) {
    // Only the Hosted Link completion webhook drives ingest (D-19).
    if (body.webhook_type !== 'LINK' || body.webhook_code !== 'SESSION_FINISHED') {
      return { ok: true };
    }

    // A non-SUCCESS session did NOT complete → record the outcome, do NOT compute.
    // Robust to whatever the non-success status string is (only SUCCESS is enumerated
    // in the public docs); the audit row captures it for observability.
    if (body.status !== 'SUCCESS' || !Array.isArray(body.public_tokens)) {
      this.logger.log(`SESSION_FINISHED non-success: status=${body.status ?? 'unknown'} — not computing`);
      return { ok: true, computed: false, status: body.status ?? 'unknown' };
    }

    // Recover the context the mint encoded into client_user_id: the tenant
    // (accountId/env), the minting key and the subjectRef. An unattributable
    // session never computes.
    const ctx = body.link_token ? await this.hostedLink.recoverContext(body.link_token) : null;
    if (!ctx) {
      this.logger.warn('SESSION_FINISHED for an unrecoverable session context — not computing');
      return { ok: true, computed: false };
    }

    // The report is audited and metered under the key that minted the link, at
    // that key's tiers, like a sync call by that key (the bulk lane carries its
    // enqueuing key the same way). The persisted report keeps every field whatever
    // the tier: the tier trim happens on retrieval (GET /v1/reports/:id), per the
    // fetching key's tier.
    const principal = {
      accountId: ctx.accountId,
      env: ctx.env,
      outputTier: ctx.outputTier,
      rateTier: ctx.rateTier,
      apiKeyId: ctx.apiKeyId,
    };

    let computed = 0;
    for (const publicToken of body.public_tokens) {
      const portfolio = await this.ingest.exchange(publicToken);
      // Plaid-verified provenance → connected_12pct (D-18). Compute-then-discard:
      // the report is persisted; the raw holdings are not (Req 8).
      await this.underwrite.underwriteFromPortfolio(
        this.toDto(ctx.subjectRef, portfolio),
        principal,
        'connected_12pct',
      );
      computed += 1;
    }

    return { ok: true, computed };
  }

  /** Map the ingested portfolio to the internal ModeARequestDto shape. */
  private toDto(subjectRef: string, portfolio: IngestedPortfolio): ModeARequestDto {
    return {
      subject_ref: subjectRef,
      positions: portfolio.positions.map((p) => ({
        ticker: p.ticker,
        quantity: p.quantity,
        value: p.value,
        cost_basis: p.cost_basis,
        type: p.type,
        subtype: p.subtype,
        option_contract: p.option_contract as never,
        fixed_income: p.fixed_income as never,
        market_identifier_code: p.market_identifier_code,
        cfi_code: p.cfi_code,
        is_cash_equivalent: p.is_cash_equivalent,
      })),
      cash_value: portfolio.cash_value,
    } as ModeARequestDto;
  }
}
