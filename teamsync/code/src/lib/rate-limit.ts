import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import { RATE_LIMITS, countAction, type RateLimitedAction } from '@/lib/quota';

/**
 * Per-account limits for human actions that cost storage or the team's shared
 * GitHub App quota (uploads, GitHub import previews and imports) and for a
 * host running jobs by hand. The counting lives in lib/quota.ts (a fixed
 * window in MongoDB shared by every instance); this module turns "over the
 * limit" into a 429 for route handlers.
 */

export { RATE_LIMITS, consumeQuota } from '@/lib/quota';
export type { RateLimitedAction } from '@/lib/quota';

/** Counts one action for the account; returns a 429 response once over the limit, else null. */
export async function rateLimitResponse(
  action: RateLimitedAction,
  accountId: unknown,
): Promise<NextResponse | null> {
  const { limit, windowMs } = RATE_LIMITS[action];
  const now = Date.now();
  await connectDB();
  try {
    const { count, windowStart } = await countAction(action, String(accountId), now);
    if (count > limit) {
      const retryAfter = Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000));
      return NextResponse.json(
        { error: 'rate_limited', retryAfter },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } },
      );
    }
  } catch (err) {
    // Two first requests in a new window can race on the unique index; the
    // loser is simply allowed through. A limiter failure never blocks the user.
    if ((err as { code?: number }).code !== 11000) console.error('[rate-limit]', err);
  }
  return null;
}
