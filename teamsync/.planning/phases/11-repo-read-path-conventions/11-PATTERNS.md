# Phase 11 — Pattern Map

**Generated:** 2026-05-21
**Source:** 11-CONTEXT.md + codebase scan of `code/src/` + Phase 10 PATTERNS.md
**Purpose:** For every file Phase 11 must create or modify, identify the closest existing analog in the codebase so the executor can mirror the established pattern (file layout, exports, test shape, error handling) rather than re-invent.

> Phase 11 is the **read path**. The codebase has zero GitHub API integration today. The patterns being established here will be re-used by Phase 12 (write path). Where possible, Phase 11 follows the `recordManualActivity`-style shared-lib gate pattern: all GitHub API access flows through a single lib module, never directly from route handlers, exactly like notifications.ts, recordManualActivity.ts, and audit.ts (Phase 10).

---

## File classification

### Role categories

| Role | What it does | Phase-11 examples |
|------|-------------|-------------------|
| **Mongoose model** | Defines schema + indexes; exports document type | `RepoCache.ts` (new) |
| **Mongoose model (enum extension)** | Edit existing model to extend action enum | `AuditLog.ts` (modify — add 4 new actions) |
| **Lib utility** | Pure server function, no React, no Next types | `github/client.ts`, `github/cache.ts`, `github/conventions.ts`, `github/profile-schemas.ts`, `github/team-sync-yml.ts` (all new) |
| **Authed API route** | `withAuth(handler)` wrapper | `/api/projects/[id]/repo/structure`, `.../repo/file`, `.../repo/refresh` (all new) |
| **Modified server page** | `app/projects/[id]/page.tsx` server component | Render v2 sections from RepoCache |
| **React client component** | Reusable UI piece | `ContactsGrid.tsx`, `InteractionsTimeline.tsx`, `NotesList.tsx`, `CodeFileTree.tsx`, `RateLimitBanner.tsx`, `InvalidYmlBanner.tsx`, `ConventionDeviationBanner.tsx` (all new) |
| **React hook** | `'use client'` hook with state + side effects | `useRepoRefresh.ts` (new) |
| **Test file** | `*.test.ts` co-located, `it.todo` placeholders | one per new lib + route + model |

### Data flow buckets

- **Cold-cache read (first project view):** Server component (`app/projects/[id]/page.tsx`) → `cache.getOrFetchTree(owner, name, ref)` → MISS → `client.getTree()` → write `RepoCache` row → return tree to render.
- **Warm-cache read (subsequent view):** Server component → `cache.getOrFetchTree()` → HIT (within TTL) → return cached tree. Page renders immediately. Client mounts `useRepoRefresh` hook → POST `/api/projects/[id]/repo/refresh` in background → if updated, BroadcastChannel + toast.
- **Manual refresh:** Section header button → POST `/api/projects/[id]/repo/refresh?force=true` → bypass cache → fetch via GitHub API → write fresh RepoCache → reload page.
- **File-content lazy load:** Component mounts → GET `/api/projects/[id]/repo/file?path=...` → server uses `cache.getOrFetchBlob()` → respond with markdown / code → MarkdownRenderer / CodeFileTree renders.
- **Rate-limit fallback:** Any `cache.getOrFetchX()` detecting `403 rate_limit` OR `x-ratelimit-remaining < 100` → fall back to stale RepoCache regardless of `expires_at` → emit `recordAudit({action:'github_rate_limit_reached'})` once per hour-bucket → server-side response includes `rate_limited: true, resets_at: <unix>` → client renders `<RateLimitBanner>`.
- **`.team-sync.yml` parse:** Tree response includes a `.team-sync.yml` entry → server fetches blob via cache → `team-sync-yml.parseAndValidate(content)` → returns `{config, errors}` → on errors fall back to profile default + `recordAudit({action:'team_sync_yml_invalid'})` + render `<InvalidYmlBanner>`.
- **Convention deviation telemetry:** During structure render, compare observed tree against expected profile structure → for each deviation `recordAudit({action:'convention_deviation_observed', deviation_type, expected, actual})` → if any deviations AND user has not dismissed banner → render `<ConventionDeviationBanner>` (one-time per-user-per-project).
- **Multi-tab signaling:** Any tab's `useRepoRefresh` detecting `updated: true` → `BroadcastChannel('project_repo:owner/name').postMessage({kind:'updated', new_sha})` → other tabs subscribed receive event → each shows its own "Updated" toast.

