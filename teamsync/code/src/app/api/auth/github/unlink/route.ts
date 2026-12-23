import { NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { withAuth } from '@/lib/auth';
import Account from '@/models/Account';
import RevokedToken from '@/models/RevokedToken';
import { recordAudit } from '@/lib/audit';

/**
 * POST /api/auth/github/unlink — authed, explicit GitHub-disconnect endpoint (D-10).
 *
 * Unlinking is a forceful sign-out under the OAuth-only direction:
 *   - Clears github_login, github_oauth_token_enc,
 *     github_oauth_refresh_token_enc (D-NEW-3 clears BOTH), and
 *     github_avatar_url on the Account. github_id is KEPT: it is the identity
 *     the next sign-in matches on. Clearing it made the next sign-in try to
 *     create a second account with the same email, which the unique email
 *     index refused, locking the member out for good.
 *   - Denylists the current JWT jti (so the existing cookie cannot resume the
 *     session even before its 24h expiry).
 *   - Clears the token cookie.
 *   - Emits an oauth_unlink audit row (per D-10 audit scope).
 *
 * After unlink, the Account record is preserved (history, threads, replies);
 * the user must re-OAuth to sign in again — at which point findOrClaimV1Account
 * will match them by github_id and re-attach the encrypted tokens.
 *
 * D-NEW-7: NO try/catch around recordAudit.
 */
export const POST = withAuth(async (req, _context, user) => {
  // 1. Clear OAuth identity + both encrypted tokens (D-NEW-3 — BOTH).
  await Account.updateOne(
    { _id: user._id },
    {
      $unset: {
        github_login: '',
        github_oauth_token_enc: '',
        github_oauth_refresh_token_enc: '',
        github_avatar_url: '',
      },
    },
  );

  // 2. Denylist the current JWT jti so the session cannot be resumed.
  const cookieToken = req.cookies.get('token')?.value;
  if (cookieToken) {
    try {
      const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
      const { payload } = await jwtVerify(cookieToken, secret, { algorithms: ['HS256'] });
      if (payload.jti && payload.exp) {
        await RevokedToken.create({
          jti: payload.jti,
          expires_at: new Date((payload.exp as number) * 1000),
        });
      }
    } catch {
      // Invalid/expired cookie — nothing to revoke. Cookie will be cleared below.
    }
  }

  // 3. Emit audit (D-10 — oauth_unlink). recordAudit never throws (D-NEW-7).
  await recordAudit({
    account_id: user._id as import('mongoose').Types.ObjectId,
    action: 'oauth_unlink',
    success: true,
  });

  // 4. Clear the token cookie + return JSON for client-side navigation.
  const res = NextResponse.json({ ok: true });
  res.cookies.set('token', '', { maxAge: 0, path: '/' });
  return res;
});
