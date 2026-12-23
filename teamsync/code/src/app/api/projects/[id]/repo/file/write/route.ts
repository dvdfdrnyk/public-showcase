/**
 * PUT/POST/PATCH/DELETE /api/projects/[id]/repo/file/write — v2 write-path
 * multi-method handler.
 *
 * Thin orchestrator over `@/lib/github/write` (Plan 12-01's lib-gate). Routes
 * NEVER call Octokit directly; every GitHub write flows through the lib gate.
 *
 * Methods:
 *   - PUT    — update existing file (existing-blob save via Contents API).
 *   - POST   — create new file (no `sha` forwarded to GitHub).
 *   - PATCH  — rename (D-NEW-12-A): read old blob → create new path
 *              (suppressAudit) → delete old path (suppressAudit) → emit ONE
 *              route-level `git_rename` audit row.
 *   - DELETE — delete existing file (Contents API DELETE).
 *
 * Returns shapes:
 *   - PUT / POST → { sha, content_sha, htmlUrl } on 200. `sha` is the COMMIT
 *                 sha (for "View commit" links); `content_sha` is the file's
 *                 new BLOB sha — what the next PUT of this path must send.
 *   - PATCH       → { sha, htmlUrl, renamed_from, renamed_to } on 200.
 *   - DELETE      → { sha, deleted: true } on 200.
 *
 * Error paths:
 *   - 400 — invalid_body (missing/invalid fields).
 *   - 401 — JWT failure (withAuth) | no_github_token | session_expired.
 *   - 403 — no_repo_access (lost repo access; D-18).
 *   - 404 — project_not_found | file_not_found (DELETE only).
 *   - 409 — { conflict: true, remote_sha } on RemoteDivergedError (D-06).
 *   - 412 — not_v2_mode (project.github_repos.length !== 1).
 *   - 422 — { error: 'conflict_markers_present', path } when content carries
 *           standard merge markers (D-09).
 *   - 500 — write_failed / rename_partial / rename_failed.
 *
 * **#28 withFreshToken invariant:** all GitHub calls run inside
 * `withFreshToken(user, async (accessToken) => …)` so an expired OAuth token
 * auto-refreshes via the stored refresh token (D-NEW-3); refresh failure
 * surfaces as `session_expired` 401.
 *
 * **D-NEW-12-A note:** The PATCH rename emits ONE logical `git_rename` audit
 * row at the route level. The underlying `commitAndPush` does NOT yet accept
 * `suppressAudit` (the locked Plan 12-01 surface only added it to `deleteFile`)
 * — so the create-half still emits a `git_commit_pushed` row. Documented in
 * 12-02-SUMMARY as a Plan 12-01 follow-up; the rename row is the canonical
 * carrier of the logical event regardless.
 *
 * Decisions covered: D-02, D-06, D-09, D-16, D-17, D-18, D-NEW-12-A.
 */

import { publicErrorDetail } from '@/lib/http-errors';
import { hasGitHubToken } from '@/lib/github-tokens';
import { NextResponse, type NextRequest } from 'next/server';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Project from '@/models/Project';
import {
  commitAndPush,
  deleteFile,
  ConflictMarkersPresentError,
  RemoteDivergedError,
  makeGitHubClient,
} from '@/lib/github/write';
import { getOrFetchBlob } from '@/lib/github/cache';
import { recordAudit } from '@/lib/audit';
import { withFreshToken, checkRepoAccess } from '@/lib/github-app';
import { encryptToken } from '@/lib/encryption';
import { getCachedAccess, refreshAccess } from '@/lib/github/access-cache';
import type { AccountDocument } from '@/models/Account';
import type { ProjectDocument } from '@/models/Project';
import mongoose from 'mongoose';
import { isSafeRepoPath } from '@/lib/github/repo-name';
import { BYTES, TEXT, hasForbiddenCharacters, tooLongMessage, utf8Bytes } from '@/lib/limits';