---

## Files to create

### 1. `code/src/models/RepoCache.ts` (NEW)

**Role:** Mongoose model + TTL index for cached GitHub Trees + Contents responses (D-02).

**Closest analog:** `code/src/models/RequestLog.ts` — same shape (typed interface, schema declaration, TTL index via `expireAfterSeconds`, idempotent model registration). Phase 10's `AuditLog.ts` is a closer-cousin since it was just authored from the same template.

**Code excerpt to mirror (`code/src/models/RequestLog.ts`):**
```typescript
import mongoose, { Schema } from 'mongoose';

export interface RequestLogDocument {
  account_id: mongoose.Types.ObjectId;
  route: string;
  method: string;
  timestamp: Date;
  duration_ms: number;
}

const RequestLogSchema = new Schema<RequestLogDocument>({ ... });
RequestLogSchema.index({ timestamp: 1 }, { expireAfterSeconds: 7776000 });
const RequestLog = mongoose.models.RequestLog ?? mongoose.model<RequestLogDocument>('RequestLog', RequestLogSchema);
export default RequestLog;
```

**Phase-11 deltas vs analog:**
- TTL uses `expires_at` field (not `timestamp`) with `expireAfterSeconds: 0` — MongoDB deletes the doc when `expires_at` passes (D-02). This lets us write `fetched_at + 5min` per row and have the index fire exactly at expiry.
- Unique compound index `{repo_owner:1, repo_name:1, path:1, ref:1}` — upsert key on every cache write.
- `kind: 'tree' | 'blob'` discriminator; `tree_entries` (array) is populated only for `kind:'tree'`; `content_b64` only for `kind:'blob'`.
- `etag` stored for the next request's `If-Modified-Since`/`If-None-Match` header (per READ-05 + D-01).
- For blobs >10KB, store `content_b64` as gzipped+base64 to keep document under MongoDB's 16MB limit on a per-document basis (D-02 footnote on gzip threshold — researcher will confirm exact threshold).

---

### 2. `code/src/models/AuditLog.ts` (MODIFY — enum extension)

**Role:** Extend the `action` enum to include 4 new Phase 11 action types.

**Closest analog:** N/A — direct enum extension. Pattern is "find the enum, append the values, re-run schema validation tests."

**New action values to add (per CONTEXT.md D-17 + Code Context):**
- `convention_deviation_observed`
- `team_sync_yml_invalid`
- `team_sync_yml_unknown_key`
- `github_rate_limit_reached`

**Schema additions for new optional fields used by these actions:**
- `deviation_type?: 'unexpected_file' | 'missing_required_file' | 'unknown_section_path' | 'frontmatter_missing' | 'frontmatter_invalid'`
- `expected?: string`
- `actual?: string`
- `rate_limit_resets_at?: Date`
- `yml_error_message?: string`

All new fields are optional — existing AuditLog docs (Phase 10) continue to parse without these fields.

---

### 3. `code/src/lib/github/client.ts` (NEW)

**Role:** Octokit-wrapped GitHub API client, instantiated per-user with decrypted OAuth token. Single point of GitHub API access — every Phase 11 read-path API route uses this lib.

**Closest analog:** `code/src/lib/recordManualActivity.ts` — single function entry-point lib that all callers use; never call the underlying primitive directly. Also `code/src/lib/audit.ts` (Phase 10) — centralized lib over an external concern (GitHub API in our case; AuditLog in theirs).

**Code excerpt (`code/src/lib/recordManualActivity.ts` pattern):**
```typescript
export async function recordManualActivity(input: {...}): Promise<...> {
  // 1. Validate input
  // 2. connectDB()
  // 3. Side-effect (DB write or external API call)
  // 4. Audit log
  // 5. Return result
}
```

