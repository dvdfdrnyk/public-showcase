/**
 * The size cap on a session cookie (`token`), checked before its signature is.
 *
 * Every session token the app signs (lib/auth.ts' callers, the demo's code
 * sign-in) holds a handful of short claims: well under 1 KB. A longer value
 * is not one of ours, and verifying it costs an HMAC over all of it, on every
 * request, up to Node's 16 KB header limit. Over the cap it is treated as no
 * session at all, before `jwtVerify` runs.
 *
 * No imports: proxy.ts, server.ts' front door and lib/auth.ts all use it.
 */

/** The longest session token read, in characters (a JWT is ASCII: one byte each). */
export const MAX_SESSION_TOKEN_CHARS = 4_096;

/** The token when it is a string of at most MAX_SESSION_TOKEN_CHARS characters, else undefined. */
export function sessionTokenWithinCap(token: string | undefined | null): string | undefined {
  if (typeof token !== 'string' || token.length === 0 || token.length > MAX_SESSION_TOKEN_CHARS) return undefined;
  return token;
}
