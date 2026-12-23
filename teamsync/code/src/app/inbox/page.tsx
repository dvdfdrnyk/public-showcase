import { redirect } from 'next/navigation';
import InboxClient from '@/components/inbox/InboxClient';
import InboxSkeleton from '@/components/inbox/InboxSkeleton';
import { RouteGhost } from '@/components/skeleton/Skeleton';
import { getPageUser } from '@/lib/auth';
import type { AccountDocument } from '@/models/Account';
import { searchMyInbox } from '@/lib/inbox/search';
import { hasGitHubToken } from '@/lib/github-tokens';
import type { MyInboxData } from '@/hooks/useMyInbox';
import { isDemoMode } from '@/lib/demo';

/**
 * /inbox — cross-project Inbox (Tier-3 perf: client → server component).
 *
 * Previously this was a `'use client'` page that fetched `/api/auth/me` on mount
 * just to learn its own accountId, blocking the whole surface behind a
 * "Loading…" flash. It now resolves the account server-side from the JWT cookie
 * and SSR-seeds the cross-project inbox via the `searchMyInbox` lib-gate (the
 * SAME function `/api/inbox/search` calls — a direct call, not a loopback fetch),
 * so the page paints with data on first byte.
 *
 * Auth: this route is already gated by `proxy.ts` (valid, non-pending/denied/
 * suspended JWT required to reach it). We re-resolve the live account here via
 * the shared `getPageUser` helper (one cookie-based JWT verify + denylist +
 * active-status check) only to get its _id + GitHub token; a missing/invalid/
 * revoked account bounces to /login (matching the project-detail page).
 *
 * Seeding is best-effort and degrades to `null`: when the account has no GitHub
 * token, or the Search call throws (refresh failure, rate limit, GitHub down),
 * we pass no seed and the client's useMyInbox falls back to its existing fetch +
 * error handling (e.g. the `session_expired` / `load_failed` states) — identical
 * behavior to the pre-SSR page. We never seed an empty list on error, because
 * "empty" and "errored" are distinct UI states.
 */

const isErr = (e: unknown): e is Error => e instanceof Error;

/**
 * SSR-seed the cross-project inbox. Returns `null` (NOT an empty list) on any
 * unavailability so the client refetches and renders its own loading/error
 * states — see the file docblock. The mapped shape mirrors `/api/inbox/search`
 * exactly: `{ items, total_count, truncated, source }`.
 */
async function getInboxSeed(account: AccountDocument): Promise<MyInboxData | null> {
  if (!isDemoMode() && !(await hasGitHubToken(account))) return null;
  try {
    const result = await searchMyInbox(account);
    return {
      items: result.items as MyInboxData['items'],
      total_count: result.total_count,
      truncated: result.truncated,
      source: result.source,
    };
  } catch (err) {
    console.warn(
      '[inbox] SSR inbox seed failed; client will refetch:',
      isErr(err) ? err.message : err,
    );
    return null;
  }
}

export default async function InboxPage() {
  const account = await getPageUser();
  if (!account) {
    redirect('/login?error=session_expired&return_to=%2Finbox');
  }

  const accountId = String((account as unknown as { _id: unknown })._id);
  const initialInbox = await getInboxSeed(account);

  // Row 10: the skeleton's copy, which fades out over the content when the
  // route's skeleton was drawn (components/skeleton/Skeleton.tsx).
  return (
    <RouteGhost route="inbox" skeleton={<InboxSkeleton variant="ghost" />}>
      <InboxClient accountId={accountId} initialInbox={initialInbox} />
    </RouteGhost>
  );
}
