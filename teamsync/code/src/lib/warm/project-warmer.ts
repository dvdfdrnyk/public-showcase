/**
 * E-06 Phase 1 — project preload / server-side cache warming.
 *
 * **Why.** A COLD `/projects/[id]` navigation (first visit, or first after >5 min
 * idle) pays the full GitHub-bound SSR chain — access check → recursive tree
 * fetch → open-issues list — measured at ~1.7-1.9s while server compute is only
 * 6-15ms. WARM hits are fast because three Mongo caches absorb that work
 * (RepoCache tree + InboxCache issue lists). Today the FIRST human to click a
 * project always pays to populate those caches. This module populates them
 * proactively, in the background, right after login and on every /projects
 * visit — so even a "cold" click lands on warm data.
 *   Full rationale + measurements:
 *   `.planning/todos/pending/2026-07-02-project-preload-cache-warming.md`.
 *
 * **Fire-and-forget (NEVER throws into the caller).** `warmProjectsForUser`
 * returns `void` and kicks off a floating promise whose entire body is wrapped
 * in try/catch — a warm failure can NEVER bubble into the OAuth callback or the
 * /projects render. This mirrors the wikilink-index kickoff pattern in
 * `repo-structure.ts` (App Runner is a persistent Node process — min=max=1 —
 * so the floating promise completes on the event loop after the response
 * streams, exactly like that kickoff and withAuth's RequestLog.create).
 *
 * **Lib-gates only (never raw Octokit).** Each project is warmed through the
 * SAME lib-gates the page uses, so warming populates the EXACT cache keys a
 * real navigation reads:
 *   a. `withFreshToken` + `checkRepoAccess` → `refreshAccess` (populates the
 *      access cache; also skips warming repos the user has lost access to);
 *   b. `getOrFetchTree` (populates RepoCache — the expensive fetch; a 304
 *      revalidation costs ~1 request when the repo is unchanged);
 *   c. `listIssues({ state: 'open', per_page: 100, page: 1 })` — matches the
 *      live INBOX request the browser makes on tab open (see the per_page note
 *      on `warmProject`), so the per-account InboxCache key matches.
 *
 * **Bounded concurrency (2-3).** Selected projects are warmed through a plain
 * shared-cursor worker pool (`WARM_CONCURRENCY = 3`) — the SAME pool shape as
 * `jobs/auto-detect.ts` and `lib/wikilink/index-builder.ts` (no new deps; there
 * is no extracted pool helper to import — the codebase inlines this pattern).
 * The cap protects the 0.25 vCPU instance and the GitHub secondary-rate-limit
 * budget. Per-project failures are isolated inside the worker so one bad repo
 * never aborts the rest.
 *
 * **Per-user dedup guard.** In-memory `Map<accountId, lastWarmAt>` + in-flight
 * `Set` (copies the `access-cache.ts` structure). A warm is skipped when one is
 * already in flight for the account OR one completed < 4 min ago (just inside
 * the 5-min InboxCache TTL) — so the /projects Trigger 2 is free on repeat
 * visits. In-memory / per-process, which is fine under App Runner min=max=1
 * (same multi-instance caveat as access-cache.ts).
 *
 * **Phase 2 — per-user prefs.** `runWarm` now resolves `Account.preload_prefs`
 * (via `resolvePreloadPrefs`, which fills any field absent on a pre-Phase-2
 * lean doc with the Phase-1 default). `enabled=false` → the whole run no-ops.
 * `active_only` narrows the DB candidate query to `status:'active'`.
 * `contributor` / `following` / `max_projects` flow into the pure
 * `selectProjectsForWarming` selector. With every field at its default the
 * behavior is byte-identical to Phase 1.
 */

import { hasGitHubToken } from '@/lib/github-tokens';
import { registerProcessMap } from '@/lib/process-maps';
import { isDemoMode } from '@/lib/demo';
import type mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import { getActivitySortedProjects } from '@/lib/projects';
import { withFreshToken, checkRepoAccess } from '@/lib/github-app';
import { encryptToken } from '@/lib/encryption';
import { getOrFetchTree } from '@/lib/github/cache';
import { refreshAccess } from '@/lib/github/access-cache';
import { listIssues } from '@/lib/inbox/issues';
import type { AccountDocument } from '@/models/Account';

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────

