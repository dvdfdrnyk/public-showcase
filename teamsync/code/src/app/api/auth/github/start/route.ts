import { NextRequest, NextResponse } from 'next/server';
import { safeReturnPath } from '@/lib/safe-return-path';
import { issueOAuthState } from '@/lib/oauth-state';
import { isDemoMode } from '@/lib/demo';

/**
 * GET /api/auth/github/start — initiates the GitHub OAuth flow.
 *
 * **OAuth-only direction (post-plan-check revision):** the entry point is `/login`.
 * There is no v1 password-flow precursor; the `link_pending` cookie threading from
 * the pre-revision plan is REMOVED. Under D-NEW-1, the claim flow is initiated by
 * the callback when it discovers a v1 email match — not by a precursor login attempt.
 *
 * Flow:
 *   1. Read optional `?return_to=/path` query param (post-login redirect target).
 *   2. Issue a server-signed `state` carrying `{ nonce, return_to?, iat }`
 *      (lib/oauth-state.ts), so the callback can tell it issued it.
 *   3. Set short-lived `oauth_state` cookie (10 min, httpOnly, sameSite:lax) carrying
 *      the same state value. The callback checks the signature and age, then that
 *      the cookie matches the URL state.
 *   4. Build the GitHub authorize URL with scopes `read:user user:email read:org`
 *      (the org scope is required by `verifyOrgMembership` per D-NEW-2; the email
 *      scope is required by `getPrimaryVerifiedEmail` per D-NEW-4).
 *   5. 302 redirect to GitHub.
 *
 * Public route — no withAuth wrapper. The sole sign-in entry point under OAuth-only.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  // The demo copy has no GitHub sign-in (the proxy blocks it too; this is the second wall).
  if (isDemoMode()) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  // Only an on-site path is carried through the OAuth round trip (lib/safe-return-path.ts).
  const rawReturnTo = req.nextUrl.searchParams.get('return_to');
  const returnTo = rawReturnTo ? safeReturnPath(rawReturnTo) : undefined;
  // `?force_logout=1` is the "sign in with a different GitHub account" path.
  // GitHub's OAuth spec doesn't include `prompt=select_account`, so the only
  // reliable way to give the user an account picker when they already have an
  // active github.com session is to send them through github.com/logout first
  // with a return_to back to our authorize URL — GitHub logs them out, then
  // bounces them to authorize which now presents a fresh login screen.
  const forceLogout = req.nextUrl.searchParams.get('force_logout') === '1';

  // The state is signed by this server (lib/oauth-state.ts), so the callback
  // can tell it issued it; the cookie still binds it to this browser.
  const state = issueOAuthState(returnTo);

  // Resolve callback URL: prefer APP_URL (production); fall back to the request origin (dev).
  const appUrl = process.env.APP_URL?.replace(/\/$/, '') ?? req.nextUrl.origin;
  const callbackUrl = `${appUrl}/api/auth/github/callback`;

  // Resolve client ID at call-time so missing env throws inside the request, not at startup.
  const clientId = process.env.GITHUB_OAUTH_CLIENT_ID;
  if (!clientId) {
    console.error('[oauth start] GITHUB_OAUTH_CLIENT_ID is not set');
    return NextResponse.json(
      // Anonymous callers aren't told which setting is missing; the server log is.
      { error: 'github_oauth_not_configured' },
      { status: 500 },
    );
  }

  // D-NEW-2 + D-NEW-4 require the read:org + user:email scopes respectively.
  const scope = 'read:user user:email read:org';

  const authorizeUrl =
    `https://github.com/login/oauth/authorize` +
    `?client_id=${encodeURIComponent(clientId)}` +
    `&state=${encodeURIComponent(state)}` +
    `&redirect_uri=${encodeURIComponent(callbackUrl)}` +
    `&scope=${encodeURIComponent(scope)}`;

  // When force_logout is requested, redirect to GitHub's logout endpoint with
  // a return_to back to our authorize URL. The user lands on github.com/logout,
  // gets signed out of github.com, and is sent back to the authorize page which
  // then prompts them to sign in (giving them the chance to pick a different
  // account). Otherwise, redirect straight to authorize — the fast path.
  const targetUrl = forceLogout
    ? `https://github.com/logout?return_to=${encodeURIComponent(authorizeUrl)}`
    : authorizeUrl;

  const response = NextResponse.redirect(targetUrl, 302);
  response.cookies.set('oauth_state', state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 600, // 10 minutes
    path: '/',
  });

  return response;
}
