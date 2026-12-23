/**
 * GitHub API client — Octokit wrapper for Phase 11 read-path (CONTEXT D-01,
 * D-03, D-04; RESEARCH Q3, Q6, Q7).
 *
 * **lib-gate pattern (PATTERNS §3):** every Phase 11 route handler MUST call
 * into this module for GitHub API access — no route ever calls Octokit or
 * raw `fetch('https://api.github.com')` directly. This is the single point of
 * OAuth-token decryption, rate-limit detection, ETag passthrough, and custom
 * error-class translation. Mirrors the `recordManualActivity` /
 * `recordAudit` pattern.
 *
 * **Throttling plugin (RESEARCH Q3):** `@octokit/plugin-throttling` is
 * installed for surface-area completeness, but `onRateLimit` / `onSecondaryRateLimit`
 * BOTH return `false` — we do NOT auto-retry. Instead, `cache.ts` catches
 * `RateLimitError` and serves stale content per D-03. Auto-retry would burn
 * request budget and delay the serve-stale UX.
 *
 * **304 handling (READ-05):** Both `getTree` and `getBlob` accept an optional
 * `etag` and forward it as `If-None-Match`. Octokit normalizes 304 in two
 * possible ways depending on version: as a thrown error with `status === 304`
 * or as a successful response with `status === 304`. We handle BOTH and
 * surface a `NotModifiedResponse` to the caller in either case.
 *
 * **403 classification (RESEARCH Q7):** GitHub returns 403 for rate-limit,
 * secondary rate-limit, and lost-access scenarios. `handleGitHubError`
 * inspects the response body + `x-ratelimit-remaining` header to translate
 * each into a typed custom error class (`RateLimitError`, `ForbiddenError`,
 * `NotFoundError`).
 *
 * **Security:** OAuth tokens are decrypted from
 * `account.github_oauth_token_enc` per Phase 10 D-02 (AES-256-GCM). The
 * plaintext token lives in the Octokit instance for the duration of one
 * server request only. We NEVER log tokens — `console.error` calls only log
 * structured tags + the upstream error message.
 */

import { Octokit } from '@octokit/rest';
import { throttling } from '@octokit/plugin-throttling';
import { decryptToken } from '@/lib/encryption';
import { assertNotDemo } from '@/lib/demo';
import { timedFetch } from '@/lib/outbound';

// ─────────────────────────────────────────────────────────────────────────────
// Custom error classes
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Thrown when GitHub returns 403 with rate-limit signals (either the primary
 * `x-ratelimit-remaining: 0` header path or a body matching /rate limit
 * exceeded/i). Also covers secondary rate-limit (abuse detection) with a
 * synthetic 60-second `resets_at`.
 *
 * Caller (cache.ts) catches this and falls back to stale RepoCache content
 * per D-03 + emits `github_rate_limit_reached` audit once per hour-bucket
 * (RESEARCH Q8).
 */
export class RateLimitError extends Error {
  resets_at: Date;
  constructor(args: { resets_at: Date; message?: string }) {
    super(
      args.message ?? `GitHub rate limit exceeded; resets at ${args.resets_at.toISOString()}`,
    );
    this.name = 'RateLimitError';
    this.resets_at = args.resets_at;
  }
}

/** Thrown when GitHub returns 403 for non-rate-limit reasons (lost access, blocked app, etc.). */
export class ForbiddenError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'ForbiddenError';
  }
}

/** Thrown when GitHub returns 404 (repo/path/ref not found). */
export class NotFoundError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'NotFoundError';
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Response types
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Rate-limit state extracted from response headers (RESEARCH Q7).
 * `remaining` defaults to 60 when the header is absent (unauthenticated
 * baseline); `resets_at` defaults to epoch zero (= already-elapsed).
 */
export interface RateLimitState {
  remaining: number;
  resets_at: Date;
}

export interface TreeResponse {
  sha: string;
  /**
   * True when GitHub's Trees API truncates the response (RESEARCH Q6).
   * Cache.ts persists this to RepoCache.tree_truncated for cache-hit replay
   * (LOW-1). conventions.ts emits a `tree_truncated` deviation audit when set.
   */
  truncated: boolean;
  entries: Array<{ path: string; sha: string; type: 'blob' | 'tree'; size?: number }>;
  etag?: string;
  rate_limit: RateLimitState;
}

export interface BlobResponse {
  sha: string;
  size: number;
  /** Base64-encoded content as returned by the GitHub Contents API. */
  content_b64: string;
  etag?: string;
  rate_limit: RateLimitState;
  not_modified?: false;
}

export interface NotModifiedResponse {
  not_modified: true;
  rate_limit: RateLimitState;
}

// ─────────────────────────────────────────────────────────────────────────────
// Octokit factory
// ─────────────────────────────────────────────────────────────────────────────

const OctokitThrottled = Octokit.plugin(throttling);

