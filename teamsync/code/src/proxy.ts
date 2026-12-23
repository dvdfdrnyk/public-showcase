import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { securityHeaders } from '@/lib/security-headers';
import { DEMO_COOKIE, isDemoMode, isDemoBlockedPath } from '@/lib/demo';
import { checkWrite } from '@/lib/write-guard';
import { everyForm } from '@/lib/path-normalize';
import { clientAddress, normalizeAddress, trustedProxyHops } from '@/lib/client-address';
import { addressKey } from '@/lib/address-key';
import { sessionTokenWithinCap } from '@/lib/session-token';
import { TEXT } from '@/lib/limits';

/**
 * PUBLIC_PATHS — paths reachable without an authenticated session.
 *
 * OAuth-only direction (post-plan-check revision):
 *   - /login covers /login, /login/denied, /login/no-email via the
 *     startsWith(p + '/') check below.
 *   - /pending stays (host-approval holding page).
 *   - /api/auth/github/start + /api/auth/github/callback are the OAuth-only
 *     entry points.
 *
 * REMOVED: /api/auth/host-info, which answered anyone with the host's email
 * address and had no caller left.
 *
 * REMOVED under OAuth-only:
 *   - /register (registration page — no longer needed; sign-up is implicit on
 *     first OAuth via findOrClaimV1Account).
 *   - /login/claim + /api/auth/github/callback/confirm-claim (v1-claim flow
 *     retired in v2.1; see
 *     .planning/todos/pending/2026-05-24-v21-deprecate-v1-claim-flow.md).
 *
 * Kept reachable from PUBLIC_PATHS so their 410 Gone responses actually reach
 * the client (#33 — earlier comment claimed the proxy redirect was harmless,
 * but fetch follows the 307 to /login which is 200 HTML, masking the 410):
 *   - /api/auth/login (returns 410 — D-04 SUPERSEDED, password sign-in retired)
 *   - /api/auth/register (returns 410 — same direction; sign-up is implicit on OAuth)
 */
const PUBLIC_PATHS = [
  '/login',
  '/pending',
  '/api/auth/github/start',
  '/api/auth/github/callback',
  '/api/auth/login',
  '/api/auth/register',
  // Phase 15-04: /api/health is unauthenticated by design (App Runner LB
  // probes don't carry JWT cookies). The route's docblock says so, but
  // proxy.ts wasn't updated when 15-04 shipped — surfaced during the
  // Tier 0 deploy as a 307→/login that masked DB connectivity probing.
  '/api/health',
  // Phase 21 (machine-access): the /api/machine/** Bearer read surface for the
  // m365-mcp MCP authenticates via `Authorization: Bearer <opaque-cred>`
  // inside withAuth's machine branch (src/lib/auth.ts) — NOT the human `token`
  // JWT session cookie this proxy gates on. Without this entry, every cookieless
  // machine request is 307→/login HERE, before withAuth ever runs, making the
  // headless API unreachable end-to-end (the in-process test suite can't catch
  // it — Next middleware doesn't run under vitest; surfaced by the operator live
  // sweep, scripts/uat-machine-cookie-replay.ts, 2026-07-30). Bypassing this
  // coarse cookie gate is safe and fails closed: withAuth re-authenticates every
  // machine request (opaque resolver → write-denial → allowlist → host-admin
  // exclusion → rate-limit → awaited audit), and a machine credential replayed
  // as a `token` cookie still 401s there (resolveUserFromToken is JWT-only), so
  // SR-01/SR-02 hold. The `startsWith(p + '/')` check below scopes this to the
  // /api/machine/ subtree only.
  '/api/machine',
  // PWA assets that must be publicly fetchable (the browser fetches these
  // before the user is signed in). Without these, the service worker
  // registration fails and navigation gets intercepted by a broken SW.
  // Surfaced during the Tier 0 deploy on 2026-05-26: /sw.js + manifest
  // returned the /login HTML, parsed as JSON/JS = errors, then the SW
  // started rejecting navigation requests entirely.
  '/sw.js',
  '/manifest.webmanifest',
  '/offline.html',
  '/icon-192x192.png',
  '/icon-512x512.png',
  // The tab icon (v2.0.11: the 23 Street mark, app/icon.svg), shown on the
  // sign-in page too. Next serves it at /icon.svg with a content hash in the
  // query. /favicon.ico is no longer a file: it never reaches this proxy
  // (the matcher below skips it) and answers 404.
  '/icon.svg',
  // Demo mode (DEMO_MODE=true): sign-in with an access code. Answers 404
  // unless demo mode is on.
  '/api/auth/code',
];

