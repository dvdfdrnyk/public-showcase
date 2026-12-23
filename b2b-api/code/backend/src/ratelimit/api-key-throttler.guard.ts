import {
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import {
  ThrottlerGuard,
  ThrottlerRequest,
  ThrottlerLimitDetail,
} from '@nestjs/throttler';
import type { AuthedRequest, Tier } from '../auth/api-key.decorator';

/**
 * ApiKeyThrottlerGuard — the D-11 FULL hybrid limiter enforcement (Req 6, D-11/12/13).
 *
 * Extends @nestjs/throttler's ThrottlerGuard and:
 *   - getTracker(req)  -> req.apiKeyId ?? req.ips[0] ?? req.ip   (per-KEY tracking,
 *                         per-IP fallback for unauthenticated/edge requests).
 *   - generateKey(...) -> `${name}:${tracker}`                    (namespace each throttler so
 *                         the per-min / daily / burst / per-ip counters never collide).
 *   - handleRequest    -> gates each request on exactly the FOUR throttlers that apply to its
 *                         key: the per-min tier named by req.rateTier, the matching
 *                         `daily-${rateTier}` tier, the always-on `burst`, and the always-on
 *                         `per-ip` cap. The OTHER per-min / daily tiers are SKIPPED for this
 *                         request (so a base-tier key is never gated by the `full` 60/min tier).
 *   - throwThrottlingException -> 429 + Retry-After (seconds to THAT throttler's reset; the
 *                         daily breach yields ~hours, burst a couple seconds) + structured body
 *                         {error:'rate_limited', limit, remaining:0, reset} (D-13) + a
 *                         logger.warn alert naming the fired throttler + masked apiKeyId + tier.
 *
 * APP_GUARD ORDERING (Plan 08 app.module wiring): this guard MUST be registered AFTER
 * ApiKeyGuard so req.apiKeyId + req.rateTier are already attached when getTracker/handleRequest
 * run. With no apiKeyId (public/unauth routes) the limiter falls back to per-IP only.
 *
 * Storage: in-memory (single-instance demo). Redis is the multi-instance upgrade — flagged in
 * throttler.config.ts (Pitfall 6), not built.
 */
@Injectable()
export class ApiKeyThrottlerGuard extends ThrottlerGuard {
  private readonly alertLogger = new Logger(ApiKeyThrottlerGuard.name);

  /** Per-KEY tracking with a per-IP fallback (D-11). Used by the tier/daily/burst
   *  throttlers. The `per-ip` floor overrides this to track strictly by IP — see
   *  handleRequest below (CR-02 in 09-REVIEW). */
  protected async getTracker(req: Record<string, any>): Promise<string> {
    const r = req as AuthedRequest & { ip?: string; ips?: string[] };
    return r.apiKeyId ?? this.sourceIp(r);
  }

  /** Resolve the source IP (honoring the proxy chain's first hop), never the key. */
  private sourceIp(r: { ip?: string; ips?: string[] }): string {
    return r.ips?.length ? r.ips[0] : (r.ip ?? 'unknown');
  }

  /** Namespace each throttler's storage by its name so counters never collide. */
  protected generateKey(
    _context: ExecutionContext,
    suffix: string,
    name: string,
  ): string {
    return `${name}:${suffix}`;
  }

  /**
   * Decide whether the named throttler applies to THIS request's tier. The per-min tiers
   * (base/standard/full) and the daily tiers (daily-*) are tier-specific — only the one
   * matching req.rateTier gates the request. `burst` and `per-ip` always apply.
   */
  private appliesToRequest(throttlerName: string, rateTier: Tier): boolean {
    if (throttlerName === 'burst' || throttlerName === 'per-ip') return true;
    if (throttlerName === rateTier) return true; // per-min tier match
    if (throttlerName === `daily-${rateTier}`) return true; // daily tier match
    return false;
  }

  protected async handleRequest(
    requestProps: ThrottlerRequest,
  ): Promise<boolean> {
    const { context, throttler } = requestProps;
    const { req } = this.getRequestResponse(context);

    // Keyless requests (the dashboard's /subscriber routes, the /dev routes, the Plaid
    // webhook) have no key tier, so only the per-IP floor applies, as the class comment
    // documents. Defaulting them to the base key tier held the whole dashboard to 6
    // requests a minute (and 60 a day) per IP. Fixed in the portfolio copy.
    if (!(req as AuthedRequest).apiKeyId && (throttler.name ?? 'default') !== 'per-ip') {
      return true;
    }
    const rateTier: Tier = (req as AuthedRequest).rateTier ?? 'base';

    // Skip tier throttlers that do not apply to this key's tier — return "pass" so the
    // guard's `continues.every(...)` is unaffected by the non-applicable named throttlers.
    if (!this.appliesToRequest(throttler.name ?? 'default', rateTier)) {
      return true;
    }

    // CR-03 (09-REVIEW): the per-IP floor MUST aggregate by source IP, not by key.
    // getTracker() returns apiKeyId for authenticated requests, so without this
    // override the `per-ip` counter was keyed `per-ip:<apiKeyId>` — a single IP
    // holding N keys got N× the per-IP allowance and the coarse DoS floor never
    // aggregated traffic by source. Substitute an IP-only tracker for `per-ip`.
    if ((throttler.name ?? 'default') === 'per-ip') {
      const ipTracker = (r: Record<string, any>): Promise<string> =>
        Promise.resolve(this.sourceIp(r as { ip?: string; ips?: string[] }));
      return super.handleRequest({ ...requestProps, getTracker: ipTracker });
    }

    return super.handleRequest(requestProps);
  }

  /**
   * D-13 over-limit response: 429 + Retry-After (seconds to that throttler's window reset) +
   * structured body, plus a limit-hit alert. Replaces the base ThrottlerException (plain 429
   * "Too Many Requests") with the documented structured contract.
   */
  protected async throwThrottlingException(
    context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    const { req, res } = this.getRequestResponse(context);
    const rateTier: Tier = (req as AuthedRequest).rateTier ?? 'base';
    const apiKeyId: string | undefined = (req as AuthedRequest).apiKeyId;

    // Which named throttler fired (parsed from the namespaced key `${name}:${tracker}`).
    const firedThrottler = detail.key.split(':')[0] || 'unknown';

    // Retry-After in WHOLE seconds until this throttler's window resets. The daily quota
    // breach yields a large value (~hours); the burst breach a couple seconds.
    const retryAfterSec = Math.max(
      1,
      Math.ceil((detail.timeToBlockExpire || detail.timeToExpire || detail.ttl) / 1000),
    );

    res.header?.('Retry-After', String(retryAfterSec));

    // Limit-hit alert (D-13). apiKeyId masked — never log the full id at info level.
    this.alertLogger.warn(
      `rate_limited throttler=${firedThrottler} tier=${rateTier} apiKey=${this.maskKeyId(
        apiKeyId,
      )} limit=${detail.limit} retryAfter=${retryAfterSec}s`,
    );

    throw new HttpException(
      {
        error: 'rate_limited',
        limit: detail.limit,
        remaining: 0,
        reset: retryAfterSec,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  /** Mask the apiKeyId for log hygiene (show first 8 chars only). */
  private maskKeyId(apiKeyId?: string): string {
    if (!apiKeyId) return 'none';
    return apiKeyId.length <= 8 ? apiKeyId : `${apiKeyId.slice(0, 8)}…`;
  }
}
