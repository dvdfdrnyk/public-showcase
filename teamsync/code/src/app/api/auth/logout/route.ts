import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { connectDB } from '@/lib/db';
import Account from '@/models/Account';
import RevokedToken from '@/models/RevokedToken';
import { isDemoMode } from '@/lib/demo';
import { sessionTokenWithinCap } from '@/lib/session-token';

// Does not use withAuth — must clear the cookie for suspended/denied users too.
export async function POST(req: NextRequest) {
  // A cross-site page could otherwise sign a member out with a plain form POST
  // (the cookie-clearing response doesn't need the session). Browsers send
  // Sec-Fetch-Site on every request; the app's own sign-out is same-origin.
  if (req.headers.get('sec-fetch-site') === 'cross-site') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // A token over the size cap is never verified; the cookie is still cleared.
  const token = sessionTokenWithinCap(req.cookies.get('token')?.value);

  const response = NextResponse.json({ ok: true });
  response.cookies.set('token', '', { maxAge: 0, path: '/' });

  if (!token) return response;

  try {
    const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    if (payload.jti && payload.exp) {
      await connectDB();
      await RevokedToken.create({
        jti: payload.jti,
        expires_at: new Date((payload.exp as number) * 1000),
      });

      // The demo copy: the revoked token (in demo_control) is all there is.
      if (isDemoMode()) return response;

      // D-NEW-3 — clear BOTH encrypted OAuth token fields on logout (defense-in-depth;
      // the user will re-OAuth on next sign-in). Per D-10 audit scope, logout is NOT
      // an audit-emitting event — only the explicit /api/auth/github/unlink endpoint
      // emits oauth_unlink.
      if (payload.sub) {
        await Account.updateOne(
          { _id: payload.sub },
          {
            $unset: {
              github_oauth_token_enc: '',
              github_oauth_refresh_token_enc: '',
            },
          },
        );
      }
    }
  } catch {
    // Invalid or expired token — cookie is already cleared above, nothing else to do
  }

  return response;
}
