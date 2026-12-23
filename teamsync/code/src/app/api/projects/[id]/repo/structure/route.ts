/**
 * GET /api/projects/[id]/repo/structure — v2 read-path section listing.
 *
 * Thin HTTP wrapper over `getRepoStructure` (@/lib/github/repo-structure). The
 * orchestration (access checks, tree/blob fetch via the lib-gate cache, yml
 * parse + audits, deviation + wikilink-index passes) lives in that lib so the
 * `/projects/[id]` Server Component can call it directly without a loopback
 * self-fetch (de-loopback #2). This route only loads the project, runs auth via
 * withAuth, and maps the lib's typed result to HTTP status codes.
 *
 * Returns (200):
 *   - `sections`: render-ready section list (UI dispatches on `render` kind).
 *   - `fetched_at` / `source_sha` / `source` / `truncated`: cache metadata.
 *   - `rate_limit`: rate-limit state (drives RateLimitBanner).
 *   - `yml_errors`: `.team-sync.yml` parse errors (drives InvalidYmlBanner).
 *   - `deviations`: structural + frontmatter deviations (drives ConventionDeviationBanner).
 *
 * Error paths:
 *   - 401 — JWT failure (withAuth) OR user has no github_oauth_token_enc OR
 *     GitHub OAuth refresh failed (session_expired).
 *   - 403 — lost repo access (D-18).
 *   - 404 — project not found OR repo not found on GitHub.
 *   - 412 — `github_repos.length !== 1` (not a v2-mode project; D-05 + D-06).
 *   - 500 — v2 project missing `classification` (data-integrity violation).
 */

import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Project from '@/models/Project';
import mongoose from 'mongoose';
import {
  getRepoStructure,
  type RepoStructureError,
} from '@/lib/github/repo-structure';

/** Single-sourced lib-error → HTTP-status mapping for this route. */
function mapStructureError(error: RepoStructureError): NextResponse {
  switch (error) {
    case 'not_v2_mode':
      return NextResponse.json({ error: 'not_v2_mode' }, { status: 412 });
    case 'no_github_token':
      return NextResponse.json({ error: 'no_github_token' }, { status: 401 });
    case 'data_integrity_violation':
      return NextResponse.json(
        {
          error: 'data_integrity_violation',
          detail: 'v2 project missing classification',
        },
        { status: 500 },
      );
    case 'no_repo_access':
      return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
    case 'repo_not_found':
      return NextResponse.json({ error: 'repo_not_found' }, { status: 404 });
    case 'session_expired':
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
  }
}

export const GET = withAuth(async (_req, ctx, user) => {
  await connectDB();
  const { id } = await ctx.params;
  // A malformed id would throw a CastError in findById: it names no project.
  if (!mongoose.isObjectIdOrHexString(id)) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }

  const project = await Project.findById(id).lean();
  if (!project) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }

  const result = await getRepoStructure(project, user);
  if (!result.ok) return mapStructureError(result.error);
  return NextResponse.json(result.data);
});
