/**
 * GitHub write-side lib — the centralized write-path gate for Phase 12
 * (CONTEXT D-02, D-04, D-07, D-08, D-09, D-17, D-22, D-NEW-12-A; RESEARCH
 * Q4, Q5, Q6, Q11, Q12, Q14).
 *
 * **lib-gate pattern (PATTERNS §2):** every Phase 12 API route handler MUST
 * call into this module for GitHub write access — no route ever calls
 * Octokit.rest.repos.* or octokit.rest.git.* directly. Mirrors the read-side
 * lib-gate established by `client.ts` + `cache.ts` in Phase 11.
 *
 * **Dual-Octokit pattern (RESEARCH Q11):**
 *   - User OAuth token (`makeGitHubClient(encryptedToken)`) → CONTENT commits
 *     (`commitAndPush`, deleteFile) so the commit author is the actual user.
 *   - GitHub App installation token (`getInstallationOctokit()`) → MERGE
 *     commits emitted by `pullAndMerge` clean path (D-07), authored by the
 *     `team-sync[bot]` identity (TEAM_SYNC_BOT_AUTHOR).
 *
 * **Three-way merge (D-07 + RESEARCH Q5):** `pullAndMerge` does server-side
 * 3-way merge via `node-diff3@^3.2.0`. Clean merge → two commits via the Git
 * Data API (CONTENT by user + MERGE by bot). Unclean → returns marked content
 * (`<<<<<<<` / `=======` / `>>>>>>>`) WITHOUT committing; emits
 * `text_conflict_unresolved` audit.
 *
 * **Conflict-marker guard (D-09 + RESEARCH Q6):** `commitAndPush` scans
 * incoming content for `^(<{7}|={7}|>{7})(\s|$)` and throws
 * `ConflictMarkersPresentError` BEFORE any GitHub call. Prevents accidentally
 * committing merge artifacts.
 *
 * **D-NEW-12-A:** `deleteFile` accepts `suppressAudit?: boolean`. The rename
 * route handler uses this to avoid duplicate audit rows for a logical rename
 * (one `git_rename` row instead of separate `git_file_deleted` + new commit).
 *
 * **Cache invalidation (D-04):** `commitAndPush` + `deleteFile` invalidate the
 * Phase 11 RepoCache row for the touched path on success (expires_at = now).
 * Subsequent /repo/structure reads will re-fetch from GitHub.
 */

import { Octokit } from '@octokit/rest';
import { diff3Merge } from 'node-diff3';
import { connectDB } from '@/lib/db';
import RepoCache from '@/models/RepoCache';
import { recordAudit } from '@/lib/audit';
import { makeGitHubClient } from './client';
import { getInstallationOctokit } from '@/lib/github-app';
import type { AccountDocument } from '@/models/Account';

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Bot identity for MERGE commits + DIGEST commits (RESEARCH Q14).
 * The `email` matches the App's bot email; GitHub displays commits as
 * "team-sync[bot]" because the underlying installation auth signs them.
 */
