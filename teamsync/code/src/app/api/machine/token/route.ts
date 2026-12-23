import { NextRequest, NextResponse } from 'next/server';
import { reissueAccessToken } from '@/lib/machine-token-exchange';
import { isDemoMode } from '@/lib/demo';

/**
 * POST /api/machine/token — refresh-EXCHANGE only (SR-17). NOT a mint
 * endpoint (SR-18/G-03): the only input is the presented
 * `Authorization: Bearer <refresh-credential>` header — there is no
 * owner/identity request argument, so this route can never create a new
 * identity. It only re-issues a new, bounded-lifetime access credential for
 * an ALREADY-established refresh credential belonging to an already-active
 * owner Account.
 *
 * Deliberately NOT wrapped in `withAuth` and NOT an entry in
 * `machine-allowlist.ts`'s `MACHINE_ALLOWLIST` — see the note at the top of
 * that file. `withAuth`'s machine branch 403s every non-GET method
 * unconditionally (GATE-4, "v1 grants no write capability"), which would
 * incorrectly block this POST; this endpoint authenticates the presented
 * REFRESH credential itself (via `reissueAccessToken`, `lib/machine-token-
 * exchange.ts`) rather than resolving a general-purpose caller identity for
 * a data read, so GATE-4's write-denial does not apply to it (it reaches no
 * application data at all — it only ever reads/writes `MachineCredential`
 * rows for the credential presented in the request).
 *
 * This file never imports `@/lib/machine-auth` directly (see
 * `machine-token-exchange.ts`'s header comment) and performs no session-
 * token signing or verification of any kind — machine credentials are
 * opaque, hashed-at-rest secrets, never JSON Web Tokens (SR-01).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  // The demo copy has no machine API (the proxy blocks it too; this is the second wall).
  if (isDemoMode()) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const authHeader = req.headers.get('authorization') ?? undefined;
  const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice('Bearer '.length) : undefined;

  const reissued = await reissueAccessToken(bearer);
  if (!reissued) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if ('rate_limited' in reissued) {
    return NextResponse.json(
      { error: 'rate_limited', retryAfter: reissued.retry_after },
      { status: 429, headers: { 'Retry-After': String(reissued.retry_after) } },
    );
  }

  return NextResponse.json({
    access_token: reissued.access_token,
    expires_at: reissued.expires_at.toISOString(),
  });
}
