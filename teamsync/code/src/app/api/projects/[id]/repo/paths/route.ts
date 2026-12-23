/**
 * GET /api/projects/[id]/repo/paths — flat repo file-path list (v2.0.6).
 *
 * Thin HTTP wrapper over `getRepoPaths` (@/lib/github/repo-structure) — the lean
 * sibling of the structure route that returns just the blob paths from the
 * cached recursive git tree. Powers the inbox context-file path autocomplete
 * (RepoPathInput): the client suggests existing repo paths as the user types.
 *
 * Returns (200): `{ paths: string[], source_sha, truncated }`.
 * Error paths mirror the structure route (401/403/404/412/500).
 *
 * Cache-Control: `private` (authenticated, per-user access) with a short 60s
 * max-age — the tree changes infrequently and the lib already caches upstream.
 */

import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Project from '@/models/Project';
import mongoose from 'mongoose';
import { getRepoPaths, type RepoStructureError } from '@/lib/github/repo-structure';

/** Single-sourced lib-error → HTTP-status mapping (matches the structure route). */
function mapPathsError(error: RepoStructureError): NextResponse {
  switch (error) {
    case 'not_v2_mode':
      return NextResponse.json({ error: 'not_v2_mode' }, { status: 412 });
    case 'no_github_token':
      return NextResponse.json({ error: 'no_github_token' }, { status: 401 });
    case 'data_integrity_violation':
      return NextResponse.json(
        { error: 'data_integrity_violation' },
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

  const result = await getRepoPaths(project, user);
  if (!result.ok) return mapPathsError(result.error);
  return NextResponse.json(result.data, {
    headers: { 'Cache-Control': 'private, max-age=60' },
  });
});
