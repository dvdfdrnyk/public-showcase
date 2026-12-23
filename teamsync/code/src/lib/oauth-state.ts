import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'crypto';

/**
 * The OAuth `state`, signed by this server.
 *
 * The callback used to compare the state in the URL with the `oauth_state`
 * cookie, both of which the client controls, so any request carrying the same
 * made-up value in both reached the token exchange (which sends the client
 * secret to GitHub) and wrote an audit row. Now the start route issues
 *
 *   base64url(JSON { nonce, return_to?, iat }) + "." + base64url(HMAC-SHA256)
 *
 * and the callback accepts only a state whose MAC checks out and whose age is
 * within 10 minutes (plus 60 s of clock skew either way), before it compares the
 * cookie and before any token exchange or audit row.
 *
 * The MAC key is derived from JWT_SECRET with HKDF under its own label, so the
 * session key itself never signs anything but sessions, and a state can never
 * be read as a session or the other way round.
 */

const KEY_LABEL = 'teamsync/oauth-state/v1';
const MAX_AGE_MS = 10 * 60_000;
const SKEW_MS = 60_000;
const MAX_STATE_LENGTH = 4096;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

export interface OAuthState {
  nonce: string;
  return_to?: string;
  /** Issued at, in milliseconds since the epoch. */
  iat: number;
}

function stateKey(): Buffer {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not set');
  return Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), KEY_LABEL, 32));
}

function macOf(body: string): Buffer {
  return createHmac('sha256', stateKey()).update(body).digest();
}

/** Issues a signed state carrying an optional (already checked) return path. */
export function issueOAuthState(returnTo?: string, now: number = Date.now()): string {
  const payload: OAuthState = { nonce: randomBytes(16).toString('base64url'), iat: now };
  if (returnTo) payload.return_to = returnTo;
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${body}.${macOf(body).toString('base64url')}`;
}

/** The state's payload if this server signed it and it has not expired, else null. */
export function verifyOAuthState(state: unknown, now: number = Date.now()): OAuthState | null {
  if (typeof state !== 'string' || state.length === 0 || state.length > MAX_STATE_LENGTH) return null;
  const parts = state.split('.');
  if (parts.length !== 2) return null;
  const [body, mac] = parts;
  if (!BASE64URL.test(body) || !BASE64URL.test(mac)) return null;
  const given = Buffer.from(mac, 'base64url');
  const expected = macOf(body);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (typeof payload !== 'object' || payload === null) return null;
  const { nonce, return_to, iat } = payload as Record<string, unknown>;
  if (typeof nonce !== 'string' || nonce.length < 16) return null;
  if (return_to !== undefined && typeof return_to !== 'string') return null;
  if (typeof iat !== 'number' || !Number.isFinite(iat)) return null;
  const age = now - iat;
  if (age > MAX_AGE_MS + SKEW_MS || age < -SKEW_MS) return null;
  return { nonce, iat, ...(return_to !== undefined ? { return_to } : {}) };
}