/**
 * Instantiates a per-request Octokit client authenticated with the user's
 * decrypted OAuth token. NOT a singleton — every read path call constructs a
 * fresh client because the auth value is per-user. Construction cost is
 * negligible compared to the network round-trip.
 *
 * **Throttling:** Both `onRateLimit` and `onSecondaryRateLimit` return `false`
 * (no auto-retry) so caller (cache.ts) can implement serve-stale-on-rate-limit
 * per D-03 instead.
 */
export function makeGitHubClient(encryptedToken: string): Octokit {
  // Demo kill-switch: in demo mode no GitHub client is ever built.
  assertNotDemo('GitHub (throttled client)');
  const token = decryptToken(encryptedToken);
  return new OctokitThrottled({
    auth: token,
    userAgent: 'team-sync/v2.0',
    log: QUIET_LOG,
    // Every GitHub call has a deadline (lib/outbound.ts).
    request: { fetch: timedFetch },
    throttle: {
      onRateLimit: () => false,
      onSecondaryRateLimit: () => false,
    },
  });
}

/**
 * Octokit logger that drops `@octokit/plugin-request-log`'s per-request
 * completion lines. That plugin (bundled in `@octokit/rest`) logs EVERY request
 * completion — and because Octokit rejects on 304 (a conditional-request cache
 * hit via `if-none-match`, READ-05) and on transient 401s that `withFreshToken`
 * immediately refreshes, those benign completions hit its `.catch` → `log.error`
 * and surface as console errors (in dev, Next forwards them to the browser and
 * inflates the Issues badge). Every genuine failure is still translated by
 * `handleGitHubError` into a typed error the route surfaces, so the raw
 * per-request lines are pure noise. We drop ONLY lines matching the plugin's
 * ` - <status> with id <id> in <n>ms` shape; anything else still logs.
 */
