import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';

/**
 * B2B API-key auth metadata + principal types (Plan 03, Req 5 / D-03/04).
 *
 * Generalizes apps/api's roles.decorator.ts:
 *   - PUBLIC_KEY / @Public() carried verbatim (the global ApiKeyGuard skips
 *     these — e.g. /health, the Plaid webhook, /docs).
 *   - The AuthedRequest shape carries the B2B principal the guard attaches:
 *     { account: {id, env}, apiKeyId, outputTier, rateTier }.
 *
 * NOTE: assertOwnScope (apps/api) is deliberately NOT ported — report-level
 * BOLA is a WHERE-clause repository concern handled in Plan 05.
 */

/** Account subscription / per-key tier ladder (cumulative — D-01/03). */
export type Tier = 'base' | 'standard' | 'full';

/** Key environment scope encoded in the prefix (sk_sandbox_ / sk_live_, D-04). */
export type KeyEnv = 'sandbox' | 'live';

/**
 * The server-side resolved principal for a presented API key. The full secret
 * is never part of this shape (hash-at-rest, D-05).
 */
export interface ApiKeyPrincipal {
  accountId: string;
  env: KeyEnv;
  outputTier: Tier;
  rateTier: Tier;
  apiKeyId: string;
}

/**
 * Request shape after ApiKeyGuard runs: the guard attaches the principal,
 * fanned out so controllers/interceptors can read req.account / req.apiKeyId
 * without re-resolving (mirrors apps/api auth.guard.ts:53-54).
 */
export interface AuthedRequest {
  account?: { id: string; env: KeyEnv };
  apiKeyId?: string;
  outputTier?: Tier;
  rateTier?: Tier;
}

/** Metadata key read by ApiKeyGuard via Reflector for unauthenticated routes. */
export const PUBLIC_KEY = 'isPublic';

/**
 * Marks a route as unauthenticated — the global ApiKeyGuard skips it.
 * Used for /health, the Plaid webhook, and (until dashboard auth lands) the
 * subscriber-facing key-management routes.
 */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/**
 * Param decorator that returns the guard-attached principal for a handler:
 *
 *   underwrite(@CurrentPrincipal() p: ApiKeyPrincipal) { ... }
 */
export const CurrentPrincipal = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ApiKeyPrincipal | undefined => {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (!req.account || !req.apiKeyId || !req.outputTier || !req.rateTier) {
      return undefined;
    }
    return {
      accountId: req.account.id,
      env: req.account.env,
      outputTier: req.outputTier,
      rateTier: req.rateTier,
      apiKeyId: req.apiKeyId,
    };
  },
);