// ─────────────────────────────────────────────────────────────────────────────
// Shared validation helper
// ─────────────────────────────────────────────────────────────────────────────

type ValidateOk = {
  ok: true;
  project: ProjectDocument & { _id: mongoose.Types.ObjectId };
  repo: { owner: string; name: string; default_branch: string };
};
type ValidateErr = { ok: false; error: NextResponse };

/**
 * Validates: connectDB → project exists → v2 mode → user has OAuth token →
 * user has live repo access (via short-TTL access-cache). Returns the
 * resolved project + repo on success, or a pre-built NextResponse on failure.
 *
 * Mirrors `/repo/structure` shape so write routes share the same auth/
 * project-mode/repo-access guarantees as the read routes.
 */
async function validateProjectAndRepo(
  ctx: { params: Promise<Record<string, string>> },
  user: AccountDocument,
): Promise<ValidateOk | ValidateErr> {
  const { id } = await ctx.params;
  // A malformed id would throw a CastError in findById: it names no project.
  if (!mongoose.isObjectIdOrHexString(id)) {
    return { ok: false, error: NextResponse.json({ error: 'project_not_found' }, { status: 404 }) };
  }
  await connectDB();

  const project = await Project.findById(id);
  if (!project) {
    return { ok: false, error: NextResponse.json({ error: 'project_not_found' }, { status: 404 }) };
  }
  if (!project.github_repos || project.github_repos.length !== 1) {
    return { ok: false, error: NextResponse.json({ error: 'not_v2_mode' }, { status: 412 }) };
  }
  if (!(await hasGitHubToken(user))) {
    return { ok: false, error: NextResponse.json({ error: 'no_github_token' }, { status: 401 }) };
  }

  const repo = project.github_repos[0];
  const account_id = user._id as mongoose.Types.ObjectId;

  // Repo-access check via short-TTL cache (mirrors /repo/structure pattern).
  // #28: GitHub OAuth refresh failure surfaces as session_expired.
  const cachedAccess = getCachedAccess(account_id, repo.owner, repo.name);
  if (cachedAccess !== null) {
    if (!cachedAccess.access) {
      return { ok: false, error: NextResponse.json({ error: 'no_repo_access' }, { status: 403 }) };
    }
  } else {
    try {
      const accessCheck = await withFreshToken(user, async (accessToken) => {
        return await checkRepoAccess(accessToken, repo.owner, repo.name);
      });
      refreshAccess(account_id, repo.owner, repo.name, accessCheck);
      if (!accessCheck.access) {
        return { ok: false, error: NextResponse.json({ error: 'no_repo_access' }, { status: 403 }) };
      }
    } catch (err) {
      const e = err as Error;
      if (e.message?.includes('GitHub OAuth refresh failed')) {
        return { ok: false, error: NextResponse.json({ error: 'session_expired' }, { status: 401 }) };
      }
      throw err;
    }
  }

  return { ok: true, project: project as ValidateOk['project'], repo };
}

/**
 * Builds GitHub blob web-URL for response (`htmlUrl`) so clients can deep-link
 * the freshly-committed file. We construct rather than rely on Contents-API
 * `html_url` because the lib-gate returns a minimal `{ commit_sha, content_sha }`
 * shape — keeping the lib pure of UI-facing URL concerns.
 */
function buildBlobHtmlUrl(repo: { owner: string; name: string }, branch: string, path: string): string {
  return `https://github.com/${repo.owner}/${repo.name}/blob/${branch}/${path
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`;
}

/**
 * Safe JSON body parser. Returns null on parse error so callers return 400.
 */
