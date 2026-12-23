// hosted-link.service.ts — Mode B Plaid Hosted Link mint (Plan 09, Req 1 / D-19).
//
// Pitfall 5 (09-RESEARCH.md): Hosted Link has NO frontend widget. We mint a
// link_token with a POPULATED `hosted_link` config, return the `hosted_link_url`,
// and the caller redirects the consumer. Plaid hosts the UI and delivers a
// `public_tokens` ARRAY via the LINK/SESSION_FINISHED webhook (handled by
// plaid-webhook.controller.ts). The Mode B path intentionally builds NO embedded
// Link widget and expects a webhook (not a browser-side success callback) and a
// public_tokens array (not a scalar token).
//
// TENANT CONTEXT: the SESSION_FINISHED webhook payload identifies the session by
// `link_token`/`link_session_id` but is NOT authenticated to a tenant. We encode
// the calling context (accountId:env:apiKeyId:outputTier:rateTier:subjectRef) into
// the OPAQUE `user.client_user_id` at mint time (never PII — D-10; the key's id,
// never its secret). The webhook recovers it via linkTokenGet so the
// asynchronously-produced report is persisted under the correct account+env
// (closes the cross-tenant attribution gap) and metered under the key that minted
// the link, at that key's tiers, the way the bulk lane carries its enqueuing key.

import { Inject, Injectable } from '@nestjs/common';
import { CountryCode, PlaidApi, Products } from 'plaid';
import { PLAID_CLIENT } from './plaid-client.provider';
import { callPlaid } from './plaid-call';
import type { ApiKeyPrincipal, Tier } from '../auth/api-key.decorator';

export interface HostedLinkResult {
  hostedLinkUrl: string;
  linkToken: string;
}

/**
 * The context encoded into client_user_id and recovered by the webhook: the
 * tenant, the minting key (its id and tiers, never its secret) and the subject.
 */
export interface SessionContext {
  accountId: string;
  env: 'sandbox' | 'live';
  apiKeyId: string;
  outputTier: Tier;
  rateTier: Tier;
  subjectRef: string;
}

const TIERS: readonly string[] = ['base', 'standard', 'full'];
const isTier = (t: string): t is Tier => TIERS.includes(t);

const CLIENT_NAME = 'Standard Risk API';
/** Hosted Link URL lifetime (09-RESEARCH Resolved Q2). */
const URL_LIFETIME_SECONDS = 900;

@Injectable()
export class HostedLinkService {
  constructor(@Inject(PLAID_CLIENT) private readonly plaid: PlaidApi) {}

  /**
   * Mint a Hosted Link for the calling key's principal and a subjectRef. Returns
   * the hosted URL the caller redirects the consumer to. The report is produced
   * ASYNCHRONOUSLY by the SESSION_FINISHED webhook and retrievable by report id /
   * subject_ref.
   */
  async create(principal: ApiKeyPrincipal, subjectRef: string): Promise<HostedLinkResult> {
    const webhook = process.env.HOSTED_LINK_WEBHOOK_URL;
    const completionRedirectUri = process.env.B2B_COMPLETION_REDIRECT_URI;
    const { accountId, env, apiKeyId, outputTier, rateTier } = principal;

    const resp = await callPlaid('link token', () =>
      this.plaid.linkTokenCreate({
        user: {
          client_user_id: this.encodeContext({ accountId, env, apiKeyId, outputTier, rateTier, subjectRef }),
        },
        client_name: CLIENT_NAME,
        products: [Products.Investments],
        country_codes: [CountryCode.Us],
        language: 'en',
        ...(webhook ? { webhook } : {}),
        // POPULATED hosted_link config (NOT {}: Pitfall 5 corrected mint).
        hosted_link: {
          url_lifetime_seconds: URL_LIFETIME_SECONDS,
          ...(completionRedirectUri ? { completion_redirect_uri: completionRedirectUri } : {}),
          // is_mobile_app omitted: the B2B "caller redirects the consumer" web flow.
        },
      }),
    );

    return {
      hostedLinkUrl: resp.data.hosted_link_url ?? '',
      linkToken: resp.data.link_token,
    };
  }

  /**
   * Recover the tenant context for a completed session. The SESSION_FINISHED
   * payload carries the `link_token`; linkTokenGet returns the original create
   * request including `user.client_user_id`, which we decode back to the
   * SessionContext. Returns null when the token is unknown or the client_user_id
   * is not in our encoded shape (defensive — never compute for an unattributable
   * session).
   */
  async recoverContext(linkToken: string): Promise<SessionContext | null> {
    try {
      const resp = await this.plaid.linkTokenGet({ link_token: linkToken });
      const clientUserId =
        (resp.data.link_token as unknown as { user?: { client_user_id?: string } })?.user
          ?.client_user_id ?? '';
      return this.decodeContext(clientUserId);
    } catch {
      return null;
    }
  }

  /**
   * Encode (never PII): "accountId:env:apiKeyId:outputTier:rateTier:subjectRef".
   * subjectRef goes last because it may itself contain ':'.
   */
  private encodeContext(ctx: SessionContext): string {
    return [ctx.accountId, ctx.env, ctx.apiKeyId, ctx.outputTier, ctx.rateTier, ctx.subjectRef].join(':');
  }

  /** Decode the opaque client_user_id back to a SessionContext, or null. */
  private decodeContext(clientUserId: string): SessionContext | null {
    const parts = clientUserId.split(':');
    if (parts.length < 6) return null;
    const [accountId, env, apiKeyId, outputTier, rateTier, ...rest] = parts;
    if (env !== 'sandbox' && env !== 'live') return null;
    if (!isTier(outputTier) || !isTier(rateTier)) return null;
    const subjectRef = rest.join(':');
    if (!accountId || !apiKeyId || !subjectRef) return null;
    return { accountId, env, apiKeyId, outputTier, rateTier, subjectRef };
  }
}