**Phase-11 pattern (`github/client.ts`):**
```typescript
import { Octokit } from '@octokit/rest';
import { decryptToken } from '@/lib/encryption';
import { recordAudit } from '@/lib/audit';

export interface GitHubClient {
  getTree(owner: string, repo: string, ref: string): Promise<TreeResponse>;
  getBlob(owner: string, repo: string, path: string, ref: string, etag?: string): Promise<BlobResponse>;
}

export interface RateLimitState {
  remaining: number;
  resets_at: Date;
  limited: boolean;
}

export async function getGitHubClient(encryptedToken: string): Promise<GitHubClient> {
  const token = decryptToken(encryptedToken);
  const octokit = new Octokit({ auth: token, userAgent: 'team-sync/v2.0' });
  return { /* methods wrap octokit calls + capture x-ratelimit-remaining + return typed responses */ };
}

export function isRateLimited(state: RateLimitState): boolean {
  return state.limited || state.remaining < 100;
}
```

**Key responsibilities:**
- Per-request Octokit instance (NOT singleton — token is per-user).
- Capture `x-ratelimit-remaining` + `x-ratelimit-reset` from EVERY response header.
- On 403 + body matching rate-limit error: throw `RateLimitError` (custom class) carrying `resets_at`.
- On 404: throw `NotFoundError` (custom class).
- On 304: return special `{ not_modified: true, etag }` response — caller uses cached value.
- Pass through `If-Modified-Since` / `If-None-Match` headers when caller provides etag.
- All errors funnel to `recordAudit` callers as `success: false` (the caller decides whether to also emit a `github_rate_limit_reached` audit action — the client just throws).

---

### 4. `code/src/lib/github/cache.ts` (NEW)

**Role:** RepoCache MongoDB read/write helpers; orchestrates client.ts (GitHub fetch) + RepoCache (Mongo write) + rate-limit fallback (serve-stale).

**Closest analog:** `code/src/lib/recordManualActivity.ts` — DB-write side-effect lib with idempotency + audit. Also similar to Mongoose's findOneAndUpdate pattern used in `code/src/app/api/projects/route.ts`.

**Phase-11 pattern:**
```typescript
import RepoCache, { RepoCacheDocument } from '@/models/RepoCache';
import { getGitHubClient, RateLimitError, NotFoundError, isRateLimited } from './client';
import { connectDB } from '@/lib/db';
import { recordAudit } from '@/lib/audit';

const TTL_SECONDS = 300; // 5min per D-02 + READ-04

export interface TreeCacheResult {
  fetched_at: Date;
  sha: string;
  entries: TreeEntry[];
  source: 'cache_hit' | 'cache_miss_fetched' | 'cache_stale_rate_limited';
  rate_limit?: { remaining: number; resets_at: Date };
}

export async function getOrFetchTree(args: {
  encryptedToken: string;
  account_id: ObjectId;
  owner: string;
  name: string;
  ref: string;
  force_bypass?: boolean;
}): Promise<TreeCacheResult> { ... }

export async function getOrFetchBlob(args: {
  encryptedToken: string;
  account_id: ObjectId;
  owner: string;
  name: string;
  path: string;
  ref: string;
  force_bypass?: boolean;
}): Promise<BlobCacheResult> { ... }
```

**Cache write rules:**
- `expires_at = new Date(Date.now() + TTL_SECONDS * 1000)` — let MongoDB TTL handle expiry.
- Use `RepoCache.findOneAndUpdate({owner,name,path,ref}, {$set: {...}}, {upsert: true})` — single round trip.
- Store `etag` from response for next-request conditional fetch (READ-05).

**Cache read rules:**
- `force_bypass: true` → never read cache; always fetch (manual refresh per D-16 + READ-03).
- Otherwise: query RepoCache by key. If row exists and `expires_at > now` → return cached.
- If row exists but expired → use `etag` for conditional fetch; on 304, refresh `expires_at` + return cached content; on 200, write new row.