/** A cookie-carrying API write from another origin, or not JSON, is refused first (lib/write-guard.ts). */
function refuseWrite(req: NextRequest): NextResponse | null {
  const refusal = checkWrite({
    method: req.method,
    pathname: req.nextUrl.pathname,
    headers: req.headers,
    requestOrigin: req.nextUrl.origin,
    carriesSessionCookie: req.cookies.has('token') || req.cookies.has(DEMO_COOKIE),
    demo: isDemoMode(),
  });
  if (!refusal) return null;
  // The reason is for debugging: it goes to the server log only. The client
  // gets the same blanket 403 whatever the reason (lib/write-guard.ts).
  console.warn(`[write-guard] refused ${req.method} ${req.nextUrl.pathname}: ${refusal.reason} (from ${loggedClient(req)})`);
  return NextResponse.json(refusal.body, { status: refusal.status });
}

/**
 * Who sent a refused write, for the log line: in the demo copy only the keyed
 * hash of the address (lib/address-key.ts, as its rate-limit lines), never the
 * address; in the team app the address. Next sets X-Forwarded-For from the
 * socket when a request has none, so with no trusted proxy its last entry is
 * the socket address.
 */
function loggedClient(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for') ?? undefined;
  const hops = trustedProxyHops();
  const address =
    hops > 0 ? clientAddress(undefined, forwarded, hops) : (normalizeAddress(forwarded?.split(',').pop()) ?? 'unknown');
  if (!isDemoMode()) return address;
  try {
    return `address ${addressKey(address)}`;
  } catch {
    return 'an address (no hash key set)';
  }
}

export async function proxy(req: NextRequest) {
  const res = refuseWrite(req) ?? (await gate(req));
  for (const [name, value] of Object.entries(securityHeaders(req.nextUrl.pathname))) {
    res.headers.set(name, value);
  }
  if (isDemoMode()) {
    // Demo copy: keep every page and API response out of search indexes.
    res.headers.set('X-Robots-Tag', 'noindex, nofollow');
    // And mark its pages for the banner, prerendered ones included (DEMO_COOKIE).
    if (req.cookies.get(DEMO_COOKIE)?.value !== '1') res.cookies.set(DEMO_COOKIE, '1', { path: '/', sameSite: 'lax' });
  } else if (req.cookies.has(DEMO_COOKIE)) {
    // The real copy behind the same address: no demo banner here.
    res.cookies.delete(DEMO_COOKIE);
  }
  return res;
}

async function gate(req: NextRequest): Promise<NextResponse> {
  const { pathname, search } = req.nextUrl;

  // Demo mode: no public door to GitHub sign-in or the machine API. Both this
  // and the public paths below read the raw and the normalized path
  // (lib/path-normalize.ts): a block applies if either form matches, and a
  // path is public only if both are.
  if (isDemoMode() && isDemoBlockedPath(pathname)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  // Allow public paths and Next.js internals
  if (everyForm(pathname, (form) => PUBLIC_PATHS.some((p) => form === p || form.startsWith(p + '/')))) {
    return NextResponse.next();
  }

  // #29: thread return_to so post-login bounces back to the originating page.
  // Skip for /api/* — JSON callers don't render /login meaningfully and an
  // /api/* return_to would post-login bounce into a raw JSON response.
  const isApiPath = pathname.startsWith('/api/');
  // A return target longer than safeReturnPath accepts (TEXT.url) would be
  // dropped at sign-in anyway, so it is left out of the login URL.
  const returnTo = pathname + search;
  const buildLoginUrl = (error?: string) => {
    const params = new URLSearchParams();
    if (error) params.set('error', error);
    if (!isApiPath && returnTo.length <= TEXT.url) params.set('return_to', returnTo);
    const qs = params.toString();
    return new URL(`/login${qs ? `?${qs}` : ''}`, req.url);
  };

  // A token over the size cap is no session (lib/session-token.ts): never verified.
  const token = sessionTokenWithinCap(req.cookies.get('token')?.value);
  if (!token) {
    return NextResponse.redirect(buildLoginUrl());
  }

  try {
    const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
    // Only the algorithm the app issues, as in resolveUserFromToken (lib/auth.ts).
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    const status = payload.status as string;

    if (status === 'pending') {
      return NextResponse.redirect(new URL('/pending', req.url));
    }
    if (status === 'denied') {
      // Host-denied, not the org gate's `?error=denied` (LoginContents.tsx).
      return NextResponse.redirect(new URL('/login?error=access_denied', req.url));
    }
    if (status === 'suspended') {
      return NextResponse.redirect(new URL('/login?error=suspended', req.url));
    }

    return NextResponse.next();
  } catch {
    return NextResponse.redirect(buildLoginUrl('session_expired'));
  }
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
