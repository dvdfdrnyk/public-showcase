/**
 * Phase 18 (PC-04) module content fetch + cache (MODULE-06).
 *
 * Lazily fetches a content module's canonical sub-folder from GitHub and caches
 * the listing in `RepoCache` (the Phase 11 content cache), reusing the exact
 * TTL read-through + conditional-request 304 short-circuit pattern from
 * `code/src/lib/github/cache.ts` / `code/src/lib/inbox/notifications.ts`.
 *
 * **Read-through (RESEARCH Pattern 3):**
 *   1. Peek the `RepoCache` row keyed by `(owner, name, path, MODULE_CONTENT_REF)`.
 *   2. Within TTL → return `source: 'cache_hit'` (no network).
 *   3. Else fetch `GET /repos/{owner}/{repo}/contents/{path}` with the stored
 *      conditional `If-Modified-Since` header (the previous `last-modified`).
 *      - GitHub 304 → refresh `expires_at` only, return `source: 'cache_304'`
 *        WITHOUT overwriting the cached payload (a 304 costs no rate-limit
 *        budget — T-18-08).
 *      - GitHub 200 → upsert the fresh listing + new `last-modified`, return
 *        `source: 'fresh'`.
 *
 * **LM8 / T-18-07:** the GitHub call is constructed via `makeGitHubClient`
 * INSIDE `withFreshToken`; there is no directly-constructed Octokit. The wrapper handles
 * the 401-refresh retry transparently.
 *
 * **Cache model reuse:** RepoCache is the in-repo content cache. We store the
 * conditional token GitHub returns (`last-modified`) in RepoCache's `etag`
 * field (its conditional-request slot) and the listing JSON in `content_b64`
 * (base64 JSON). The pseudo-`ref` `MODULE_CONTENT_REF` namespaces module-content
 * rows away from Phase 11 tree/blob rows under the same unique compound key.
 */

import { connectDB } from '@/lib/db';
import { encryptToken } from '@/lib/encryption';
import type mongoose from 'mongoose';
import { checkRepoAccess, withFreshToken } from '@/lib/github-app';
import { makeGitHubClient, ForbiddenError } from '@/lib/github/client';
import { getCachedAccess, refreshAccess } from '@/lib/github/access-cache';
import RepoCache from '@/models/RepoCache';
import { isValidGitHubOwner, isValidGitHubRepoName, isSafeRepoPath } from '@/lib/github/repo-name';
import type { AccountDocument } from '@/models/Account';

/**
 * The cache row is keyed by repository and path, not by account, so before a
 * cache hit is served the caller's own access to that repository is checked
 * (per-account 5-minute access cache, then GitHub). A fresh fetch needs no
 * extra check: it runs with the caller's token, so GitHub refuses it.
 */
async function assertCallerCanRead(account: AccountDocument, owner: string, name: string): Promise<void> {
  const accountId = account._id as mongoose.Types.ObjectId;
  let access = getCachedAccess(accountId, owner, name);
  if (access === null) {
    access = await withFreshToken(account, (accessToken) => checkRepoAccess(accessToken, owner, name));
    refreshAccess(accountId, owner, name, access);
  }
  if (!access.access) throw new ForbiddenError(`no access to ${owner}/${name}`);
}

/** The listing fields the module view reads (name, path, type, html_url). */
function pickListingFields(data: unknown): unknown {
  const pick = (entry: unknown) => {
    const e = (entry ?? {}) as Record<string, unknown>;
    const kept: Record<string, string> = {};
    for (const key of ['name', 'path', 'type', 'html_url'] as const) {
      if (typeof e[key] === 'string') kept[key] = e[key] as string;
    }
    return kept;
  };
  return Array.isArray(data) ? data.map(pick) : pick(data);
}

/** Module-content cache TTL — 5 minutes (C-31; mirrors RepoCache / InboxCache). */
const TTL_SECONDS = 300;

/**
 * Pseudo-ref that namespaces module-content cache rows under the RepoCache
 * compound unique key `(repo_owner, repo_name, path, ref)`, keeping them
 * distinct from Phase 11 tree/blob rows for the same repo.
 */
const MODULE_CONTENT_REF = '__module_content__';

export interface FetchModuleContentResult {
  source: 'fresh' | 'cache_hit' | 'cache_304';
  /** The GitHub Contents API listing for the sub-folder (array of entries). */
  items: unknown;
  rate_limit?: { remaining: number; resets_at: Date };
}

function is304(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && 'status' in err && (err as { status: number }).status === 304);
}

