/**
 * Phase 17 PC-03 cross-project My Inbox Search API lib-gate.
 *
 * **Endpoint:** `GET /search/issues?q=is:open is:issue assignee:@me`. Returns
 * all open issues assigned to the authenticated user across every accessible
 * repo in a single call (CONTEXT Area #2).
 *
 * **D-PP-01 / LM7 — 100-result hard cap:** the Search API hard-caps at 100
 * results per page. We deliberately do NOT paginate beyond page 1 (page-2
 * fetch doubles the 30/min Search rate-limit cost without proportional UI
 * benefit). Instead we surface `truncated: true` when `total_count > 100` so
 * the UI can show a `total_count - 100` overflow notice. Multi-page
 * pagination is deferred to v2.2.X.
 *
 * **D-PP-02 — push-invalidate cache:** a 5-minute in-process Map cache keyed
 * by `account_id` is the TTL floor. `invalidateSearchCache(account_id)` is
 * the ceiling — the route layer (Plan 17-03) calls it on every Issue
 * create/close so tab B sees tab A's new Issue immediately in My Inbox.
 *
 * **Cache isolation (T-17-04):** the cache key is `String(account._id)` —
 * one user's search results are never served to another user.
 *
 * **withFreshToken wrap (LM8):** the Octokit construction is inside
 * `withFreshToken`; the grep audit finds zero bare Octokit constructors.
 */

import type mongoose from 'mongoose';
import { registerProcessMap } from '@/lib/process-maps';
import { encryptToken } from '@/lib/encryption';
import { withFreshToken } from '@/lib/github-app';
import { makeGitHubClient } from '@/lib/github/client';
import type { RateLimitState } from '@/lib/github/client';
import { parseFrontmatter } from './frontmatter';
import { extractDueDate } from './due-date';
import type { AccountDocument } from '@/models/Account';
import { isDemoMode } from '@/lib/demo';
import { demoAssignedIssues } from '@/lib/demo-github';
import Project from '@/models/Project';

/** D-PP-02 — 5-minute in-process cache floor. */
const TTL_MS = 5 * 60 * 1000;

interface SearchCacheEntry {
  fetched_at: number;
  total_count: number;
  items: unknown[];
  rate_limit: RateLimitState;
}

/**
 * Module-scope per-account cache. Process-lifetime; reset on restart (acceptable
 * — a cold cache just costs one extra Search call). Keyed by `String(account._id)`.
 */
const searchCache = registerProcessMap('inbox.searchCache', 'off-in-demo', new Map<string, SearchCacheEntry>());

export interface SearchInboxResult {
  source: 'cache_hit' | 'fresh';
  total_count: number;
  items: unknown[];
  /** LM7 — true when total_count > 100 (results beyond page 1 are not fetched). */
  truncated: boolean;
  rate_limit: RateLimitState;
}

/**
 * Extract the Search-pool rate-limit headers. The Search API tags responses
 * with the same `x-ratelimit-*` headers as the core API, but they reflect the
 * 30/min Search budget. Local copy of the client.ts logic (that helper is not
 * exported) so this module stays self-contained.
 */
function extractRateLimit(headers: unknown): RateLimitState {
  const get = (key: string): string | undefined => {
    if (!headers || typeof headers !== 'object') return undefined;
    const h = headers as Record<string, string | string[] | undefined>;
    const v = h[key];
    if (Array.isArray(v)) return v[0];
    if (typeof v === 'string') return v;
    return undefined;
  };
  const remaining = Number(get('x-ratelimit-remaining') ?? 30);
  const resetEpoch = Number(get('x-ratelimit-reset') ?? 0);
  return {
    remaining: Number.isFinite(remaining) ? remaining : 30,
    resets_at: new Date(resetEpoch * 1000),
  };
}

/**
 * E-08 — enrich each Search-API issue item with a top-level `due_date`
 * (`YYYY-MM-DD`) extracted from its body frontmatter. The Search API already
 * returns each item's `body`, so this is a zero-extra-request parse. We surface
 * ONLY the extracted scalar (never render the body — T-17-21); the field rides
 * alongside the verbatim item so the CrossProjectInbox row can show/sort by it
 * without pulling a YAML parser into the browser bundle. Items without a valid
 * `due_date` are returned unchanged (backward-compatible).
 */
function enrichWithDueDate(items: unknown[]): unknown[] {
  return items.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const body = (item as { body?: unknown }).body;
    if (typeof body !== 'string' || body.length === 0) return item;
    const { frontmatter } = parseFrontmatter(body);
    const due = extractDueDate(frontmatter);
    return due ? { ...(item as Record<string, unknown>), due_date: due } : item;
  });
}

/**
 * Search the authenticated user's cross-project inbox (open assigned issues).
 *
 * Returns `{ source: 'cache_hit' }` when called within the 5-min TTL window,
 * `{ source: 'fresh' }` otherwise. `truncated` is `true` whenever
 * `total_count > 100` regardless of cache source.
 */
export async function searchMyInbox(account: AccountDocument): Promise<SearchInboxResult> {
  // The demo copy: open tasks assigned to the visitor in the repos its
  // projects are linked to, from the snapshots (lib/demo-github.ts). No cache.
  if (isDemoMode()) {
    const projects = await Project.find({ 'github_repos.0': { $exists: true }, status: 'active' }, { github_repos: 1 }).lean<
      Array<{ github_repos: Array<{ owner: string; name: string }> }>
    >();
    const seen = new Set<string>();
    const repos = projects
      .map((p) => p.github_repos[0])
      .filter((r) => !seen.has(`${r.owner}/${r.name}`) && Boolean(seen.add(`${r.owner}/${r.name}`)));
    const items = account.github_login ? enrichWithDueDate(await demoAssignedIssues(account.github_login, repos)) : [];
    return { source: 'fresh', total_count: items.length, items, truncated: false, rate_limit: { remaining: 5000, resets_at: new Date(Date.now() + 3_600_000) } };
  }
  const key = String((account as unknown as { _id: unknown })._id);
  const cached = searchCache.get(key);
  const now = Date.now();

  if (cached && now - cached.fetched_at < TTL_MS) {
    return {
      source: 'cache_hit',
      total_count: cached.total_count,
      items: cached.items,
      truncated: cached.total_count > 100,
      rate_limit: cached.rate_limit,
    };
  }

  const res = await withFreshToken(account, async (accessToken) => {
    const octokit = makeGitHubClient(encryptToken(accessToken));
    return octokit.request('GET /search/issues', {
      q: 'is:open is:issue assignee:@me',
      per_page: 100,
      sort: 'updated',
      order: 'desc',
    });
  });

  const data = res.data as { total_count: number; items: unknown[] };
  const rate_limit = extractRateLimit(res.headers);
  // E-08: attach each item's `due_date` before caching so both fresh + cache_hit
  // responses carry it (bounded to the ≤100 page already in memory).
  const items = enrichWithDueDate(data.items ?? []);
  searchCache.set(key, {
    fetched_at: now,
    total_count: data.total_count,
    items,
    rate_limit,
  });

  return {
    source: 'fresh',
    total_count: data.total_count,
    items,
    truncated: data.total_count > 100,
    rate_limit,
  };
}

/**
 * Push-invalidate the search cache for an account (D-PP-02). Called by the
 * route layer (Plan 17-03) on every Issue create/close. Synchronous — no I/O.
 */
export function invalidateSearchCache(account_id: string | mongoose.Types.ObjectId): void {
  searchCache.delete(String(account_id));
}