**Rate-limit fallback (D-03):**
- If `client.getX()` throws `RateLimitError` AND a stale RepoCache row exists → return it with `source: 'cache_stale_rate_limited'` + `rate_limit: {remaining, resets_at}`. Caller renders banner.
- Emit `recordAudit({action:'github_rate_limit_reached', rate_limit_resets_at})` ONCE per hour-bucket (track via in-memory throttle Set keyed on `${owner}/${name}/${hour}`).
- If no stale row exists → re-throw error to caller (no graceful fallback; user sees error state).

---

### 5. `code/src/lib/github/conventions.ts` (NEW)

**Role:** Profile-spec parsers + deviation detection. Given a tree response + a profile, classify each file as "expected" / "unexpected" / "missing_required" and emit telemetry.

**Closest analog:** `code/src/lib/parseMarkdown.ts` — pure parser/classifier lib with no I/O.

**Phase-11 pattern:**
```typescript
import { CODING_PROFILE, OUTREACH_PROFILE, ProfileId } from './profile-schemas';

export interface DeviationReport {
  profile: ProfileId;
  deviations: Array<{
    type: 'unexpected_file' | 'missing_required_file' | 'unknown_section_path';
    expected: string;
    actual: string;
  }>;
}

export function detectDeviations(profile: ProfileId, treeEntries: TreeEntry[]): DeviationReport { ... }

export interface RenderedSection {
  name: string;
  render: 'overview' | 'contacts' | 'interactions' | 'notes' | 'file_tree' | 'docs_accordion';
  path: string;
  files: TreeEntry[];
}

export function buildSectionsFromProfile(profile: ProfileId, treeEntries: TreeEntry[]): RenderedSection[] { ... }

export function applyTeamSyncYmlOverrides(
  sections: RenderedSection[],
  overrides: TeamSyncYmlConfig,
  treeEntries: TreeEntry[],
): RenderedSection[] { ... }
```

---

### 6. `code/src/lib/github/profile-schemas.ts` (NEW)

**Role:** Canonical profile specs (`coding` + `outreach`) — folder structure, required files, frontmatter schemas. Used by both Phase 10 (scaffold) and Phase 11 (render-time validation + section building).

**Closest analog:** `code/src/lib/upload-constants.ts` — pure static module exporting constants used by multiple modules.

**Phase-11 pattern (matches CONTEXT.md D-05 + D-06 + D-08):**
```typescript
export type ProfileId = 'coding' | 'outreach';

export interface ProfileFrontmatterField {
  key: string;
  required: boolean;
  type: 'string' | 'number' | 'date' | 'enum';
  enum_values?: string[];
}

export interface ProfileSection {
  name: string;
  render: RenderKind;
  path: string;          // repo-relative
  required_files?: string[];     // optional list of required files
  frontmatter?: ProfileFrontmatterField[];
}

export interface Profile {
  id: ProfileId;
  scaffold_files: string[];      // for Phase 10 wizard scaffold + Phase 11 deviation detection
  sections: ProfileSection[];
}

export const CODING_PROFILE: Profile = { /* per CONTEXT D-05 */ };
export const OUTREACH_PROFILE: Profile = { /* per CONTEXT D-06 + D-08 frontmatter */ };
export const PROFILES = { coding: CODING_PROFILE, outreach: OUTREACH_PROFILE } as const;

export function parseFrontmatter(content: string): { frontmatter: Record<string, unknown>; body: string } { ... }
```

**Note on Phase 10 overlap:** Phase 10 PATTERNS.md §11 references `code/src/lib/profile-presets.ts` for the scaffold definitions. Phase 11's `profile-schemas.ts` is the AUTHORITATIVE definition with both scaffold + render-time spec. If Phase 10 already shipped `profile-presets.ts`, Phase 11 plan 11-02 should refactor `profile-presets.ts` content into `profile-schemas.ts` (or import + extend) — see Plan 11-02 verification step.

---

### 7. `code/src/lib/github/team-sync-yml.ts` (NEW)

