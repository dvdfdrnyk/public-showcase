import { request as httpRequest, Agent, type IncomingMessage, type ServerResponse, type OutgoingHttpHeaders } from 'http';
import { jwtVerify } from 'jose';
import { cookieValue } from './demo-front-door';
import { isCodeId } from './demo-db';
import { anyForm, everyForm } from './path-normalize';
import { sessionTokenWithinCap } from './session-token';

/**
 * The front door (spec step 5), in the real copy's server.ts: one address, two
 * copies of the app in one container. The demo copy listens on a local port
 * only the container reaches (DEMO_UPSTREAM, set by the container launcher).
 *
 * A request goes to the demo copy when
 *   - it carries a valid demo session (the `token` cookie verifies under the
 *     demo copy's own signing key, DEMO_JWT_SECRET, and names an access code),
 *     checked afresh on every request, internal ones (RSC, server actions,
 *     prefetches) included; or
 *   - it is the code form's sign-in (`/api/auth/code`), which has no session yet.
 * `/login` and the health check always stay in the real copy, and so does
 * everything else. The demo copy then checks the code is still active itself.
 *
 * Nothing here touches a database: server.ts's bundle has its own mongoose.
 */

/** Paths that stay in the real copy whatever cookie comes with them: only when both forms are (lib/path-normalize.ts). */
function alwaysReal(pathname: string): boolean {
  return everyForm(pathname, (p) => p === '/api/health' || p === '/login' || p.startsWith('/login/'));
}

/** Where the demo copy listens, or null when this copy has none behind it. */
export function demoUpstream(env: NodeJS.ProcessEnv = process.env): URL | null {
  const raw = env.DEMO_UPSTREAM;
  if (!raw) return null;
  const url = new URL(raw);
  // Only ever a port inside the container: the demo copy is never reached
  // through the network, and it trusts the address the front door forwards.
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    throw new Error('DEMO_UPSTREAM must be http://127.0.0.1:<port>');
  }
  return url;
}

/** Whether `cookieHeader` holds a demo session: signed with the demo copy's key, naming an access code. */
export async function hasDemoSession(cookieHeader: string | undefined, demoKey: string | undefined): Promise<boolean> {
  // A token over the size cap is no session: never verified (lib/session-token.ts).
  const token = sessionTokenWithinCap(cookieValue(cookieHeader, 'token'));
  if (!token || !demoKey) return false;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(demoKey), { algorithms: ['HS256'] });
    return isCodeId(payload.code);
  } catch {
    return false;
  }
}

/** Whether a request goes to the demo copy. */
export async function routesToDemo(
  pathname: string,
  cookieHeader: string | undefined,
  demoKey: string | undefined = process.env.DEMO_JWT_SECRET,
): Promise<boolean> {
  if (alwaysReal(pathname)) return false;
  // The code sign-in goes to the demo copy if either form names it.
  if (anyForm(pathname, (p) => p === '/api/auth/code')) return true;
  return hasDemoSession(cookieHeader, demoKey);
}

// Headers that belong to one connection, not to the request or response.
const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

/**
 * The headers the demo copy gets: the request's own, less the per-connection
 * ones, with X-Forwarded-For replaced by the one client address the front
 * door worked out (the demo copy trusts exactly one hop: TRUST_PROXY=1).
 */
export function forwardedHeaders(headers: IncomingMessage['headers'], clientAddress: string): OutgoingHttpHeaders {
  const out: OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined || HOP_BY_HOP.has(name)) continue;
    out[name] = value;
  }
  out['x-forwarded-for'] = clientAddress;
  return out;
}

/** The response headers passed back to the client: the demo copy's own, less the per-connection ones. */
export function returnedHeaders(raw: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    if (HOP_BY_HOP.has(raw[i].toLowerCase())) continue;
    out.push(raw[i], raw[i + 1]);
  }
  return out;
}

/** Approved by David (text pass group 10): the page shown when the demo copy is down. */
export const DEMO_DOWN_TEXT = 'The demo is not available right now. Try again in a few minutes.';

function demoDown(res: ServerResponse, pathname: string): void {
  if (res.headersSent) {
    res.destroy();
    return;
  }
  if (pathname.startsWith('/api/')) {
    res.writeHead(503, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ error: 'demo_unavailable' }));
    return;
  }
  res.writeHead(503, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '60' });
  res.end(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>TeamSync demo</title></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;' +
      'background:#121212;color:#EFECE7;font-family:system-ui,sans-serif"><p style="max-width:28rem;padding:24px;text-align:center;line-height:26px">' +
      DEMO_DOWN_TEXT +
      '</p></body></html>',
  );
}

const agent = new Agent({ keepAlive: true, maxSockets: 64 });

/**
 * Passes one request to the demo copy and streams its answer back (server-sent
 * events included). If the demo copy can't be reached, the visitor gets the
 * "demo is down" answer; the real copy carries on.
 */
export function proxyToDemo(
  req: IncomingMessage,
  res: ServerResponse,
  upstream: URL,
  clientAddress: string,
  pathname: string,
): void {
  const outgoing = httpRequest(
    {
      agent,
      protocol: upstream.protocol,
      hostname: upstream.hostname,
      port: upstream.port,
      method: req.method,
      path: req.url,
      headers: forwardedHeaders(req.headers, clientAddress),
    },
    (incoming) => {
      res.writeHead(incoming.statusCode ?? 502, incoming.statusMessage, returnedHeaders(incoming.rawHeaders));
      incoming.pipe(res);
      incoming.on('error', () => res.destroy());
    },
  );
  outgoing.on('error', () => demoDown(res, pathname));
  // The client went away: stop the demo copy's work on it too.
  res.on('close', () => {
    if (!res.writableFinished) outgoing.destroy();
  });
  req.pipe(outgoing);
}
