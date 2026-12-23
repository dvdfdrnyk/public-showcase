import { Suspense } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { jwtVerify } from 'jose';
import { safeReturnPath } from '@/lib/safe-return-path';
import LoginContents, { type LoginAccess } from './LoginContents';
import { isDemoMode } from '@/lib/demo';
import { sessionTokenWithinCap } from '@/lib/session-token';

/**
 * /login — server-component wrapper. Auto-redirects authenticated users so
 * /login is no longer a parking lot for an existing session (#30). Falls
 * through to render the client form when there's no JWT, when verify throws,
 * or when status gating (pending/denied/suspended) requires the form to be
 * shown anyway.
 *
 * Bounce target precedence:
 *   1. ?return_to=... (from proxy.ts #29 or page.tsx #28 redirects)
 *   2. /projects (default landing)
 *
 * NOTE: do NOT redirect on pending/denied/suspended — those statuses must
 * still see /login (or the dedicated /login/denied page via proxy redirect)
 * so they can read the banner and contact an admin.
 *
 * #36 (regression of #30): do NOT auto-redirect when ANY `?error=` is set,
 * even with a valid JWT. The trigger case: GitHub OAuth tokens revoked
 * server-side (UAT-6) — JWT cookie still valid (24h TTL) but withFreshToken
 * fails on /repo/structure → page.tsx redirects to /login?error=session_expired
 * → previously /login bounced back via the valid JWT → infinite redirect loop.
 * The presence of `?error=` is the signal that something is wrong and the user
 * MUST see the banner + re-OAuth, regardless of JWT validity.
 */
// return_to must stay on this site (lib/safe-return-path.ts refuses `/\evil.com`,
// a tab after the first slash and the like, not just `//` and absolute URLs).

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ return_to?: string; error?: string }>;
}) {
  // Resolve search params first so we can short-circuit the redirect on ?error=.
  const params = await searchParams;

  // Which ways in to offer. The demo copy signs in with access codes only
  // (GitHub sign-in is off there). The team app adds "Sign in with access
  // code" once the demo runs behind it (DEMO_ACCESS_CODES=true).
  const access: LoginAccess = isDemoMode()
    ? 'code'
    : process.env.DEMO_ACCESS_CODES === 'true'
      ? 'github+code'
      : 'github';
  const contents = <LoginContents access={access} />;

  // #36: if ANY error param is set, render the form. The /login route was
  // navigated to explicitly to surface that error — auto-bouncing would loop.
  if (params.error) {
    return <Suspense>{contents}</Suspense>;
  }

  const cookieStore = await cookies();
  // A cookie over the cap is no session at all, before any HMAC runs over it
  // (as proxy.ts and lib/auth.ts read it).
  const token = sessionTokenWithinCap(cookieStore.get('token')?.value);

  // Verify in a try-block; CRITICAL: redirect() throws NEXT_REDIRECT which
  // would be swallowed by the catch. Set a flag here, redirect outside.
  let shouldRedirect = false;
  if (token) {
    try {
      const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
      const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
      const status = payload.status as string;
      if (status !== 'pending' && status !== 'denied' && status !== 'suspended') {
        shouldRedirect = true;
      }
    } catch {
      // Invalid/expired JWT — fall through to render the form
    }
  }

  if (shouldRedirect) {
    redirect(safeReturnPath(params.return_to));
  }

  return <Suspense>{contents}</Suspense>;
}