export const TEAM_SYNC_BOT_AUTHOR = {
  name: 'team-sync',
  email: 'noreply@teamsync.example.com',
  githubLogin: 'teamsync-app[bot]',
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// Error classes
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Thrown when incoming content for commit contains standard git conflict
 * markers (D-09 + RESEARCH Q6). Always pre-flight; never write conflict
 * artifacts to GitHub.
 */
export class ConflictMarkersPresentError extends Error {
  constructor(public readonly path: string) {
    super(`Conflict markers present in content for ${path}; refusing to commit.`);
    this.name = 'ConflictMarkersPresentError';
  }
}

/**
 * Thrown by `commitAndPush` when the remote sha differs from the expected
 * base sha — the file moved under the user's feet. Routes catch this and
 * surface a "remote changed; pull to merge" prompt; users then go through
 * `pullAndMerge`.
 */
export class RemoteDivergedError extends Error {
  constructor(public readonly path: string, public readonly remoteSha: string) {
    super(`Remote sha for ${path} diverged (now ${remoteSha}); pull + merge before pushing.`);
    this.name = 'RemoteDivergedError';
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Internal helpers
// ─────────────────────────────────────────────────────────────────────────────

const CONFLICT_MARKER_RE = /^(<{7}|={7}|>{7})(\s|$)/m;

function scanForConflictMarkers(content: string, path: string): void {
  if (CONFLICT_MARKER_RE.test(content)) {
    throw new ConflictMarkersPresentError(path);
  }
}

/**
 * Set `expires_at` to now on the matching RepoCache row so the next read
 * forces a fresh GitHub fetch. Non-fatal — write succeeds even if cache
 * invalidation fails (best-effort consistency).
 */
async function invalidateCacheRow(args: {
  owner: string;
  name: string;
  path: string;
  ref: string;
}): Promise<void> {
  try {
    await connectDB();
    await RepoCache.updateOne(
      { repo_owner: args.owner, repo_name: args.name, path: args.path, ref: args.ref },
      { $set: { expires_at: new Date() } },
    );
  } catch {
    // best-effort
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// commitAndPush
// ─────────────────────────────────────────────────────────────────────────────

export interface CommitAndPushArgs {
  owner: string;
  name: string;
  path: string;
  content: string;
  message: string;
  branch?: string;
  /** If provided, sent as `sha` parameter to GitHub Contents API — required
   *  for in-place updates. Omit for new-file creates. */
  sha?: string;
  /** User Octokit instance (from makeGitHubClient) — content commits are
   *  user-authored, not bot-authored. */
  octokit: Octokit;
  /** Account for audit attribution. */
  account: AccountDocument;
}

export interface CommitAndPushResult {
  commit_sha: string;
  content_sha: string;
}

/**
 * Single-file create-or-update via Contents API (RESEARCH Q4).
 *
 * Returns `{ commit_sha, content_sha }` on success.
 *
 * Behavior:
 *   1. Pre-flight `scanForConflictMarkers` — throws if found.
 *   2. PUT `/repos/{owner}/{name}/contents/{path}` with base64-encoded content
 *      + optional sha for updates.
 *   3. On success: invalidate Phase 11 RepoCache row; emit
 *      `git_commit_pushed` audit (D-22).
 *   4. On 409 / `sha doesn't match` → throw `RemoteDivergedError`.
 */
export async function commitAndPush(
  args: CommitAndPushArgs,
): Promise<CommitAndPushResult> {
  scanForConflictMarkers(args.content, args.path);

  const branch = args.branch ?? 'main';

  let res;
  try {
    res = await args.octokit.request('PUT /repos/{owner}/{repo}/contents/{path}', {
      owner: args.owner,
      repo: args.name,
      path: args.path,
      message: args.message,
      content: Buffer.from(args.content, 'utf8').toString('base64'),
      branch,
      sha: args.sha,
    });
  } catch (err) {
    const status = (err as { status?: number } | undefined)?.status;
    const msg = err instanceof Error ? err.message : String(err);
    if (status === 409 || /sha.*(?:doesn'?t match|mismatch|out.?of.?date)/i.test(msg)) {
      throw new RemoteDivergedError(args.path, args.sha ?? '');
    }
    throw err;
  }

  const data = res.data as {
    commit?: { sha?: string };
    content?: { sha?: string };
  };
  const commit_sha = data.commit?.sha ?? '';
  const content_sha = data.content?.sha ?? '';

  await invalidateCacheRow({
    owner: args.owner,
    name: args.name,
    path: args.path,
    ref: branch,
  });

  await recordAudit({
    account_id: args.account._id as import('mongoose').Types.ObjectId,
    action: 'git_commit_pushed',
    repo: { owner: args.owner, name: args.name },
    target_path: args.path,
    branch,
    sha: commit_sha,
    success: true,
    commit_message: args.message,
  });

  return { commit_sha, content_sha };
}

// ─────────────────────────────────────────────────────────────────────────────
// pullAndMerge
// ─────────────────────────────────────────────────────────────────────────────

export interface PullAndMergeArgs {
  owner: string;
  name: string;
  path: string;
  branch?: string;
  /** User's edited content (their "head" in 3-way merge terms). */
  userContent: string;
  /** Content of the file at the sha the user STARTED editing from (the
   *  3-way ancestor). */
  ancestorContent: string;
  /** Expected base sha — the BLOB sha of `ancestorContent` (what the Contents
   *  API reported when the user opened / last saved the file). Used to find
   *  the commit the user started from, which parents their CONTENT commit. */
  ancestorSha: string;
  /** Message for the user's CONTENT commit. Defaults to
   *  `docs({path}): update via team-sync`. The bot MERGE commit always uses
   *  the D-08 message. */
  message?: string;
  /** Account for audit attribution. */
  account: AccountDocument;
  /** User Octokit (for the CONTENT commit). */
  octokit: Octokit;
}

export interface PullAndMergeResult {
  status: 'merged' | 'conflict';
  /** When status === 'conflict': the proposed merged content with markers.
   *  When status === 'merged': the merged content that was committed. */
  mergedContent?: string;
  /** When status === 'merged': the sha the branch now points at (the bot
   *  MERGE commit, D-07). */
  mergeCommitSha?: string;
  /** When status === 'merged': the BLOB sha of the merged file — the `sha`
   *  the next Contents-API update of this path must send. */
  mergedBlobSha?: string;
  conflictCount?: number;
}

/** How many of the newest commits touching the path are checked when looking
 *  for the commit the user started editing from. */
const BASE_COMMIT_SEARCH_LIMIT = 10;

/**
 * Find the commit the user started editing from: the newest commit on the
 * branch (at `headSha`) that touched `path` and left it at `ancestorBlobSha`.
 * Returns null when it isn't within the newest BASE_COMMIT_SEARCH_LIMIT
 * commits for the path, or when the lookup fails.
 */
async function findBaseCommit(args: {
  octokit: Octokit;
  owner: string;
  name: string;
  path: string;
  headSha: string;
  ancestorBlobSha: string;
}): Promise<{ sha: string; treeSha: string } | null> {
  let commits: Array<{ sha?: string; commit?: { tree?: { sha?: string } } }>;
  try {
    const res = await args.octokit.request('GET /repos/{owner}/{repo}/commits', {
      owner: args.owner,
      repo: args.name,
      sha: args.headSha,
      path: args.path,
      per_page: BASE_COMMIT_SEARCH_LIMIT,
    });
    commits = res.data as typeof commits;
  } catch {
    return null;
  }
  for (const c of commits.slice(0, BASE_COMMIT_SEARCH_LIMIT)) {
    const treeSha = c.commit?.tree?.sha;
    if (!c.sha || !treeSha) continue;
    try {
      const f = await args.octokit.request('GET /repos/{owner}/{repo}/contents/{path}', {
        owner: args.owner,
        repo: args.name,
        path: args.path,
        ref: c.sha,
      });
      if ((f.data as { sha?: string }).sha === args.ancestorBlobSha) {
        return { sha: c.sha, treeSha };
      }
    } catch {
      // Path absent at this commit (e.g. deleted then re-added) — keep looking.
    }
  }
  return null;
}

/** Create a blob for `content` and a tree that is `baseTreeSha` with `path`
 *  pointing at it. Returns `{ blobSha, treeSha }`. */
async function writeFileTree(args: {
  octokit: Octokit;
  owner: string;
  name: string;
  path: string;
  baseTreeSha: string;
  content: string;
}): Promise<{ blobSha: string; treeSha: string }> {
  const blob = await args.octokit.request('POST /repos/{owner}/{repo}/git/blobs', {
    owner: args.owner,
    repo: args.name,
    content: Buffer.from(args.content, 'utf8').toString('base64'),
    encoding: 'base64',
  });
  const blobSha = (blob.data as { sha?: string }).sha;
  if (!blobSha) throw new Error('Could not create blob');
  const tree = await args.octokit.request('POST /repos/{owner}/{repo}/git/trees', {
    owner: args.owner,
    repo: args.name,
    base_tree: args.baseTreeSha,
    tree: [{ path: args.path, mode: '100644', type: 'blob', sha: blobSha }],
  });
  const treeSha = (tree.data as { sha?: string }).sha;
  if (!treeSha) throw new Error('Could not produce new tree sha');
  return { blobSha, treeSha };
}

/**
 * Server-side three-way merge of user content against current remote content
 * via `node-diff3` (RESEARCH Q5).
 *
 * Behavior:
 *   1. Resolve the branch head, then fetch the remote content at that commit
 *      (so the content merged against is exactly the merge's remote parent).
 *   2. Run `diff3Merge(userContent, ancestorContent, remoteContent)`.
 *   3. Clean → emit two commits via Git Data API (D-07):
 *        a. user CONTENT commit (user Octokit): the user's content on top of
 *           the commit they started from (found by `ancestorSha`);
 *        b. bot MERGE commit: the MERGED content (remote head's tree with the
 *           merged file), parents = [CONTENT commit, remote head].
 *      The branch is moved to the MERGE commit. If the starting commit can't
 *      be found, the CONTENT commit is skipped and the bot commits the merged
 *      content with the remote head as its only parent — remote edits are
 *      never dropped either way. Returns `status: 'merged'` +
 *      `mergeCommitSha` + `mergedBlobSha` + `mergedContent`.
 *   4. Unclean → return marked content WITHOUT committing. Emit
 *      `text_conflict_unresolved` audit (D-09 + D-22). Returns
 *      `status: 'conflict'` + `mergedContent`.
 */
export async function pullAndMerge(args: PullAndMergeArgs): Promise<PullAndMergeResult> {
  const branch = args.branch ?? 'main';

  // Resolve the branch head first: the remote content we merge against must be
  // the content at the commit that becomes the MERGE commit's remote parent.
  const refRes = await args.octokit.request('GET /repos/{owner}/{repo}/git/ref/heads/{branch}', {
    owner: args.owner,
    repo: args.name,
    branch,
  });
  const branchHeadSha = (refRes.data as { object?: { sha?: string } }).object?.sha;
  if (!branchHeadSha) {
    throw new Error(`Could not resolve branch head sha for ${branch}`);
  }

  // Fetch remote content + sha at the branch head
  const fileRes = await args.octokit.request('GET /repos/{owner}/{repo}/contents/{path}', {
    owner: args.owner,
    repo: args.name,
    path: args.path,
    ref: branchHeadSha,
  });
  const fileData = fileRes.data as { content?: string; sha?: string; encoding?: string };
  if (!fileData.sha) {
    // File deleted on remote since user started editing — treat as conflict.
    return { status: 'conflict', mergedContent: args.userContent, conflictCount: 1 };
  }
  const remoteContent = fileData.content
    ? Buffer.from(fileData.content, 'base64').toString('utf8')
    : '';

  // diff3Merge takes arrays of lines (or strings via the stringSeparator option).
  // We split on '\n' to operate line-by-line, then rejoin.
  const userLines = args.userContent.split('\n');
  const ancestorLines = args.ancestorContent.split('\n');
  const remoteLines = remoteContent.split('\n');

  const regions = diff3Merge(userLines, ancestorLines, remoteLines);

  let conflictCount = 0;
  const mergedLines: string[] = [];
  for (const region of regions) {
    if ('ok' in region && region.ok) {
      mergedLines.push(...region.ok);
    } else if ('conflict' in region && region.conflict) {
      conflictCount++;
      mergedLines.push('<<<<<<< yours');
      mergedLines.push(...region.conflict.a);
      mergedLines.push('=======');
      mergedLines.push(...region.conflict.b);
      mergedLines.push('>>>>>>> theirs');
    }
  }
  const mergedContent = mergedLines.join('\n');

  if (conflictCount > 0) {
    await recordAudit({
      account_id: args.account._id as import('mongoose').Types.ObjectId,
      action: 'text_conflict_unresolved',
      repo: { owner: args.owner, name: args.name },
      target_path: args.path,
      branch,
      success: true,
      conflict_count: conflictCount,
    });
    return { status: 'conflict', mergedContent, conflictCount };
  }

  // Clean merge — produce two commits via Git Data API (D-07).
  // Step 1: user CONTENT commit — the user's edit on top of the commit they
  // started from, authored by the user (user OAuth Octokit).
  const baseCommitRef = await findBaseCommit({
    octokit: args.octokit,
    owner: args.owner,
    name: args.name,
    path: args.path,
    headSha: branchHeadSha,
    ancestorBlobSha: args.ancestorSha,
  });
  let contentCommitSha: string | null = null;
  if (baseCommitRef) {
    const userTree = await writeFileTree({
      octokit: args.octokit,
      owner: args.owner,
      name: args.name,
      path: args.path,
      baseTreeSha: baseCommitRef.treeSha,
      content: args.userContent,
    });
    const contentCommit = await args.octokit.request('POST /repos/{owner}/{repo}/git/commits', {
      owner: args.owner,
      repo: args.name,
      message: args.message ?? `docs(${args.path}): update via team-sync`,
      tree: userTree.treeSha,
      parents: [baseCommitRef.sha],
    });
    contentCommitSha = (contentCommit.data as { sha?: string }).sha ?? null;
    if (!contentCommitSha) throw new Error('Could not create content commit');
  }

  // Step 2: the MERGED tree — the remote head's tree with the merged file.
  const headCommit = await args.octokit.request('GET /repos/{owner}/{repo}/git/commits/{sha}', {
    owner: args.owner,
    repo: args.name,
    sha: branchHeadSha,
  });
  const headTreeSha = (headCommit.data as { tree?: { sha?: string } }).tree?.sha;
  if (!headTreeSha) throw new Error('Could not resolve base tree sha');

  const mergedTree = await writeFileTree({
    octokit: args.octokit,
    owner: args.owner,
    name: args.name,
    path: args.path,
    baseTreeSha: headTreeSha,
    content: mergedContent,
  });

  // Bot-authored MERGE commit (D-07 + D-08): parents = [user side, remote head].
  const botOctokit = await getInstallationOctokit();
  const mergeCommit = await botOctokit.request('POST /repos/{owner}/{repo}/git/commits', {
    owner: args.owner,
    repo: args.name,
    message: 'Merge remote changes via team-sync auto-resolve',
    tree: mergedTree.treeSha,
    parents: contentCommitSha ? [contentCommitSha, branchHeadSha] : [branchHeadSha],
    author: {
      name: TEAM_SYNC_BOT_AUTHOR.name,
      email: TEAM_SYNC_BOT_AUTHOR.email,
      date: new Date().toISOString(),
    },
    committer: {
      name: TEAM_SYNC_BOT_AUTHOR.name,
      email: TEAM_SYNC_BOT_AUTHOR.email,
      date: new Date().toISOString(),
    },
  });
  const mergeCommitSha = (mergeCommit.data as { sha?: string }).sha ?? '';

  // Update the branch head to the merge commit.
  await botOctokit.request('PATCH /repos/{owner}/{repo}/git/refs/heads/{branch}', {
    owner: args.owner,
    repo: args.name,
    branch,
    sha: mergeCommitSha,
    force: false,
  });

  await invalidateCacheRow({
    owner: args.owner,
    name: args.name,
    path: args.path,
    ref: branch,
  });

  await recordAudit({
    account_id: args.account._id as import('mongoose').Types.ObjectId,
    action: 'merge_resolved_via_autopull',
    repo: { owner: args.owner, name: args.name },
    target_path: args.path,
    branch,
    sha: mergeCommitSha,
    success: true,
    merge_sha: mergeCommitSha,
  });

  return {
    status: 'merged',
    mergeCommitSha,
    mergedBlobSha: mergedTree.blobSha,
    mergedContent,
    conflictCount: 0,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// deleteFile
// ─────────────────────────────────────────────────────────────────────────────

export interface DeleteFileArgs {
  owner: string;
  name: string;
  path: string;
  /** Existing sha — required by GitHub Contents API for DELETE. */
  sha: string;
  message?: string;
  branch?: string;
  octokit: Octokit;
  account: AccountDocument;
  /** D-NEW-12-A: when true, skips the `git_file_deleted` audit emission. The
   *  rename-route handler sets this to consolidate audit into a single
   *  `git_rename` row at the route level. */
  suppressAudit?: boolean;
}

export interface DeleteFileResult {
  commit_sha: string;
}

export async function deleteFile(args: DeleteFileArgs): Promise<DeleteFileResult> {
  const branch = args.branch ?? 'main';
  const message = args.message ?? `chore(team-sync): delete ${args.path}`;

  const res = await args.octokit.request('DELETE /repos/{owner}/{repo}/contents/{path}', {
    owner: args.owner,
    repo: args.name,
    path: args.path,
    message,
    sha: args.sha,
    branch,
  });
  const commit_sha = (res.data as { commit?: { sha?: string } }).commit?.sha ?? '';

  await invalidateCacheRow({
    owner: args.owner,
    name: args.name,
    path: args.path,
    ref: branch,
  });

  if (!args.suppressAudit) {
    await recordAudit({
      account_id: args.account._id as import('mongoose').Types.ObjectId,
      action: 'git_file_deleted',
      repo: { owner: args.owner, name: args.name },
      target_path: args.path,
      branch,
      sha: commit_sha,
      success: true,
      commit_message: message,
    });
  }

  return { commit_sha };
}

// Re-export the user Octokit factory so callers don't need to import it from
// two places.
export { makeGitHubClient };
