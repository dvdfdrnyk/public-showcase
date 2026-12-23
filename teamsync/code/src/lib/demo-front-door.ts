import { randomUUID } from 'crypto';
import { jwtVerify } from 'jose';
import { isCodeId } from './demo-db';
import { sessionTokenWithinCap } from './session-token';
import type { RequestContext } from './request-context';

/**
 * The demo copy's front door (server.ts): the request context for each
 * request, built from the request itself every time, never inherited.
 *
 * The access code comes from the session cookie: a demo session is a JWT
 * signed with the demo copy's key that carries the code's internal id
 * (`code`) and session counter (`sc`). The signature is checked here, so a
 * forged cookie names no code; lib/auth.ts then checks the code is still
 * active and the counter current. No database is touched here (server.ts's
 * bundle has its own mongoose).
 */

/** The value of cookie `name` in a Cookie header. */
export function cookieValue(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    const raw = part.slice(eq + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return undefined;
}

/** The internal id of the code a session token was signed for, or undefined. */
export async function codeIdFromSession(rawToken: string | undefined): Promise<string | undefined> {
  // A token over the size cap is no session: never verified (lib/session-token.ts).
  const token = sessionTokenWithinCap(rawToken);
  if (!token) return undefined;
  try {
    const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    return isCodeId(payload.code) ? payload.code : undefined;
  } catch {
    return undefined;
  }
}

/** The request context for one demo request. */
export async function demoRequestContext(
  cookieHeader: string | undefined,
  path: string,
  clientAddress: string,
): Promise<RequestContext> {
  return {
    requestId: randomUUID(),
    path,
    demoCodeId: await codeIdFromSession(cookieValue(cookieHeader, 'token')),
    clientAddress,
  };
}
