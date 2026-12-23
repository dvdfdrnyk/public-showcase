/**
 * POST /api/projects/[id]/repo/merge — v2 write-path explicit-consent
 * auto-pull-merge endpoint.
 *
 * Triggered by the RemoteDivergedModal (D-06): user clicks "pull and merge",
 * the client posts their edited content + the ancestor content + the ancestor
 * sha; the server runs a three-way diff via `pullAndMerge` (Plan 12-01) and
 * either:
 *   - emits two commits (user CONTENT + bot MERGE per D-07) on a clean merge
 *     and returns `{status:'merged', sha, content_sha, merged_content, htmlUrl,
 *     hadConflicts:false}` (`sha` = merge commit, `content_sha` = merged
 *     file's blob sha); or
 *   - returns the marker-annotated content WITHOUT committing on text
 *     conflicts → `{status:'conflicts_present', merged_content, hadConflicts:true,
 *     conflict_count}` with HTTP 200 (the API call succeeded; the *result*
 *     describes a still-conflicted state for the client to render).
 *
 * Request body:
 *   {
 *     path: string,
 *     local_content: string,      // user's edited content (head)
 *     ancestor_content: string,   // content at the sha the user started from
 *     base_sha: string,           // sha of ancestor_content
 *     message?: string,           // optional commit message override
 *   }
 *
 * Pre-flight: `containsConflictMarkers(local_content)` — if the user's
 * submitted content already carries `<<<<<<<` / `=======` / `>>>>>>>` markers,
 * reject with 422 BEFORE calling pullAndMerge (D-09). Symmetric guard with the
 * /repo/file/write PUT handler.
 *
 * Error paths mirror /repo/file/write: 400 invalid_body, 401 (auth /
 * no_github_token / session_expired), 403 no_repo_access, 404 project_not_found,
 * 412 not_v2_mode, 422 conflict_markers_present, 500 merge_failed.
 *
 * Decisions covered: D-02, D-06, D-07, D-08, D-09, RESEARCH Q5.
 */

import { publicErrorDetail } from '@/lib/http-errors';
import { hasGitHubToken } from '@/lib/github-tokens';
import { NextResponse, type NextRequest } from 'next/server';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Project from '@/models/Project';
import { pullAndMerge, makeGitHubClient } from '@/lib/github/write';
import { withFreshToken, checkRepoAccess } from '@/lib/github-app';
import { encryptToken } from '@/lib/encryption';
import { refreshAccess } from '@/lib/github/access-cache';
import { isAllowedFile } from '@/lib/github/profile-schemas';
import type { AccountDocument } from '@/models/Account';
import mongoose from 'mongoose';
import { isSafeRepoPath } from '@/lib/github/repo-name';
import { BYTES, TEXT, hasForbiddenCharacters, tooLongMessage, utf8Bytes } from '@/lib/limits';

// ─────────────────────────────────────────────────────────────────────────────
// Conflict-marker pre-flight (D-09 + RESEARCH Q6)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Returns true iff `content` contains any standard git conflict markers
 * (`<<<<<<<`, `=======`, `>>>>>>>` at start of a line, followed by whitespace
 * or EOL). Mirrors the internal `scanForConflictMarkers` predicate in
 * `@/lib/github/write` so the route can pre-flight WITHOUT side-effecting a
 * `commitAndPush` call just to trigger the throw.
 *
 * Inlined here (vs. importing from `write.ts`) because `write.ts` keeps its
 * scanner internal — adding an export would require touching the Plan 12-01
 * surface, which is locked. Same regex; if `write.ts` ever exports the helper,
 * this can be removed in favor of the import.
 */
const CONFLICT_MARKER_RE = /^(<{7}|={7}|>{7})(\s|$)/m;
function containsConflictMarkers(content: string): boolean {
  return CONFLICT_MARKER_RE.test(content);
}

// ─────────────────────────────────────────────────────────────────────────────
// Body validator
// ─────────────────────────────────────────────────────────────────────────────

