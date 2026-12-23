/**
 * Cookie-carrying writes to the API must come from this site, as JSON.
 *
 * The session cookie is SameSite=Lax, which stops most cross-site writes, but
 * not one from a sibling subdomain or another port on the same host, and not a
 * plain form post that a route parses leniently. So proxy.ts calls this first,
 * for both copies (the demo copy behind the front door gets the browser's own
 * Origin and Host, forwarded unchanged):
 *
 * - A write (anything but GET, HEAD and OPTIONS) to /api that carries a session
 *   cookie (`token`, in either copy) or the demo copy's cookie needs an Origin
 *   (or, only when there is no Origin, a Referer) whose origin is APP_URL's or
 *   NEXT_PUBLIC_APP_URL's. In the demo copy, or when neither is set (a local
 *   run), the request's own origin counts too.
 * - Such a write with a body must say `application/json`. /api/files takes a
 *   multipart upload and is exempt; a write with no body needs no type.
 *
 * Requests with no cookie pass: the machine API authenticates with a Bearer
 * token, which a browser never sends on its own.
 *
 * Either refusal gets the same answer: 403 with one blanket sentence and
 * nothing else (David: the exact reason is for debugging, not for the user,
 * and it would tell an attacker which check stopped them). The reason goes
 * only to the server log (proxy.ts).
 */

import { anyForm, everyForm } from './path-normalize';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Approved by David (2026-12-20, N5): the one sentence for
// every refusal, with no specifics. Normally unreachable from the app's own pages.
export const WRITE_REFUSED_TEXT = 'This change could not be saved. Reload the page and try again.';

/** Why a write was refused: for the server log only, never sent to the client. */
export type WriteRefusalReason = 'cross_origin_request' | 'unsupported_media_type';

export interface WriteRequest {
  method: string;
  /** The request path; its raw and normalized forms are both read (lib/path-normalize.ts). */
  pathname: string;
  headers: Headers;
  /** The origin the request was made to, as the server sees it. */
  requestOrigin: string;
  /** Whether the request carries `token` or the demo copy's cookie. */
  carriesSessionCookie: boolean;
  demo: boolean;
  env?: NodeJS.ProcessEnv;
}

export interface WriteRefusal {
  /** What the client gets: the same for every reason. */
  status: 403;
  body: { error: string };
  /** For the server log only. */
  reason: WriteRefusalReason;
}

function refuse(reason: WriteRefusalReason): WriteRefusal {
  return { status: 403, body: { error: WRITE_REFUSED_TEXT }, reason };
}

function originOf(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

function isApiPath(pathname: string): boolean {
  return pathname === '/api' || pathname.startsWith('/api/');
}

function isUploadPath(pathname: string): boolean {
  return pathname === '/api/files';
}

/** The origins a write may come from. */
export function allowedOrigins(requestOrigin: string, demo: boolean, env: NodeJS.ProcessEnv = process.env): Set<string> {
  const allowed = new Set<string>();
  for (const configured of [env.APP_URL, env.NEXT_PUBLIC_APP_URL]) {
    const origin = originOf(configured);
    if (origin) allowed.add(origin);
  }
  if (demo || allowed.size === 0) {
    const own = originOf(requestOrigin);
    if (own) allowed.add(own);
  }
  return allowed;
}

function hasBody(headers: Headers): boolean {
  if (headers.has('transfer-encoding')) return true;
  const length = headers.get('content-length');
  return length !== null && length.trim() !== '0';
}

function isJson(headers: Headers): boolean {
  const type = headers.get('content-type');
  if (!type) return false;
  return type.split(';')[0].trim().toLowerCase() === 'application/json';
}

/** Null when the request may go on; otherwise the refusal to send. */
export function checkWrite(req: WriteRequest): WriteRefusal | null {
  if (SAFE_METHODS.has(req.method.toUpperCase())) return null;
  // The guard applies if either form is an API path; the upload is exempt only if both are.
  if (!anyForm(req.pathname, isApiPath) || !req.carriesSessionCookie) return null;

  const origin = req.headers.has('origin')
    ? originOf(req.headers.get('origin'))
    : originOf(req.headers.get('referer'));
  if (!origin || !allowedOrigins(req.requestOrigin, req.demo, req.env).has(origin)) {
    return refuse('cross_origin_request');
  }

  if (!everyForm(req.pathname, isUploadPath) && hasBody(req.headers) && !isJson(req.headers)) {
    return refuse('unsupported_media_type');
  }
  return null;
}
