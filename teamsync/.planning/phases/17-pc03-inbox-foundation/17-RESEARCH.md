# Phase 17: PC-03 Inbox Foundation — Research

**Researched:** 2026-05-26
**Domain:** GitHub Issues integration (per-project inbox + cross-project My Inbox aggregation) + frontmatter-on-Issue-body schema + sub-issue rollup + CodeMirror 6 reuse
**Confidence:** HIGH for shipped substrates (Phase 10/11/12); HIGH for current GitHub REST surface (sub-issues + search + notifications all verified against docs.github.com in this session); MEDIUM for some UX details deliberately left to plan-phase per CONTEXT.

---

## RESEARCH COMPLETE

## Summary

Phase 17 sits on top of three fully-shipped substrates (Phase 10 OAuth + `withFreshToken` + `getInstallationOctokit`, Phase 11 read-path + `RepoCache` + `If-Modified-Since`, Phase 12 `commitAndPush` + `pullAndMerge` + CodeMirror 6 extension module). **Almost no greenfield infrastructure is required** — Phase 17 is largely composition + a few additive surfaces (Issues API route handlers, search route, sub-issue rollup utility, frontmatter parser, three React surfaces: per-project Inbox tab, merged `/inbox` page, project-detail TOC navigator).

The phase's primary risks are: (1) **introducing a tab pattern** on `ProjectDetailClient` (it currently inlines all content vertically — no tabs today); (2) **`gray-matter` install vs. reuse `yaml` v2.9** (yaml lib already present, gray-matter NOT installed — recommend reusing `yaml` for consistency with Phase 11 parser); (3) **AuditLog enum extension concurrent with whatever else lands in v2.1.X** — Phase 17 adds 6 new actions on top of the current 35.

**Primary recommendation:** Build Phase 17 as ~6-7 plans following the locked Plan 16-style structure: (17-01) schema + AuditLog enum extension + frontmatter parser lib; (17-02) GitHub Issues API lib-gate (mirror `github/write.ts` shape) + cache + sub-issue rollup utility; (17-03) per-project Inbox tab + introduce TabBar primitive on `ProjectDetailClient`; (17-04) merged `/inbox` cross-project view + Search API integration + 5-min cache; (17-05) Notification polling hook + 304-aware cache; (17-06) TOC navigator for Project detail page (sticky sidebar + IntersectionObserver scroll-spy, no library); (17-07) Manual UAT runbook `17-VERIFICATION.md`.

---

<user_constraints>

## User Constraints (from 17-CONTEXT.md)

### Locked Decisions

CONTEXT.md locks 14 decisions across 14 areas. Verbatim summary:

