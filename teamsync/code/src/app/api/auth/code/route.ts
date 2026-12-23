import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import {
  DEMO_ACCOUNT_EMAIL,
  DEMO_CODE_FAILED_MESSAGE,
  DEMO_TOO_MANY_ATTEMPTS_MESSAGE,
  DEMO_VISITOR_NAME,
  isDemoMode,
} from '@/lib/demo';
import { copySize, runAsCode } from '@/lib/demo-db';
import { DEMO_SESSION_SECONDS, findActiveCode, forgetDemoCodeState, signDemoSession } from '@/lib/demo-codes';
import { DemoCopyBusyError, ensureCodeCopy } from '@/lib/demo-copy';
import { shiftCopyForReturnVisit } from '@/lib/demo-dates';
import { countCodeAttempt } from '@/lib/demo-signin-limit';
import { getRequestContext } from '@/lib/request-context';
import Account, { type AccountDocument } from '@/models/Account';
import DemoCode from '@/models/DemoCode';

/**
 * POST /api/auth/code: sign in to the demo with an access code (demo copy
 * only; 404 elsewhere). Body: `{ code, confirm? }`.
 *
 *   - Without `confirm`: checks the code, so the login form can show the
 *     confirmation page for a good code only.
 *   - With `confirm: true`: checks it again, builds the code's copy if this is
 *     its first sign-in (one request seeds; a double submit waits for it),
 *     moves the copy's dates forward after a long absence (R2-2), and sets the
 *     session cookie. The cookie carries the code's internal id and session
 *     counter, never the code.
 *
 * Attempts are limited per client address and overall (lib/demo-signin-limit.ts),
 * and every refusal is one of two generic messages. The code never goes into a
 * URL, a log line or an error.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!isDemoMode()) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  // A cross-site page must not sign a visitor in to some other code.
  if (req.headers.get('sec-fetch-site') === 'cross-site') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as { code?: unknown; confirm?: unknown } | null;
  await connectDB();

  const attempt = await countCodeAttempt(getRequestContext()?.clientAddress);
  if (!attempt.allowed) {
    return NextResponse.json({ error: DEMO_TOO_MANY_ATTEMPTS_MESSAGE }, { status: 429 });
  }
  const found = await findActiveCode(body?.code);
  if (!found) return NextResponse.json({ error: DEMO_CODE_FAILED_MESSAGE }, { status: 401 });
  await attempt.succeeded();
  if (body?.confirm !== true) return NextResponse.json({ ok: true });

  const { code, record } = found;
  try {
    const now = new Date();
    await ensureCodeCopy(record.code_id, now);
    await shiftCopyForReturnVisit(record.code_id, now);
    const account = await runAsCode(record.code_id, async () => {
      // E2 (v2.0.11): a visitor seeded before v2.0.11 was named after the
      // code. One who never renamed themselves becomes "Demo Visitor", so
      // the code stops showing on their posts; a chosen name is kept.
      await Account.updateOne({ email: DEMO_ACCOUNT_EMAIL, name: code }, { $set: { name: DEMO_VISITOR_NAME } });
      return Account.findOne({ email: DEMO_ACCOUNT_EMAIL }).lean<AccountDocument>();
    });
    if (!account || account.status !== 'active') throw new Error('The code’s copy has no active visitor account');

    const token = await signDemoSession(account, record.code_id, record.session_counter);
    await DemoCode.updateOne({ code_id: record.code_id, first_used_at: null }, { $set: { first_used_at: now } });
    await DemoCode.updateOne(
      { code_id: record.code_id },
      { $set: { last_used_at: now, copy_bytes: await copySize(record.code_id) } },
    );
    // The session was signed from the code's record as it is now. A cached
    // older state (from just before Settings reactivated or swapped the code)
    // would refuse it for a few seconds: read the state afresh next request.
    forgetDemoCodeState(record.code_id);

    const res = NextResponse.json({ ok: true });
    res.cookies.set('token', token, {
      httpOnly: true,
      secure: req.nextUrl.protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https',
      sameSite: 'lax',
      maxAge: DEMO_SESSION_SECONDS,
      path: '/',
    });
    return res;
  } catch (err) {
    // The error's class only: nothing that could carry the code.
    console.error('[auth/code] sign-in failed:', (err as Error)?.name ?? 'unknown error');
    const busy = err instanceof DemoCopyBusyError;
    return NextResponse.json({ error: busy ? 'busy' : 'failed' }, { status: 503 });
  }
}