**Role:** `.team-sync.yml` parser + schema validator + error messages.

**Closest analog:** `code/src/lib/parseTodoMarkdown.ts` — pure parser with structured `{ result, errors }` return.

**Phase-11 pattern:**
```typescript
import yaml from 'js-yaml'; // new dep — researcher decides between js-yaml vs yaml

export interface TeamSyncYmlConfig {
  schema_version: 1;
  profile: 'coding' | 'outreach';
  sections?: Array<{ name: string; path: string; render: 'list' | 'grid' | 'timeline' | 'file_tree' }>;
  ignore?: string[];
  render_overrides?: Record<string, Record<string, unknown>>;
}

export interface ParseResult {
  config: TeamSyncYmlConfig | null;
  errors: Array<{ severity: 'error' | 'warn'; code: string; message: string }>;
}

export function parseAndValidate(yamlContent: string): ParseResult { ... }
```

**Validation rules (CONTEXT D-10):**
- Missing `schema_version` → ERROR.
- `schema_version !== 1` → ERROR (forward-compat).
- Missing `profile` → ERROR.
- Top-level unknown key → ERROR (action: `team_sync_yml_invalid`).
- Nested unknown key → WARN (action: `team_sync_yml_unknown_key`).
- Invalid `render` enum value → WARN; fallback to `file_tree`.

---

### 8. `code/src/app/api/projects/[id]/repo/structure/route.ts` (NEW, authed)

**Role:** Section listing endpoint. Returns the rendered sections + tree + `.team-sync.yml` parse result + rate-limit state.

**Closest analog:** `code/src/app/api/projects/[id]/route.ts` GET handler — authed, scoped by project id, returns project + derived state.

**Phase-11 contract:**
```typescript
GET /api/projects/[id]/repo/structure
→ withAuth-wrapped
→ Validates project.github_repos.length === 1
→ Fetches tree via cache.getOrFetchTree() with user's encryptedToken
→ Parses .team-sync.yml if present (cache.getOrFetchBlob for '.team-sync.yml')
→ Builds sections via conventions.buildSectionsFromProfile + applyTeamSyncYmlOverrides
→ Detects deviations + emits convention_deviation_observed audits for new ones
→ Returns: {
    sections: RenderedSection[],
    fetched_at: Date,
    source_sha: string,
    rate_limit: null | { remaining, resets_at },
    yml_errors: ParseResult['errors'],
    deviations: DeviationReport,
    has_unseen_deviation_banner: boolean,
  }
```

---

### 9. `code/src/app/api/projects/[id]/repo/file/route.ts` (NEW, authed)

**Role:** File content endpoint. Returns the markdown / code body for a single file path.

**Closest analog:** `code/src/app/api/projects/[id]/route.ts` GET — same authed pattern; thin wrapper over the cache lib.

**Phase-11 contract:**
```typescript
GET /api/projects/[id]/repo/file?path=docs/architecture.md
→ withAuth
→ Validates project.github_repos.length === 1, path is within tree, path is in allowed extension list (D-04)
→ cache.getOrFetchBlob(...)
→ Returns: { content: string, sha: string, size: number, fetched_at: Date, truncated: boolean }
→ On binary file outside allowlist → 415 with { error: 'unsupported_file_type' }
→ On file >1MB → returns first 1MB + `truncated: true` (D-04)
```

---

### 10. `code/src/app/api/projects/[id]/repo/refresh/route.ts` (NEW, authed)

**Role:** Refresh trigger. Background refresh (POST) and manual refresh (POST ?force=true).

**Closest analog:** `code/src/app/api/projects/[id]/route.ts` PATCH — authed mutation that triggers downstream effects.

**Phase-11 contract:**
```typescript
POST /api/projects/[id]/repo/refresh?force=true
→ withAuth
→ Validates github_repos.length === 1
→ cache.getOrFetchTree({ force_bypass: !!force }) — uses If-Modified-Since when not forced
→ For each file in the rendered sections, cache.getOrFetchBlob({ force_bypass: !!force })
→ Compares new tree sha vs previous cached sha to determine updated: boolean
→ Returns: { updated: boolean, new_sha?: string, fetched_at: Date, rate_limit: null | {...} }
```

