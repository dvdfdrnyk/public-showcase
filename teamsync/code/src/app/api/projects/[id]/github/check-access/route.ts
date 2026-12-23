import { publicErrorDetail } from '@/lib/http-errors';
import { hasGitHubToken } from '@/lib/github-tokens';
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { checkRepoAccess, withFreshToken } from '@/lib/github-app';
import { refreshAccess } from '@/lib/github/access-cache';
import Project from '@/models/Project';
import type { AccountDocument } from '@/models/Account';
import mongoose from 'mongoose';
import { isDemoMode } from '@/lib/demo';
import { demoRepoAccess } from '@/lib/demo-github';

/**
 * POST /api/projects/[id]/github/check-access
 *
 * Thin endpoint powering the "Refresh access" button on the no-access panel
 * (D-18). Used by the project detail page when a v2-mode project's linked
 * repo is inaccessible to the current user — typical scenario is the user was
 * just granted collaborator access on GitHub and wants to re-check without
 * waiting for any in-process cache to expire.
 *
 * Separate from /preview because:
 *   - /preview takes `{owner, name, profile}` in the body — used BEFORE a repo
 *     is linked (wizard step 2→3).
 *   - /check-access takes only the project id from the URL — used AFTER the
 *     repo is linked (already in `project.github_repos[0]`).
 *
 * Cache bypass: `checkRepoAccess` in github-app.ts does not cache by default
 * (RESEARCH Q10), so a fresh GET /repos/{owner}/{name} runs on every call.
 *
 * No audit row is emitted (D-10 read-scope exclusion).
 *
 * #28 follow-up (audit todo 2026-05-23-v21-audit-github-routes-withfreshtoken-coverage):
 * the `checkRepoAccess` call below is wrapped in `withFreshToken` (Phase 10
 * D-NEW-3) — `withFreshToken` decrypts the access token internally and
 * auto-refreshes on 401 via the stored refresh token. The route's previous
 * inline `decryptToken(tokenEnc)` call is therefore removed; the wrapper now
 * owns the decrypt+refresh lifecycle. Symmetric with the /structure fix
 * (bb7dc94). Refresh-also-failed returns `{ error: 'session_expired' }` 401.
 */
export const POST = withAuth(async (_req, context, user) => {
  const { id } = await context.params;
  // A malformed id would throw a CastError in findById: it names no project.
  if (!mongoose.isObjectIdOrHexString(id)) {
    return NextResponse.json({ error: 'project_not_found' }, { status: 404 });
  }

  await connectDB();
  const project = await Project.findById(id).lean<{
    github_repos?: Array<{ owner: string; name: string; default_branch: string }>;
  }>();
  if (!project) {
    return NextResponse.json({ error: 'project_not_found' }, { status: 404 });
  }

  if (!project.github_repos || project.github_repos.length === 0) {
    return NextResponse.json(
      {
        error: 'not_linked',
        hint: 'This project has no linked GitHub repo. Use the migration wizard first.',
      },
      { status: 400 },
    );
  }

  // The demo copy reads access from its snapshots.
  if (isDemoMode()) {
    const repo = project.github_repos[0];
    return NextResponse.json(await demoRepoAccess(repo.owner, repo.name));
  }
  if (!(await hasGitHubToken(user))) {
    return NextResponse.json(
      {
        error: 'no_github_token',
        hint: 'Sign out and sign back in with GitHub',
      },
      { status: 412 },
    );
  }

  const { owner, name } = project.github_repos[0];

  // #28 follow-up: wrap the GitHub call in withFreshToken so an expired OAuth
  // access token auto-refreshes via the stored refresh token (D-NEW-3). The
  // wrapper owns decrypt + retry; we no longer call decryptToken inline here.
  // Refresh failure surfaces as session_expired 401 below.
  let result: { access: boolean; default_branch: string | null };
  try {
    result = await withFreshToken(user as AccountDocument, async (accessToken) => {
      return await checkRepoAccess(accessToken, owner, name);
    });
    // v2.1 perf: side-effect — refresh the /structure access-cache entry so
    // a subsequent /structure request picks up the freshly-checked access
    // state without a redundant live check. Keeps the page-level
    // Refresh-access button synchronized with the cache.
    const account_id = (user._id as mongoose.Types.ObjectId);
    refreshAccess(account_id, owner, name, result);
  } catch (err) {
    const e = err as Error;
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    // Decrypt failure (the wrapper calls decryptToken internally) surfaces here
    // before any HTTP call. Preserve the prior route's 500 token_decrypt_failed
    // contract for parity.
    if (
      e.message?.includes('decrypt') ||
      e.message?.toLowerCase().includes('cipher')
    ) {
      return NextResponse.json(
        { error: 'token_decrypt_failed', detail: publicErrorDetail(e, '/api/projects/[id]/github/check-access') },
        { status: 500 },
      );
    }
    throw err;
  }

  return NextResponse.json(result, { status: 200 });
});
