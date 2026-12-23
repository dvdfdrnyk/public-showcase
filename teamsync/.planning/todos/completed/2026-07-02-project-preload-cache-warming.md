---
title: "Project preload — warm the GitHub data caches so cold project-page loads stop paying GitHub latency"
created: 2026-07-02
target_milestone: "v2.x perf"
priority: medium
source: "2026-07-02 perf triage session — cold /projects/[id] measured ~1.7-1.9s while server compute is 6-15ms; the gap is GitHub API round-trips in the SSR path. Operator proposed preloading projects on login with a settings-page filter (contributor / following / active)."
trigger: |
  Any of:
  - Cold project-page loads (first visit, or first visit after >5 min idle) still feel slow
    on PROD after the perf/page-load-diet branch ships. Measure first: the branch already
    makes warm hits fast (30s router cache reuses prefetched payloads; 5-min Mongo caches
    absorb repeat SSRs). This todo only pays off if the COLD number is what still hurts.
  - The team grows and "first open of a teammate's project" becomes a common cold path.
  - The wikilink/REPO surfaces get heavier (bigger repos → slower cold tree fetches).
related:
  - code/src/lib/github/cache.ts (getOrFetchTree/getOrFetchBlob — Mongo RepoCache, 5-min TTL + 304 revalidation + serve-stale)
  - code/src/lib/inbox/cache.ts + code/src/lib/inbox/issues.ts (getOrFetchIssueList wired into listIssues 2026-07-02; PER-ACCOUNT keys; write-invalidated by createIssue/updateIssue)
  - code/src/lib/github/access-cache.ts (in-memory 60s access cache — NOT worth warming; expires too fast)
  - code/src/lib/github/repo-structure.ts (the SSR orchestration these caches feed; also the fire-and-forget wikilink-build pattern to copy)
  - code/src/app/projects/[id]/page.tsx (the page whose cold TTFB this attacks)
  - code/src/jobs/scheduler.ts (in-process node-cron — candidate host for periodic warming)
  - .planning/todos/pending/2026-07-02-tier2-cloudfront-migration.md (orthogonal transport fix — see "Interaction with Tier-2" below)
---

# Project preload / cache warming

## Why (measured live 2026-07-02)

A **cold** `/projects/[id]` navigation took ~1.7-1.9 s (prod and local both), while envoy
reported **6-15 ms** of server compute. The gap is the GitHub API work the SSR must finish
before it can stream: recursive tree fetch (`getOrFetchTree` miss), open-issues list
(`listIssues` miss), plus the access check. Atlas is not a factor. **Warm** hits are now
fast (44-65 ms repeats measured after the perf branch) because three caches absorb the
work: the 30s client router cache, the Mongo `RepoCache` (tree, 5-min TTL), and the Mongo
`InboxCache` (issue lists, 5-min TTL, wired in 2026-07-02). The remaining problem is purely
**who pays to populate those caches** — today it's always the first human to click.

## Two approaches (build B; A only post-Tier-2, if ever)

### A. Client-side full prefetch (NOT recommended as first move)

Make the project links prefetch the FULL dynamic payload (`prefetch={true}` on the top-N
cards, or explicit `router.prefetch()` for the filtered set on /projects mount).

- Pro: zero server code; uses Next's router cache directly.
- Con: fires N speculative GitHub-bound SSRs the moment /projects renders. On today's
  HTTP/1.1 + connection-close transport those prefetches compete with real navigation in
  the browser's 6-connection pool — this is EXACTLY the queuing pathology measured on
  2026-07-02 (a nav RSC stuck 1540 ms behind prefetch traffic). Under Tier-2 (h2/h3
  multiplexing) that concern largely disappears — hence "A only post-Tier-2".
- Con: prefetch does the SSR but a later real visit past the 30s router-cache window
  re-does it; the warmth lives in the shortest-lived cache.

### B. Server-side cache warming (RECOMMENDED — this is the todo)

Proactively populate the **Mongo** caches (RepoCache tree + InboxCache issue lists) for the
user's relevant projects, in the background, so even a "cold" click lands on warm data and
SSR collapses to Atlas reads (fast). The warmth lives in the longest-lived, shared layer,
and the request path never changes.

**Phase 1 — warmer lib + two fire-and-forget triggers (no UI, sane default filter):**