---

### 11. `code/src/components/repo/ContactsGrid.tsx` (NEW client component)

**Role:** Renders an array of contact `.md` files as a CSS-grid of cards (D-06 outreach spec).

**Closest analog:** `code/src/components/ProjectCard.tsx` — small inline card with image + heading + metadata. Mirror inline-style pattern.

**Phase-11 contract:**
```typescript
'use client';
interface ContactsGridProps { contacts: Array<{ path: string; frontmatter: ContactFrontmatter; body: string }>; }
// CSS grid: 3 cols desktop, 1 col mobile (Tailwind: grid-cols-1 md:grid-cols-3 gap-4)
// Each card: avatar (frontmatter.avatar if present), name, email/phone, org, last_contacted; body renders below via MarkdownRenderer.
// Minimal styling per D-07 — borders, padding, shadow; default Tailwind utilities matching v1 aesthetic.
```

**Visual polish deferred per D-07** — ship minimal, audit refines.

---

### 12. `code/src/components/repo/InteractionsTimeline.tsx` (NEW client component)

**Role:** Vertical chronological list of interaction `.md` files; frontmatter drives card headers (D-06).

**Closest analog:** Activity timeline UI in `ProjectDetailClient.tsx` (existing v1 activity log render). Inline-style for kind-badges color.

**Phase-11 contract:**
- Sort interactions by `frontmatter.date` DESC.
- Card header: date + `kind` badge (call/email/meeting/note color-coded inline) + `contact_ref`.
- Body: MarkdownRenderer of file body.

---

### 13. `code/src/components/repo/NotesList.tsx` (NEW client component)

**Role:** Compact list of notes; clicking a note expands inline (D-06).

**Closest analog:** `CollapsibleSubSection` in `MarkdownRenderer.tsx` — exact same expand/collapse pattern (chevron + grid-template-rows animation).

**Phase-11 contract:**
- Compact list: filename → click to expand → MarkdownRenderer inline body.
- Reuse `CollapsibleSubSection`-style chevron + grid animation visually.

---

### 14. `code/src/components/repo/CodeFileTree.tsx` (NEW client component)

**Role:** File-tree view of `src/` or `tests/` folder for coding profile; click a file → inline read-only syntax-highlighted viewer (D-05).

**Closest analog:** No existing file-tree component in repo. Closest visual analog is collapse-pattern in `MarkdownRenderer`'s sections.

**Phase-11 forward decision:** **CodeMirror 6 integration timing.** Per CONTEXT note: "Researcher decides scaffold vs direct intro." See 11-RESEARCH.md Q1 for the locked decision. The pattern map captures both options:
- **Option A (scaffold):** Render `<div>` placeholder text: "Code viewer landing in Phase 12 — click here to view on GitHub." Skip CodeMirror install.
- **Option B (direct intro):** `npm install @codemirror/state @codemirror/view @codemirror/lang-typescript @codemirror/lang-javascript @codemirror/lang-python @codemirror/lang-rust @codemirror/lang-go @uiw/react-codemirror` and render read-only editor.

**Recommendation in RESEARCH.md:** Option B (direct intro) — CodeMirror 6 is modular and bundle-cost minimal; Phase 12 will need it anyway and avoiding a swap-in later cuts re-work risk.

---

### 15. `code/src/components/repo/RateLimitBanner.tsx` (NEW client component)

**Role:** Top-of-page persistent banner when rate-limit is active (D-03).

**Closest analog:** No existing persistent banner in v1. Closest pattern is `ProjectModal.tsx`'s sticky-top header behavior.

**Phase-11 contract:**
- `'use client'` — needs `useState` + `useEffect` for live countdown timer.
- Props: `{ resets_at: Date; onDismiss: () => void }`.
- Renders: `"GitHub rate limit reached. Showing cached content. Resets in 23m 14s." [×]` with countdown updating every second.
- Inline styles per CONTEXT (Tailwind v4 inline runtime CSS): `style={{}}` not dynamic class names.
- Dismissible — sets sessionStorage flag `teamsync.rate_limit_banner_dismissed.${owner}/${name}` so banner stays dismissed within the session.

