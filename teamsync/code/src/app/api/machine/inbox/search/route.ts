/**
 * GET /api/machine/inbox/search — machine-facing cross-project "My Inbox"
 * search (SR-08, SR-11, SR-14). Dormant until the `withAuth` machine branch
 * ships (plan 21-07).
 *
 * Reuses `searchMyInbox` verbatim — the SAME function the human cross-project
 * search route calls. Its GitHub Search call is wrapped in
 * `withFreshToken(account, …)` using the machine caller's OWN resolved owner
 * Account, never the installation token (SR-14). The GitHub Search API
 * response is `unknown[]` at the lib-gate boundary; this route applies its
 * OWN positive projection on top (SR-11) — the raw search payload carries
 * dozens of GitHub-internal fields (node_id, comments_url, reactions, …)
 * that must never reach a machine caller unminimized.
 *
 * SR-11 field list: issue_number, state, labels, assignees, created_at,
 * updated_at, closed_at, due_date, html_url, repo {owner, name} (parsed from
 * the search payload's `repository_url`), plus `title`/`body` — each wrapped
 * in the untrusted-content envelope (SR-08).
 */
import { publicErrorDetail } from '@/lib/http-errors';
import { hasGitHubToken } from '@/lib/github-tokens';
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { searchMyInbox } from '@/lib/inbox/search';
import { RateLimitError, ForbiddenError } from '@/lib/github/client';
import { fenceUntrusted } from '@/lib/machine-content';

interface RawSearchIssue {
  number: number;
  title: string;
  body?: string | null;
  html_url: string;
  state: string;
  labels?: Array<{ name?: string; color?: string } | string>;
  assignees?: Array<{ login: string; avatar_url?: string }>;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  repository_url?: string;
  due_date?: string;
}

/** Parses `{owner}/{repo}` out of a GitHub API `repository_url`
 * (`https://api.github.com/repos/{owner}/{repo}`). Returns null on any
 * unexpected shape rather than throwing — this is minimization/labelling
 * convenience, never a security-load-bearing check. */
function parseRepoFromUrl(url?: string): { owner: string; name: string } | null {
  if (!url) return null;
  const m = /repos\/([^/]+)\/([^/]+)$/.exec(url);
  return m ? { owner: m[1], name: m[2] } : null;
}

function projectSearchIssue(raw: RawSearchIssue) {
  return {
    issue_number: raw.number,
    title: fenceUntrusted(raw.title),
    body: fenceUntrusted(raw.body ?? ''),
    state: raw.state === 'closed' ? 'closed' : 'open',
    html_url: raw.html_url,
    labels: (raw.labels ?? []).map((l) =>
      typeof l === 'string' ? { name: l } : { name: l.name ?? '', color: l.color },
    ),
    // Logins only: SR-11 leaves avatar URLs out of machine responses.
    assignees: (raw.assignees ?? []).map((a) => ({ login: a.login })),
    created_at: raw.created_at,
    updated_at: raw.updated_at,
    closed_at: raw.closed_at,
    due_date: raw.due_date,
    repo: parseRepoFromUrl(raw.repository_url),
  };
}

export const GET = withAuth(async (_req, _ctx, user) => {
  if (!(await hasGitHubToken(user))) {
    return NextResponse.json({ error: 'no_github_token' }, { status: 401 });
  }

  try {
    const result = await searchMyInbox(user);
    const items = (result.items as RawSearchIssue[]).map((raw) => projectSearchIssue(raw));
    return NextResponse.json(
      { items, total_count: result.total_count, truncated: result.truncated },
      { status: 200 },
    );
  } catch (err) {
    const e = err as Error;
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    if (e instanceof RateLimitError) {
      return NextResponse.json({ error: 'rate_limit', detail: publicErrorDetail(e, '/api/machine/inbox/search') }, { status: 429 });
    }
    if (e instanceof ForbiddenError) {
      return NextResponse.json({ error: 'no_repo_access', detail: publicErrorDetail(e, '/api/machine/inbox/search') }, { status: 403 });
    }
    return NextResponse.json({ error: 'search_failed', detail: publicErrorDetail(e, '/api/machine/inbox/search') }, { status: 500 });
  }
});