async function readJsonBody(req: NextRequest): Promise<Record<string, unknown> | null> {
  try {
    return (await req.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Input limits (lib/limits.ts). The same path rules as GET /repo/file and
// /repo/merge: a relative path with no dot segments, backslashes or control
// characters, at most TEXT.repoPath characters (isSafeRepoPath). Any file type
// may be written, as before: a member with push access may create or rename
// `query.sql` or `.gitkeep`; only opening a file in the editor is limited to
// the types it handles (GET /repo/file).
// ─────────────────────────────────────────────────────────────────────────────

/** A git object id: 40 lowercase hex (SHA-1), or 64 for a SHA-256 repository. */
const GIT_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/** Null when `path` names a file this route may write, else the refusal. */
function pathRefusal(path: string): NextResponse | null {
  if (!isSafeRepoPath(path) || path === '') {
    return NextResponse.json({ error: 'invalid_path' }, { status: 400 });
  }
  return null;
}

/**
 * Null when the commit message may be sent, else the refusal: at most
 * TEXT.commitMessage characters, several lines allowed (\n, \r, \t), no
 * other control, direction or zero-width characters.
 */
function messageRefusal(message: unknown): NextResponse | null {
  if (message === undefined) return null;
  if (typeof message !== 'string') return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  if (message.length > TEXT.commitMessage) {
    return NextResponse.json({ error: tooLongMessage('Commit message', TEXT.commitMessage) }, { status: 400 });
  }
  if (hasForbiddenCharacters(message.replace(/[\n\r\t]/g, ''))) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  return null;
}

/** Null when the content fits what the editor can read back (BYTES.repoFile, UTF-8). */
function contentRefusal(content: string): NextResponse | null {
  return utf8Bytes(content) > BYTES.repoFile
    ? NextResponse.json({ error: 'payload_too_large' }, { status: 413 })
    : null;
}

/** A message the server writes itself (from a path) kept within TEXT.commitMessage. */
function clipMessage(message: string): string {
  return message.length > TEXT.commitMessage ? message.slice(0, TEXT.commitMessage) : message;
}

// ─────────────────────────────────────────────────────────────────────────────
// PUT — update existing file
// ─────────────────────────────────────────────────────────────────────────────

export const PUT = withAuth(async (req, ctx, user) => {
  const v = await validateProjectAndRepo(ctx, user);
  if (!v.ok) return v.error;
  const { repo } = v;

  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  const path = typeof body.path === 'string' ? body.path : null;
  const content = typeof body.content === 'string' ? body.content : null;
  const sha = typeof body.sha === 'string' ? body.sha : null;
  if (!path || content === null || !sha || !GIT_SHA.test(sha)) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  const refused = pathRefusal(path) ?? messageRefusal(body.message) ?? contentRefusal(content);
  if (refused) return refused;
  const message =
    typeof body.message === 'string' && body.message.length > 0
      ? body.message
      : clipMessage(`docs(${path}): update via team-sync`);

  try {
    const result = await withFreshToken(user, async (accessToken) => {
      const octokit = makeGitHubClient(encryptToken(accessToken));
      return await commitAndPush({
        owner: repo.owner,
        name: repo.name,
        path,
        content,
        message,
        branch: repo.default_branch,
        sha,
        octokit,
        account: user,
      });
    });
    return NextResponse.json({
      sha: result.commit_sha,
      content_sha: result.content_sha,
      htmlUrl: buildBlobHtmlUrl(repo, repo.default_branch, path),
    });
  } catch (err) {
    return mapWriteError(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// POST — create new file
// ─────────────────────────────────────────────────────────────────────────────

export const POST = withAuth(async (req, ctx, user) => {
  const v = await validateProjectAndRepo(ctx, user);
  if (!v.ok) return v.error;
  const { repo } = v;

  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  const path = typeof body.path === 'string' ? body.path : null;
  const content = typeof body.content === 'string' ? body.content : null;
  if (!path || content === null) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  const refused = pathRefusal(path) ?? messageRefusal(body.message) ?? contentRefusal(content);
  if (refused) return refused;
  const message =
    typeof body.message === 'string' && body.message.length > 0
      ? body.message
      : clipMessage(`docs(${path}): create via team-sync`);

  try {
    const result = await withFreshToken(user, async (accessToken) => {
      const octokit = makeGitHubClient(encryptToken(accessToken));
      return await commitAndPush({
        owner: repo.owner,
        name: repo.name,
        path,
        content,
        message,
        branch: repo.default_branch,
        // sha omitted → create-new-file semantics (Contents API)
        octokit,
        account: user,
      });
    });
    return NextResponse.json({
      sha: result.commit_sha,
      content_sha: result.content_sha,
      htmlUrl: buildBlobHtmlUrl(repo, repo.default_branch, path),
    });
  } catch (err) {
    return mapWriteError(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PATCH — rename (D-NEW-12-A: single audit per logical rename)
// ─────────────────────────────────────────────────────────────────────────────

export const PATCH = withAuth(async (req, ctx, user) => {
  const v = await validateProjectAndRepo(ctx, user);
  if (!v.ok) return v.error;
  const { repo } = v;

  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  const old_path = typeof body.old_path === 'string' ? body.old_path : null;
  const new_path = typeof body.new_path === 'string' ? body.new_path : null;
  if (!old_path || !new_path) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  if (old_path === new_path) {
    return NextResponse.json({ error: 'invalid_body', detail: 'old_path === new_path' }, { status: 400 });
  }
  const refused = pathRefusal(old_path) ?? pathRefusal(new_path) ?? messageRefusal(body.message);
  if (refused) return refused;
  const message =
    typeof body.message === 'string' && body.message.length > 0
      ? body.message
      : clipMessage(`docs(${new_path}): rename from ${old_path} via team-sync`);

  const account_id = user._id as mongoose.Types.ObjectId;

  // Step 1: read current content + sha for the old path. Use the Phase 11
  // cache layer so we benefit from any pre-warmed blob. withFreshToken wrap
  // handles transparent token refresh.
  let oldContent: string;
  let oldSha: string;
  try {
    const blob = await withFreshToken(user, async (accessToken) => {
      return await getOrFetchBlob({
        encryptedToken: encryptToken(accessToken),
        account_id,
        owner: repo.owner,
        name: repo.name,
        path: old_path,
        ref: repo.default_branch,
      });
    });
    oldContent = blob.content;
    oldSha = blob.sha;
  } catch (err) {
    const e = err as Error;
    if (e.name === 'NotFoundError') {
      return NextResponse.json({ error: 'file_not_found', detail: old_path }, { status: 404 });
    }
    if (e.name === 'ForbiddenError') {
      return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
    }
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    throw err;
  }

  // Step 2: create the new file at new_path with the existing content.
  // Plan 12-01 contract note: `commitAndPush` does NOT yet accept
  // `suppressAudit`. The create-half's `git_commit_pushed` audit therefore
  // still fires; the route-level `git_rename` row below is the canonical
  // logical event. Tracked in 12-02-SUMMARY as a Plan 12-01 follow-up.
  let newCommitSha: string;
  try {
    const created = await withFreshToken(user, async (accessToken) => {
      const octokit = makeGitHubClient(encryptToken(accessToken));
      return await commitAndPush({
        owner: repo.owner,
        name: repo.name,
        path: new_path,
        content: oldContent,
        message,
        branch: repo.default_branch,
        // sha omitted → create-new-file semantics
        octokit,
        account: user,
      });
    });
    newCommitSha = created.commit_sha;
  } catch (err) {
    return mapWriteError(err);
  }

  // Step 3: delete the old file with `suppressAudit: true` (D-NEW-12-A —
  // route emits the single `git_rename` row in step 4).
  try {
    await withFreshToken(user, async (accessToken) => {
      const octokit = makeGitHubClient(encryptToken(accessToken));
      return await deleteFile({
        owner: repo.owner,
        name: repo.name,
        path: old_path,
        sha: oldSha,
        message: clipMessage(`chore(team-sync): rename ${old_path} → ${new_path} (delete-of-old)`),
        branch: repo.default_branch,
        octokit,
        account: user,
        suppressAudit: true,
      });
    });
  } catch (err) {
    // Step 3 failed AFTER step 2 succeeded — partial rename. Don't emit the
    // `git_rename` row (the rename wasn't logically complete); instead emit
    // a single `git_commit_pushed` representing the create-half so the
    // operator has a clean record to reconcile against. Return 500 with a
    // descriptive detail so the client can show "manual cleanup needed".
    const e = err as Error;
    await recordAudit({
      account_id,
      action: 'git_commit_pushed',
      repo: { owner: repo.owner, name: repo.name },
      target_path: new_path,
      branch: repo.default_branch,
      sha: newCommitSha,
      success: true,
      commit_message: message,
      error_message: `rename-partial: delete-of-old failed: ${e.message ?? String(err)}`,
    });
    return NextResponse.json(
      {
        error: 'rename_partial',
        detail: `New file created at ${new_path} but original delete at ${old_path} failed; manual cleanup may be needed.`,
        new_sha: newCommitSha,
      },
      { status: 500 },
    );
  }

  // Step 4: emit the single route-level `git_rename` audit (D-NEW-12-A).
  await recordAudit({
    account_id,
    action: 'git_rename',
    repo: { owner: repo.owner, name: repo.name },
    target_path: new_path, // canonical destination
    from_path: old_path,    // D-NEW-12-A source path
    branch: repo.default_branch,
    sha: newCommitSha,
    success: true,
    commit_message: message,
  });

  return NextResponse.json({
    sha: newCommitSha,
    htmlUrl: buildBlobHtmlUrl(repo, repo.default_branch, new_path),
    renamed_from: old_path,
    renamed_to: new_path,
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// DELETE — delete existing file
// ─────────────────────────────────────────────────────────────────────────────

export const DELETE = withAuth(async (req, ctx, user) => {
  const v = await validateProjectAndRepo(ctx, user);
  if (!v.ok) return v.error;
  const { repo } = v;

  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  const path = typeof body.path === 'string' ? body.path : null;
  const sha = typeof body.sha === 'string' ? body.sha : null;
  if (!path || !sha || !GIT_SHA.test(sha)) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  const refused = pathRefusal(path);
  if (refused) return refused;
  const message = clipMessage(`docs(${path}): delete via team-sync`);

  try {
    const result = await withFreshToken(user, async (accessToken) => {
      const octokit = makeGitHubClient(encryptToken(accessToken));
      return await deleteFile({
        owner: repo.owner,
        name: repo.name,
        path,
        sha,
        message,
        branch: repo.default_branch,
        octokit,
        account: user,
        // suppressAudit OMITTED → default `git_file_deleted` audit fires
      });
    });
    return NextResponse.json({ sha: result.commit_sha, deleted: true });
  } catch (err) {
    const e = err as Error;
    if (e.name === 'NotFoundError' || /not.?found/i.test(e.message ?? '')) {
      return NextResponse.json({ error: 'file_not_found' }, { status: 404 });
    }
    if (e.name === 'ForbiddenError') {
      return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
    }
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    return NextResponse.json(
      { error: 'delete_failed', detail: publicErrorDetail(err, '/api/projects/[id]/repo/file/write') },
      { status: 500 },
    );
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Shared write-error mapper (PUT / POST / PATCH create-half)
// ─────────────────────────────────────────────────────────────────────────────

function mapWriteError(err: unknown): NextResponse {
  if (err instanceof ConflictMarkersPresentError) {
    return NextResponse.json(
      { error: 'conflict_markers_present', path: err.path },
      { status: 422 },
    );
  }
  if (err instanceof RemoteDivergedError) {
    return NextResponse.json(
      { conflict: true, remote_sha: err.remoteSha },
      { status: 409 },
    );
  }
  const e = err as Error;
  if (e?.name === 'ForbiddenError') {
    return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
  }
  if (e?.message?.includes('GitHub OAuth refresh failed')) {
    return NextResponse.json({ error: 'session_expired' }, { status: 401 });
  }
  return NextResponse.json(
    { error: 'write_failed', detail: publicErrorDetail(err, '/api/projects/[id]/repo/file/write') },
    { status: 500 },
  );
}
