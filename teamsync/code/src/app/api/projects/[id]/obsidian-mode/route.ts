/**
 * PATCH/POST /api/projects/[id]/obsidian-mode — Phase 19 (PC-06 WIKI-08),
 * Plan 19-05 Task 3.
 *
 * PATCH — set `Project.obsidian_commit_mode` ('gitignored' | 'committed').
 *   Field-only update (mirrors the simple project PATCH route). Requires the
 *   project to exist (404 otherwise). v2-mode is NOT required just to flip the
 *   flag — it is a project-settings preference.
 *
 * POST { action: 'write_gitignore' } — the EXPLICIT, lazy, opt-in `.obsidian/`
 *   gitignore write (OPEN-5: NO auto-commit anywhere; only this action writes).
 *   Reads the repo `.gitignore` (treating a missing file as empty), and if a
 *   `.obsidian/` line is not already present, appends it and commits via the
 *   Phase 12 `commitAndPush` lib-gate (user-OAuth, wrapped in `withFreshToken`
 *   — LM8). Idempotent: a `.gitignore` that already ignores `.obsidian/` returns
 *   `{ written: false, reason: 'already_present' }` without a commit
 *   (T-19-14 tamper mitigation). Emits `obsidian_gitignore_written` on success.
 *
 * **LM-LIBGATE:** no bare Octokit — `makeGitHubClient` from `@/lib/github/write`
 * builds the user client; all GitHub reads/writes flow through the Phase 11/12
 * lib gates.
 */

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Project from '@/models/Project';
import mongoose from 'mongoose';
import {
  commitAndPush,
  makeGitHubClient,
  RemoteDivergedError,
} from '@/lib/github/write';
import { getOrFetchBlob } from '@/lib/github/cache';
import { NotFoundError } from '@/lib/github/client';
import { recordAudit } from '@/lib/audit';
import { withFreshToken, checkRepoAccess } from '@/lib/github-app';
import type { AccountDocument } from '@/models/Account';
import { encryptToken } from '@/lib/encryption';
import {
  validateProjectAndRepo,
  mapWikilinkError,
} from '../wikilinks/_shared';

const PatchBody = z.object({
  mode: z.enum(['gitignored', 'committed']),
});

const PostBody = z.object({
  action: z.literal('write_gitignore'),
});

// ─────────────────────────────────────────────────────────────────────────────
// PATCH — set obsidian_commit_mode
// ─────────────────────────────────────────────────────────────────────────────

export const PATCH = withAuth(async (req, context, user) => {
  const { id } = await context.params;
  // The body is checked first: a bad one costs no live GitHub access check.
  let parsed: z.infer<typeof PatchBody>;
  try {
    parsed = PatchBody.parse(await req.json());
  } catch {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  // Who may change how this project's repo treats .obsidian/: a member with push
  // access to the linked repo (it used to need only a session).
  const guard = await validateProjectAndRepo(context, user);
  if (!guard.ok) return guard.error;
  const pushDenied = await requirePushAccess(user, guard.repo);
  if (pushDenied) return pushDenied;
  await connectDB();

  const result = await Project.updateOne(
    { _id: id },
    { $set: { obsidian_commit_mode: parsed.mode } },
  );
  if (result.matchedCount === 0) {
    return NextResponse.json({ error: 'project_not_found' }, { status: 404 });
  }

  return NextResponse.json({ obsidian_commit_mode: parsed.mode });
});

// ─────────────────────────────────────────────────────────────────────────────
// POST — explicit, lazy, opt-in `.obsidian/` gitignore write (OPEN-5)
// ─────────────────────────────────────────────────────────────────────────────

const OBSIDIAN_LINE = '.obsidian/';

/** A live push-access check (the shared access cache records read access only). */
async function requirePushAccess(
  user: AccountDocument,
  repo: { owner: string; name: string },
): Promise<NextResponse | null> {
  try {
    const result = await withFreshToken(user, (accessToken) => checkRepoAccess(accessToken, repo.owner, repo.name));
    if (!result.access) return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
    if (!result.can_push) return NextResponse.json({ error: 'no_push_access' }, { status: 403 });
    return null;
  } catch (err) {
    if ((err as Error).message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    throw err;
  }
}

/** True if `.gitignore` content already ignores `.obsidian/` (idempotency). */
function alreadyIgnoresObsidian(content: string): boolean {
  return content.split(/\r?\n/).some((line) => {
    const trimmed = line.trim();
    return trimmed === '.obsidian/' || trimmed === '.obsidian';
  });
}

/** Append `.obsidian/`, inserting a newline first iff needed. */
function appendObsidian(content: string): string {
  if (content.length === 0) return `${OBSIDIAN_LINE}\n`;
  const needsNewline = !content.endsWith('\n');
  return `${content}${needsNewline ? '\n' : ''}${OBSIDIAN_LINE}\n`;
}

export const POST = withAuth(async (req, context, user) => {
  // The body is checked first: a bad one costs no live GitHub access check.
  try {
    PostBody.parse(await req.json());
  } catch {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  // v2-mode + token + repo-access guard (T-19-15 EoP). Reuses the wikilinks
  // _shared helper so the obsidian write inherits the same boundary checks.
  const guard = await validateProjectAndRepo(context, user);
  if (!guard.ok) return guard.error;
  const { repo } = guard;
  // The commit goes to the repo, so the caller needs push access, not just read
  // (19-FOLLOWUP: "/obsidian-mode POST enforces repo-write").
  const pushDenied = await requirePushAccess(user, repo);
  if (pushDenied) return pushDenied;

  const account_id = user._id as mongoose.Types.ObjectId;

  try {
    // Read the current `.gitignore` (missing file → empty content, no sha).
    let currentContent = '';
    let currentSha: string | undefined;
    try {
      const blob = await withFreshToken(user, async (accessToken) =>
        getOrFetchBlob({
          encryptedToken: encryptToken(accessToken),
          account_id,
          owner: repo.owner,
          name: repo.name,
          path: '.gitignore',
          ref: repo.default_branch,
        }),
      );
      currentContent = blob.content;
      currentSha = blob.sha;
    } catch (err) {
      const e = err as Error;
      // A missing `.gitignore` is fine — we create it. Re-throw anything else
      // (forbidden / rate-limit / session) into the shared error mapper.
      if (!(err instanceof NotFoundError) && e?.name !== 'NotFoundError') {
        throw err;
      }
    }

    // Idempotent: already ignored → no commit (T-19-14).
    if (alreadyIgnoresObsidian(currentContent)) {
      return NextResponse.json({ written: false, reason: 'already_present' });
    }

    const newContent = appendObsidian(currentContent);

    await withFreshToken(user, async (accessToken) => {
      const octokit = makeGitHubClient(encryptToken(accessToken));
      return commitAndPush({
        owner: repo.owner,
        name: repo.name,
        path: '.gitignore',
        content: newContent,
        message: 'chore: gitignore .obsidian/ (team-sync)',
        branch: repo.default_branch,
        sha: currentSha, // undefined → create-new-file semantics
        octokit,
        account: user,
      });
    });

    await recordAudit({
      account_id,
      action: 'obsidian_gitignore_written',
      repo: { owner: repo.owner, name: repo.name },
      target_path: '.gitignore',
      branch: repo.default_branch,
      success: true,
    });

    return NextResponse.json({ written: true });
  } catch (err) {
    if (err instanceof RemoteDivergedError) {
      return NextResponse.json(
        { conflict: true, remote_sha: err.remoteSha },
        { status: 409 },
      );
    }
    return mapWikilinkError(err);
  }
});
