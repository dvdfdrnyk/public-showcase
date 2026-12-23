/**
 * GET /api/notifications/poll — notification-poll HTTP surface (INBOX-06).
 *
 * Account-scoped: polled per active user on inbox page-view. Backs the
 * notification polling hook (Plan 17-05 + 17-06). The cadence decision belongs
 * to the hook layer — this route is stateless and answers each call as it
 * comes (D-PP-03).
 *
 * Thin proxy over the Plan 17-02 `pollNotifications` lib-gate. The lib-gate
 * owns the GitHub `GET /notifications` call (wrapped in `withFreshToken`, LM8),
 * the persisted `last-modified` / If-Modified-Since 304 short-circuit, and the
 * `poll_interval_seconds` parsing — this route never instantiates Octokit. It
 * only:
 *   - enforces token presence (401 `no_github_token`),
 *   - translates a refresh failure to 401 `session_expired`,
 *   - returns the lib-gate's structured response verbatim.
 *
 * Response: `{ items, source, poll_interval_seconds, last_modified }`. On the
 * 304 path the lib-gate returns `source: 'cache_304'` (cached items at zero
 * rate-limit cost) which this route surfaces unchanged.
 *
 * Error mapping mirrors the search route + Plan 17-03's project-scoped routes.
 */

import { publicErrorDetail } from '@/lib/http-errors';
import { hasGitHubToken } from '@/lib/github-tokens';
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { pollNotifications } from '@/lib/inbox/notifications';
import { RateLimitError, ForbiddenError } from '@/lib/github/client';

export const GET = withAuth(async (_req, _ctx, user) => {
  if (!(await hasGitHubToken(user))) {
    return NextResponse.json({ error: 'no_github_token' }, { status: 401 });
  }

  try {
    const result = await pollNotifications(user);
    return NextResponse.json(
      {
        items: result.items,
        source: result.source,
        poll_interval_seconds: result.poll_interval_seconds,
        last_modified: result.last_modified,
      },
      { status: 200 },
    );
  } catch (err) {
    const e = err as Error;
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    if (e instanceof RateLimitError) {
      return NextResponse.json({ error: 'rate_limit', detail: publicErrorDetail(e, '/api/notifications/poll') }, { status: 429 });
    }
    if (e instanceof ForbiddenError) {
      return NextResponse.json({ error: 'no_repo_access', detail: publicErrorDetail(e, '/api/notifications/poll') }, { status: 403 });
    }
    return NextResponse.json({ error: 'poll_failed', detail: publicErrorDetail(e, '/api/notifications/poll') }, { status: 500 });
  }
});
