/**
 * GitHub-backed changelog reader (v2.0.6).
 *
 * The project-detail "Changelogs" tab + the header version tag read committed
 * `.teamsync/changelog/` buckets. `@/jobs/utils/changelog-ingest`
 * (`readAllChangelogs`) does that from a LOCAL server-side checkout — but a
 * GitHub-backed project with no such checkout on this host would show empty.
 * This module is the GitHub fallback: it lists `.teamsync/changelog/` over the
 * GitHub Contents API and fetches each bucket's `.md` content, so changelogs
 * work for ANY viewer regardless of whether the repo is checked out locally.
 *
 * The ORDERING + SHAPING is delegated to the shared, source-agnostic
 * `sortChangelogEntries`, so a GitHub-sourced list is byte-for-byte in
 * lock-step with the fs-sourced one (GitHub has no mtime, so the shared sorter
 * falls to a filename-descending tiebreak — identical to the fs path).
 *
 * Auth is reused EXACTLY as `getRepoStructure` does — no new dependency, no new
 * auth path:
 *   - `withFreshToken(user, op)` decrypts the user's OAuth token and
 *     auto-refreshes on a 401 (Phase 10 D-NEW-3);
 *   - inside the op, `makeGitHubClient(encryptToken(accessToken))` builds the
 *     same per-request Octokit client the read-path cache layer uses;
 *   - `getBlob(...)` is the same Contents-API file fetcher `@/lib/github/cache`
 *     wraps (rate-limit / 404 / 304 error classification included).
 *
 * GRACEFUL DEGRADATION: a missing dir (404), a repo with no changelog, a
 * transient GitHub error, or an auth/refresh failure ALL resolve to `[]` — the
 * tab renders its empty state and the page never crashes.
 */

import type { AccountDocument } from '@/models/Account';
import { withFreshToken } from '@/lib/github-app';
import { encryptToken } from '@/lib/encryption';
import { makeGitHubClient, getBlob } from '@/lib/github/client';
import {
  sortChangelogEntries,
  type ChangelogEntry,
} from '@/jobs/utils/changelog-ingest';

/** Repo-relative directory the `/teamsync:changelog` command commits buckets to. */
const CHANGELOG_DIR = '.teamsync/changelog';

/** Narrow test for a GitHub/Octokit 404-shaped error. */
function is404(err: unknown): boolean {
  return (
    !!err &&
    typeof err === 'object' &&
    'status' in err &&
    (err as { status: unknown }).status === 404
  );
}

/** One entry from a Contents-API DIRECTORY listing (fields we consume). */
interface ContentsDirEntry {
  name: string;
  path: string;
  type: string;
}

function isMarkdownFileEntry(e: unknown): e is ContentsDirEntry {
  return (
    !!e &&
    typeof e === 'object' &&
    (e as { type?: unknown }).type === 'file' &&
    typeof (e as { name?: unknown }).name === 'string' &&
    typeof (e as { path?: unknown }).path === 'string' &&
    /\.md$/i.test((e as { name: string }).name)
  );
}

/**
 * Read the committed changelog buckets from a GitHub repo's
 * `.teamsync/changelog/` directory, newest-first, each with markdown content —
 * the GitHub-backed counterpart to `readAllChangelogs` (fs). Ordering + shaping
 * match the fs path exactly (both delegate to `sortChangelogEntries`).
 *
 * @param args.owner  repo owner (`project.github_repos[0].owner`)
 * @param args.name   repo name  (`project.github_repos[0].name`)
 * @param args.ref    git ref to read at (typically `default_branch`)
 * @param args.user   the authed `AccountDocument` — its OAuth token is used via
 *                    `withFreshToken`, exactly as `getRepoStructure(project, user)`.
 * @returns entries newest-first, or `[]` on a missing dir / no buckets / any
 *          error. NEVER throws.
 */
export async function readGitHubChangelogs(args: {
  owner: string;
  name: string;
  ref: string;
  user: AccountDocument;
}): Promise<ChangelogEntry[]> {
  const { owner, name, ref, user } = args;

  try {
    return await withFreshToken(user, async (accessToken) => {
      const octokit = makeGitHubClient(encryptToken(accessToken));

      // 1. List the changelog directory via the Contents API. A 404 means the
      //    directory doesn't exist (repo has no changelog) — return []. A 401
      //    is allowed to propagate so `withFreshToken` can refresh + retry the
      //    whole op; any other error propagates to the outer catch → [].
      let listing: unknown;
      try {
        const res = await octokit.request(
          'GET /repos/{owner}/{repo}/contents/{path}',
          { owner, repo: name, path: CHANGELOG_DIR, ref },
        );
        listing = res.data;
      } catch (err) {
        if (is404(err)) return [];
        throw err;
      }

      // The Contents API returns an ARRAY for a directory; a single object
      // means the path resolved to a file (not a dir) — nothing to list.
      if (!Array.isArray(listing)) return [];

      const mdEntries = listing.filter(isMarkdownFileEntry);
      if (mdEntries.length === 0) return [];

      // 2. Fetch each bucket's content. A directory listing does NOT include
      //    file bodies, so we fetch each via the shared Contents-API blob
      //    fetcher and base64-decode. A single unreadable/deleted file is
      //    skipped (best-effort) rather than failing the whole list.
      const files: { name: string; content: string }[] = [];
      for (const entry of mdEntries) {
        try {
          const blob = await getBlob({ octokit, owner, name, path: entry.path, ref });
          if ('not_modified' in blob) continue; // no etag sent — shouldn't occur
          const content = Buffer.from(blob.content_b64 ?? '', 'base64').toString('utf-8');
          files.push({ name: entry.name, content });
        } catch {
          continue;
        }
      }

      // 3. Order + shape identically to the fs path.
      return sortChangelogEntries(files);
    });
  } catch {
    // Auth/refresh failure, network error, or any unexpected throw — degrade to
    // the empty state. The Changelogs tab shows "No changelogs yet"; the page
    // render is never broken by a GitHub hiccup.
    return [];
  }
}