---

### 16. `code/src/components/repo/InvalidYmlBanner.tsx` (NEW client component)

**Role:** Top-of-page persistent banner when `.team-sync.yml` has parse/validation errors (D-11).

**Closest analog:** `RateLimitBanner.tsx` (above) — same persistent-banner shape.

**Phase-11 contract:**
- Props: `{ error_message: string; profile: 'coding' | 'outreach'; onDismiss: () => void }`.
- Renders: `"Project's .team-sync.yml has errors: {message}. Showing default {profile} rendering. Fix the file in your repo to apply overrides." [×]`.
- Dismissible per-session via sessionStorage.

---

### 17. `code/src/components/repo/ConventionDeviationBanner.tsx` (NEW client component)

**Role:** One-time-dismissible banner when project deviates from canonical profile structure (D-19).

**Closest analog:** `RateLimitBanner.tsx`. Differs in dismiss-persistence: localStorage (forever per-project) NOT sessionStorage.

**Phase-11 contract:**
- Props: `{ project_id: string; profile: 'coding' | 'outreach'; deviation_count: number }`.
- Renders: `"This project deviates from the canonical {profile} structure in N place(s). View structure analysis →" [×]`.
- Click "View structure analysis →" → navigate to `/projects/[id]/structure` → **page does not exist in Phase 11; render a "Coming soon" placeholder route OR show inline alert.** (Decision per orchestrator brief: ship the banner, link target = "Coming soon" placeholder page.)
- Dismiss persistence: `localStorage.setItem('teamsync.deviation_banner_dismissed.${project_id}', '1')`. Check on mount; render only if not dismissed.

---

### 18. `code/src/hooks/useRepoRefresh.ts` (NEW client hook)

**Role:** Client-side background-refresh hook + BroadcastChannel subscriber (D-13 + D-14).

**Closest analog:** No existing custom hook in repo (no `code/src/hooks/` directory yet — Plan 11-04 creates it). Closest pattern is `useEffect`-driven SSE subscription in `ProjectDetailClient.tsx` (existing client component pattern).

**Phase-11 contract:**
```typescript
'use client';
export interface UseRepoRefreshArgs {
  project_id: string;
  owner: string;
  name: string;
  onUpdated: (new_sha: string) => void;  // caller shows toast
}

export function useRepoRefresh({ project_id, owner, name, onUpdated }: UseRepoRefreshArgs) {
  useEffect(() => {
    // On mount: POST /api/projects/[id]/repo/refresh (no force) → if updated, call onUpdated(new_sha)
    // Subscribe to BroadcastChannel('project_repo:${owner}/${name}')
    // On message kind:'updated' → call onUpdated(message.new_sha)
    // On unmount: close BroadcastChannel
  }, [project_id, owner, name]);
}
```

**Browser support:** BroadcastChannel works on Chrome 54+, Firefox 38+, Safari 15.4+. On unsupported browsers: feature-detect `typeof BroadcastChannel !== 'undefined'` and silently skip (D-14: "gracefully no-ops").

---

### 19. `code/src/app/projects/[id]/structure/page.tsx` (NEW, placeholder per D-19 footnote)

**Role:** Placeholder "Coming soon" page that the ConventionDeviationBanner links to. Full structure-audit page deferred (per orchestrator brief).

**Closest analog:** `code/src/app/(auth)/pending/page.tsx` — single-CTA holding page.

**Phase-11 contract:** Server component, `'use server'`. Renders "Structure audit page is coming soon. Convention deviations are logged to AuditLog for this project."

---

## Files to modify

### 20. `code/src/app/projects/[id]/page.tsx` (MODIFY — branch on v1/v2 mode)

