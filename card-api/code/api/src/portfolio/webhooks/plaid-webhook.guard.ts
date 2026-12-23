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
import { PLAID_CLIENT } from '../plaid/plaid-client.provider';

/** Plaid rotates few keys; a bounded cache stops random `kid`s from growing it. */
const MAX_CACHED_KEYS = 32;
const SHA256_HEX = /^[0-9a-fA-F]{64}$/;

interface PlaidVerificationKey extends JWK {
  expired_at?: number | null;
}

/**
 * Verifies Plaid webhooks per https://plaid.com/docs/api/webhooks/webhook-verification/
 *
 *   1. Pull JWT from Plaid-Verification header
 *   2. Reject if alg != ES256
 *   3. Look up JWK by kid (cached in-memory); reject a key Plaid marks expired
 *   4. Verify signature (ES256 only)
 *   5. Reject if iat > 5 minutes old (replay protection)
 *   6. Verify SHA-256 of raw request body matches request_body_sha256 claim
 *
 * Every failure is a 401 with a fixed message. A malformed token, a bad
 * signature or a failed key lookup used to escape as a jose/Plaid error and
 * surface as a 500; none of them ever let a request through, but the status
 * was wrong and the cause was logged as a server fault.
 */
@Injectable()
export class PlaidWebhookGuard implements CanActivate {
  private readonly logger = new Logger(PlaidWebhookGuard.name);
  private readonly jwkCache = new Map<string, CryptoKey | Uint8Array>();

  constructor(@Inject(PLAID_CLIENT) private readonly plaid: PlaidApi) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
      rawBody?: Buffer;
    }>();
    const token = req.headers['plaid-verification'];
    if (typeof token !== 'string' || token.length === 0) {
      throw new UnauthorizedException('missing Plaid-Verification header');
    }

    let header: { alg?: string; kid?: string };
    try {
      header = decodeProtectedHeader(token);
    } catch {
      throw new UnauthorizedException('malformed Plaid-Verification token');
    }
    if (header.alg !== 'ES256') {
      throw new UnauthorizedException('unsupported Plaid-Verification algorithm');
    }
    const kid = header.kid;
    if (!kid) throw new UnauthorizedException('Plaid-Verification token missing kid');

    const key = await this.verificationKey(kid);

    let payload: Record<string, unknown>;
    try {
      ({ payload } = await jwtVerify(token, key, {
        algorithms: ['ES256'],
        maxTokenAge: '5 minutes',
      }));
    } catch {
      throw new UnauthorizedException('invalid Plaid-Verification signature');
    }

    const rawBody = req.rawBody;
    if (!rawBody) {
      throw new UnauthorizedException('rawBody unavailable — main.ts must set rawBody: true');
    }
    const expected = payload.request_body_sha256;
    if (typeof expected !== 'string' || !SHA256_HEX.test(expected)) {
      throw new UnauthorizedException('payload missing request_body_sha256');
    }
    const actual = createHash('sha256').update(rawBody).digest();
    const claimed = Buffer.from(expected, 'hex');
    if (actual.length !== claimed.length || !timingSafeEqual(actual, claimed)) {
      throw new UnauthorizedException('body hash mismatch');
    }
    return true;
  }

  /** Fetch (or reuse) the public key for `kid`; any lookup failure is a 401. */
  private async verificationKey(kid: string): Promise<CryptoKey | Uint8Array> {
    const cached = this.jwkCache.get(kid);
    if (cached) return cached;

    let jwk: PlaidVerificationKey;
    try {
      const resp = await this.plaid.webhookVerificationKeyGet({ key_id: kid });
      jwk = resp.data.key as unknown as PlaidVerificationKey;
    } catch {
      this.logger.warn('Plaid webhook key lookup failed');
      throw new UnauthorizedException('unknown Plaid-Verification key');
    }
    // Plaid sets expired_at once a key is rotated out; it must not verify.
    if (jwk.expired_at != null) {
      throw new UnauthorizedException('expired Plaid-Verification key');
    }

    let key: CryptoKey | Uint8Array;
    try {
      key = await importJWK(jwk, 'ES256');
    } catch {
      throw new UnauthorizedException('unusable Plaid-Verification key');
    }
    if (this.jwkCache.size >= MAX_CACHED_KEYS) this.jwkCache.clear();
    this.jwkCache.set(kid, key);
    return key;
  }
}