const QUIET_LOG = {
  debug: () => {},
  info: () => {},
  warn: (...args: unknown[]) => console.warn(...args),
  error: (msg: unknown, ...rest: unknown[]) => {
    if (typeof msg === 'string' && / - \d+ with id /.test(msg)) return;
    console.error(msg, ...rest);
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Tree + blob fetchers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Fetches the recursive tree for `{owner}/{name}` at `ref` (CONTEXT D-01;
 * RESEARCH Q6 — always passes `recursive=1`).
 *
 * Returns `NotModifiedResponse` when GitHub returns 304 in response to the
 * `if-none-match` header — caller uses cached value (READ-05).
 *
 * Throws `RateLimitError` / `ForbiddenError` / `NotFoundError` per the 403/404
 * classification in `handleGitHubError`.
 */
export async function getTree(args: {
  octokit: Octokit;
  owner: string;
  name: string;
  ref: string;
  etag?: string;
}): Promise<TreeResponse | NotModifiedResponse> {
  // GitHub Trees API param key is 'recursive' (=1) per RESEARCH Q6 — see
  // https://docs.github.com/en/rest/git/trees#get-a-tree. Octokit forwards
  // unknown keys as query params; we pin '1' (string) per the docs.
  const RECURSIVE_PARAM = 'recursive';
  try {
    const res = await args.octokit.request(
      'GET /repos/{owner}/{repo}/git/trees/{tree_sha}',
      {
        owner: args.owner,
        repo: args.name,
        tree_sha: args.ref,
        [RECURSIVE_PARAM]: '1',
        headers: args.etag ? { 'if-none-match': args.etag } : {},
      },
    );

    // Defensive 304 handling — newer Octokit versions may surface 304 as a
    // successful response with `status: 304` instead of throwing. The
    // Octokit endpoint types narrow `status` to 200 only, hence the cast.
    if ((res.status as number) === 304) {
      return { not_modified: true, rate_limit: extractRateLimit(res.headers) };
    }

    return {
      sha: res.data.sha,
      truncated: Boolean(res.data.truncated),
      entries: (res.data.tree ?? []).map((e) => ({
        path: e.path ?? '',
        sha: e.sha ?? '',
        type: (e.type === 'tree' ? 'tree' : 'blob') as 'blob' | 'tree',
        size: typeof e.size === 'number' ? e.size : undefined,
      })),
      etag: typeof res.headers.etag === 'string' ? res.headers.etag : undefined,
      rate_limit: extractRateLimit(res.headers),
    };
  } catch (err: unknown) {
    return handleGitHubErrorOr304(err);
  }
}

/**
 * Fetches the blob at `path` for `{owner}/{name}` at `ref` via the GitHub
 * Contents API (CONTEXT D-01).
 *
 * Caller (cache.ts) decides what to do with the base64 `content_b64`:
 *   - File >1MB → truncate to first 1MB + flag (D-04).
 *   - File >10KB → gzip-compress before storing (RESEARCH Q4).
 *   - Otherwise → store raw base64.
 *
 * Returns `NotModifiedResponse` on 304 (READ-05). Throws custom error classes
 * on 403/404.
 */
export async function getBlob(args: {
  octokit: Octokit;
  owner: string;
  name: string;
  path: string;
  ref: string;
  etag?: string;
}): Promise<BlobResponse | NotModifiedResponse> {
  try {
    const res = await args.octokit.request(
      'GET /repos/{owner}/{repo}/contents/{path}',
      {
        owner: args.owner,
        repo: args.name,
        path: args.path,
        ref: args.ref,
        headers: args.etag ? { 'if-none-match': args.etag } : {},
      },
    );

    if ((res.status as number) === 304) {
      return { not_modified: true, rate_limit: extractRateLimit(res.headers) };
    }

    // Contents API returns either a single file object or a directory array.
    // For Phase 11 we only call this on file paths (validated upstream), so
    // expect a single-file response. If GitHub returns an array (path was a
    // directory), surface as NotFoundError — caller should never hit this.
    const data = res.data as unknown;
    if (Array.isArray(data) || !data || typeof data !== 'object') {
      throw new NotFoundError(`Contents API returned non-file for path: ${args.path}`);
    }
    const fileData = data as { sha?: string; size?: number; content?: string; type?: string };
    if (fileData.type !== 'file') {
      throw new NotFoundError(`Contents API returned non-file (type=${fileData.type}) for path: ${args.path}`);
    }

    return {
      sha: fileData.sha ?? '',
      size: typeof fileData.size === 'number' ? fileData.size : 0,
      content_b64: typeof fileData.content === 'string' ? fileData.content : '',
      etag: typeof res.headers.etag === 'string' ? res.headers.etag : undefined,
      rate_limit: extractRateLimit(res.headers),
    };
  } catch (err: unknown) {
    return handleGitHubErrorOr304(err);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Extracts `x-ratelimit-remaining` and `x-ratelimit-reset` from the response
 * headers (RESEARCH Q7). Defaults: remaining=60 (unauthenticated baseline)
 * and resets_at=epoch zero if either header is missing.
 *
 * Headers can be either a plain object (Node fetch) or a `Headers` instance
 * (browser fetch in some test paths); we accept both shapes via `unknown`.
 */
function extractRateLimit(headers: unknown): RateLimitState {
  const get = (key: string): string | undefined => {
    if (!headers) return undefined;
    if (typeof headers === 'object') {
      const h = headers as Record<string, string | string[] | undefined>;
      const v = h[key];
      if (Array.isArray(v)) return v[0];
      if (typeof v === 'string') return v;
    }
    return undefined;
  };
  const remaining = Number(get('x-ratelimit-remaining') ?? 60);
  const resetEpoch = Number(get('x-ratelimit-reset') ?? 0);
  return {
    remaining: Number.isFinite(remaining) ? remaining : 60,
    resets_at: new Date(resetEpoch * 1000),
  };
}

/**
 * Translates an Octokit error into one of our custom error classes, OR
 * returns a `NotModifiedResponse` when the upstream surfaced 304 as a throw
 * (older Octokit versions). Behavior:
 *   - 304 → return NotModifiedResponse with extracted rate-limit
 *   - 403 + remaining==='0' OR /rate limit exceeded/ → RateLimitError
 *   - 403 + /secondary rate limit/ → RateLimitError (60s synthetic)
 *   - 403 other → ForbiddenError
 *   - 404 → NotFoundError
 *   - anything else → re-throw
 */
function handleGitHubErrorOr304(err: unknown): NotModifiedResponse {
  const e = err as {
    status?: number;
    message?: string;
    response?: { headers?: Record<string, string | string[] | undefined> };
  };
  if (e?.status === 304) {
    return { not_modified: true, rate_limit: extractRateLimit(e.response?.headers) };
  }
  handleGitHubError(err);
}

/**
 * Translates an Octokit error into one of our custom error classes. Pure
 * thrower — does not return. Caller signature is `never` so the
 * narrowing-after-throw works for downstream code.
 */
function handleGitHubError(err: unknown): never {
  const e = err as {
    status?: number;
    message?: string;
    response?: { headers?: Record<string, string | string[] | undefined> };
  };
  const headers = e?.response?.headers;
  const msg = e?.message ?? String(err);

  if (e?.status === 403) {
    const remainingRaw = headers?.['x-ratelimit-remaining'];
    const remaining = Array.isArray(remainingRaw) ? remainingRaw[0] : remainingRaw;
    const resetRaw = headers?.['x-ratelimit-reset'];
    const resetEpoch = Number(Array.isArray(resetRaw) ? resetRaw[0] : resetRaw ?? 0);

    if (remaining === '0' || /rate limit exceeded/i.test(msg)) {
      throw new RateLimitError({ resets_at: new Date(resetEpoch * 1000) });
    }
    if (/secondary rate limit/i.test(msg)) {
      throw new RateLimitError({ resets_at: new Date(Date.now() + 60_000) });
    }
    throw new ForbiddenError(msg);
  }

  if (e?.status === 404) {
    throw new NotFoundError(msg);
  }

  if (err instanceof Error) throw err;
  throw new Error(msg);
}

/**
 * Soft rate-limit predicate per D-03 — caller (cache.ts) can short-circuit
 * to serve-stale when remaining drops below this threshold even without a
 * 403 response yet. 100-request threshold gives a buffer for the current
 * page-view to complete without hitting the hard wall mid-render.
 */
export function isRateLimitedState(state: RateLimitState): boolean {
  return state.remaining < 100;
}