1. New lib `code/src/lib/warm/project-warmer.ts`:
   - `warmProjectsForUser(user: AccountDocument, opts?): void` — fire-and-forget (App
     Runner is a persistent Node process; copy the wikilink-build pattern in
     repo-structure.ts: floating promise + `.catch` + NEVER throws into the caller).
   - Project selection (Phase-1 default, no settings): `Project.find({ status: 'active',
     'github_repos.0': { $exists: true } })` intersected with (user follows it OR user is a
     contributor). Cap at ~6, ordered by recent activity.
   - Per project, run through the SAME lib-gates the page uses (never raw Octokit):
     a. `withFreshToken(user, ...)` + `checkRepoAccess` → `refreshAccess(...)` (populates
        the 60s access cache; cheap, and skips warming repos the user lost access to);
     b. `getOrFetchTree(...)` (populates RepoCache — the expensive one; a 304 revalidation
        costs ~1 request when the repo hasn't changed);
     c. `listIssues({ owner, name, account: user, state: 'open', per_page: 30, page: 1 })`
        — MUST match the SSR seed's exact args in page.tsx `getInbox` so the per-account
        cache key matches (state/assignee/labels/page/pp are all in the key).
   - Bounded concurrency 2-3 (reuse the wikilink worker-pool helper) — protect the 0.25
     vCPU instance and the GitHub secondary-rate-limit budget.
   - Per-user dedup guard: in-memory `Map<accountId, lastWarmAt>` (copy access-cache.ts
     structure), skip if warmed < 4 min ago (just inside the 5-min TTL) or in flight.
2. Trigger 1 — login: at the end of the OAuth callback success path
   (app/api/auth/github/callback), fire `warmProjectsForUser(user)`.
3. Trigger 2 — /projects visit: in app/projects/page.tsx after `getAuthedUser()`, same
   fire-and-forget call (the dedup guard makes repeat visits free). This covers the
   "long-lived tab, never re-logs-in" case login misses.
4. Do NOT warm from node-cron in Phase 1. A cron warm must decrypt stored user tokens with
   no user present — it works technically (withFreshToken + stored refresh tokens), but
   decide deliberately whether "the server uses my GitHub token while I'm away" is wanted,
   and it multiplies GitHub traffic by (users × projects) every TTL window. Revisit only if
   the login/visit triggers prove insufficient.
5. Quota sanity: warm cost ≈ 2-3 GitHub requests per project (tree often a 304), ~15-20
   requests per login for 6 projects — negligible against 5000 req/hr/user.
6. Optional cheap multiplier: raise RepoCache tree TTL 5 → 15 min. Safe because the tree
   path already does conditional (304) revalidation and serve-stale; keeps warmth alive
   across a whole session. Leave InboxCache at 5 min — in-app writes invalidate it, but
   EXTERNAL GitHub edits don't, and issue lists staling >5 min is user-visible.

**Phase 2 — the settings filter (operator's design):**

- `Account.preload_prefs: { enabled: boolean, contributor: boolean, following: boolean,
  active_only: boolean, max_projects: number }` (defaults = Phase-1 behavior).
- Settings page: a "Preload" card with checkboxes (contributor / following / active-only)
  mirroring the existing notification-prefs UI patterns (ToggleRow etc.).
- Warmer reads prefs instead of the hardcoded default. Everything else unchanged.

**Verification:** add a one-line log per warm (`projects=N, ms=X, cache_hits=Y`); measure
cold-nav timing before/after on prod (DevTools, same method as 2026-07-02: click →
content-visible on a project not visited for >5 min). Target: cold ≈ warm (sub-300 ms
content-visible on Tier-1 transport).

## Interaction with Tier-2 CloudFront (read before choosing which to do first)

These two attack **different segments of the same slow navigation** and compose cleanly:

- **Tier-2 fixes transport, not origin latency.** CloudFront gives clients h2/h3
  multiplexing + connection reuse (kills the per-request TCP+TLS setup and the
  prefetch-queuing pathology). But its dynamic behaviors are deliberately
  **CachingDisabled** (auth safety — decided 2026-07-02), so CloudFront NEVER caches a
  project page: the GitHub-bound SSR wait passes straight through it. Expect Tier-2 to trim
  ~50-150 ms per request and fix pool queuing under load — it does approximately nothing
  for the 1.5 s cold GitHub wait.
- **This todo fixes origin latency, not transport.** Warming makes the SSR itself fast on
  cold clicks. It is transport-independent — works identically on Tier-1 and Tier-2 —
  because all warmth lives server-side in Mongo, a layer CloudFront never sees. No
  staleness interplay with CloudFront exists (the only edge-cached content is immutable
  `/_next/static/*`).
- **Sequencing guidance:** for the specific complaint "first open of a project is slow",
  THIS todo is the higher-yield fix; do it first if that's the pain. Do Tier-2 first if the
  pain is instead "everything has a little latency" or prefetch-queuing under concurrency.
  If approach **A** (client full prefetch) is ever chosen instead of B, flip that ordering:
  A multiplies request volume and NEEDS Tier-2's multiplexing to avoid re-creating the
  measured queuing problem.

## Effort

Phase 1 ≈ half a day (lib ~150 lines + 2 one-line triggers + tests for selection/dedup/
key-match). Phase 2 ≈ half a day (schema + settings card + tests). No new dependencies, no
infra changes, no migration.
