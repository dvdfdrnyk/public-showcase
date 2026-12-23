import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';

/**
 * SubscriberAuthGuard (Plan 13, D-15) — the DASHBOARD human-subscriber auth.
 *
 * This is a SEPARATE mechanism from the B2B `ApiKeyGuard` (T-09-49). The B2B
 * ApiKeyGuard resolves machine callers presenting `Authorization: Bearer sk_*`
 * keys; THIS guard resolves a human subscriber session for the self-service
 * developer dashboard.
 *
 *   - Pre-seeded demo subscriber accounts ONLY — there is NO self-registration
 *     (D-15). A subscriber signs in by selecting one of the seeded accounts
 *     (GET /dev/roster, which hands back a signed session token per account),
 *     and the dashboard then carries that TOKEN as the session.
 *
 * SECURITY (CR-04, 09-REVIEW): the session credential is a SIGNED token, NOT the
 * bare accountId. Earlier the header value WAS the accountId and the guard only
 * checked the id existed — so anyone who guessed/learned a (fixed, demo) account
 * UUID got full dashboard control of that tenant. The token now binds the
 * accountId to an HMAC over a server-only secret (SUBSCRIBER_SESSION_SECRET):
 *
 *     token = `${accountId}.${expiresAt}.${base64url(HMAC_SHA256(secret, `${accountId}.${expiresAt}`))}`
 *
 * The guard splits the token, recomputes the HMAC for the claimed accountId and
 * expiry, timing-safe-compares the signature, then rejects an expired token. A
 * guessed accountId alone is useless without the server secret, and the header
 * value is never itself the tenant identifier. The accountId is still verified
 * to exist (so a forged-but-signed id for a deleted tenant is rejected).
 * `mintSessionToken` is the single mint point shared by /dev/roster.
 *
 * Tokens expire after SUBSCRIBER_SESSION_TTL_MS (default 8 hours); the dashboard
 * sends the user back to sign-in on the 401. The secret defaults to a
 * per-process random value (so tokens are unguessable even unconfigured, and a
 * restart signs everyone out) and is overridable via SUBSCRIBER_SESSION_SECRET
 * so tokens survive a restart or span instances.
 *
 * Every downstream /subscriber/* operation is scoped to
 * req.subscriber.accountId (no cross-tenant — T-09-50, the same BOLA discipline
 * as the report repository).
 */
export interface SubscriberPrincipal {
  accountId: string;
}

export interface SubscriberRequest {
  subscriber?: SubscriberPrincipal;
  headers: Record<string, string | string[] | undefined>;
}

/** The header the dashboard sends carrying the signed subscriber session token. */
export const SUBSCRIBER_SESSION_HEADER = 'x-subscriber-session';

/**
 * The server-only signing secret. Configurable via SUBSCRIBER_SESSION_SECRET;
 * defaults to a per-process random value so tokens are unguessable even when the
 * env var is unset (the demo still works within one process — sign-in and the
 * subsequent requests share the same process). Read once at module load.
 */
const SESSION_SECRET =
  process.env.SUBSCRIBER_SESSION_SECRET && process.env.SUBSCRIBER_SESSION_SECRET.length > 0
    ? process.env.SUBSCRIBER_SESSION_SECRET
    : randomBytes(32).toString('hex');

/** Session lifetime: SUBSCRIBER_SESSION_TTL_MS when a positive number, else 8 hours. */
function sessionTtlMs(): number {
  const n = Number(process.env.SUBSCRIBER_SESSION_TTL_MS);
  return Number.isFinite(n) && n > 0 ? n : 8 * 60 * 60 * 1000;
}

/** HMAC-SHA256(secret, payload) as base64url: the token signature. */
function sign(payload: string): string {
  return createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
}

/**
 * Mint a signed, expiring subscriber session token for a seeded account. The
 * header value the dashboard carries, NEVER the bare accountId (CR-04).
 */
export function mintSessionToken(accountId: string, now = Date.now()): string {
  const payload = `${accountId}.${now + sessionTtlMs()}`;
  return `${payload}.${sign(payload)}`;
}

/** Constant-time string compare over equal-length byte buffers. */
function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

@Injectable()
export class SubscriberAuthGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<SubscriberRequest>();

    const token = this.extractSession(req.headers[SUBSCRIBER_SESSION_HEADER]);
    if (!token) {
      throw new UnauthorizedException('missing subscriber session');
    }

    // Split `${accountId}.${expiresAt}.${signature}` and verify the signature
    // binds to the claimed accountId and expiry under the server secret. A
    // guessed accountId without a valid signature is rejected here (CR-04).
    const sigDot = token.lastIndexOf('.');
    const expDot = sigDot > 0 ? token.lastIndexOf('.', sigDot - 1) : -1;
    if (expDot <= 0 || sigDot === token.length - 1) {
      throw new UnauthorizedException('malformed subscriber session');
    }
    const payload = token.slice(0, sigDot);
    const signature = token.slice(sigDot + 1);
    if (!safeEqual(signature, sign(payload))) {
      throw new UnauthorizedException('invalid subscriber session');
    }
    const accountId = token.slice(0, expDot);
    const expiresAt = Number(token.slice(expDot + 1, sigDot));
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      throw new UnauthorizedException('expired subscriber session');
    }

    // Pre-seeded accounts only — the (now-authenticated) accountId must still
    // resolve to a real account row (a signed token for a deleted tenant is
    // rejected; no self-registration).
    const account = await this.prisma.account.findUnique({
      where: { id: accountId },
      select: { id: true },
    });
    if (!account) {
      throw new UnauthorizedException('unknown subscriber session');
    }

    req.subscriber = { accountId: account.id };
    return true;
  }

  private extractSession(
    header: string | string[] | undefined,
  ): string | null {
    const value = Array.isArray(header) ? header[0] : header;
    if (!value) return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
}
