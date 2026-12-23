/**
 * GET /api/github/repo-projects?repo=<owner>/<name>[&repo=…] — the repo →
 * project lookup behind every github.com link (v2.0.10 row 8, C2).
 *
 * Answers `{ projects: [ {ref, id, default_branch} | null, … ] }`, one entry
 * per `repo`, in order: the TeamSync project the caller can open for that
 * repo, or null (no project, or one the caller can't open: the two read the
 * same). The rules are lib/github/repo-projects.ts's: signed-in callers only
 * (withAuth), no GitHub call in the demo copy, nothing about what the caller
 * can't open, at most COUNT.repoLookup repos per request.
 *
 * Every refusal (no `repo`, too many, a value outside the allowlist, an error
 * while looking up) is the same empty 400, with no reason in it; the reason
 * goes to the server log only. A GET, so the demo copy never counts it as a
 * save.
 */

import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { findOpenableProjects, parseRepoParams } from '@/lib/github/repo-projects';

/** The one refusal: an empty 400 (the URL allowlist's own form for API paths, lib/request-guard.ts). */
function refuse(reason: 'repos' | 'error'): NextResponse {
  console.warn(`[repo-projects] refused (${reason})`);
  return new NextResponse(null, {
    status: 400,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

export const GET = withAuth(async (req, _ctx, user) => {
  const repos = parseRepoParams(new URL(req.url).searchParams.getAll('repo'));
  if (!repos) return refuse('repos');
  try {
    const projects = await findOpenableProjects(user, repos);
    return NextResponse.json({ projects }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    console.error('[repo-projects] lookup failed', (err as Error)?.name ?? 'Error');
    return refuse('error');
  }
});
