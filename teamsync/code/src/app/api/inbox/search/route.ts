/**
 * GET /api/inbox/search — cross-project "My Inbox" HTTP surface (INBOX-02).
 *
 * Account-scoped (no project context): returns every open issue assigned to
 * the authenticated user across all accessible repos. Backs the cross-project
 * My Inbox UI (Plan 17-06) and any "Issues assigned to me" widget.
 *
 * Thin proxy over the Plan 17-02 `searchMyInbox` lib-gate. The lib-gate owns
 * the GitHub Search call (wrapped in `withFreshToken`, LM8), the 5-min cache,
 * and the 100-result hard cap (D-PP-01/LM7) — this route never instantiates
 * Octokit and never paginates. It only:
 *   - enforces token presence (401 `no_github_token`),
 *   - translates a refresh failure to 401 `session_expired`,
 *   - returns the lib-gate's structured response verbatim.
 *
 * Response: `{ items, total_count, truncated, source, rate_limit }`.
 * `truncated: true` when `total_count > 100` so the UI can show a
 * "Showing newest 100 of X" overflow notice.
 *
 * Error mapping mirrors Plan 17-03's project-scoped routes for consistency.
 */

import { publicErrorDetail } from '@/lib/http-errors';
import { hasGitHubToken } from '@/lib/github-tokens';
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { isDemoMode } from '@/lib/demo';
import { searchMyInbox } from '@/lib/inbox/search';
import { RateLimitError, ForbiddenError } from '@/lib/github/client';

export const GET = withAuth(async (_req, _ctx, user) => {
  if (!isDemoMode() && !(await hasGitHubToken(user))) {
    return NextResponse.json({ error: 'no_github_token' }, { status: 401 });
  }

  try {
    const result = await searchMyInbox(user);
    return NextResponse.json(
      {
        items: result.items,
        total_count: result.total_count,
        truncated: result.truncated,
        source: result.source,
        rate_limit: result.rate_limit,
      },
      { status: 200 },
    );
  } catch (err) {
    const e = err as Error;
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    if (e instanceof RateLimitError) {
      return NextResponse.json({ error: 'rate_limit', detail: publicErrorDetail(e, '/api/inbox/search') }, { status: 429 });
    }
    if (e instanceof ForbiddenError) {
      return NextResponse.json({ error: 'no_repo_access', detail: publicErrorDetail(e, '/api/inbox/search') }, { status: 403 });
    }
    return NextResponse.json({ error: 'search_failed', detail: publicErrorDetail(e, '/api/inbox/search') }, { status: 500 });
  }
});
