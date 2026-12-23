import { readdirSync } from 'fs';
import { registerProcessMap } from '@/lib/process-maps';
import path from 'path';
import type { IncomingMessage } from 'http';
import { MAX_IMAGE_SIZE_BYTES } from '@/lib/upload-constants';
import { BYTES } from '@/lib/limits';
import { normalizePath } from '@/lib/path-normalize';
import { checkUrl, isApiPath } from '@/lib/url-allowlist';
import { checkIpLimit, classifyRequest, clientAddress, ipLimitApplies, trustedProxyHops } from '@/lib/ip-rate-limit';
import { isDemoMode } from '@/lib/demo';
import { addressKey } from '@/lib/address-key';

/**
 * The first check on every request, run by server.ts before Next.js sees it:
 * a size limit on request bodies, then the per-IP rate limit
 * (lib/ip-rate-limit.ts) where it applies (ipLimitApplies: every request in
 * demo mode, only the GitHub sign-in routes in the team app). Returns the
 * refusal to send, or null to go ahead.
 */

/**
 * Largest request body accepted. Each route checks its own fields against
 * lib/limits.ts; this cap only stops a body no route could accept from being
 * read at all. The largest real bodies are the repo merge (two files of up to
 * BYTES.repoFile each, JSON-escaped) and a full task list (COUNT.todoNodes
 * items of up to TEXT.todoText characters, up to 3 bytes each in UTF-8), so
 * 4 MB holds both. Uploads get room for one image plus the form overhead, and
 * the access-code sign-in, which carries one short code, gets 1 KB.
 */
export const MAX_BODY_BYTES = 4_000_000;
export const MAX_UPLOAD_BODY_BYTES = MAX_IMAGE_SIZE_BYTES + 1_000_000;
export const MAX_ACCESS_CODE_BODY_BYTES = BYTES.accessCodeBody;

/** The body cap for one path (normalized, so an encoded or dotted spelling gets the same cap). */
export function maxBodyBytes(pathname: string): number {
  const path = normalizePath(pathname);
  if (path === '/api/files') return MAX_UPLOAD_BODY_BYTES;
  if (path === '/api/auth/code') return MAX_ACCESS_CODE_BODY_BYTES;
  return MAX_BODY_BYTES;
}

export interface GuardRefusal {
  status: number;
  headers: Record<string, string>;
  body: string;
  /** A page request to answer with the app's not-found page (server.ts renders it) instead of this body. */
  notFoundPage?: boolean;
}

const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function refusal(status: number, error: string, extraHeaders: Record<string, string> = {}): GuardRefusal {
  return {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
    body: JSON.stringify({ error }),
  };
}

/** Body size: a declared length over the limit is refused, and so is a body with no declared length. */
export function checkBodySize(method: string, pathname: string, headers: IncomingMessage['headers']): GuardRefusal | null {
  if (!BODY_METHODS.has(method.toUpperCase())) return null;
  const max = maxBodyBytes(pathname);
  const declared = headers['content-length'];
  if (declared === undefined) {
    // A streamed (chunked) body has no length to check up front; browsers
    // always declare one for the bodies this app sends.
    return headers['transfer-encoding'] ? refusal(411, 'length_required') : null;
  }
  const length = Number(declared);
  if (!Number.isFinite(length) || length < 0) return refusal(400, 'bad_content_length');
  if (length > max) return refusal(413, 'payload_too_large');
  return null;
}

let publicFiles: Set<string> | null = null;

/** The files Next.js serves from public/ (not counted against the limits). */
export function getPublicFiles(dir: string = path.join(process.cwd(), 'public')): Set<string> {
  if (publicFiles) return publicFiles;
  const found = new Set<string>();
  try {
    for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const full = path.join(entry.parentPath ?? dir, entry.name);
      found.add('/' + path.relative(dir, full).split(path.sep).join('/'));
    }
  } catch {
    // No public folder: nothing is exempt.
  }
  publicFiles = found;
  return found;
}

const lastLogged = registerProcessMap('requestGuard.lastLogged', 'shared', new Map<string, number>());

/**
 * How the log names a client: the team app logs the address; the demo copy,
 * whose visitors are the public, logs only its keyed hash (lib/address-key.ts,
 * the same one its sign-in limits use), never the address itself.
 */
function loggedAddress(address: string): string {
  if (!isDemoMode()) return address;
  try {
    return `address ${addressKey(address)}`;
  } catch {
    return 'an address (no hash key set)';
  }
}

/**
 * The URL allowlist (lib/url-allowlist.ts): a path whose percent-encoding
 * doesn't decode (`/projects/%E0%A4%A`, which made Next.js answer 500), a dot
 * segment, a dynamic segment outside its kind's allowlist, or a query value the
 * app reads outside its rule. Refused before anything else reads the request,
 * in both copies (each runs guardRequest), with no reason given: an API path
 * gets an empty 400, a page the app's not-found page.
 */
export function checkUrlAllowlist(pathname: string, search: string | null | undefined): GuardRefusal | null {
  if (checkUrl(pathname, search) === 'ok') return null;
  return {
    status: isApiPath(pathname) ? 400 : 404,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Length': '0' },
    body: '',
    notFoundPage: !isApiPath(pathname),
  };
}

/** Runs the checks for one request: the path's encoding, the body size, the per-IP limit. */
export async function guardRequest(
  req: Pick<IncomingMessage, 'method' | 'headers'> & { url?: string; socket: { remoteAddress?: string } },
  pathname: string,
  now: number = Date.now(),
): Promise<GuardRefusal | null> {
  const method = req.method ?? 'GET';
  const query = req.url && req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  const badUrl = checkUrlAllowlist(pathname, query);
  if (badUrl) return badUrl;
  const tooBig = checkBodySize(method, pathname, req.headers);
  if (tooBig) return tooBig;

  // The Authorization header too: in the team app a Bearer (machine) request
  // counts per address, whatever path it names (lib/ip-rate-limit.ts).
  const cls = classifyRequest(method, pathname, getPublicFiles(), req.headers.authorization);
  if (!cls || !ipLimitApplies(cls, pathname)) return null;
  const address = clientAddress(req.socket.remoteAddress, req.headers['x-forwarded-for'], trustedProxyHops());
  const verdict = await checkIpLimit(cls, address, now);
  if (verdict.ok) return null;

  // One log line per address and class per window, not one per refused request.
  const logKey = `${cls}:${address}`;
  if ((lastLogged.get(logKey) ?? 0) + verdict.windowMs < now) {
    lastLogged.set(logKey, now);
    if (lastLogged.size > 10_000) lastLogged.clear();
    console.warn(`[rate-limit] ${cls} limit (${verdict.limit} per ${verdict.windowMs / 1000}s) reached by ${loggedAddress(address)}`);
  }
  return refusal(429, 'rate_limited', { 'Retry-After': String(verdict.retryAfter) });
}
