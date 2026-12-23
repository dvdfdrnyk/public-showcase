// Portfolio copy: finish a Mode B Hosted Link session offline.
//
// With the real Plaid, the consumer completes Plaid's hosted page and Plaid then
// calls POST /v1/plaid/webhook with a signed SESSION_FINISHED event. Offline
// there is no hosted page, so this dev route plays Plaid's part: it builds the
// SESSION_FINISHED body for a stand-in link token, signs it with the stand-in's
// webhook key, and posts it to the API's own webhook route. The real
// PlaidWebhookGuard verifies the signature and body hash, and the real webhook
// controller exchanges the token, runs the underwrite and stores the report.
//
// Only exists outside production (DevModule), only with DEV_ENDPOINTS_ENABLED
// or NODE_ENV=test, and only when PLAID_MODE=standin.

import { BadRequestException, Body, Controller, Inject, Post, UseGuards } from '@nestjs/common';
import { DevOriginGuard } from './dev-origin.guard';
import { ApiExcludeController } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import type { PlaidApi } from 'plaid';
import { Public } from '../auth/api-key.decorator';
import { PLAID_CLIENT } from '../plaid/plaid-client.provider';
import { PlaidStandInClient, STANDIN_SAMPLE_NAMES } from '../plaid/plaid-standin.client';

@ApiExcludeController()
@Public()
@UseGuards(DevOriginGuard)
@Controller('dev/standin')
export class StandInController {
  constructor(@Inject(PLAID_CLIENT) private readonly plaid: PlaidApi) {}

  /**
   * POST /dev/standin/hosted-link/complete  { link_token, sample? }
   * sample: diversified (default), covered-call or naked-call.
   */
  @Post('hosted-link/complete')
  async completeHostedLink(@Body() body: { link_token?: string; sample?: string }) {
    const enabled =
      process.env.NODE_ENV === 'test' || process.env.DEV_ENDPOINTS_ENABLED === 'true';
    if (process.env.NODE_ENV === 'production' || !enabled) {
      throw new BadRequestException('dev endpoints disabled');
    }
    const standin = this.plaid as unknown;
    if (!(standin instanceof PlaidStandInClient)) {
      throw new BadRequestException('only available with PLAID_MODE=standin');
    }
    const linkToken = body?.link_token ?? '';
    if (!standin.knowsLinkToken(linkToken)) {
      throw new BadRequestException('unknown link_token: mint one with POST /v1/underwrite/plaid-link');
    }
    const sample = body?.sample ?? 'diversified';
    if (!STANDIN_SAMPLE_NAMES.includes(sample)) {
      throw new BadRequestException(`sample must be one of: ${STANDIN_SAMPLE_NAMES.join(', ')}`);
    }

    const webhookBody = JSON.stringify({
      webhook_type: 'LINK',
      webhook_code: 'SESSION_FINISHED',
      status: 'SUCCESS',
      link_token: linkToken,
      link_session_id: `standin-session-${randomUUID()}`,
      public_tokens: [`public-standin-${sample}`],
      environment: 'sandbox',
    });
    const port = process.env.PORT || 8090;
    const res = await fetch(`http://127.0.0.1:${port}/v1/plaid/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Plaid-Verification': standin.signWebhook(webhookBody),
      },
      body: webhookBody,
    });
    const text = await res.text();
    let webhookResponse: unknown = text;
    try {
      webhookResponse = JSON.parse(text);
    } catch {
      // not JSON
    }
    return { webhookStatus: res.status, webhookResponse };
  }
}