**Storage + API (Areas #1–#3):**
- **Area #1 — Storage layer LOCKED:** GitHub Issues = source of truth. team-sync Mongo = optional read-cache only. No team-sync-canonical inbox-item collection. @-mentions via GitHub native (assignees + body `@username`). Closure = Issue close on GitHub.
- **Area #2 — Cross-project query LOCKED:** GitHub Search API `GET /search/issues?q=is:open+is:issue+assignee:@me`. 5-min in-process cache. Separate rate limit (30/min authenticated). Re-evaluate caching above 50 repos.
- **Area #3 — Notification polling LOCKED:** `GET /notifications` with 5-10min cache + `If-Modified-Since` 304s. ~120 calls/hr at 10 users.

**Estimate schema + rollup (Areas #4–#6):**
- **Area #4 — Estimate field LOCKED:** Three-tier `{ manual, claude_assistant, claude_centric }`. Point or range (`value` OR `low+high`). Units = `hours | days | weeks | months` only (no minutes, no years).
- **Area #5 — Subtask rollup LOCKED:** Auto-sum-with-override. Range arithmetic (`low_sum + high_sum`). UI badge: "auto-summed" vs "manually pinned". Pin-break-on-child-change UX is OPEN at plan-phase.
- **Area #6 — Actual-time-on-close LOCKED:** Optional + soft default. Pre-fill `time_since_creation`. Empty value allowed.

**Permission + editor (Areas #7–#8):**
- **Area #7 — Permission model LOCKED:** Hybrid GitHub-default + per-project override. v2.1.1 default = `github_default`. Schema includes `'github_default' | 'project_lead_only' | 'rbac'`. UI for override modes hidden until needed.
- **Area #8 — Editor surface LOCKED:** CodeMirror 6 (reuse Phase 12 substrate).

**Frontmatter + sub-issues (Areas #9–#10):**
- **Area #9 — `context_files` field LOCKED:** Path A — YAML frontmatter in Issue body. Hand-editable on github.com. Aligns with `.team-sync.yml` convention pattern.
- **Area #10 — Sub-issue depth LOCKED:** 2 levels (parent → children → grandchildren). Arbitrary-depth deferred as triggered upgrade.

**UI surfaces (Areas #11–#14):**
- **Area #11 — Inbox UI surface LOCKED:** New tab on Project detail page (sibling to Overview/Repo/Threads/Activity).
- **Area #12 — My Inbox cross-project nav LOCKED:** Merge into existing `/inbox` route (NOT a new route). v1 notification surface stays intact; v2 GitHub Issues display as a separate section above/below.
- **Area #13 — Deferred scope boundary LOCKED:** Recommended scope (no operator override during discuss-phase). Must-ship: create/list/close, cross-project My Inbox, context-file attach, sub-issue 2-level rollup, three-tier schema, actual-time-on-close, notification polling, TOC nav. Defer: permission override UI, smart filters, bulk actions, mobile responsive, arbitrary depth.
- **Area #14 — Project detail TOC navigator LOCKED (operator addition):** Cross-cutting addition. Sidebar/dropdown/strip choice → plan-phase. Scroll-spy yes/no → plan-phase. Mobile treatment → plan-phase.

### Claude's Discretion

CONTEXT.md flags these as plan-phase decisions (the planner picks; no user re-consultation required):

- **Search-API pagination above 30 results** (CONTEXT Area #2 "Open at plan-phase")
- **Cache invalidation strategy** on Issue create/close (push-invalidate vs TTL-only) — Area #2
- **Whether polling fires only on inbox page-view or background-continuous** — Area #3
- **Notification badge surface** (header dot vs sidebar count) — Area #3
- **Pin-break-on-child-change** UX (Area #5)
- **@mention autocomplete in CodeMirror** — Area #13 "17 if cheap, defer otherwise"
- **TOC navigator** shape (sidebar / dropdown / strip), scroll-spy (yes/no), mobile treatment (Area #14)
- **My Inbox section placement** within `/inbox` page (above v1 notifications, below, or interleaved) — Area #12

### Deferred Ideas (OUT OF SCOPE)

Verbatim from CONTEXT.md `<deferred_for_followup>`:

- Permission override modes (`project_lead_only` / `rbac`) UI implementation
- Saved searches / smart filters on My Inbox
- Bulk multi-select actions on inbox list
- Webhook migration replacing notification polling (C-23 v2.2.X trigger)
- AI auto-estimation populating `claude_assistant` / `claude_centric` fields (v2.2.1)
- AI-assisted context-file generation from prompt (C-25, gated on ANTHROPIC_API_KEY)
- "Time Saved with Claude" derived metric (C-36, gated on AI auto-estimation + actual-time tracking)
- Backlinks panel on inbox-item-detail (Phase 19 PC-06 pairs the index with the panel)
- Wikilink syntax in `context_files` (Phase 19 PC-06)
- Inbox-only mobile responsive treatment — inherits v1-era mobile-overhaul todo
- Arbitrary sub-issue depth (>2) — triggered upgrade

</user_constraints>

---

<phase_requirements>

## Phase Requirements

REQUIREMENTS.md INBOX-01..09 are pre-defined. Mapping each to research findings that support implementation:

| ID | Description | Research Support |
|----|-------------|------------------|
| **INBOX-01** | Project-scoped inbox panel; create Issues from inside team-sync via App identity | Q1 (Octokit Issues API), Q3 (App-identity write path mirrors Phase 12), Q9 (`ProjectDetailClient` tab insertion point) |
| **INBOX-02** | Cross-project My Inbox via Search API `q=is:open+is:issue+assignee:@me`; 5-min cache | Q2 (Search API confirmed at `GET /search/issues`; 30/min rate limit verified) |
| **INBOX-03** | Linked markdown `context_files` (frontmatter path list); commit via Phase 12 write substrate | Q4 (YAML frontmatter parser — reuse `yaml` v2.9.0 already in repo, NOT install `gray-matter`); Q5 (`commitAndPush` reused unchanged) |
| **INBOX-04** | Three-tier estimates schema day-1 (`manual` populated, `claude_assistant`/`claude_centric` null until v2.2.X) | Q4 (frontmatter shape lives in Issue body, parsed via `yaml` lib) |
| **INBOX-05** | Sub-issues (GitHub native parent/child); parent auto-sums children with "manual override" state when pinned | Q6 (sub-issues REST API 5 endpoints confirmed; same-owner-only constraint; 2-level cap is application-enforced) |
| **INBOX-06** | Poll `GET /notifications` per user (~5min) + `If-Modified-Since` 304s; webhook deferred | Q7 (304 semantics + `X-Poll-Interval` header verified; cache pattern from Phase 11 reused) |
| **INBOX-07** | Permission model: GitHub default + per-project override toggle (`project_lead_only`/`rbac` scaffolded, UI hidden) | Q8 (schema field `Project.inbox_permission_mode` follows Phase 16's `classification` rename pattern — additive, no migration) |
| **INBOX-08** | Actual-time-on-close optional + soft default (`time_since_creation` pre-fill) | Q4 (`actual_time` field in same frontmatter block) |
| **INBOX-09** | CodeMirror 6 editor surface (reuse Phase 12); v2.2.X Monaco swap trigger if insufficient | Q5 (`code/src/lib/codemirror/extensions.ts` already shared by Phase 11 + 12; Phase 17 adds another consumer) |

</phase_requirements>

---

## Project Constraints (from STATE.md + recent code state)

No `./CLAUDE.md` exists at project root, so codebase rules are extracted from STATE.md, ROADMAP.md, and recent commit context:

1. **No `"type": "module"` in `code/package.json`** — verified 2026-05-26. Phase 12 ESM revert (commit `abe8d74` + parallel-session revert) is in effect. Phase 17 MUST NOT re-introduce `"type": "module"`. CommonJS `require()` semantics apply where backend code uses dynamic imports.
2. **AWS Tier-0 deploy state** — manual `docker push` to ECR `:latest`; App Runner auto-deploys on push. Tier 1+ (GH Actions tag-push pipeline) is disabled per CDK `deployTier` strip. Phase 17 deploys via the same manual path.
3. **Live App Runner image** = `sha256:49d34a22…` built from main HEAD `50cf271` (functionally `a4175ee` + STATE docs). Phase 17 work commits on top of this.
4. **Atlas backfill for Phase 16 `repo_profile`→`classification` rename still pending** — runtime transition layer covers un-backfilled docs indefinitely (CONTEXT D-10a in 16-CONTEXT.md). Phase 17 schema additions are PURELY ADDITIVE (`Project.inbox_permission_mode` defaults to `'github_default'`) so no migration is required; backfill is data-tidy not a hard gate.
5. **AuditLog enum is at 35 values** (cumulative through Phase 16); Phase 17 adds 6 → 41. Pattern is "append-only" (no rename, no removal). See `code/src/models/AuditLog.ts` lines 43-84.
6. **`code/src/app/inbox/page.tsx` is the v1 surface** — currently a 37-line client component that fetches `/api/auth/me` then renders `<NotificationList accountId={accountId} />` (which already has its own internal ALL/UNREAD/MENTIONS/DISMISSED tab bar). Area #12 lock = ADD a "Issues assigned to me" section above or below `<NotificationList>`.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Per-project Issues list rendering | Frontend Server (SSR via App Router) | Browser | `ProjectDetailClient` is a `'use client'` component but its first paint can be SSR-prefetched like the existing repo structure path in `app/projects/[id]/page.tsx` lines 179-225. |
| Issues API mutations (create/close/reopen/assign/label) | API / Backend (Next.js route handler) | — | Mirror Phase 12 `withAuth`-wrapped routes; no direct Octokit calls from the browser per the lib-gate pattern (PATTERNS §3 enforced in Phase 11/12). |
| Cross-project My Inbox query (`/search/issues`) | API / Backend | Database (Mongo for 5-min cache row) | Search API call goes server-side because (a) it consumes the user's OAuth token which never leaves the server, (b) 30/min budget needs a shared cache (in-process Map or Mongo collection). |
| Notification polling | Browser → API / Backend | — | Browser uses `setInterval` polling client-side; each tick hits `/api/inbox/notifications` which calls `GET /notifications` with the cached `Last-Modified` header (lib-gate enforced). |
| Frontmatter parse/serialize | Lib utility (`code/src/lib/inbox/frontmatter.ts`) | — | Pure function — reuses existing `yaml` v2.9.0 already in repo. Mirrors `code/src/lib/github/team-sync-yml.ts` pattern. |
| Sub-issue parent/child sum-of-children | Lib utility (`code/src/lib/inbox/rollup.ts`) | — | Pure function over frontmatter-parsed payloads. Range arithmetic = `{low: sum(low_i), high: sum(high_i)}`. |
| Inbox tab + TabBar primitive | Browser (React client component) | Frontend Server | Mounts under `ProjectDetailClient`; this introduces a NEW primitive (no existing tab UI on Project detail today). |
| Cross-cutting TOC navigator | Browser (React client component) | — | IntersectionObserver-based scroll-spy. No library needed (verified Q11 below). |
| Permission-mode schema | Database (Mongoose) | — | Additive field on Project doc; v2.1.1 effective value = `'github_default'`. |
| Audit log emission | API / Backend (`recordAudit`) | — | Reuses existing `code/src/lib/audit.ts` lib-gate (Phase 10 pattern). |

---

## Standard Stack

### Core (all already installed)

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@octokit/rest` | `22.0.1` | GitHub REST API client | Already in `code/package.json`; centralized via `code/src/lib/github/client.ts` (Phase 11) + `code/src/lib/github/write.ts` (Phase 12). [VERIFIED: npm registry] |
| `@octokit/app` | `16.1.2` | App installation auth | Already in repo; used by `code/src/lib/github-app.ts` `getInstallationOctokit()`. [VERIFIED: npm registry] |
| `@octokit/plugin-throttling` | `11.0.3` | Rate-limit plugin (returns `false` from `onRateLimit` per Phase 11 D-03) | Already wired into `makeGitHubClient` factory. [VERIFIED: npm registry] |
| `yaml` | `2.9.0` | YAML parse + stringify with `Document.errors[]` API | Already in repo, used by `code/src/lib/github/team-sync-yml.ts`. Recommended over `gray-matter` for Phase 17 consistency. [VERIFIED: package-lock.json] |
| `@codemirror/lang-markdown` | `6.2.0` | CodeMirror 6 markdown editor extension | Already in repo; Phase 17 reuses the Phase 12 `code/src/lib/codemirror/extensions.ts` exports. [VERIFIED: npm registry] |
| `@uiw/react-codemirror` | `4.25.10` | React wrapper for CodeMirror 6 | Already in repo; Phase 11/12 component pattern. [VERIFIED: package-lock.json] |
| `mongoose` | `9.3.0` | ODM for Mongo | Already in repo. [VERIFIED: package-lock.json] |
| `zod` | `3.23.8` | Request payload validation | Already in repo; Phase 12 routes use it. [VERIFIED: package-lock.json] |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `node-diff3` | `3.2.0` | 3-way merge for conflict resolution | Reuse only if Phase 17 hits a frontmatter merge conflict (rare — Issue body edits are quasi-serialized via GitHub Issues API). [VERIFIED: package-lock.json] |
| `framer-motion` | `12.38.0` | Tab transition animations (optional) | Optional polish on TabBar primitive; skip if it complicates SSR. [VERIFIED: package-lock.json] |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `yaml` v2.9 for frontmatter | `gray-matter` v4.0.3 | gray-matter parses BOTH frontmatter + body in one call (convenience). BUT: requires a new dependency, doesn't preserve YAML formatter nuances as deterministically as raw `yaml.parse/stringify`, and Phase 11's parser already uses `yaml` v2 — keeping one YAML lib reduces cognitive load. [CITED: gray-matter README, npm 4.0.3 confirmed] **Recommend `yaml` v2.9.** |
| IntersectionObserver scroll-spy (hand-rolled) | `react-scrollspy-nav` / `react-ui-scrollspy` / `react-scrollspy` | All ~3-4yr-old packages with sub-1k weekly downloads. IntersectionObserver is a stable browser API (since 2017) and hand-rolling is ~30 lines. Recommend hand-rolled. [VERIFIED via WebSearch 2026-05-26; CITED: MDN IntersectionObserver] |
| Mongoose-cached search results | In-process Map cache | Cross-project My Inbox = per-user query. In-process Map cache (keyed by `account_id`, TTL 5min, reset on process restart) is simpler than adding a Mongo collection. Phase 11 uses RepoCache for tree+blob; Phase 17's search results are smaller (single doc with ~30 Issue summaries) and per-user. **Recommend in-process Map.** [ASSUMED — plan-phase may revise if multi-instance App Runner ever lands] |
| Polling on inbox page-view only | Background-continuous polling via service worker | Service worker is overkill for v2.1.1. Page-view polling (with `expectNotification()`-style burst pattern from `useNotifications.ts`) is the simplest. **Recommend page-view polling** matching the existing v1 notification hook shape. [ASSUMED — CONTEXT Area #3 leaves this open] |

**Installation:**
```bash
# NO new packages required. All deps already in code/package.json.
# Verify: cat code/package.json | grep -E '@octokit|yaml|codemirror|node-diff3'
```

**Version verification (run 2026-05-26):**
- `@octokit/rest`: `22.0.1` latest confirmed via `npm view @octokit/rest version`
- `gray-matter`: `4.0.3` latest (NOT installing — using `yaml` instead)
- `yaml`: `2.9.0` already in repo

---

## Package Legitimacy Audit

> Phase 17 installs **zero new external packages**. All dependencies are already in `code/package.json` and have been used by Phases 10/11/12 in production for weeks. slopcheck unnecessary; this audit is a no-op.

| Package | Registry | Age | Downloads | Source Repo | Disposition |
|---------|----------|-----|-----------|-------------|-------------|
| (none) | — | — | — | — | Phase 17 adds no new packages |

**Packages flagged as suspicious:** none
**Packages removed:** none

---

## Architecture Patterns

### System Architecture Diagram

```
                       ┌─────────────────────────────────────────┐
                       │ Browser (React client components)        │
                       │                                          │
                       │  ┌────────────────────┐  ┌─────────────┐ │
                       │  │ ProjectDetailClient│  │ /inbox page │ │
                       │  │   ↓ TabBar (NEW)   │  │  ↓ section1 │ │
                       │  │   ┌──────────────┐ │  │   v1 noti   │ │
                       │  │   │ InboxTab    │ │  │  ↓ section2 │ │
                       │  │   │ (per-project)│ │  │  v2 inbox   │ │
                       │  │   └──────────────┘ │  │  (NEW)      │ │
                       │  │   ↓ TOC nav (NEW)  │  └─────────────┘ │
                       │  └────────────────────┘                  │
                       └──────────────┬──────────────────────────┘
                                      │ fetch
                                      ▼
       ┌──────────────────────────────────────────────────────────────┐
       │ Next.js App Router — API routes (withAuth-protected)          │
       │                                                                │
       │  /api/projects/[id]/inbox/*       /api/inbox/me               │
       │     GET   (list issues)              GET (search /issues)     │
       │     POST  (create issue)             ─ uses /search/issues    │
       │     PATCH (update/close/reopen)                                │
       │     POST  /sub-issue (link parent)  /api/inbox/notifications  │
       │     DELETE /sub-issue (unlink)         GET (poll /notifs)     │
       │                                                                │
       │  All routes go through code/src/lib/inbox/* lib-gates          │
       └──────────────┬───────────────────────────────────────────────┘
                      │
                      ▼
       ┌──────────────────────────────────────────────────────────────┐
       │ code/src/lib/inbox/ (NEW lib gate — mirrors github/write.ts)  │
       │                                                                │
       │  - issues.ts        (Octokit Issues API wrappers)              │
       │  - search.ts        (Search API + in-proc cache)               │
       │  - notifications.ts (Notifications API + If-Modified-Since)    │
       │  - frontmatter.ts   (yaml-v2 parse/stringify on Issue body)   │
       │  - rollup.ts        (sub-issue sum-of-children arithmetic)    │
       │                                                                │
       │  Imports from code/src/lib/github/                             │
       │     - withFreshToken (Phase 10)                                │
       │     - getInstallationOctokit (Phase 10)                        │
       │     - commitAndPush, pullAndMerge (Phase 12) for context_files│
       └──────────────┬───────────────────────────────────────────────┘
                      │
              ┌───────┴────────┐
              ▼                ▼
       ┌──────────────┐  ┌────────────────────────┐
       │ MongoDB       │  │ GitHub REST API          │
       │ - Project doc │  │ - /repos/.../issues      │
       │   (+inbox_   │  │ - /repos/.../issues/X/  │
       │    permission│  │   sub_issues             │
       │    _mode)    │  │ - /search/issues         │
       │ - AuditLog   │  │ - /notifications         │
       │   (+6 actions)│  │ - /repos/.../contents/   │
       └──────────────┘  │   (for context_files)    │
                         └──────────────────────────┘
```

### Recommended Project Structure

```
code/src/
├── lib/
│   ├── inbox/                        # NEW lib-gate
│   │   ├── issues.ts                 # Octokit Issues API wrappers
│   │   ├── issues.test.ts
│   │   ├── search.ts                 # GitHub Search API + cache
│   │   ├── search.test.ts
│   │   ├── notifications.ts          # GET /notifications + If-Modified-Since
│   │   ├── notifications.test.ts
│   │   ├── frontmatter.ts            # yaml-v2 parse/stringify for Issue body
│   │   ├── frontmatter.test.ts
│   │   ├── rollup.ts                 # sum-of-children range arithmetic
│   │   └── rollup.test.ts
│   ├── github/                       # (Phase 11/12 — unchanged)
│   │   ├── client.ts
│   │   ├── cache.ts
│   │   └── write.ts                  # reused by context_files path
│   └── audit.ts                      # (Phase 10 — extends AuditLogAction)
├── models/
│   ├── AuditLog.ts                   # MODIFY: add 6 actions
│   └── Project.ts                    # MODIFY: add inbox_permission_mode field
├── app/
│   ├── api/
│   │   ├── projects/[id]/
│   │   │   └── inbox/
│   │   │       ├── route.ts          # GET list / POST create
│   │   │       └── [number]/
│   │   │           ├── route.ts      # GET / PATCH (close/reopen/update)
│   │   │           └── sub-issue/route.ts  # POST/DELETE
│   │   ├── inbox/
│   │   │   ├── me/route.ts           # GET cross-project search
│   │   │   └── notifications/route.ts# GET polling
│   │   └── …
│   ├── inbox/
│   │   └── page.tsx                  # MODIFY: add v2 section
│   └── projects/[id]/
│       └── page.tsx                  # MODIFY: prefetch inbox; pass to client
├── components/
│   ├── ProjectDetailClient.tsx       # MODIFY: introduce TabBar primitive
│   ├── inbox/                        # NEW component family
│   │   ├── TabBar.tsx                # NEW primitive (Project detail)
│   │   ├── ProjectInboxPanel.tsx     # NEW (Project detail Inbox tab)
│   │   ├── IssueList.tsx             # NEW
│   │   ├── IssueDetail.tsx           # NEW
│   │   ├── CreateIssueModal.tsx      # NEW
│   │   ├── EstimatePicker.tsx        # NEW (three-tier UI; v2.1.1 only `manual` visible)
│   │   ├── ContextFilesSidebar.tsx   # NEW
│   │   ├── SubIssueLinker.tsx        # NEW
│   │   ├── RollupBadge.tsx           # NEW (auto-summed vs manually-pinned)
│   │   ├── MyInboxSection.tsx        # NEW (rendered inside /inbox/page.tsx)
│   │   ├── NotificationDot.tsx       # NEW (header polling badge)
│   │   └── ProjectTOCNavigator.tsx   # NEW (sidebar/strip; scroll-spy via IO)
│   └── NotificationList.tsx          # UNCHANGED (v1 surface kept intact)
└── hooks/
    ├── useInboxIssues.ts             # NEW (per-project list)
    ├── useMyInbox.ts                 # NEW (cross-project)
    ├── useInboxNotifications.ts      # NEW (polling + 304)
    └── useScrollSpy.ts               # NEW (TOC navigator)
```

### Pattern 1: lib-gate (PATTERNS §3 from Phase 11/12)

**What:** Every Phase 17 API route handler MUST call into `code/src/lib/inbox/*` for GitHub Issues access. No route ever calls `Octokit.rest.issues.*` directly. Single point of OAuth token decryption, rate-limit handling, error translation, and audit emission.

**When to use:** Any new route in `code/src/app/api/projects/[id]/inbox/*` or `code/src/app/api/inbox/*`.

**Example:**
```typescript
// Source: pattern from code/src/lib/github/write.ts (Phase 12) — apply identical structure
// code/src/lib/inbox/issues.ts
import { Octokit } from '@octokit/rest';
import { withFreshToken } from '@/lib/github-app';
import { recordAudit } from '@/lib/audit';
import type { AccountDocument } from '@/models/Account';

export interface CreateIssueArgs {
  owner: string;
  name: string;
  title: string;
  body: string;
  labels?: string[];
  assignees?: string[];
  account: AccountDocument;
}

export async function createIssue(args: CreateIssueArgs): Promise<{ number: number; html_url: string; node_id: string }> {
  return withFreshToken(args.account, async (token) => {
    const octokit = new Octokit({ auth: token, userAgent: 'team-sync/v2.1' });
    const res = await octokit.request('POST /repos/{owner}/{repo}/issues', {
      owner: args.owner,
      repo: args.name,
      title: args.title,
      body: args.body,
      labels: args.labels,
      assignees: args.assignees,
    });
    await recordAudit({
      account_id: args.account._id as import('mongoose').Types.ObjectId,
      action: 'inbox_create',
      repo: { owner: args.owner, name: args.name },
      target_path: `issues/${res.data.number}`,
      success: true,
    });
    return { number: res.data.number, html_url: res.data.html_url, node_id: res.data.node_id };
  });
}
```

### Pattern 2: User-OAuth vs App-installation dual-auth (Phase 12 D-NEW-12-A)

**What:** Use the USER OAuth token for content/issue commits (so the author is the actual user, mentions work natively). Use the INSTALLATION token only for system-emitted writes (the digest commit pattern from Phase 12).

**When to use:** Every Issues API call — use `withFreshToken(account, ...)`. The Installation Octokit is only needed when Phase 17 writes context_files on the user's behalf AS the bot, which the CONTEXT does NOT require (context_files are user-authored — use the same user-OAuth path as Issue body).

**Example:**
```typescript
// Source: code/src/lib/github/write.ts lines 38-46 — Phase 12 dual-Octokit pattern
// Phase 17 uses the USER octokit path for Issues + context_files (no bot writes needed)
return withFreshToken(account, async (token) => {
  const userOctokit = new Octokit({ auth: token, userAgent: 'team-sync/v2.1' });
  // ... call /issues / /sub_issues / /search/issues / /notifications via userOctokit
});
```

### Pattern 3: Frontmatter parsing on Issue body (mirrors `team-sync-yml.ts`)

**What:** Issue body strings carry a YAML frontmatter block at the top (per CONTEXT Area #9). Parser returns `{ frontmatter: TInboxFrontmatter | null, body: string, errors: ParseError[] }`. Mirrors `code/src/lib/github/team-sync-yml.ts` shape (RESEARCH Q4 detail below).

**When to use:** Every Issue read (parse) + every Issue write (stringify back).

**Example:**
```typescript
// Source: pattern from code/src/lib/github/team-sync-yml.ts (Phase 11)
// code/src/lib/inbox/frontmatter.ts
import YAML from 'yaml';

export interface InboxFrontmatter {
  context_files?: string[];
  estimated_time?: {
    manual?: { value: number; unit: 'hours'|'days'|'weeks'|'months' }
                  | { low: number; high: number; unit: 'hours'|'days'|'weeks'|'months' };
    claude_assistant?: null;     // populated v2.2.1+
    claude_centric?: null;       // populated v2.2.1+
  };
  actual_time?: { value: number; unit: 'hours'|'days'|'weeks'|'months' };
  rollup?: 'auto' | 'manual';    // sub-issue parent state
}

const FRONTMATTER_RE = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/;

export function parseIssueBody(rawBody: string): {
  frontmatter: InboxFrontmatter | null;
  body: string;
  errors: ParseError[];
} {
  const match = FRONTMATTER_RE.exec(rawBody);
  if (!match) return { frontmatter: null, body: rawBody, errors: [] };

  const doc = YAML.parseDocument(match[1]);
  const errors = doc.errors.map(e => ({ severity: 'error' as const, code: 'parse_failed', message: e.message }));
  if (errors.length > 0) return { frontmatter: null, body: rawBody, errors };

  const fm = doc.toJSON() as InboxFrontmatter;
  // Validate units (D-Area-4)
  // …
  return { frontmatter: fm, body: match[2], errors: [] };
}

export function serializeIssueBody(fm: InboxFrontmatter | null, body: string): string {
  if (!fm || Object.keys(fm).length === 0) return body;
  const yamlText = YAML.stringify(fm).trimEnd();
  return `---\n${yamlText}\n---\n\n${body}`;
}
```

### Pattern 4: TabBar introduction on `ProjectDetailClient`

**What:** `code/src/components/ProjectDetailClient.tsx` (~660 lines) currently has NO tab UI. It inlines content vertically (project header → description → repo body → tasks → threads). CONTEXT Area #11 locks "Inbox sits as a sibling tab: Overview | Repo | Threads | Inbox | Activity" — but no tab primitive exists today. Phase 17 introduces it.

**When to use:** Wave 0 (Plan 17-03 builds the primitive; subsequent waves consume it).

**Example:**
```typescript
// NEW pattern — no prior example in codebase
// code/src/components/inbox/TabBar.tsx
'use client';
import { useState } from 'react';

interface Tab { value: string; label: string; count?: number; }
interface TabBarProps {
  tabs: Tab[];
  initial: string;
  onChange: (value: string) => void;
  children: (active: string) => React.ReactNode;
}

export default function TabBar({ tabs, initial, onChange, children }: TabBarProps) {
  const [active, setActive] = useState(initial);
  return (
    <div>
      <div className="flex gap-4 border-b border-[#2E2E2E] mb-4">
        {tabs.map(t => (
          <button
            key={t.value}
            onClick={() => { setActive(t.value); onChange(t.value); }}
            className="text-xs uppercase tracking-widest pb-2"
            style={{
              color: active === t.value ? '#EFECE7' : '#A39C8F',
              borderBottom: active === t.value ? '2px solid #EFECE7' : '2px solid transparent',
            }}
          >
            {t.label} {t.count != null && <span className="text-[#A39C8F]">({t.count})</span>}
          </button>
        ))}
      </div>
      {children(active)}
    </div>
  );
}
```

Visual style copied from `code/src/components/NotificationList.tsx` lines 38-52 (matches v1 aesthetic).

### Pattern 5: IntersectionObserver-based scroll-spy (TOC navigator)

**What:** Project detail TOC navigator (CONTEXT Area #14) — sticky sidebar listing sections with active-section highlighting as the user scrolls. Hand-rolled via the IntersectionObserver browser API.

**When to use:** Plan 17-06 (TOC navigator).

**Example:**
```typescript
// Source: hand-rolled (no library); pattern: MDN IntersectionObserver docs (stable since 2017)
// code/src/hooks/useScrollSpy.ts
import { useEffect, useState } from 'react';

export function useScrollSpy(sectionIds: string[], rootMargin = '-30% 0% -60% 0%'): string {
  const [active, setActive] = useState(sectionIds[0] ?? '');
  useEffect(() => {
    if (sectionIds.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter(e => e.isIntersecting)
          .sort((a, b) => a.target.getBoundingClientRect().top - b.target.getBoundingClientRect().top);
        if (visible.length > 0) setActive(visible[0].target.id);
      },
      { rootMargin, threshold: 0 },
    );
    sectionIds.forEach(id => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [sectionIds, rootMargin]);
  return active;
}
```

### Anti-Patterns to Avoid

- **Direct Octokit calls in route handlers** — every Issues access goes through `code/src/lib/inbox/*`. Plan-checker enforces lib-gate (PATTERNS §3).
- **Creating a Mongo "InboxItem" collection** — CONTEXT Area #1 explicitly forbids. GitHub Issues IS the schema carrier. Mongo is optional read-cache only.
- **Re-introducing `"type": "module"` to package.json** — Phase 12 reverted this; breaks esbuild prod build. See "Landmines" below.
- **Storing context_files content in Mongo** — context_files are committed to the linked repo via Phase 12 `commitAndPush`. Mongo only stores cached READ copies via Phase 11's existing `RepoCache` shape.
- **Polling continuously in the background tab** — CONTEXT Area #3 leaves cadence open; recommend page-view polling only to stay under the implicit user-count budget.
- **Search API pagination beyond `per_page=100`** — Search Issues API caps `per_page` at 100; for users with >100 open assigned Issues, the page-2 fetch ALSO costs against the 30/min budget. Plan-phase decides: cap at 100 with "showing newest 100" notice, or accept the second page cost.
- **Bot identity for Issue creation** — Issues created by team-sync must be USER-authored (so @-mentions notify correctly, assignment shows the user's avatar, audit trail attributes correctly). Use the `withFreshToken` path, NOT `getInstallationOctokit`.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| GitHub Issues CRUD | Custom HTTP wrappers around `api.github.com/repos/.../issues` | `Octokit.request('POST /repos/{owner}/{repo}/issues', …)` | Octokit handles auth, retry, error translation, type-safe param names. |
| Sub-issue parent/child | Mongo collection tracking sub-issue links | GitHub native sub-issues API (5 endpoints) | Native API gives free progress tracking + project-board integration; cross-org support landed 2025. [VERIFIED docs.github.com 2026-05-26] |
| Cross-project assignee aggregation | Iterate all linked repos, call `/issues?assignee=` on each | `GET /search/issues?q=is:open+is:issue+assignee:@me` (1 call) | Search API is the single-call surface; 30/min budget vs 5000/hr per-repo. [CITED: docs.github.com/en/rest/search/search] |
| Notification polling without 304 awareness | `setInterval` on `GET /notifications` raw | `GET /notifications` WITH `If-Modified-Since` + respect `X-Poll-Interval` header | 304 responses don't count against rate limit; `X-Poll-Interval` server-recommended cadence. [VERIFIED docs.github.com/en/rest/activity/notifications] |
| YAML frontmatter parsing | Regex-only `^---\n(.*?)\n---` parser | `yaml` v2.9 `parseDocument` + `Document.errors[]` | Phase 11 already uses this lib. Structured error API maps cleanly to AuditLog (`team_sync_yml_invalid` pattern). [VERIFIED package-lock.json] |
| Scroll-spy active section | Throttled `scrollY` event listener | `IntersectionObserver` API | Native, debounced by the browser, no JS-throttle bugs, supported since 2017. [CITED: MDN IntersectionObserver] |
| Range arithmetic for rollup | Per-row min/max math in React | Pure `lib/inbox/rollup.ts` with point-or-range union types | Centralized so the future v2.2.X AI auto-estimation rollup uses the same function. |
| Conflict resolution for Issue body | `node-diff3` 3-way merge | Defer — Issues API is quasi-serialized via GitHub (last writer wins, but body conflicts are rare) | Phase 12 has the substrate; reuse ONLY if a real conflict appears at plan-execute. |

**Key insight:** GitHub provides nearly every primitive Phase 17 needs as a native API — @-mentions, assignment, labels, sub-issue rollup, notifications, search. Building Mongo-side equivalents would re-implement free GitHub features at higher cost and lower fidelity (no native mobile-app push, no email forwarding, no GitHub-side audit trail). CONTEXT Area #1's "Issues IS the schema" decision is the architectural lock that makes everything else simple.

---

## Common Pitfalls

### Pitfall 1: Re-introducing `"type": "module"` to `code/package.json`

**What goes wrong:** esbuild prod build (`npm run build:server`) breaks; the App Runner image fails to boot.

**Why it happens:** Some npm packages (especially newer Octokit-ecosystem packages) recommend ESM. Developer reads docs, adds `"type": "module"`, doesn't realize the esbuild config in `code/package.json` `build:server` script bundles to a CJS output expected by `node dist-server/server.js`.

**How to avoid:** Verify `code/package.json` does NOT have `"type": "module"` before/after any Phase 17 changes. (Phase 12 ESM revert is the prior incident — commit `abe8d74` introduced; parallel session reverted.)

**Warning signs:** Build error mentions `ERR_REQUIRE_ESM` or `Cannot use import statement outside a module` when running `npm run build:server`.

### Pitfall 2: Tying inbox writes to the bot identity instead of user OAuth

**What goes wrong:** Issues show "team-sync[bot] created this issue" with no user attribution. @-mentions don't notify because the bot identity isn't tied to a GitHub user. Assignees can't be set because installation tokens have limited scope on issue assignment in some cases.

**Why it happens:** Phase 12's `pullAndMerge` uses the installation Octokit for MERGE commits — easy to copy that pattern reflexively.

**How to avoid:** Phase 17 lib-gate functions take an `AccountDocument` arg and ALWAYS wrap in `withFreshToken(account, async (token) => …)`. NO `getInstallationOctokit()` calls in `code/src/lib/inbox/*`.

**Warning signs:** Test asserts `expect.objectContaining({ user: { login: 'teamsync-app[bot]' } })` when it should be the user's login.

### Pitfall 3: Octokit v22 ESM/CJS confusion in route handlers

**What goes wrong:** Some Octokit v22 sub-packages export ESM-only modules (`@octokit/auth-app` `@octokit/request`). Importing them in route handlers can throw `ERR_REQUIRE_ESM` if the build pipeline isn't ESM-friendly.

**Why it happens:** Phase 16 hit this exact issue during dev-server (commit `abe8d74` then revert). Phase 12 and Phase 16 settled on `@octokit/rest` v22.0.1 with `@octokit/app` v16.1.2 — both compatible with the current CJS build, BUT future bumps to `@octokit/*` sub-packages may break it.

**How to avoid:** Don't bump any `@octokit/*` package without testing `npm run build:server`. Phase 17 reuses the existing imports — no new octokit packages needed.

**Warning signs:** Build succeeds locally but fails on App Runner with `ERR_REQUIRE_ESM`. Or: dev server crashes immediately on importing a new octokit sub-package.

### Pitfall 4: 100-Issue Search API page cap

**What goes wrong:** A user with 150+ open assigned Issues sees only 100 in My Inbox. Second-page fetch (page=2) hits the 30/min rate limit faster than expected.

**Why it happens:** Search API hard-caps `per_page=100`. The 30/min budget applies to ALL search calls — paginating doubles the cost per refresh.

**How to avoid:** Plan 17-04 caps display at the first page (100 results) with a "Showing newest 100. Older Issues: filter by repo" notice. Total-count is included in the Search API response.

**Warning signs:** Manual UAT scenario with a stuffed test account (>100 open Issues) shows truncation.

### Pitfall 5: Frontmatter round-trip drift (key reordering, comment loss)

**What goes wrong:** User edits an Issue body on github.com, adds a comment in the frontmatter YAML, saves. team-sync re-serializes via `yaml.stringify` and the comment disappears, key order changes — git history looks noisy.

**Why it happens:** `yaml.stringify(obj)` from a JS object lacks comment + key-order preservation. To preserve, use `yaml.parseDocument()` + `Document.toJSON()` for reads, but apply edits via the `Document` mutation API + `Document.toString()` for writes.

**How to avoid:** In `frontmatter.ts`, expose two paths:
1. Reads: `parseDocument` → return a JS object for callers + retain the raw `Document` reference.
2. Writes: take the SAME `Document` reference, mutate via `doc.set('estimated_time.manual', …)`, then `doc.toString()`. Falls back to a fresh `stringify` only when the source had no frontmatter previously.

**Warning signs:** Git diff on `team-sync` updates to Issue body shows whitespace-only changes or key reordering when the user only edited one field.

### Pitfall 6: Sub-issue depth >2 silently allowed by GitHub

**What goes wrong:** CONTEXT Area #10 caps depth at 2. GitHub's API allows arbitrary depth. team-sync's parent picker doesn't enforce → user creates grandchild → great-grandchild → team-sync rollup math doesn't include them, parent estimate becomes incorrect.

**Why it happens:** Application-level depth caps don't exist in the API; team-sync must enforce in `lib/inbox/issues.ts` `linkSubIssue` by querying ancestors before linking.

**How to avoid:** Before calling `POST /sub_issues`, fetch the parent's parent (call `GET /issues/{n}/parent`). If that returns a parent (i.e., grandparent of the proposed sub-issue), reject with `depth_exceeded`. Application-level guard.

**Warning signs:** UAT scenario "create A → B → C → D" linking should reject the C→D link with a clear error message.

### Pitfall 7: AuditLog schema bloat — generic vs typed optional fields

**What goes wrong:** Each AuditLog action emits unique optional fields; the schema balloons (already at 22 fields cumulative through Phase 15). Phase 17 adds 6 actions × 2-3 fields each → ~15 more.

**Why it happens:** Phase 10 pattern was "one optional field per action-specific datum." Strictly typed but verbose.

**How to avoid:** Continue the established pattern (no migration risk; pure additive). Document the new fields in `AuditLog.ts` comments with `// --- Phase 17 additions (Plan 17-01) ---` blocks. Plan-checker should verify additive-only.

**Warning signs:** Existing AuditLog docs from Phases 10-16 fail validation after Phase 17 ships. (Shouldn't happen — additive.)

### Pitfall 8: BroadcastChannel cross-tab race on Issue create

**What goes wrong:** User has Project detail open in two tabs. Creates an Issue in tab A. Tab B's Inbox panel doesn't refresh until 5-min cache expires.

**Why it happens:** Phase 11 D-14 established `project_repo:${owner}/${name}` BroadcastChannel for cross-tab repo updates. Phase 17 needs to extend with `kind: 'inbox_issue_created'` / `'inbox_issue_closed'` events.

**How to avoid:** In `lib/inbox/issues.ts` `createIssue` success path, the route handler returns the new issue + the client posts `BroadcastChannel.postMessage({ kind: 'inbox_issue_created', repo, issue_number })`. Existing `useRepoRefresh.ts` hook switch statement gets a new case (mirrors Phase 12 `self_pushed` extension).

**Warning signs:** UAT scenario "two tabs open, create in tab A, expect tab B to update" fails silently.

---

## Code Examples

### Common Operation 1: Create Issue with frontmatter

```typescript
// Source: pattern from code/src/lib/github/write.ts (Phase 12 commitAndPush)
// code/src/lib/inbox/issues.ts
import { Octokit } from '@octokit/rest';
import { withFreshToken } from '@/lib/github-app';
import { recordAudit } from '@/lib/audit';
import { serializeIssueBody, InboxFrontmatter } from './frontmatter';
import type { AccountDocument } from '@/models/Account';

export interface CreateIssueArgs {
  owner: string;
  name: string;
  title: string;
  bodyMarkdown: string;
  frontmatter?: InboxFrontmatter;
  labels?: string[];
  assignees?: string[];
  account: AccountDocument;
}

export async function createIssue(args: CreateIssueArgs): Promise<{ number: number; html_url: string; node_id: string }> {
  const finalBody = serializeIssueBody(args.frontmatter ?? null, args.bodyMarkdown);
  return withFreshToken(args.account, async (token) => {
    const octokit = new Octokit({ auth: token, userAgent: 'team-sync/v2.1' });
    const res = await octokit.request('POST /repos/{owner}/{repo}/issues', {
      owner: args.owner,
      repo: args.name,
      title: args.title,
      body: finalBody,
      labels: args.labels,
      assignees: args.assignees,
    });
    await recordAudit({
      account_id: args.account._id as import('mongoose').Types.ObjectId,
      action: 'inbox_create',
      repo: { owner: args.owner, name: args.name },
      target_path: `issues/${res.data.number}`,
      success: true,
    });
    return { number: res.data.number, html_url: res.data.html_url, node_id: res.data.node_id };
  });
}
```

### Common Operation 2: Cross-project search (My Inbox)

```typescript
// Source: GitHub REST docs /search/issues (verified docs.github.com 2026-05-26)
// code/src/lib/inbox/search.ts
import { Octokit } from '@octokit/rest';
import { withFreshToken } from '@/lib/github-app';
import type { AccountDocument } from '@/models/Account';

interface CachedSearchResult { fetched_at: number; total_count: number; items: unknown[]; }
const searchCache = new Map<string, CachedSearchResult>();
const TTL_MS = 5 * 60 * 1000;

export async function searchMyInbox(account: AccountDocument): Promise<{ source: 'cache_hit' | 'fresh'; total_count: number; items: unknown[] }> {
  const key = String(account._id);
  const cached = searchCache.get(key);
  if (cached && Date.now() - cached.fetched_at < TTL_MS) {
    return { source: 'cache_hit', total_count: cached.total_count, items: cached.items };
  }
  return withFreshToken(account, async (token) => {
    const octokit = new Octokit({ auth: token, userAgent: 'team-sync/v2.1' });
    const res = await octokit.request('GET /search/issues', {
      q: 'is:open is:issue assignee:@me',
      per_page: 100,
      sort: 'updated',
      order: 'desc',
    });
    const result = { fetched_at: Date.now(), total_count: res.data.total_count, items: res.data.items };
    searchCache.set(key, result);
    return { source: 'fresh', total_count: result.total_count, items: result.items };
  });
}
```

### Common Operation 3: Notification polling with If-Modified-Since

```typescript
// Source: GitHub REST docs /notifications (verified docs.github.com 2026-05-26)
// code/src/lib/inbox/notifications.ts
import { Octokit } from '@octokit/rest';
import { withFreshToken } from '@/lib/github-app';
import type { AccountDocument } from '@/models/Account';

interface NotifCache { last_modified: string | null; poll_interval_seconds: number; items: unknown[]; cached_at: number; }
const notifCache = new Map<string, NotifCache>();

export async function pollNotifications(account: AccountDocument): Promise<{ source: 'cache_304' | 'fresh'; items: unknown[]; poll_interval_seconds: number }> {
  const key = String(account._id);
  const cached = notifCache.get(key);
  return withFreshToken(account, async (token) => {
    const octokit = new Octokit({ auth: token, userAgent: 'team-sync/v2.1' });
    try {
      const res = await octokit.request('GET /notifications', {
        headers: cached?.last_modified ? { 'if-modified-since': cached.last_modified } : {},
      });
      // 200 path — fresh data
      const lastModified = (res.headers as Record<string, string>)['last-modified'] ?? null;
      const pollInterval = Number((res.headers as Record<string, string>)['x-poll-interval'] ?? 60);
      const fresh: NotifCache = {
        last_modified: lastModified,
        poll_interval_seconds: pollInterval,
        items: res.data as unknown[],
        cached_at: Date.now(),
      };
      notifCache.set(key, fresh);
      return { source: 'fresh', items: fresh.items, poll_interval_seconds: fresh.poll_interval_seconds };
    } catch (err: unknown) {
      // Octokit surfaces 304 as either thrown error or successful response per Phase 11 client.ts pattern
      const e = err as { status?: number };
      if (e?.status === 304 && cached) {
        return { source: 'cache_304', items: cached.items, poll_interval_seconds: cached.poll_interval_seconds };
      }
      throw err;
    }
  });
}
```

### Common Operation 4: Link sub-issue with depth guard

```typescript
// Source: GitHub REST docs /sub_issues (verified docs.github.com 2026-05-26)
// code/src/lib/inbox/issues.ts (extension)
export async function linkSubIssue(args: {
  owner: string; name: string;
  parent_number: number;
  child_issue_id: number;    // numeric ID, NOT issue number — per API
  account: AccountDocument;
}): Promise<void> {
  return withFreshToken(args.account, async (token) => {
    const octokit = new Octokit({ auth: token, userAgent: 'team-sync/v2.1' });

    // CONTEXT Area #10 — depth guard: reject if parent itself has a parent
    try {
      const parentParent = await octokit.request('GET /repos/{owner}/{repo}/issues/{issue_number}/parent', {
        owner: args.owner,
        repo: args.name,
        issue_number: args.parent_number,
      });
      if (parentParent.status === 200) {
        throw new Error('depth_exceeded: parent already has a parent (max depth 2)');
      }
    } catch (e) {
      // 404 = no parent — fine to proceed
      const status = (e as { status?: number }).status;
      if (status !== 404) throw e;
    }

    await octokit.request('POST /repos/{owner}/{repo}/issues/{issue_number}/sub_issues', {
      owner: args.owner,
      repo: args.name,
      issue_number: args.parent_number,
      sub_issue_id: args.child_issue_id,
    });
  });
}
```

### Common Operation 5: Range arithmetic for sub-issue rollup

```typescript
// Source: pure function; no external pattern
// code/src/lib/inbox/rollup.ts
export type EstimateValue =
  | { value: number; unit: 'hours'|'days'|'weeks'|'months' }
  | { low: number; high: number; unit: 'hours'|'days'|'weeks'|'months' };

const UNIT_TO_HOURS = { hours: 1, days: 8, weeks: 40, months: 160 };

function toHours(e: EstimateValue): { low: number; high: number } {
  const m = UNIT_TO_HOURS[e.unit];
  if ('value' in e) return { low: e.value * m, high: e.value * m };
  return { low: e.low * m, high: e.high * m };
}

export function sumChildren(children: EstimateValue[]): EstimateValue | null {
  if (children.length === 0) return null;
  const hours = children.map(toHours);
  const totalLow = hours.reduce((acc, h) => acc + h.low, 0);
  const totalHigh = hours.reduce((acc, h) => acc + h.high, 0);
  // Always return in hours; UI can convert for display
  if (totalLow === totalHigh) return { value: totalLow, unit: 'hours' };
  return { low: totalLow, high: totalHigh, unit: 'hours' };
}
```

### Common Operation 6: TabBar consumed by ProjectDetailClient

```typescript
// Source: NEW; replaces the inline rendering at ProjectDetailClient lines 510-596
// code/src/components/ProjectDetailClient.tsx — MODIFY
import TabBar from './inbox/TabBar';
import ProjectInboxPanel from './inbox/ProjectInboxPanel';

// inside the ProjectDetailClient render:
{isV2Project ? (
  <TabBar
    tabs={[
      { value: 'overview', label: 'OVERVIEW' },
      { value: 'repo', label: 'REPO' },
      { value: 'threads', label: 'THREADS' },
      { value: 'inbox', label: 'INBOX', count: inboxOpenCount },
      { value: 'activity', label: 'ACTIVITY' },
    ]}
    initial="overview"
    onChange={() => {}}
  >
    {(active) => {
      if (active === 'overview') return /* existing description + body */;
      if (active === 'repo') return /* existing ProjectRepoView */;
      if (active === 'threads') return /* existing ThreadsList */;
      if (active === 'inbox') return <ProjectInboxPanel projectId={project._id} owner={...} name={...} />;
      if (active === 'activity') return /* existing activity heartbeat */;
      return null;
    }}
  </TabBar>
) : (
  /* v1 path unchanged */
)}
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Sub-issues via labels (`parent:#123`) | Native GitHub sub-issues API (5 endpoints) | December 2024 (GA preview); same-org-only initially; cross-org as of September 2025 | Phase 17 ships native sub-issues; no label-hack fallback needed. |
| Per-repo issue queries for cross-project view | `/search/issues` with `assignee:@me` | Pre-2018; well-established | Single call instead of N. CONTEXT Area #2 locks this. |
| Webhook-driven notifications | Polling `/notifications` + `If-Modified-Since` | Polling well-understood; webhook deferral by C-23 | v2.2.X webhook trigger. v2.1.1 stays polling-only. |
| Custom YAML frontmatter parsers (`gray-matter` defaults) | Native `yaml` v2 `parseDocument` with `Document.errors[]` | yaml v2 stable since 2021 | Phase 17 reuses Phase 11's parser pattern; no new dep. |
| Scroll-spy via `scroll` event + `throttle` | IntersectionObserver | Stable since Chrome 51 (2016), Firefox 55 (2017) | No library; ~30 LOC hook. |
| Tab UI via `react-tabs` library | Hand-rolled Tailwind + state hook | Modern React Hooks era (post-2019) | Phase 17 hand-rolls; matches v1 `NotificationList.tsx` lines 38-52 aesthetic. |

**Deprecated/outdated:**
- `gray-matter` v4.0.3 — STILL maintained, no deprecation; just choosing `yaml` for consistency. [VERIFIED npm registry 2026-05-26]
- `react-scrollspy` family — older packages, < 1k weekly downloads. Skipping in favor of IntersectionObserver hand-roll.

---

## Validation Architecture

> Required per `workflow.nyquist_validation: true` in `.planning/config.json`.

### Test Framework
| Property | Value |
|----------|-------|
| Framework | `vitest` v4.1.0 (already in repo) |
| Config file | `code/vitest.config.ts` (exists) |
| Quick run command | `cd code && npm run test:run -- --reporter=verbose --bail=1 src/lib/inbox` (per-folder) |
| Full suite command | `cd code && npm run test:run` |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| INBOX-01 | createIssue produces Issue with correct frontmatter + body | unit | `npm run test:run src/lib/inbox/issues.test.ts -t "createIssue serializes frontmatter"` | ❌ Wave 0 |
| INBOX-01 | API route POST /api/projects/[id]/inbox calls createIssue with user auth | integration | `npm run test:run src/app/api/projects/\\[id\\]/inbox/route.test.ts` | ❌ Wave 0 |
| INBOX-01 | ProjectInboxPanel renders list of Issues from initialList prop | component | `npm run test:run src/components/inbox/ProjectInboxPanel.test.tsx` | ❌ Wave 0 |
| INBOX-02 | searchMyInbox hits `/search/issues` with correct q param | unit | `npm run test:run src/lib/inbox/search.test.ts -t "queries assignee:@me"` | ❌ Wave 0 |
| INBOX-02 | searchMyInbox cache hit returns within TTL | unit | `npm run test:run src/lib/inbox/search.test.ts -t "cache hit within TTL"` | ❌ Wave 0 |
| INBOX-03 | serializeIssueBody round-trips frontmatter without comment loss | unit | `npm run test:run src/lib/inbox/frontmatter.test.ts -t "round-trip preserves"` | ❌ Wave 0 |
| INBOX-03 | createIssue + attached context_files commits via commitAndPush | integration | `npm run test:run src/lib/inbox/issues.test.ts -t "attaches context_files"` | ❌ Wave 0 |
| INBOX-04 | InboxFrontmatter schema accepts manual estimate, rejects unsupported units | unit | `npm run test:run src/lib/inbox/frontmatter.test.ts -t "validates units"` | ❌ Wave 0 |
| INBOX-05 | linkSubIssue rejects depth >2 with depth_exceeded error | unit | `npm run test:run src/lib/inbox/issues.test.ts -t "depth guard"` | ❌ Wave 0 |
| INBOX-05 | sumChildren returns range when children differ; point when identical | unit | `npm run test:run src/lib/inbox/rollup.test.ts -t "sumChildren"` | ❌ Wave 0 |
| INBOX-06 | pollNotifications uses If-Modified-Since on second call | unit | `npm run test:run src/lib/inbox/notifications.test.ts -t "uses if-modified-since"` | ❌ Wave 0 |
| INBOX-06 | pollNotifications returns cached items on 304 response | unit | `npm run test:run src/lib/inbox/notifications.test.ts -t "304 returns cache"` | ❌ Wave 0 |
| INBOX-07 | Project doc accepts new inbox_permission_mode field | unit | `npm run test:run src/models/Project.test.ts -t "inbox_permission_mode"` | ❌ Wave 0 (existing file, append test) |
| INBOX-08 | Close Issue with optional actual_time merges into frontmatter | unit | `npm run test:run src/lib/inbox/issues.test.ts -t "closeIssue records actual_time"` | ❌ Wave 0 |
| INBOX-09 | CodeMirror editor mounts with markdown extension on Issue body edit | component | `npm run test:run src/components/inbox/IssueDetail.test.tsx -t "renders CodeMirror"` | ❌ Wave 0 |

### Sampling Rate
- **Per task commit:** `cd code && npm run test:run src/lib/inbox` (~10-15s)
- **Per wave merge:** `cd code && npm run test:run` (full suite ~60-90s)
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps

- [ ] `code/src/lib/inbox/issues.test.ts` — covers INBOX-01, INBOX-05, INBOX-08 (createIssue / linkSubIssue / closeIssue + frontmatter wiring)
- [ ] `code/src/lib/inbox/search.test.ts` — covers INBOX-02 (search + cache)
- [ ] `code/src/lib/inbox/notifications.test.ts` — covers INBOX-06 (poll + 304)
- [ ] `code/src/lib/inbox/frontmatter.test.ts` — covers INBOX-03, INBOX-04 (parse + serialize + unit validation)
- [ ] `code/src/lib/inbox/rollup.test.ts` — covers INBOX-05 (range arithmetic)
- [ ] `code/src/components/inbox/ProjectInboxPanel.test.tsx` — covers INBOX-01 (component-level)
- [ ] `code/src/components/inbox/IssueDetail.test.tsx` — covers INBOX-09 (CodeMirror mount)
- [ ] `code/src/app/api/projects/[id]/inbox/route.test.ts` — covers INBOX-01 route layer
- [ ] `code/src/app/api/inbox/me/route.test.ts` — covers INBOX-02 route layer
- [ ] `code/src/app/api/inbox/notifications/route.test.ts` — covers INBOX-06 route layer

No framework install needed — vitest 4.1.0 already present.

---

## Security Domain

> security_enforcement not explicitly set in `.planning/config.json`; treat as enabled by default.

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes | Reuse Phase 10 `withFreshToken(account, ...)` wrapper; no new auth surface |
| V3 Session Management | yes | Reuse Phase 10 JWT cookie; no Phase 17 session work |
| V4 Access Control | yes | `withAuth` on every new route; project.github_repos.length === 1 validation (Phase 11 D-05) |
| V5 Input Validation | yes | `zod` schemas on all POST/PATCH bodies (title length, body length, label format, assignee usernames, unit enum); same pattern as Phase 12 routes |
| V6 Cryptography | yes | OAuth tokens encrypted at rest (Phase 10 D-02 AES-256-GCM); no new crypto in Phase 17 |
| V7 Errors & Logging | yes | AuditLog rows for every inbox mutation; tokens never logged (Phase 10 pattern) |

### Known Threat Patterns for {Next.js App Router + Octokit + Mongo}

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Cross-project Issue scraping by unauthorized user | Information Disclosure | `withAuth` + verify project membership before returning Issues; `/api/inbox/me` always scoped to the authenticated user's `@me` per Search API semantics |
| Frontmatter YAML injection (malicious YAML in Issue body) | Tampering | Use `yaml.parseDocument` with default `safe` parsing (no exec); reject unknown top-level keys at parser level (mirror `team-sync-yml.ts` ERR-severity treatment) |
| Sub-issue cross-org abuse | Tampering | API natively rejects sub-issues outside the same owner; team-sync depth-guard adds Application-level cap |
| Notification polling DoS (user opens 50 tabs, each polling every 5min) | Denial of Service | Per-account in-process cache deduplicates concurrent polls; client-side polling cadence respects `X-Poll-Interval` header |
| Issue body XSS via markdown render | XSS / Tampering | Reuse existing `code/src/components/MarkdownRenderer.tsx` with `rehype-sanitize` (already wired in v1) |
| Octokit secondary rate-limit on bulk Issue creation | DoS | Plugin-throttling installed; `onSecondaryRateLimit: () => false` returns Phase 11-style RateLimitError to caller; UI shows banner |
| @-mention notification spam (user creates many Issues with mass assignees) | Misuse | No Phase 17 mitigation; relies on GitHub's native rate limits + organizational norms |
| Permission-mode tampering (user changes `inbox_permission_mode` to bypass restrictions) | Elevation of Privilege | Permission-mode change is admin/project-lead only; route-level enforcement; v2.1.1 only `'github_default'` effective so no real surface yet |

---

## Runtime State Inventory

Phase 17 is NOT a rename/refactor/migration phase, but it DOES introduce a schema additive change that touches `Project` docs and AuditLog enum. Briefly:

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | Mongo `Project` docs (active + archived). New field `inbox_permission_mode` defaults to `'github_default'` at schema level; existing docs without the field flow through unchanged (mongoose default applies on read). | None — additive only. |
| Live service config | GitHub App installations on linked repos already grant `issues: read+write` scope (verify via `Phase 10 plan-10-04` App permissions table at `code/src/lib/github-app.ts` lines 50-60). | Verify before Phase 17 ship: App permission scope includes Issues. (LIKELY already granted — Phase 12 needed `contents: write` which requires an explicit scope grant from each org admin; Issues scope may already be in the manifest.) |
| OS-registered state | None | — |
| Secrets/env vars | None new; reuse `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_INSTALLATION_ID`, `GITHUB_OAUTH_CLIENT_ID`/`SECRET`. | None. |
| Build artifacts | None | — |

**Verification before ship:** Confirm the `teamsync-app` GitHub App's permission manifest includes `Issues: Read & Write`. If not, an operator step is needed (re-request permissions) BEFORE Phase 17 ships. Plan 17-01 should include a verify-app-permissions step.

---

## Landmines

These are the highest-priority risks for the planner to design around:

### LM1 — `"type": "module"` re-introduction
Phase 12 (commit `abe8d74`) accidentally added `"type": "module"` to `code/package.json`; parallel session reverted because esbuild prod build broke. **Phase 17 must NOT re-add it.** Verify `code/package.json` does NOT have the field before any plan execute step.

### LM2 — AWS Tier-0 deploy state
Live App Runner image is `sha256:49d34a22…` (built from main HEAD `50cf271`). Tier-0 = manual `docker push` ECR `:latest` + App Runner auto-deploy. Tier 1+ (GH Actions tag-push pipeline) is DISABLED per CDK strip. Phase 17 deploys via the same manual path. Plan-phase doesn't need a CDK touch; deploy is handled by the existing infra/RUNBOOK.md cutover walkthrough.

### LM3 — Atlas backfill for Phase 16 schema rename still pending
`db.projects.updateMany({ repo_profile: ... }, { $set: { classification: ...}, $unset: 'repo_profile' })` not yet executed. Phase 17 is fully decoupled (no project doc field touches existing `classification`/`repo_profile` data). Phase 17's `inbox_permission_mode` is a new field; no collision. **No blocker.**

### LM4 — Octokit v22 sub-package ESM compatibility
Phase 16 hit this. Don't bump `@octokit/*` packages during Phase 17. Reuse exactly what's pinned: `@octokit/rest@22.0.1`, `@octokit/app@16.1.2`, `@octokit/plugin-throttling@11.0.3`.

### LM5 — TabBar primitive doesn't exist yet on Project detail
`ProjectDetailClient.tsx` (~660 lines) currently inlines content vertically. CONTEXT Area #11 lock REQUIRES introducing tabs. This is a load-bearing UI restructure — verify with plan-checker that the v1 chrome (EDIT/DELETE/FOLLOW/TODAY, contributor count, BACK breadcrumb, ACTIVITY heartbeat, TASKS, THREADS per `STATE.md`) survives the restructure. Suggest: tabs render INSIDE the existing chrome, not REPLACING it (Phase 11 bug #16 P0 fix is the canonical example of how to keep chrome + swap body content).

### LM6 — v1 `/inbox` route is a 37-line surface that must NOT lose its existing v1 behavior
`code/src/app/inbox/page.tsx` currently renders `<NotificationList accountId={accountId} />`. CONTEXT Area #12 locks: ADD a v2 section (above or below v1 notifications, plan-phase decides). DO NOT remove `<NotificationList>`. DO NOT change its `accountId` prop. Wrap it; don't replace it.

### LM7 — Search API 100-result cap
Plan 17-04 must surface "Showing newest 100" notice when `total_count > 100`. Don't auto-paginate (doubles rate-limit cost without UI benefit).

### LM8 — `withFreshToken` is critical
Every inbox lib call MUST wrap in `withFreshToken(account, async (token) => …)`. The 401-refresh logic (Phase 10 D-NEW-3) is the SOLE path that keeps OAuth tokens alive. Bypassing it = users get logged out on token expiry. Plan-checker should grep `code/src/lib/inbox/` for `new Octokit(` not preceded by `withFreshToken` and flag.

### LM9 — Concurrent AuditLog enum extension risk
Phase 17 adds 6 new actions. If parallel work somewhere else is also extending AuditLog (none in flight per STATE.md, but check before plan-execute), merge conflicts on `code/src/models/AuditLog.ts` are likely. Plan 17-01 should land first and be merged before downstream waves to minimize conflict surface.

### LM10 — Sub-issues API param naming: `sub_issue_id` is the NUMERIC ID, not the issue NUMBER
`POST /repos/{owner}/{repo}/issues/{issue_number}/sub_issues` takes `sub_issue_id` (the GitHub-internal numeric ID returned by issue create as `id`), NOT the human-readable `number`. Plan 17-02 must persist or query the `id` field carefully. [VERIFIED docs.github.com/en/rest/issues/sub-issues 2026-05-26]

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `@octokit/rest@22.0.1` supports the sub-issues API endpoints via `octokit.request('POST /repos/{owner}/{repo}/issues/{issue_number}/sub_issues', …)` | Common Operation 4 | LOW — Octokit's `request()` method is endpoint-agnostic; even if no typed wrapper exists, the raw `request()` call works against any URL pattern. Confirmed Phase 11 uses this exact pattern for the Trees API. |
| A2 | In-process Map cache for Search API + Notifications is adequate for single-instance App Runner | Pattern 3 alternatives | LOW — App Runner is pinned `min=max=1` per HOST-03 in REQUIREMENTS.md. Multi-instance v2.3+ would need Mongo-backed cache. Plan-phase can revise. |
| A3 | The teamsync-app GitHub App manifest already includes Issues: Read+Write permission | Runtime State Inventory | MEDIUM — verify pre-ship. If not granted, operators must re-request app permissions on each linked org BEFORE Phase 17 ships. |
| A4 | Page-view-only notification polling (not background-continuous) is acceptable UX | Pattern 5 alternatives | LOW — matches existing v1 `useNotifications.ts` `expectNotification()` burst pattern; user-tested in v1. |
| A5 | Hand-rolled IntersectionObserver scroll-spy is sufficient; no `react-scrollspy-*` library needed | Pattern 5 | LOW — IntersectionObserver is stable; library equivalents are < 1k weekly downloads. |
| A6 | Search API 30/min rate limit covers v2.1.1 user base (≤10 team members, each polling at 5-min cadence) | Pitfall 4 | LOW — math: 10 users × 12 polls/hr ≈ 120/hr ≈ 2/min ≪ 30/min. |
| A7 | `yaml` v2.9 supports comment-preserving round-trip via `parseDocument` + `Document.toString()` | Pitfall 5 | MEDIUM — `yaml` v2 documents preserve comments by default per the lib's CST/AST model. Plan-phase should add a round-trip test in `frontmatter.test.ts` to confirm. |
| A8 | Project detail TabBar primitive (Plan 17-03) can be introduced without breaking v1 chrome (EDIT/DELETE/FOLLOW/TODAY/TASKS/THREADS) | LM5 | MEDIUM — `ProjectDetailClient` is a 660-line component; restructure risk is real. Plan-checker should require keeping the chrome intact (mirror Phase 11 bug #16 P0 pattern of "augment, not replace"). |
| A9 | The v1 `/inbox` page's `NotificationList` component can be wrapped (v2 section added above/below) without breaking the existing accountId-based rendering | LM6 | LOW — `NotificationList` is a standalone component with a single prop. Wrapping it in a Fragment alongside a new `<MyInboxSection />` is trivial. |
| A10 | The sub-issues API `sub_issue_id` parameter is the issue's internal `id`, not the `number` | LM10 | LOW — verified via docs.github.com 2026-05-26 in this session. |
| A11 | Phase 17 adds 6 AuditLog actions: `inbox_create`, `inbox_update`, `inbox_close`, `inbox_reopen`, `context_file_attach`, `context_file_detach`. No conflict with concurrent v2.1.X work. | LM9 | LOW — STATE.md confirms no parallel work in flight as of 2026-05-26. |
| A12 | Permission mode `Project.inbox_permission_mode` defaults to `'github_default'` at the schema level; existing Project docs without the field gracefully read as the default on access | Runtime State Inventory | LOW — standard Mongoose `default:` behavior. |
| A13 | `gray-matter` is NOT installed in the repo as of 2026-05-26 (verified `ls node_modules/gray-matter` → not found) | Standard Stack alternatives | LOW — verified this session. |

**Items needing user confirmation before plan-execute:**
- A3 (GitHub App Issues permission scope)
- A8 (TabBar restructure approach — surface to plan-checker)

---

## Open Questions for Planner (RESOLVED 2026-05-26 in plans 17-02 / 17-04 / 17-05 / 17-06 / 17-07)

These were plan-phase decisions the planner picked at planning wave. Each is now resolved with rationale in the owning plan's `<objective>` block as D-PP-01..D-PP-09. Preserved here for traceability of the as-planned reasoning.

1. **Search API pagination above 100 results**
   - What we know: hard cap 100/page; 30/min budget shared across all search calls
   - What's unclear: should v2.1.1 ship a "Show more" pagination button or just the first 100 with a notice?
   - Recommendation: First 100 + "Showing newest 100 of {total_count}. Filter by repo to refine." Defer pagination UI to v2.2.X polish.

2. **Cache invalidation strategy on Issue create/close**
   - What we know: 5-min TTL covers normal usage; user creating an issue would see it in My Inbox after up to 5 min stale window
   - What's unclear: push-invalidate via BroadcastChannel + manual `searchCache.delete(account_id)` on every mutation, or accept the 5-min stale window
   - Recommendation: push-invalidate on create/close. Match Phase 11/12 BroadcastChannel pattern for cross-tab sync.

3. **Notification polling cadence: page-view only or background?**
   - What we know: `X-Poll-Interval` server-recommended is ~60s; 304s don't cost rate limit
   - What's unclear: poll continuously while any team-sync tab is open, or only when `/inbox` or a Project detail Inbox tab is the active surface
   - Recommendation: poll only when on `/inbox` or Project detail Inbox tab. Matches v1 `useNotifications.ts` `expectNotification()` posture (sparing of resources).

4. **Notification badge surface**
   - What we know: notification dot in header vs sidebar count vs inbox-tab badge
   - What's unclear: which combination CONTEXT operator prefers
   - Recommendation: Header dot (matches v1 NotificationList visual) + inbox-tab `count` prop on the new TabBar (already supported in the prototype).

5. **Pin-break-on-child-change UX**
   - What we know: parent can be manually pinned to override auto-sum
   - What's unclear: if child set changes (add/remove sub-issue), does the manual pin auto-break and revert to auto-sum, or stay pinned with a warning?
   - Recommendation: Stay pinned + show warning toast "Sub-issue changed; rollup may be stale. [Reset to auto-sum]" — user explicitly chooses.

6. **@-mention autocomplete in CodeMirror**
   - What we know: GitHub renders `@username` in Issue body markdown natively
   - What's unclear: cheap to ship CodeMirror autocomplete over the project's contributor list, or defer
   - Recommendation: Defer to v2.2.X (Area #13 "17 if cheap, defer otherwise"). The plain `@username` typing path works via GitHub-side rendering with no team-sync interception.

7. **TOC navigator shape: sidebar / dropdown / strip**
   - What we know: Area #14 leaves this open
   - What's unclear: best fit for current ProjectDetailClient chrome
   - Recommendation: Sticky right sidebar (matches MDN-style docs nav; non-intrusive). Mobile = collapsed dropdown above the TabBar. Plan 17-06 finalizes.

8. **My Inbox section placement within `/inbox` page**
   - What we know: must merge into existing route; not a new route
   - What's unclear: above v1 notifications, below, or interleaved by date?
   - Recommendation: ABOVE v1 notifications. Issues are higher-priority work signal than notifications. Plus: visual divider + "Issues assigned to me" section header / "Recent notifications" section header makes the merge obvious.

9. **`inbox_permission_mode` UI placement (even when hidden)**
   - What we know: `'github_default'` is the only effective value in v2.1.1; other modes scaffolded
   - What's unclear: schema field present but no UI at all? Or hidden toggle in project settings page?
   - Recommendation: Schema field only; no UI surface in v2.1.1. v2.2.X surfaces the toggle when a user requests override.

---

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | Build + dev | ✓ | 20+ (per `build:server` target) | — |
| npm | Install | ✓ | 10+ (typical) | — |
| MongoDB Atlas | Project doc + AuditLog | ✓ | Cluster running per STATE.md | — |
| GitHub App `teamsync-app` installation | Issues API access | ✓ | Already installed on `example-org` org | Phase 16 doc + Phase 10 install-gate UX |
| GitHub Issues scope on App manifest | issues.create/list/close | ⚠ unverified | TBD pre-ship | If not granted, operator re-requests App permissions on each org BEFORE ship |
| `vitest` | Tests | ✓ | 4.1.0 | — |
| App Runner deploy pipeline (Tier 0 manual docker push) | Ship | ✓ | per HOSTING-TIERS.md | — |

**Missing dependencies with no fallback:**
- None blocking. GitHub App Issues scope is the only unverified item — confirm pre-ship.

**Missing dependencies with fallback:**
- None.

---

## Sources

### Primary (HIGH confidence)
- GitHub REST API — Sub-issues endpoints (verified docs.github.com/en/rest/issues/sub-issues 2026-05-26): 5 endpoints (GET parent, GET sub_issues, POST sub_issues, DELETE sub_issue, PATCH sub_issues/priority); same-owner constraint; secondary rate-limit warning
- GitHub REST API — Search issues (verified docs.github.com/en/rest/search/search 2026-05-26): 30/min authenticated, max 100 per_page, q param syntax
- GitHub REST API — Notifications (verified docs.github.com/en/rest/activity/notifications 2026-05-26): If-Modified-Since 304 doesn't count against rate limit; X-Poll-Interval header
- GitHub Changelog 2024-12-12 — REST API for sub-issues GA announcement
- GitHub Changelog 2025-09-11 — Sub-issues cross-organization support
- `code/src/lib/github/client.ts` — Phase 11 lib-gate pattern (lines 36-150 examined)
- `code/src/lib/github/write.ts` — Phase 12 `commitAndPush` + `pullAndMerge` pattern (lines 38-478 examined)
- `code/src/lib/github-app.ts` — Phase 10 `withFreshToken` + `getInstallationOctokit` + `checkAppInstalledOnRepo` (lines 338-444 examined)
- `code/src/lib/github/team-sync-yml.ts` — Phase 11 yaml v2 parser pattern (lines 1-80 examined)
- `code/src/lib/codemirror/extensions.ts` — Phase 12 shared CodeMirror extension module (lines 1-60 examined)
- `code/src/models/AuditLog.ts` — Cumulative enum state (35 values pre-Phase-17; lines 43-135 examined)
- `code/src/models/Project.ts` — Schema shape including post-Phase-16 `classification` field (lines 100-178 examined)
- `code/src/app/inbox/page.tsx` — v1 surface that Phase 17 extends (full 37 lines examined)
- `code/src/components/NotificationList.tsx` — v1 tab visual pattern (lines 1-80 examined)
- `code/src/components/ProjectDetailClient.tsx` — Target for TabBar restructure (lines 490-600 examined)
- `code/package.json` — Verified no `"type": "module"`, all deps confirmed
- `code/package-lock.json` — Verified octokit + yaml versions
- `.planning/phases/16-import-from-github/16-CONTEXT.md` — Schema rename pattern reused

### Secondary (MEDIUM confidence)
- WebSearch (2026-05-26) for "@octokit/rest v22 ESM Next.js compatibility" — confirms TypeScript moduleResolution requirement; cross-verified against Phase 16 ESM revert incident
- WebSearch (2026-05-26) for scroll-spy React libraries — confirms IntersectionObserver hand-roll is current best practice
- WebSearch (2026-05-26) for gray-matter alternatives — confirms `yaml` v2 as a viable substitute

### Tertiary (LOW confidence)
- (none — all critical claims verified via primary or secondary)

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — all packages already in repo and proven in Phases 10/11/12
- GitHub API endpoints (Issues/Search/Notifications/Sub-issues): HIGH — verified via docs.github.com in this session
- Architecture (lib-gate pattern + TabBar primitive + TOC navigator): HIGH for lib-gate (mirror Phase 11/12); MEDIUM for TabBar/TOC (new primitives, plan-phase finalizes shape)
- Pitfalls: HIGH — drawn from actual Phase 12 + Phase 16 incidents (ESM revert) + GitHub docs (depth, rate limits, 304)
- Frontmatter parser strategy: HIGH for `yaml` v2 lib choice; MEDIUM for round-trip preservation (A7 — needs round-trip test)
- AuditLog extension: HIGH — append-only pattern proven through Phase 16
- Schema migration: HIGH — additive only, no migration script needed
- TabBar restructure on ProjectDetailClient: MEDIUM — 660-line component; plan-checker should require chrome preservation per LM5

**Research date:** 2026-05-26
**Valid until:** 2026-06-25 (30 days — stable surfaces; GitHub sub-issues API recently graduated so re-check changelog before any plan-execute that's >30 days out)