/** Phase-1 default cap on projects warmed per run (ordered by recent activity). */
const DEFAULT_MAX_PROJECTS = 6;

/**
 * Hard ceiling on `max_projects` regardless of the stored pref — a defensive
 * bound so a bad/hostile pref value can't uncap the warm run against the
 * 0.25 vCPU instance + GitHub rate-limit budget.
 */
const MAX_PROJECTS_CEILING = 50;

/** Bounded worker-pool width — protects the 0.25 vCPU instance + rate-limit budget. */
const WARM_CONCURRENCY = 3;

/**
 * Dedup cooldown: skip a warm if one completed < 4 min ago. Just inside the
 * 5-min InboxCache TTL so back-to-back /projects visits reuse the still-warm
 * caches instead of re-warming.
 */
const WARM_DEDUP_MS = 4 * 60 * 1000;

// ─────────────────────────────────────────────────────────────────────────────
// Per-user dedup state (in-memory, per-process — copies access-cache.ts shape)
// ─────────────────────────────────────────────────────────────────────────────

/** accountId → epoch millis of the last COMPLETED warm run. */
const _lastWarmAt = registerProcessMap('warmer.lastWarmAt', 'off-in-demo', new Map<string, number>());
/** accountIds with a warm currently in flight (prevents overlap). */
const _inFlight = registerProcessMap('warmer.inFlight', 'off-in-demo', new Set<string>());

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export interface WarmOptions {
  /**
   * Explicit programmatic override of the project cap. When provided it wins
   * over the user's `preload_prefs.max_projects` (kept for callers/tests that
   * need a fixed cap); when absent the stored pref drives the cap.
   */
  maxProjects?: number;
  /** Override the default worker-pool width (3). */
  concurrency?: number;
}

/**
 * E-06 Phase 2 per-user preload preferences. Mirrors `Account.preload_prefs`.
 *   - `enabled`     — master switch; false → the warm run no-ops.
 *   - `contributor` — include projects the user contributes to.
 *   - `following`   — include projects the user follows.
 *   - `active_only` — restrict to `status:'active'` projects.
 *   - `max_projects`— cap on projects warmed per run.
 */
export interface PreloadPrefs {
  enabled: boolean;
  contributor: boolean;
  following: boolean;
  active_only: boolean;
  max_projects: number;
}

/** Phase-1 behavior expressed as prefs — the fallback for any absent field. */
export const DEFAULT_PRELOAD_PREFS: PreloadPrefs = {
  enabled: true,
  contributor: true,
  following: true,
  active_only: true,
  max_projects: DEFAULT_MAX_PROJECTS,
};

/**
 * Resolve a user's stored `preload_prefs` into a fully-populated prefs object,
 * filling any missing/invalid field with the Phase-1 default. Necessary because
 * `.lean()` reads skip schema defaults, so a pre-Phase-2 doc reads back
 * `undefined` (and individual fields could be partially present). `max_projects`
 * is coerced to a positive integer and clamped to `MAX_PROJECTS_CEILING`.
 */
export function resolvePreloadPrefs(user: { preload_prefs?: Partial<PreloadPrefs> | null }): PreloadPrefs {
  const stored = user.preload_prefs ?? {};
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
  const rawMax = stored.max_projects;
  const max =
    typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax >= 1
      ? Math.min(MAX_PROJECTS_CEILING, Math.floor(rawMax))
      : DEFAULT_PRELOAD_PREFS.max_projects;
  return {
    enabled: bool(stored.enabled, DEFAULT_PRELOAD_PREFS.enabled),
    contributor: bool(stored.contributor, DEFAULT_PRELOAD_PREFS.contributor),
    following: bool(stored.following, DEFAULT_PRELOAD_PREFS.following),
    active_only: bool(stored.active_only, DEFAULT_PRELOAD_PREFS.active_only),
    max_projects: max,
  };
}

/**
 * Minimal structural view of a candidate project — satisfied by the lean
 * aggregate docs `getActivitySortedProjects` returns (which carry `_id`,
 * `status`, `github_repos`, and `contributors` unprojected).
 */
export interface WarmCandidate {
  _id: unknown;
  status?: string | null;
  github_repos?: Array<{ owner: string; name: string; default_branch: string }> | null;
  contributors?: unknown[] | null;
}

