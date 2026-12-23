import { NextRequest, NextResponse } from 'next/server';
import { safeReturnPath } from '@/lib/safe-return-path';
import { verifyOAuthState } from '@/lib/oauth-state';
import { isDemoMode } from '@/lib/demo';
import { SignJWT } from 'jose';
import { randomUUID } from 'crypto';
import { connectDB } from '@/lib/db';
import {
  exchangeCodeForToken,
  getAuthenticatedUser,
  verifyOrgMembership,
  getPrimaryVerifiedEmail,
  findOrClaimV1Account,
} from '@/lib/github-app';
import { encryptToken } from '@/lib/encryption';
import { recordAudit } from '@/lib/audit';
import { SYSTEM_ACTOR_ID } from '@/models/AuditLog';
import { warmProjectsForUser } from '@/lib/warm/project-warmer';
import type { AccountDocument } from '@/models/Account';

/** An OAuth `code` as GitHub issues them (20 hex characters), with room to spare. */
const OAUTH_CODE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * GET /api/auth/github/callback — OAuth-only sign-in handler (post-plan-check revision).
 *
 * Flow (per D-NEW-2..D-NEW-4 + D-NEW-7 + D-NEW-8):
 *   1. Verify the state: signed by this server and under 10 minutes old
 *      (lib/oauth-state.ts), then equal to the state cookie (CSRF; single-use;
 *      clear cookie either way). Nothing below runs for a state that fails.
 *   2. Exchange code for access + refresh tokens (D-NEW-3).
 *   3. D-NEW-2 — org gate: verifyOrgMembership BEFORE any Account lookup. Reject with
 *      account_id=SYSTEM_ACTOR_ID audit if not in example-org org; 302 to /login/denied.
 *   4. D-NEW-4 — primary verified email gate: reject with SYSTEM_ACTOR_ID audit if no
 *      primary verified email; 302 to /login/no-email.
 *   5. Fetch authenticated user identity (GET /user).
 *   6. Encrypt BOTH access + refresh tokens (D-NEW-3).
 *   7. findOrClaimV1Account branches:
 *        - is_existing_v2 → tokens already updated by helper; mint JWT.
 *        - is_new → Account created by helper (first-user-becomes-host); mint JWT.
 *      (The historical was_claim branch was retired in v2.1 — see
 *       .planning/todos/pending/2026-05-24-v21-deprecate-v1-claim-flow.md.
 *       The 2026-05-24 v1 sweep deleted every Account with github_id:null,
 *       making the email-match-on-null-github_id query unreachable.)
 *   8. Mint our jose-signed JWT mirroring /api/auth/login (+ github_id/github_login claims).
 *   9. Set httpOnly `token` cookie. 302 to state.return_to ?? '/projects'.
 *
 * D-NEW-7: NO try/catch around recordAudit — the helper itself is non-throwing.
 * D-NEW-8: SYSTEM_ACTOR_ID is the sentinel actor for no-Account failure audits.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  // The demo copy has no GitHub sign-in (the proxy blocks it too; this is the second wall).
  if (isDemoMode()) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const url = req.nextUrl;
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const stateCookie = req.cookies.get('oauth_state')?.value;

  const appUrl = process.env.APP_URL?.replace(/\/$/, '') ?? url.origin;
  const deniedUrl = `${appUrl}/login/denied`;
  const noEmailUrl = `${appUrl}/login/no-email`;
  const loginUrl = `${appUrl}/login`;

  // Helper — clears the oauth_state cookie on any response.
  function clearOAuthState(res: NextResponse): NextResponse {
    res.cookies.set('oauth_state', '', { maxAge: 0, path: '/' });
    return res;
  }

  // Step 1 — the state must be one this server signed, under 10 minutes old
  // (lib/oauth-state.ts), and the one this browser's cookie holds. All of it is
  // checked before the database, the token exchange (which sends the client
  // secret to GitHub) or any audit row. A failure sends the browser back to
  // /login to start again; the cookie is cleared either way (single use).
  // The code is sent on to GitHub's token endpoint, so only its own shape
  // (GitHub's codes are 20 hex characters) gets that far.
  const parsedState = verifyOAuthState(state);
  if (!code || !OAUTH_CODE.test(code) || !parsedState || !stateCookie || state !== stateCookie) {
    const res = NextResponse.redirect(`${loginUrl}?error=invalid_state`, 302);
    return clearOAuthState(res);
  }

  await connectDB();

  // Step 2 — exchange code for tokens.
  let access_token: string;
  let refresh_token: string;
  try {
    const tokens = await exchangeCodeForToken(code);
    access_token = tokens.access_token;
    refresh_token = tokens.refresh_token;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await recordAudit({
      account_id: SYSTEM_ACTOR_ID,
      action: 'oauth_signin',
      success: false,
      error_message: `token_exchange_failed: ${msg}`,
    });
    const res = NextResponse.redirect(`${loginUrl}?error=token_exchange`, 302);
    return clearOAuthState(res);
  }

  // Step 3 — D-NEW-2 org-membership gate (BEFORE any Account lookup).
  let inOrg: boolean;
  try {
    inOrg = await verifyOrgMembership(access_token);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await recordAudit({
      account_id: SYSTEM_ACTOR_ID,
      action: 'oauth_signin_failed_not_in_org',
      success: false,
      error_message: `org_check_error: ${msg}`,
    });
    const res = NextResponse.redirect(deniedUrl, 302);
    return clearOAuthState(res);
  }
  if (!inOrg) {
    await recordAudit({
      account_id: SYSTEM_ACTOR_ID,
      action: 'oauth_signin_failed_not_in_org',
      success: false,
    });
    const res = NextResponse.redirect(deniedUrl, 302);
    return clearOAuthState(res);
  }

  // Step 4 — D-NEW-4 primary verified email gate.
  let email: string | null;
  try {
    email = await getPrimaryVerifiedEmail(access_token);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await recordAudit({
      account_id: SYSTEM_ACTOR_ID,
      action: 'oauth_signin_failed_no_verified_email',
      success: false,
      error_message: `email_check_error: ${msg}`,
    });
    const res = NextResponse.redirect(noEmailUrl, 302);
    return clearOAuthState(res);
  }
  if (!email) {
    await recordAudit({
      account_id: SYSTEM_ACTOR_ID,
      action: 'oauth_signin_failed_no_verified_email',
      success: false,
    });
    const res = NextResponse.redirect(noEmailUrl, 302);
    return clearOAuthState(res);
  }

  // Step 5 — fetch GitHub user identity.
  const ghUser = await getAuthenticatedUser(access_token);

  // Step 6 — encrypt BOTH tokens (D-NEW-3).
  const access_token_enc = encryptToken(access_token);
  const refresh_token_enc = encryptToken(refresh_token);

  // Step 7 — find or create Account by github_id (v1-claim branch retired in v2.1).
  const result = await findOrClaimV1Account({
    github_id: ghUser.id,
    github_login: ghUser.login,
    email, // primary verified email from D-NEW-4 overrides any address GET /user returned
    avatar_url: ghUser.avatar_url,
    access_token_enc,
    refresh_token_enc,
  });

  // Cases: is_existing_v2 (returning OAuth user) OR is_new (helper created Account).
  await recordAudit({
    account_id: (result.account as unknown as { _id: import('mongoose').Types.ObjectId })._id,
    action: 'oauth_signin',
    success: true,
  });

  const acc = result.account;

  // Only an active account gets a session. A new member is created 'pending'
  // and waits for a host (lib/github-app.ts findOrClaimV1Account); a pending
  // account lands on /pending. A denied or suspended account goes to the same
  // /login?error=… the proxy would send it to. No cookie is set and nothing is
  // warmed for any of them.
  if (acc.status === 'pending') {
    const res = NextResponse.redirect(`${appUrl}/pending`, 302);
    return clearOAuthState(res);
  }
  // A host-denied account gets its own code: `?error=denied` is the GitHub
  // org gate's (LoginContents.tsx), and its text would give a false reason.
  if (acc.status === 'denied' || acc.status === 'suspended') {
    const code = acc.status === 'denied' ? 'access_denied' : 'suspended';
    const res = NextResponse.redirect(`${loginUrl}?error=${code}`, 302);
    return clearOAuthState(res);
  }

  // Step 8 — mint JWT (mirror /api/auth/login).
  const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
  const expiry = process.env.JWT_EXPIRY ?? '24h';
  const jti = randomUUID();
  const token = await new SignJWT({
    sub: String((acc as unknown as { _id: { toString: () => string } })._id),
    email: acc.email,
    name: acc.name,
    role: acc.role,
    status: acc.status,
    github_id: ghUser.id,
    github_login: ghUser.login,
    jti,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(expiry)
    .sign(secret);

  // E-06 Trigger 1 — login: proactively warm the GitHub caches (RepoCache tree +
  // InboxCache issue lists) for this user's relevant projects so the first
  // /projects/[id] click lands on warm data instead of paying the cold GitHub
  // SSR chain. Fire-and-forget: returns void, never throws into this handler,
  // and the dedup guard makes an immediately-following /projects visit free.
  warmProjectsForUser(result.account as unknown as AccountDocument);

  // Step 9 — set token cookie + 302 to return_to (or /projects default).
  const redirectTo = safeReturnPath(parsedState.return_to);
  const res = NextResponse.redirect(`${appUrl}${redirectTo}`, 302);
  res.cookies.set('token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 60 * 60 * 24, // 24h
    path: '/',
  });
  return clearOAuthState(res);
}
