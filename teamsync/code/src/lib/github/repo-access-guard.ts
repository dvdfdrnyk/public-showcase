import { NextResponse } from 'next/server';
import type mongoose from 'mongoose';
import { checkRepoAccess, withFreshToken } from '@/lib/github-app';
import { getCachedAccess, refreshAccess } from '@/lib/github/access-cache';
import type { AccountDocument } from '@/models/Account';
import { isDemoMode } from '@/lib/demo';
import { demoRepoAccess } from '@/lib/demo-github';

/**
 * The live per-account GitHub access check, for routes that can serve data from
 * the shared repo caches. Those caches are keyed by repository, not by account,
 * so a cache hit alone would hand one member's view of a private repo to a
 * member who can't read it. Uses the 5-minute per-account access cache
 * (lib/github/access-cache.ts), the same check /repo/structure and the write
 * routes run.
 */
export async function requireRepoAccess(
  user: Pick<AccountDocument, '_id'>,
  owner: string,
  name: string,
): Promise<{ ok: true } | { ok: false; response: NextResponse }> {
  const accountId = user._id as mongoose.Types.ObjectId;
  const cached = isDemoMode() ? await demoRepoAccess(owner, name) : getCachedAccess(accountId, owner, name);
  if (cached !== null) {
    return cached.access
      ? { ok: true }
      : { ok: false, response: NextResponse.json({ error: 'no_repo_access' }, { status: 403 }) };
  }
  try {
    const result = await withFreshToken(user, (accessToken) => checkRepoAccess(accessToken, owner, name));
    refreshAccess(accountId, owner, name, result);
    return result.access
      ? { ok: true }
      : { ok: false, response: NextResponse.json({ error: 'no_repo_access' }, { status: 403 }) };
  } catch (err) {
    if (err instanceof Error && err.message.includes('GitHub OAuth refresh failed')) {
      return { ok: false, response: NextResponse.json({ error: 'session_expired' }, { status: 401 }) };
    }
    throw err;
  }
}