function readRateLimit(headers: Record<string, string | undefined> | undefined): {
  remaining: number;
  resets_at: Date;
} | undefined {
  if (!headers) return undefined;
  const remaining = Number(headers['x-ratelimit-remaining'] ?? 60);
  const resetEpoch = Number(headers['x-ratelimit-reset'] ?? 0);
  return {
    remaining: Number.isFinite(remaining) ? remaining : 60,
    resets_at: new Date(resetEpoch * 1000),
  };
}

/**
 * Lazily fetch + cache a content module's canonical sub-folder.
 *
 * @param force  when true, skip the within-TTL `cache_hit` short-circuit and
 *               always re-validate against GitHub (still 304-aware).
 */
export async function fetchModuleContent(args: {
  account: AccountDocument;
  owner: string;
  name: string;
  path: string;
  force?: boolean;
}): Promise<FetchModuleContentResult> {
  // Defense in depth: the callers already validate these (manifest schema,
  // source-URL parsers), but they go straight into a GitHub REST path.
  if (!isValidGitHubOwner(args.owner) || !isValidGitHubRepoName(args.name) || !isSafeRepoPath(args.path)) {
    throw new ForbiddenError(`invalid repository path ${args.owner}/${args.name}/${args.path}`);
  }
  await connectDB();
  const now = Date.now();

  const cached = await RepoCache.findOne({
    repo_owner: args.owner,
    repo_name: args.name,
    path: args.path,
    ref: MODULE_CONTENT_REF,
  }).lean();

  const cachedConditional = (cached as { etag?: string } | null)?.etag ?? null;
  const cachedB64 = (cached as { content_b64?: string } | null)?.content_b64 ?? null;
  const cachedItems: unknown = cachedB64
    ? JSON.parse(Buffer.from(cachedB64, 'base64').toString('utf8'))
    : null;

  // Within-TTL short-circuit (skipped on force).
  if (
    !args.force &&
    cached &&
    (cached as { expires_at?: Date }).expires_at &&
    (cached as { expires_at: Date }).expires_at.getTime() > now &&
    cachedItems !== null
  ) {
    await assertCallerCanRead(args.account, args.owner, args.name);
    return { source: 'cache_hit', items: cachedItems };
  }

  try {
    const res = await withFreshToken(args.account, async (accessToken) => {
      const octokit = makeGitHubClient(encryptToken(accessToken));
      const headers: Record<string, string> = cachedConditional
        ? { 'if-modified-since': cachedConditional }
        : {};
      return octokit.request('GET /repos/{owner}/{repo}/contents/{path}', {
        owner: args.owner,
        repo: args.name,
        path: args.path,
        headers,
      });
    });

    const headers = (res.headers ?? {}) as Record<string, string | undefined>;

    // Defensive: some Octokit versions surface 304 as a status, not a throw.
    if ((res.status as number) === 304 && cachedItems !== null) {
      // Refresh expires_at only — do NOT overwrite the cached payload (T-18-08).
      await RepoCache.updateOne(
        { repo_owner: args.owner, repo_name: args.name, path: args.path, ref: MODULE_CONTENT_REF },
        { $set: { expires_at: new Date(now + TTL_SECONDS * 1000), fetched_at: new Date(now) } },
      );
      return { source: 'cache_304', items: cachedItems, rate_limit: readRateLimit(headers) };
    }

    // 200 — persist the fresh listing + conditional token. Only the fields the
    // module view uses are kept: GitHub's download_url for a private repo can
    // carry a short-lived token, and this listing is cached for every member.
    const items = pickListingFields(res.data ?? []);
    const last_modified = headers['last-modified'];
    const content_b64 = Buffer.from(JSON.stringify(items), 'utf8').toString('base64');

    await RepoCache.findOneAndUpdate(
      { repo_owner: args.owner, repo_name: args.name, path: args.path, ref: MODULE_CONTENT_REF },
      {
        $set: {
          repo_owner: args.owner,
          repo_name: args.name,
          path: args.path,
          ref: MODULE_CONTENT_REF,
          kind: 'blob' as const,
          sha: '',
          content_b64,
          etag: last_modified,
          fetched_at: new Date(now),
          expires_at: new Date(now + TTL_SECONDS * 1000),
        },
      },
      { upsert: true },
    );

    return { source: 'fresh', items, rate_limit: readRateLimit(headers) };
  } catch (err) {
    // 304 thrown (older Octokit) — serve cached items, no rate-limit cost.
    if (is304(err) && cachedItems !== null) {
      await RepoCache.updateOne(
        { repo_owner: args.owner, repo_name: args.name, path: args.path, ref: MODULE_CONTENT_REF },
        { $set: { expires_at: new Date(now + TTL_SECONDS * 1000), fetched_at: new Date(now) } },
      );
      return { source: 'cache_304', items: cachedItems };
    }
    throw err;
  }
}

// Re-export the conditional-ref sentinel for tests / cache-invalidation callers.
export { MODULE_CONTENT_REF };