/** Minimal view of the user fields the selection reads. */
interface WarmUser {
  _id: unknown;
  followed_projects?: Array<{ project_id: unknown }> | null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Project selection (pure — unit-tested without a DB)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * From activity-ordered candidates, pick the projects to warm per the user's
 * preload prefs: those the user FOLLOWS (when `prefs.following`) or CONTRIBUTES
 * to (when `prefs.contributor`), that have at least one linked github_repo,
 * capped at `prefs.max_projects`. When `prefs.active_only` is set, non-active
 * candidates are skipped (a candidate with no `status` is treated as a match so
 * a projection that omits status never silently drops everything). Input order
 * (recent-activity from `getActivitySortedProjects`) is preserved, so the cap
 * keeps the most-active matches.
 *
 * With all prefs at their defaults (contributor+following+active_only true,
 * cap 6) this reproduces the exact Phase-1 selection.
 *
 * Pure + defensive: no DB, tolerates absent arrays, compares ids as strings so
 * ObjectId vs string never mismatches.
 */
export function selectProjectsForWarming(
  candidates: WarmCandidate[],
  user: WarmUser,
  prefs: PreloadPrefs,
): WarmCandidate[] {
  const cap = Math.max(1, prefs.max_projects);
  const userId = String(user._id);
  const followed = new Set(
    (user.followed_projects ?? []).map((f) => String(f.project_id)),
  );

  const selected: WarmCandidate[] = [];
  for (const p of candidates) {
    if (!p.github_repos || p.github_repos.length === 0) continue; // v1-mode / no repo
    // active_only: skip candidates whose status is known and not 'active'.
    if (prefs.active_only && p.status != null && p.status !== 'active') continue;
    const isFollowed = prefs.following && followed.has(String(p._id));
    const isContributor =
      prefs.contributor && (p.contributors ?? []).some((c) => String(c) === userId);
    if (isFollowed || isContributor) {
      selected.push(p);
      if (selected.length >= cap) break;
    }
  }
  return selected;
}

// ─────────────────────────────────────────────────────────────────────────────
// Per-project warm (the lib-gate chain the page uses)
// ─────────────────────────────────────────────────────────────────────────────

async function warmProject(user: AccountDocument, project: WarmCandidate): Promise<void> {
  const repo = project.github_repos![0];
  const { owner, name, default_branch } = repo;
  const account_id = user._id as mongoose.Types.ObjectId;

  // a. Access check → populate the access cache. Skip repos the user lost
  //    access to (no point warming their tree/issues).
  const access = await withFreshToken(user, (accessToken) =>
    checkRepoAccess(accessToken, owner, name),
  );
  refreshAccess(account_id, owner, name, access);
  if (!access.access) return;

  // b. Recursive tree → populate RepoCache (the expensive fetch). Use the SAME
  //    ref the page uses — `project.github_repos[0].default_branch` — so the
  //    {owner,name,path:'',ref} cache key matches getRepoStructure's read.
  await withFreshToken(user, (accessToken) =>
    getOrFetchTree({
      encryptedToken: encryptToken(accessToken),
      account_id,
      owner,
      name,
      ref: default_branch,
    }),
  );

  // c. Open-issues list → populate InboxCache. Args MUST match the live INBOX
  //    request so the per-account key matches (see per_page note on the fn doc).
  await listIssues({ owner, name, account: user, state: 'open', per_page: 100, page: 1 });
}

// ─────────────────────────────────────────────────────────────────────────────
// Warm run (bounded worker pool over the selected projects)
// ─────────────────────────────────────────────────────────────────────────────

function repoLabel(project: WarmCandidate): string {
  const r = project.github_repos?.[0];
  return r ? `${r.owner}/${r.name}` : String(project._id);
}

async function runWarm(user: AccountDocument, opts?: WarmOptions): Promise<void> {
  // No stored OAuth token → can't reach GitHub (legacy/partial row). No-op.
  if (!(await hasGitHubToken(user))) {
    return;
  }

  const accountId = String(user._id);

  // E-06 Phase 2: resolve per-user prefs (Phase-1 defaults for any absent field).
  const prefs = resolvePreloadPrefs(user as unknown as { preload_prefs?: Partial<PreloadPrefs> | null });
  if (!prefs.enabled) {
    console.log(`[warm] account=${accountId} skipped (preload disabled)`);
    return;
  }

  // An explicit opts.maxProjects override wins over the stored pref; otherwise
  // the pref drives the cap. The selector re-clamps to >= 1.
  const effectivePrefs: PreloadPrefs = {
    ...prefs,
    max_projects:
      opts?.maxProjects !== undefined
        ? Math.max(1, opts.maxProjects)
        : prefs.max_projects,
  };
  const concurrency = Math.max(1, opts?.concurrency ?? WARM_CONCURRENCY);
  const startedAt = Date.now();

  await connectDB();

  // Base DB filter (has a linked repo), recent-activity ordered — the SAME
  // ordering the /projects list uses. `active_only` narrows to status:'active'
  // (the Phase-1 default). The follows/contributor intersect + cap happen in
  // the pure selector above.
  const filter: Record<string, unknown> = { 'github_repos.0': { $exists: true } };
  if (effectivePrefs.active_only) {
    filter.status = 'active';
  }
  const candidates = (await getActivitySortedProjects(filter)) as unknown as WarmCandidate[];

  const selected = selectProjectsForWarming(candidates, user, effectivePrefs);
  if (selected.length === 0) {
    console.log(`[warm] account=${accountId} projects=0 ms=${Date.now() - startedAt}`);
    return;
  }

  // Bounded shared-cursor worker pool (same shape as jobs/auto-detect.ts +
  // wikilink/index-builder.ts). Per-project failures are caught inside the
  // worker so one bad repo never aborts the pool.
  let warmed = 0;
  let cursor = 0;
  async function worker(): Promise<void> {
    while (cursor < selected.length) {
      const project = selected[cursor++];
      try {
        await warmProject(user, project);
        warmed += 1;
      } catch (err) {
        console.error(
          `[warm] project failed (non-fatal) ${repoLabel(project)}:`,
          err instanceof Error ? err.message : err,
        );
      }
    }
  }
  const workerCount = Math.min(concurrency, selected.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  console.log(
    `[warm] account=${accountId} projects=${selected.length} warmed=${warmed} ms=${Date.now() - startedAt}`,
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Fire-and-forget cache warm for a user's relevant projects. Returns `void`
 * immediately; the actual work runs as a floating promise that NEVER throws
 * into the caller (the whole body is try/catch-wrapped). Safe to call from the
 * OAuth callback success path and from the /projects Server Component render.
 *
 * The dedup guard makes repeat calls cheap: if a warm is already in flight for
 * this account, or one completed < 4 min ago, this is a no-op.
 */
export function warmProjectsForUser(user: AccountDocument, opts?: WarmOptions): void {
  void warmProjectsForUserAsync(user, opts);
}

/**
 * Awaitable variant of `warmProjectsForUser` — same dedup guard + never-throws
 * contract, but returns the in-flight promise so tests (and any future
 * awaiting caller) can observe completion. `warmProjectsForUser` is the
 * fire-and-forget wrapper over this.
 */
export async function warmProjectsForUserAsync(
  user: AccountDocument,
  opts?: WarmOptions,
): Promise<void> {
  // The demo copy: its projects have no repos to warm, and its maps must not
  // hold anything between access codes (lib/process-maps.ts).
  if (isDemoMode()) return;
  const accountId = String(user._id);

  // Dedup guard (synchronous): skip if in flight or warmed < 4 min ago.
  if (_inFlight.has(accountId)) return;
  const last = _lastWarmAt.get(accountId);
  if (last !== undefined && Date.now() - last < WARM_DEDUP_MS) return;

  _inFlight.add(accountId);
  try {
    await runWarm(user, opts);
  } catch (err) {
    // Belt-and-suspenders: runWarm isolates per-project errors, but a failure
    // in selection/connect must still never escape this floating promise.
    console.error('[warm] run failed (non-fatal):', err instanceof Error ? err.message : err);
  } finally {
    _inFlight.delete(accountId);
    _lastWarmAt.set(accountId, Date.now());
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test-only helpers (mirror access-cache.ts) — NOT for production code paths.
// ─────────────────────────────────────────────────────────────────────────────

/** Test-only: clear the dedup state so cases start from a clean slate. */
export function _resetWarmStateForTests(): void {
  _lastWarmAt.clear();
  _inFlight.clear();
}