async function readJsonBody(req: NextRequest): Promise<Record<string, unknown> | null> {
  try {
    return (await req.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function buildBlobHtmlUrl(owner: string, name: string, branch: string, path: string): string {
  return `https://github.com/${owner}/${name}/blob/${branch}/${path
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Handler
// ─────────────────────────────────────────────────────────────────────────────

const MAX_COMMIT_MESSAGE = TEXT.commitMessage;
/** A git object id: 40 lowercase hex (SHA-1), or 64 for a SHA-256 repository. */
const GIT_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

export const POST = withAuth(async (req, ctx, user) => {
  const { id } = await ctx.params;
  // A malformed id would throw a CastError in findById: it names no project.
  if (!mongoose.isObjectIdOrHexString(id)) {
    return NextResponse.json({ error: 'project_not_found' }, { status: 404 });
  }
  await connectDB();

  const project = await Project.findById(id).lean();
  if (!project) {
    return NextResponse.json({ error: 'project_not_found' }, { status: 404 });
  }
  if (!project.github_repos || project.github_repos.length !== 1) {
    return NextResponse.json({ error: 'not_v2_mode' }, { status: 412 });
  }
  if (!(await hasGitHubToken(user))) {
    return NextResponse.json({ error: 'no_github_token' }, { status: 401 });
  }

  const repo = project.github_repos[0];
  const account_id = user._id as mongoose.Types.ObjectId;

  // Body parse + validate.
  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  const path = typeof body.path === 'string' ? body.path : null;
  const local_content = typeof body.local_content === 'string' ? body.local_content : null;
  const ancestor_content =
    typeof body.ancestor_content === 'string' ? body.ancestor_content : null;
  const base_sha = typeof body.base_sha === 'string' ? body.base_sha : null;
  if (!path || local_content === null || ancestor_content === null || !base_sha || !GIT_SHA.test(base_sha)) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  // Same path rules as GET /repo/file: no traversal, no absolute path, and only
  // the file types the editor handles; isSafeRepoPath adds the length cap
  // (TEXT.repoPath) and refuses backslashes and control characters. The merge
  // commit is pushed by the App.
  if (path.includes('..') || path.startsWith('/') || !isSafeRepoPath(path)) {
    return NextResponse.json({ error: 'invalid_path' }, { status: 400 });
  }
  if (!isAllowedFile(path)) {
    return NextResponse.json({ error: 'unsupported_file_type' }, { status: 415 });
  }
  // The three-way merge's cost grows with its inputs: each side is at most what
  // the editor reads (BYTES.repoFile), checked before any merge work.
  if (utf8Bytes(local_content) > BYTES.repoFile || utf8Bytes(ancestor_content) > BYTES.repoFile) {
    return NextResponse.json({ error: 'payload_too_large' }, { status: 413 });
  }
  if (body.message !== undefined && typeof body.message !== 'string') {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  if (typeof body.message === 'string' && body.message.length > MAX_COMMIT_MESSAGE) {
    return NextResponse.json({ error: tooLongMessage('Commit message', MAX_COMMIT_MESSAGE) }, { status: 400 });
  }
  // Several lines are fine (\n, \r, \t); no other control, direction or zero-width characters.
  if (typeof body.message === 'string' && hasForbiddenCharacters(body.message.replace(/[\n\r\t]/g, ''))) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  const defaultMessage = `docs(${path}): update via team-sync`;
  const message =
    typeof body.message === 'string' && body.message.length > 0
      ? body.message
      : defaultMessage.slice(0, MAX_COMMIT_MESSAGE);

  // Pre-flight conflict-marker guard (D-09). Reject before any GitHub call.
  if (containsConflictMarkers(local_content)) {
    return NextResponse.json(
      { error: 'conflict_markers_present', path },
      { status: 422 },
    );
  }

  // Repo-access check. The merge's ref update is made with the GitHub App's
  // identity (lib/github/write.ts pullAndMerge), so like every route that has
  // the App write to a repo it needs the caller's own PUSH access, not just
  // read. A live check every time (the shared access cache doesn't record push).
  try {
    const accessCheck = await withFreshToken(user as AccountDocument, async (accessToken) => {
      return await checkRepoAccess(accessToken, repo.owner, repo.name);
    });
    refreshAccess(account_id, repo.owner, repo.name, accessCheck);
    if (!accessCheck.access) {
      return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
    }
    if (!accessCheck.can_push) {
      return NextResponse.json({ error: 'no_push_access' }, { status: 403 });
    }
  } catch (err) {
    const e = err as Error;
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    throw err;
  }

  // Delegate to the lib gate. pullAndMerge handles BOTH outcomes (clean merge
  // → two commits via Git Data API; conflict → marker-annotated content +
  // text_conflict_unresolved audit) and emits its own audit rows; no
  // additional audit at the route level.
  try {
    const result = await withFreshToken(user as AccountDocument, async (accessToken) => {
      const octokit = makeGitHubClient(encryptToken(accessToken));
      return await pullAndMerge({
        owner: repo.owner,
        name: repo.name,
        path,
        branch: repo.default_branch,
        userContent: local_content,
        ancestorContent: ancestor_content,
        ancestorSha: base_sha,
        message,
        octokit,
        account: user as AccountDocument,
      });
    });

    if (result.status === 'merged') {
      // Clean three-way merge succeeded (D-07 — two commits already landed).
      return NextResponse.json({
        status: 'merged',
        sha: result.mergeCommitSha ?? null,
        // The merged file as committed, and its BLOB sha: the editor loads the
        // merged text and sends this sha with its next save (not the commit sha).
        content_sha: result.mergedBlobSha ?? null,
        merged_content: result.mergedContent ?? null,
        htmlUrl: buildBlobHtmlUrl(repo.owner, repo.name, repo.default_branch, path),
        hadConflicts: false,
        // commit_message is the user CONTENT commit's message; the bot MERGE
        // commit always carries the locked D-08 message (set by the lib).
        commit_message: message,
      });
    }

    // status === 'conflict' — pullAndMerge returned marked content WITHOUT
    // committing. The API call itself succeeded; HTTP 200 carries the
    // not-yet-resolved state for the client to render in the editor.
    return NextResponse.json({
      status: 'conflicts_present',
      sha: null,
      merged_content: result.mergedContent ?? local_content,
      hadConflicts: true,
      conflict_count: result.conflictCount ?? 0,
    });
  } catch (err) {
    const e = err as Error;
    if (e?.name === 'ForbiddenError') {
      return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
    }
    if (e?.message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    return NextResponse.json(
      { error: 'merge_failed', detail: publicErrorDetail(err, '/api/projects/[id]/repo/merge') },
      { status: 500 },
    );
  }
});
