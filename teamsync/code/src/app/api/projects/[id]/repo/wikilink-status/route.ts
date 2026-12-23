/**
 * GET /api/projects/[id]/repo/wikilink-status — wikilink-index build progress.
 *
 * The wikilink index now builds in the BACKGROUND (fire-and-forget from
 * getRepoStructure) so a cold large-repo build never blocks the page render.
 * The REPO tab polls this endpoint while a build is in progress and renders a
 * progress bar + "X / N files" so the build reads as "working", not "hung".
 *
 * Returns `{ state, done, total, updated_at }` straight from the in-memory
 * build-progress store. It runs the same per-account repo-access check as the
 * sibling repo routes (lib/github/repo-access-guard.ts, cached 5 minutes per
 * account, so polling stays cheap): a member who can't read the repo learns
 * nothing about it. It never triggers a build; it only reports the store state.
 *
 * Error paths: 401 (withAuth, or no GitHub token), 403 (no repo access),
 * 404 (project not found or malformed id), 412 (not v2-mode).
 */

import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { withAuth } from '@/lib/auth';
import { hasGitHubToken } from '@/lib/github-tokens';
import { requireRepoAccess } from '@/lib/github/repo-access-guard';
import { connectDB } from '@/lib/db';
import Project from '@/models/Project';
import { getWikilinkBuildProgress } from '@/lib/wikilink/build-progress';
import { isDemoMode } from '@/lib/demo';

export const GET = withAuth(async (_req, ctx, user) => {
  await connectDB();
  const { id } = await ctx.params;
  if (!mongoose.isObjectIdOrHexString(id)) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }

  const project = await Project.findById(id).lean();
  if (!project) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }
  if (!project.github_repos || project.github_repos.length !== 1) {
    return NextResponse.json({ error: 'not_v2_mode' }, { status: 412 });
  }

  const { owner, name, default_branch } = project.github_repos[0];
  if (!isDemoMode() && !(await hasGitHubToken(user))) {
    return NextResponse.json({ error: 'no_github_token' }, { status: 401 });
  }
  const access = await requireRepoAccess(user, owner, name);
  if (!access.ok) return access.response;
  // The demo copy builds each snapshot's index when first asked, not in the background.
  if (isDemoMode()) return NextResponse.json({ state: 'idle', done: 0, total: 0, updated_at: null });
  return NextResponse.json(getWikilinkBuildProgress(owner, name, default_branch));
});