**Role:** Server component for project detail page. Phase 10 added `github_repos` field; Phase 11 branches rendering: if `github_repos.length === 1` → fetch structure via `/api/projects/[id]/repo/structure` → render new repo sections. Else → existing v1 rendering (untouched).

**Closest analog:** Self — modify existing fetch logic.

**Phase-11 pattern:**
```typescript
// After fetching project, branch:
if (project.github_repos && project.github_repos.length === 1) {
  const structureRes = await fetch(`${BASE_URL}/api/projects/${id}/repo/structure`, { headers, cache: 'no-store' });
  const structure = await structureRes.json();
  return <ProjectRepoView project={project} structure={structure} />;  // new wrapper component
}
return <ProjectDetailClient ... />;  // existing v1 path
```

---

### 21. `code/src/components/repo/ProjectRepoView.tsx` (NEW client component — orchestrator)

**Role:** Top-level v2-mode project view. Renders banners (rate-limit / invalid-yml / convention-deviation), section list (delegating to ContactsGrid/InteractionsTimeline/NotesList/CodeFileTree per section.render kind), last-fetched footer, manual refresh button, mounts useRepoRefresh.

**Closest analog:** `code/src/components/ProjectDetailClient.tsx` — top-level orchestrator client component with section rendering.

**Phase-11 contract:**
- Subscribes to useRepoRefresh + shows "Updated" toast.
- Renders manual refresh button → calls `/api/projects/[id]/repo/refresh?force=true` → `window.location.reload()` on response.
- "Last fetched: 2m ago" footer computed client-side from `structure.fetched_at` (D-15).

---

### 22. `code/src/components/MarkdownRenderer.tsx` (UNCHANGED — reused verbatim)

**No edits.** Phase 11's repo-backed markdown rendering uses MarkdownRenderer as-is. Image references in repo-backed markdown use GitHub raw URLs (full https URLs); the `attachment:` protocol resolver continues to work for v1-era images (STOR-02 coexistence).

---

## Test files

Mirror the project's co-located test convention (`code/src/lib/auth.test.ts` pattern with `MongoMemoryServer` + `vitest`):

**Phase-11 test files (one per new module):**
- `code/src/models/RepoCache.test.ts` — schema/TTL index registration.
- `code/src/lib/github/client.test.ts` — mocked Octokit; covers tree/blob/rate-limit/304.
- `code/src/lib/github/cache.test.ts` — cache hit/miss/stale-rate-limited/force-bypass.
- `code/src/lib/github/conventions.test.ts` — deviation detection per profile.
- `code/src/lib/github/team-sync-yml.test.ts` — parse + validation rules for D-10.
- `code/src/app/api/projects/[id]/repo/structure/route.test.ts` — happy path + length-1 check + yml fallback.
- `code/src/app/api/projects/[id]/repo/file/route.test.ts` — file fetch + truncation + extension allowlist.
- `code/src/app/api/projects/[id]/repo/refresh/route.test.ts` — force vs background.

All tests are `it.todo` placeholders matching `tdd_mode: false` codebase convention.

---

## Conventions to preserve

1. **Octokit instance is per-request, not singleton** — token is per-user; never share an instance.
2. **Cache writes always include `expires_at` for the TTL index** — `fetched_at + 5min`.
3. **All GitHub API access flows through `github/client.ts`** — never call Octokit / fetch GitHub from a route handler directly.
4. **All audit emissions flow through `lib/audit.ts`** (Phase 10) — never `AuditLog.create()` bare.
5. **MarkdownRenderer reused unchanged** — repo markdown body → MarkdownRenderer same as v1.
6. **`it.todo` for placeholders** matching `tdd_mode: false`.
7. **`mongoose.models.X ?? mongoose.model(...)` idempotent registration** — applies to RepoCache.
8. **Tailwind v4 inline-style for dynamic styling** — banners countdown timer uses `style={{}}` not dynamic class.
9. **Visual design polish deferred (D-07)** — components ship minimal, audit-wave refines.
10. **Cross-tab signaling via BroadcastChannel** (D-14) — feature-detect on use; silent no-op fallback.

---

## PATTERN MAPPING COMPLETE
