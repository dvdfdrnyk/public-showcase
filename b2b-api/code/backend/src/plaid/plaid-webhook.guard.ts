import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'crypto';
import { decodeProtectedHeader, importJWK, jwtVerify, type JWK, type CryptoKey } from 'jose';
import { PlaidApi } from 'plaid';
import { PLAID_CLIENT } from './plaid-client.provider';

/**
 * Verifies Plaid webhooks per https://plaid.com/docs/api/webhooks/webhook-verification/
 * (copied VERBATIM from apps/api/src/portfolio/webhooks/plaid-webhook.guard.ts —
 * Phase 8 — per Plan 09 Task 1; T-09-34 Spoofing/Tampering mitigation):
 *
 *   1. Pull JWT from Plaid-Verification header
 *   2. Reject if alg != ES256
 *   3. Look up JWK by kid (cached in-memory)
 *   4. Verify signature
 *   5. Reject if iat > 5 minutes old (replay protection)
 *   6. Verify SHA-256 of raw request body matches request_body_sha256 claim
 *
 * The Mode B SESSION_FINISHED webhook is verified by THIS guard before any
 * exchange/compute runs (an unverified/forged webhook → 401, never injects fake
 * holdings). main.ts sets rawBody: true so the body-hash matches the exact signed
 * bytes (Plan 06).
 *
 * Every failure is a 401: a malformed JWT, an unknown key id (Plaid's key lookup
 * fails), a bad signature or an expired token are errors from jose or the Plaid
 * client, and they are mapped here rather than surfacing as a 500.
 *
 * Replay: the 5-minute token age bounds a replay, and within that window the
 * guard refuses a JWT it has already accepted (step 7). Plaid signs each delivery
 * afresh (a new iat), so its own retries carry a new JWT and still pass. The
 * record is in memory, per process, kept for the token-age window; Plaid's public
 * tokens are single-use, which stops a replay that reaches another instance at
 * the token exchange.
 */
const MAX_TOKEN_AGE = '5 minutes';
/** How long an accepted JWT is remembered: the token age plus a minute of clock skew. */
const REPLAY_WINDOW_MS = 6 * 60 * 1000;
/** A bound on the replay record, so a flood of valid deliveries can't grow it without limit. */
const REPLAY_RECORD_MAX = 10_000;

@Injectable()
export class PlaidWebhookGuard implements CanActivate {
  private readonly logger = new Logger(PlaidWebhookGuard.name);
  private readonly jwkCache = new Map<string, CryptoKey | Uint8Array>();
  /** sha256(JWT) → when the record can be dropped (ms). Insertion-ordered. */
  private readonly accepted = new Map<string, number>();

  constructor(@Inject(PLAID_CLIENT) private readonly plaid: PlaidApi) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
      rawBody?: Buffer;
    }>();
    const raw = req.headers['plaid-verification'];
    const token = Array.isArray(raw) ? raw[0] : raw;
    if (!token) throw new UnauthorizedException('missing Plaid-Verification header');

    let payload: { request_body_sha256?: unknown };
    try {
      payload = await this.verifySignature(token);
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      // Only the error type: never the token or the Plaid client's request.
      this.logger.warn(`Plaid webhook rejected: ${(err as Error)?.name ?? 'error'}`);
      throw new UnauthorizedException('webhook signature could not be verified');
    }

    const rawBody = req.rawBody;
    if (!rawBody) {
      throw new UnauthorizedException('rawBody unavailable: main.ts must set rawBody: true');
    }
    const expected = payload.request_body_sha256;
    if (typeof expected !== 'string' || !expected) {
      throw new UnauthorizedException('payload missing request_body_sha256');
    }
    const actual = createHash('sha256').update(rawBody).digest('hex');

    const a = Buffer.from(actual, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new UnauthorizedException('body hash mismatch');
    }

    // 7. Replay: a JWT is accepted once.
    if (!this.acceptOnce(token)) {
      throw new UnauthorizedException('webhook already received');
    }
    return true;
  }

  /** Steps 1 to 5: header, key lookup, signature and token age. Throws on any failure. */
  private async verifySignature(token: string): Promise<{ request_body_sha256?: unknown }> {
    const header = decodeProtectedHeader(token);
    if (header.alg !== 'ES256') {
      throw new UnauthorizedException('unsupported alg');
    }
    const kid = header.kid;
    if (!kid) throw new UnauthorizedException('JWT missing kid');

    let key = this.jwkCache.get(kid);
    if (!key) {
      const resp = await this.plaid.webhookVerificationKeyGet({ key_id: kid });
      const jwk = resp.data.key as unknown as JWK;
      key = await importJWK(jwk, 'ES256');
      this.jwkCache.set(kid, key);
    }

    const { payload } = await jwtVerify(token, key, {
      algorithms: ['ES256'],
      maxTokenAge: MAX_TOKEN_AGE,
    });
    return payload as { request_body_sha256?: unknown };
  }

  /** Record a verified JWT; false when it was already accepted inside the window. */
  private acceptOnce(token: string): boolean {
    const now = Date.now();
    for (const [fp, until] of this.accepted) {
      if (until > now && this.accepted.size < REPLAY_RECORD_MAX) break;
      this.accepted.delete(fp); // expired, or the record is full: drop the oldest
    }
    const fingerprint = createHash('sha256').update(token).digest('hex');
    const until = this.accepted.get(fingerprint);
    if (until !== undefined && until > now) return false;
    this.accepted.set(fingerprint, now + REPLAY_WINDOW_MS);
    return true;
  }
}
