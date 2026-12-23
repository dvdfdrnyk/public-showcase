# Phase 17: PC-03 Inbox Foundation — Pattern Map

**Mapped:** 2026-05-26
**Files analyzed:** 19 new + 5 modified = 24 files
**Analogs found:** 24 / 24 (all files have at least one strong analog in the team-sync codebase)

---

## File Classification

### NEW files

| New File | Role | Data Flow | Closest Analog | Match Quality |
|---|---|---|---|---|
| `code/src/lib/inbox/issues.ts` | Octokit wrapper lib (write + read) | request-response | `code/src/lib/github/write.ts` | exact (same role: lib-gate wrapping Octokit Issues API, mirrors Contents API gate) |
| `code/src/lib/inbox/search.ts` | Octokit Search API wrapper | request-response | `code/src/lib/github/client.ts` (`getTree`) | role-match (same: per-request Octokit + extractRateLimit + error classification, different endpoint family) |
| `code/src/lib/inbox/frontmatter.ts` | YAML frontmatter parse + serialize | transform (pure) | `code/src/lib/github/profile-schemas.ts` (`parseFrontmatter` lines 314-348) | exact (already-implemented parser; phase 17 adds a write/serialize half + body-frontmatter-update helpers) |
| `code/src/lib/inbox/notifications.ts` | Octokit `GET /notifications` wrapper | request-response w/ TTL cache | `code/src/lib/github/cache.ts` (`getOrFetchTree` pattern) | exact (RepoCache-shaped row + If-Modified-Since 304 short-circuit + serve-stale-on-rate-limit) |
| `code/src/lib/inbox/cache.ts` | Inbox-specific Mongo cache layer | read-through cache | `code/src/lib/github/cache.ts` (whole file) + `code/src/models/RepoCache.ts` | exact (same TTL pattern; new `InboxCache` model with `kind:'issue_list' | 'issue' | 'notifications'` discriminator) |
| `code/src/app/api/projects/[id]/inbox/route.ts` | API route (GET list, POST create) | request-response | `code/src/app/api/projects/[id]/repo/file/write/route.ts` | exact (withAuth + validateProjectAndRepo + withFreshToken + Octokit + lib-gate + recordAudit) |
| `code/src/app/api/projects/[id]/inbox/[issueNumber]/route.ts` | API route (GET, PATCH, DELETE single) | request-response | `code/src/app/api/projects/[id]/repo/file/write/route.ts` (multi-method) | exact (same validation + lib-gate + multi-method handler shape) |
| `code/src/app/api/projects/[id]/inbox/[issueNumber]/context-files/route.ts` | API route (attach/detach context files) | request-response | `code/src/app/api/projects/[id]/repo/file/write/route.ts` PATCH | role-match (similar mutation flow: read body frontmatter → splice list → write back) |
| `code/src/app/api/inbox/search/route.ts` | Cross-project Search API proxy | request-response | `code/src/app/api/projects/[id]/repo/refresh/route.ts` | role-match (withAuth + withFreshToken + lib-gate call + cache result; no project context — account-scoped) |
| `code/src/app/api/notifications/poll/route.ts` | Notification polling endpoint | request-response w/ 304 short-circuit | `code/src/app/api/projects/[id]/repo/refresh/route.ts` | role-match (same shape: peek cache → call lib → return updated flag) |
| `code/src/components/inbox/InboxPanel.tsx` | Per-project tab body | event-driven (list refresh + create) | `code/src/components/repo/ProjectRepoView.tsx` | exact (orchestrator that owns refresh hook, banner stack, dispatch to child components) |
| `code/src/components/inbox/InboxItemList.tsx` | List renderer | display-only (props) | `code/src/components/repo/InteractionsTimeline.tsx` | exact (same shape: array of items, frontmatter-derived, per-item card render) |
| `code/src/components/inbox/InboxItemDetail.tsx` | Detail view with sidebar | display + edit | `code/src/components/repo/CodeFileEditor.tsx` | role-match (CodeMirror mount + Save flow with conflict handling) |
| `code/src/components/inbox/CreateIssueForm.tsx` | Form component | event-driven (submit) | `code/src/components/repo/NewFileModal.tsx` | role-match (modal form → POST → toast → refresh) |
| `code/src/components/inbox/EstimatePicker.tsx` | Form sub-component | pure (controlled input) | `code/src/components/ClassificationPicker.tsx` | role-match (small controlled-input picker reused across forms) |
| `code/src/components/inbox/SubIssueRollup.tsx` | Aggregation display | display + override | `code/src/components/HeartbeatGraph.tsx` | partial (display-only aggregation widget) |
| `code/src/components/inbox/CrossProjectInbox.tsx` | Section embedded into existing `/inbox` page | display (list) | `code/src/components/NotificationList.tsx` | exact (list-with-tabs + loading skeleton + empty state, same `/inbox` page style chrome) |
| `code/src/components/project/ProjectTOC.tsx` | Cross-cutting TOC navigator | display + scroll-spy | `code/src/components/TagScroller.tsx` (horizontal sticky chip list at top of ProjectDetailClient) | partial (closest existing UX is the TagScroller chip strip; TOC adds in-page anchor-scroll behavior) |

### MODIFIED files

| Modified File | Modification Type | Current Extension Point |
|---|---|---|
| `code/src/app/inbox/page.tsx` | Append cross-project inbox section above/below NotificationList | The whole component is 37 lines — append a new section between line 33 (`<h1>Inbox</h1>`) and line 34 (`<NotificationList accountId={accountId} />`). See current-state excerpt below. |
| `code/src/app/projects/[id]/page.tsx` | Add `getInbox(id)` server fetch in parallel block + pass to ProjectDetailClient | Append a new fetcher next to `getActivity` (line 142-150) and add it to the `Promise.all` at line 227-234. |
| `code/src/models/Project.ts` | Add `inbox_permission_mode: 'github_default' | 'project_lead_only' | 'rbac'` field | Schema definition at lines 93-154; add field to interface at lines 32-50 and to schema at line 94-150. Default = `'github_default'`. |
| `code/src/models/AuditLog.ts` | Extend AuditLogAction union + AUDIT_LOG_ACTIONS array with +6 new actions | Type union at lines 43-84; array at lines 93-135. Append `// --- Phase 17 additions ---` block at end of both. |
| `code/src/lib/audit.ts` | No code changes needed — `AuditAction` re-export auto-propagates (line 17). | Optionally add Phase 17 optional fields to `RecordAuditInput` at lines 35-78 (e.g., `inbox_issue_number?: number`). |

---

## Pattern Assignments

### `code/src/lib/inbox/issues.ts` (Octokit Issues API wrapper)

**Analog:** `code/src/lib/github/write.ts`

**Why:** This is the lib-gate for the Issues API — same pattern as `write.ts` is the lib-gate for the Contents API. Routes never call Octokit directly; all goes through this module. Same Dual-Octokit pattern (user OAuth for content authoring; installation token for bot-signed merge commits if needed).

**Imports pattern** (write.ts lines 37-45):
```typescript
import { Octokit } from '@octokit/rest';
import { connectDB } from '@/lib/db';
import { recordAudit } from '@/lib/audit';
import { makeGitHubClient } from './client';
import { getInstallationOctokit } from '@/lib/github-app';
import type { AccountDocument } from '@/models/Account';
```

**Error classes pattern** (write.ts lines 62-89) — apply identically; add `InboxNotFoundError`, possibly `InboxPermissionError`:
```typescript
export class ConflictMarkersPresentError extends Error {
  constructor(public readonly path: string) {
    super(`Conflict markers present in content for ${path}; refusing to commit.`);
    this.name = 'ConflictMarkersPresentError';
  }
}
```

**Core function signature + audit pattern** (write.ts lines 164-217 — `commitAndPush`):
```typescript
export async function commitAndPush(args: CommitAndPushArgs): Promise<CommitAndPushResult> {
  scanForConflictMarkers(args.content, args.path);
  const branch = args.branch ?? 'main';

  let res;
  try {
    res = await args.octokit.request('PUT /repos/{owner}/{repo}/contents/{path}', {
      owner: args.owner, repo: args.name, path: args.path, message: args.message,
      content: Buffer.from(args.content, 'utf8').toString('base64'),
      branch, sha: args.sha,
    });
  } catch (err) {
    const status = (err as { status?: number } | undefined)?.status;
    const msg = err instanceof Error ? err.message : String(err);
    if (status === 409 || /sha.*(?:doesn'?t match|mismatch|out.?of.?date)/i.test(msg)) {
      throw new RemoteDivergedError(args.path, args.sha ?? '');
    }
    throw err;
  }
  // ... emit audit ...
  await recordAudit({
    account_id: args.account._id as import('mongoose').Types.ObjectId,
    action: 'git_commit_pushed',
    repo: { owner: args.owner, name: args.name },
    target_path: args.path, branch, sha: commit_sha, success: true,
    commit_message: args.message,
  });
  return { commit_sha, content_sha };
}
```

**Phase 17 functions to expose:** `createIssue`, `getIssue`, `listIssues`, `updateIssue` (close/reopen/edit/relabel/assign), `addSubIssue`, `removeSubIssue`. Each follows the same shape: accept `args.octokit` + `args.account`; do the API call; recordAudit on success; throw classified errors.

**Octokit endpoint reference** for Issues:
- `POST /repos/{owner}/{repo}/issues` (create)
- `GET /repos/{owner}/{repo}/issues` (list w/ filters)
- `GET /repos/{owner}/{repo}/issues/{issue_number}` (read)
- `PATCH /repos/{owner}/{repo}/issues/{issue_number}` (update — incl. `state: 'closed'`)
- Sub-issues use GitHub's new sub-issues API (Apr 2025): `POST/DELETE /repos/{owner}/{repo}/issues/{issue_number}/sub_issues`

---

### `code/src/lib/inbox/search.ts` (Search API client)

**Analog:** `code/src/lib/github/client.ts` (`getTree`, lines 166-211)

**Why:** Same per-request Octokit factory + 304/403/404 error classification + `extractRateLimit` helper. Phase 17 Search API has a SEPARATE 30/min rate limit (not the 5000/hr main pool) — `extractRateLimit` needs a `Search`-aware variant.

**Core fetch pattern** (client.ts lines 166-211):
```typescript
export async function getTree(args: {
  octokit: Octokit;
  owner: string; name: string; ref: string;
  etag?: string;
}): Promise<TreeResponse | NotModifiedResponse> {
  try {
    const res = await args.octokit.request('GET /repos/{owner}/{repo}/git/trees/{tree_sha}', {
      owner: args.owner, repo: args.name, tree_sha: args.ref,
      recursive: '1',
      headers: args.etag ? { 'if-none-match': args.etag } : {},
    });
    if ((res.status as number) === 304) {
      return { not_modified: true, rate_limit: extractRateLimit(res.headers) };
    }
    return { sha: res.data.sha, /* ... */ rate_limit: extractRateLimit(res.headers) };
  } catch (err: unknown) {
    return handleGitHubErrorOr304(err);
  }
}
```

**Phase 17 endpoint:** `GET /search/issues?q=is:open+is:issue+assignee:@me&per_page=30`.

**Search-specific rate-limit caveat:** Search responses include the same `x-ratelimit-*` headers but they reflect the search-pool budget. Phase 17 should add a `Search-resource` parameter to `extractRateLimit` or read `x-ratelimit-resource: search` to distinguish (the Search API tags responses with `resource: search` so callers can route them to the search-specific 30/min display).

**Error handling:** Reuse `RateLimitError` / `ForbiddenError` / `NotFoundError` from `client.ts` (re-export, don't duplicate).

---

### `code/src/lib/inbox/frontmatter.ts` (YAML frontmatter parse + write)

**Analog:** `code/src/lib/github/profile-schemas.ts` (lines 314-348)

**Why:** The parser is ALREADY implemented in `profile-schemas.ts` — Phase 17 must NOT add `gray-matter` (not in package.json). Use the existing `parseFrontmatter` + add a `serializeFrontmatter` + `updateFrontmatter` half.

**Existing parser** (profile-schemas.ts lines 314-348) — re-export / re-use:
```typescript
export function parseFrontmatter(content: string): {
  frontmatter: Record<string, unknown>;
  body: string;
} {
  const normalized = content.startsWith('\uFEFF') ? content.slice(1) : content;
  if (!normalized.startsWith('---\n') && !normalized.startsWith('---\r\n')) {
    return { frontmatter: {}, body: content };
  }
  const afterOpenIdx = normalized.indexOf('\n') + 1;
  const closeMatch = normalized.slice(afterOpenIdx).match(/^---\s*$/m);
  if (!closeMatch || closeMatch.index === undefined) {
    return { frontmatter: {}, body: content };
  }
  const yamlBlock = normalized.slice(afterOpenIdx, afterOpenIdx + closeMatch.index);
  // ...
  try {
    const parsed = YAML.parse(yamlBlock);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { frontmatter: parsed as Record<string, unknown>, body };
    }
    return { frontmatter: {}, body };
  } catch {
    return { frontmatter: {}, body };
  }
}
```

**New helpers Phase 17 must add:**
```typescript
import YAML from 'yaml';

export function serializeFrontmatter(
  frontmatter: Record<string, unknown>,
  body: string,
): string {
  if (Object.keys(frontmatter).length === 0) return body;
  // YAML.stringify produces deterministic, schema_version-stable output
  const yamlBlock = YAML.stringify(frontmatter, { lineWidth: 0 }).trimEnd();
  return `---\n${yamlBlock}\n---\n\n${body}`;
}

export function updateFrontmatter(
  content: string,
  mutator: (current: Record<string, unknown>) => Record<string, unknown>,
): string {
  const { frontmatter, body } = parseFrontmatter(content);
  const next = mutator(frontmatter);
  return serializeFrontmatter(next, body);
}
```

**Schema convention** — see CONTEXT Area #9. Phase 17 frontmatter shape:
```yaml
context_files:
  - docs/feature-x-primer.md
estimated_time:
  manual: { value: 4, unit: hours }
  claude_assistant: null
  claude_centric: null
actual_time: null
```

**`yaml` lib version:** `^2.9.0` (already installed; see `code/package.json:56`). NOT `gray-matter`, NOT `js-yaml`.

---

### `code/src/lib/inbox/notifications.ts` (GET /notifications polling)

**Analog:** `code/src/lib/github/cache.ts` (`getOrFetchTree`, lines 129-240)

**Why:** Mirror the read-through cache shape — but the cache key is account-scoped, not repo-scoped. `If-Modified-Since` (or `If-None-Match`) headers passed through; 304 short-circuit returns cached state without burning rate-limit budget.

**Pattern excerpt** (cache.ts lines 159-192):
```typescript
const octokit = makeGitHubClient(args.encryptedToken);
const etagForFetch = args.force_bypass ? undefined : cached?.etag;

try {
  const res = await getTree({
    octokit, owner: args.owner, name: args.name, ref: args.ref,
    etag: etagForFetch,
  });
  // 304 Not Modified — refresh expires_at, return cached content.
  if ('not_modified' in res && res.not_modified) {
    if (!cached) throw new Error('Unexpected 304 response with no cached row');
    const newExpires = new Date(now + TTL_SECONDS * 1000);
    await RepoCache.updateOne(filter, {
      $set: { expires_at: newExpires, fetched_at: new Date(now) },
    });
    return { /* cached row with source: 'cache_refreshed_304' */ };
  }
  // ... fresh response upsert ...
```

**Phase 17 TTL:** 5-10 minutes (CONTEXT Area #3). Use the same `TTL_SECONDS` constant pattern.

**`GET /notifications` specifics:**
- Endpoint: `GET /notifications?since={ISO timestamp}`
- Header: `If-Modified-Since: {RFC1123 date}` — 304 doesn't count against rate limit
- Returns array of NotificationItem objects with `id`, `reason` (`assign`, `mention`, etc.), `subject` (issue/PR ref), `updated_at`

**Rate-limit math** from CONTEXT: ~120 calls/hour at 10 users × 1 poll/5min = well under 5000/hr.

---

### `code/src/lib/inbox/cache.ts` (Mongo-backed inbox cache)

**Analog:** `code/src/lib/github/cache.ts` (whole file) + `code/src/models/RepoCache.ts`

**Why:** Mirror the RepoCache pattern with a new Mongoose model — discriminator `kind: 'issue_list' | 'issue' | 'notifications' | 'search_result'`. Same TTL index, same `expires_at + fetched_at` pre-computation, same `upsert: true` write.

**Model pattern to copy** (RepoCache.ts lines 76-99):
```typescript
const InboxCacheSchema = new Schema<InboxCacheDocument>({
  // For 'issue_list' / 'issue': repo-scoped
  repo_owner: { type: String, required: false },
  repo_name: { type: String, required: false },
  issue_number: { type: Number, required: false },
  // For 'notifications' / 'search_result': account-scoped
  account_id: { type: Schema.Types.ObjectId, ref: 'Account', required: false },
  cache_key: { type: String, required: true },  // composite key
  kind: { type: String, enum: ['issue_list', 'issue', 'notifications', 'search_result'], required: true },
  payload: { type: Schema.Types.Mixed, required: true },  // raw API response
  etag: { type: String, required: false },
  last_modified: { type: String, required: false },  // RFC1123 for If-Modified-Since
  fetched_at: { type: Date, required: true },
  expires_at: { type: Date, required: true },
});
InboxCacheSchema.index({ cache_key: 1 }, { unique: true });
InboxCacheSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });
```

**Read-through pattern:** copy `getOrFetchTree` shape (cache.ts lines 129-240) — peek cache → if hit + within TTL return; else fetch with stored etag/last_modified; 304 → refresh expires_at; fresh → upsert.

**Rate-limit audit throttle:** copy the `rateLimitAuditEmitted` Set pattern (cache.ts lines 73-77 + 416-433) — emit `github_rate_limit_reached` once per `(account, hour-bucket)` instead of repo-scoped.

---

### `code/src/app/api/projects/[id]/inbox/route.ts` (project-scoped list + create)

**Analog:** `code/src/app/api/projects/[id]/repo/file/write/route.ts`

**Why:** Same shape — `withAuth` outer wrap + `validateProjectAndRepo` helper + lib-gate call wrapped in `withFreshToken` + audit emission. Phase 17 has its own `validateProjectAndRepo` clone that ALSO checks the new `inbox_permission_mode` field.

**`validateProjectAndRepo` to copy** (write/route.ts lines 86-133):
```typescript
async function validateProjectAndRepo(
  ctx: { params: Promise<Record<string, string>> },
  user: AccountDocument,
): Promise<ValidateOk | ValidateErr> {
  await connectDB();
  const { id } = await ctx.params;

  const project = await Project.findById(id);
  if (!project) {
    return { ok: false, error: NextResponse.json({ error: 'project_not_found' }, { status: 404 }) };
  }
  if (!project.github_repos || project.github_repos.length !== 1) {
    return { ok: false, error: NextResponse.json({ error: 'not_v2_mode' }, { status: 412 }) };
  }
  if (!user.github_oauth_token_enc) {
    return { ok: false, error: NextResponse.json({ error: 'no_github_token' }, { status: 401 }) };
  }

  const repo = project.github_repos[0];
  const account_id = user._id as mongoose.Types.ObjectId;

  // Repo-access check via short-TTL cache (mirrors /repo/structure pattern).
  const cachedAccess = getCachedAccess(account_id, repo.owner, repo.name);
  if (cachedAccess !== null) {
    if (!cachedAccess.access) {
      return { ok: false, error: NextResponse.json({ error: 'no_repo_access' }, { status: 403 }) };
    }
  } else {
    try {
      const accessCheck = await withFreshToken(user, async (accessToken) => {
        return await checkRepoAccess(accessToken, repo.owner, repo.name);
      });
      refreshAccess(account_id, repo.owner, repo.name, accessCheck);
      if (!accessCheck.access) {
        return { ok: false, error: NextResponse.json({ error: 'no_repo_access' }, { status: 403 }) };
      }
    } catch (err) {
      const e = err as Error;
      if (e.message?.includes('GitHub OAuth refresh failed')) {
        return { ok: false, error: NextResponse.json({ error: 'session_expired' }, { status: 401 }) };
      }
      throw err;
    }
  }
  return { ok: true, project: project as ValidateOk['project'], repo };
}
```

**POST handler shape** (write/route.ts lines 210-250):
```typescript
export const POST = withAuth(async (req, ctx, user) => {
  const v = await validateProjectAndRepo(ctx, user);
  if (!v.ok) return v.error;
  const { repo } = v;

  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  // ... extract title, body, labels, context_files, estimated_time ...

  try {
    const result = await withFreshToken(user, async (accessToken) => {
      const octokit = makeGitHubClient(encryptToken(accessToken));
      return await createIssue({  // Phase 17 lib-gate function
        owner: repo.owner, name: repo.name,
        title, body: bodyWithFrontmatter,
        labels, assignees,
        octokit, account: user,
      });
    });
    return NextResponse.json({ issue_number: result.issue_number, html_url: result.html_url });
  } catch (err) {
    return mapWriteError(err);  // reuse the error mapper from write/route.ts
  }
});
```

---

### `code/src/app/api/projects/[id]/inbox/[issueNumber]/route.ts` (single-issue GET/PATCH/DELETE)

**Analog:** `code/src/app/api/projects/[id]/repo/file/write/route.ts` (multi-method handler, lines 163-453)

**Why:** Exact same multi-method shape — `PUT` / `POST` / `PATCH` / `DELETE` all defined in one file, each calling the same `validateProjectAndRepo` helper, each wrapping the GitHub call in `withFreshToken`.

**Multi-method skeleton** (write/route.ts lines 163-453):
```typescript
export const GET = withAuth(async (req, ctx, user) => {
  const v = await validateProjectAndRepo(ctx, user);
  if (!v.ok) return v.error;
  // ... lib-gate call ...
});

export const PATCH = withAuth(async (req, ctx, user) => {
  const v = await validateProjectAndRepo(ctx, user);
  if (!v.ok) return v.error;
  // ... update logic ...
});

export const DELETE = withAuth(async (req, ctx, user) => {
  // DELETE = close issue (state: 'closed')
});
```

**Error mapper** (write/route.ts lines 458-482) — port verbatim, add Issues-specific cases.

---

### `code/src/app/api/projects/[id]/inbox/[issueNumber]/context-files/route.ts`

**Analog:** `code/src/app/api/projects/[id]/repo/file/write/route.ts` PATCH (rename flow, lines 256-400)

**Why:** Multi-step mutation — read existing Issue body → parse frontmatter → mutate `context_files` array → write back via Issue update. Mirror the rename flow's "read → mutate → write → emit single audit" shape.

**Pattern** (write/route.ts PATCH, simplified):
```typescript
// Step 1: read current Issue body (via lib-gate)
const issue = await withFreshToken(user, async (accessToken) => {
  const octokit = makeGitHubClient(encryptToken(accessToken));
  return await getIssue({ owner, name, issueNumber, octokit, account: user });
});

// Step 2: parse + mutate frontmatter
const newBody = updateFrontmatter(issue.body, (fm) => ({
  ...fm,
  context_files: [...(fm.context_files as string[] ?? []), newPath],
}));

// Step 3: write back via PATCH issue
await withFreshToken(user, async (accessToken) => {
  const octokit = makeGitHubClient(encryptToken(accessToken));
  return await updateIssue({ owner, name, issueNumber, body: newBody, octokit, account: user });
});

// Step 4: single audit at route level
await recordAudit({
  account_id, action: 'context_file_attached',
  repo: { owner, name }, target_path: newPath, success: true,
});
```

---

### `code/src/app/api/inbox/search/route.ts` (cross-project Search API proxy)

**Analog:** `code/src/app/api/projects/[id]/repo/refresh/route.ts` (account-scoped variant)

**Why:** No project context — search is account-scoped via `assignee:@me`. Same shape as `/repo/refresh`: `withAuth` + cache peek + `withFreshToken` wrap + lib-gate call + return structured response. NO `validateProjectAndRepo` (no project).

**Skeleton** (refresh/route.ts lines 48-138, account-scoped variant):
```typescript
export const GET = withAuth(async (req, _ctx, user) => {
  await connectDB();
  const url = new URL(req.url);
  const q = url.searchParams.get('q') ?? 'is:open is:issue assignee:@me';

  if (!user.github_oauth_token_enc) {
    return NextResponse.json({ error: 'no_github_token' }, { status: 401 });
  }
  const account_id = user._id as mongoose.Types.ObjectId;

  try {
    const result = await withFreshToken(user, async (accessToken) => {
      return await searchIssues({  // Phase 17 lib-gate
        encryptedToken: encryptToken(accessToken),
        account_id, query: q,
      });
    });
    return NextResponse.json({
      items: result.items, fetched_at: result.fetched_at,
      source: result.source, rate_limit: result.rate_limit,
    });
  } catch (err) {
    const e = err as Error;
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    throw err;
  }
});
```

---

### `code/src/app/api/notifications/poll/route.ts`

**Analog:** `code/src/app/api/projects/[id]/repo/refresh/route.ts`

**Why:** Same "peek prior state → call lib → return updated flag" shape. Refresh is per-project; poll is per-account. Both use `withFreshToken` + lib-gate.

**Pattern** (refresh/route.ts lines 73-86):
```typescript
let priorEtag: string | null = null;
try {
  const InboxCache = (await import('@/models/InboxCache')).default;
  const priorRow = await InboxCache.findOne({
    account_id: user._id, kind: 'notifications',
  }).lean();
  priorEtag = priorRow?.etag ?? null;
} catch { /* non-fatal */ }
```

---

### `code/src/components/inbox/InboxPanel.tsx`

**Analog:** `code/src/components/repo/ProjectRepoView.tsx`

**Why:** Same orchestrator role — owns refresh hook (mount → fetch → broadcast), banner stack, dispatch to child renderers. Phase 17 dispatches based on issue state (open/closed) or list-vs-detail mode, where ProjectRepoView dispatches on `section.render`.

**Imports + props shape** (ProjectRepoView.tsx lines 29-90):
```typescript
import { useCallback, useEffect, useState } from 'react';
import { useRepoRefresh } from '@/hooks/useRepoRefresh';

interface ProjectRepoViewProps {
  project_id: string;
  owner: string;
  name: string;
  initial: StructureResponse;
  default_branch?: string;
}
```

**Phase 17 InboxPanel:**
```typescript
interface InboxPanelProps {
  project_id: string;
  owner: string;
  name: string;
  default_branch: string;
  initial: InboxListResponse;  // SSR'd from page.tsx fetcher
  current_user_login: string;  // for "assigned to me" filter
}
```

**Add a new hook** `useInboxRefresh` modeled on `useRepoRefresh` (hooks/useRepoRefresh.ts lines 1-100) — 5-10min background poll + BroadcastChannel signal.

---

### `code/src/components/inbox/InboxItemList.tsx`

**Analog:** `code/src/components/repo/InteractionsTimeline.tsx`

**Why:** Same shape — receive an array of items, render each as a card with frontmatter-driven header + body. Sort by created_at DESC (vs. interactions sort by frontmatter `date`).

**Excerpt** (InteractionsTimeline.tsx lines 33-71):
```typescript
interface InteractionsTimelineProps {
  project_id: string;
  interaction_paths: string[];
}
interface LoadedInteraction {
  path: string;
  frontmatter: InteractionFrontmatter;
  body: string;
  raw_fallback: boolean;
}
const KIND_COLORS: Record<InteractionKind, string> = {
  call: '#5B9BD5', email: '#70AD47', meeting: '#A569BD', note: '#A39C8F',
};
```

**Phase 17:** Replace `KIND_COLORS` with `STATUS_COLORS` (open/closed) and `PRIORITY_COLORS` (label-driven).

---

### `code/src/components/inbox/InboxItemDetail.tsx`

**Analog:** `code/src/components/repo/CodeFileEditor.tsx` (CodeMirror mount + Save flow)

**Why:** CodeMirror substrate for body editing. Save flow → PATCH Issue body. Conflict handling reuses `RemoteDivergedModal` (already-built) when Issue body sha-equivalent diverges between read and write.

**Composition stack** (CodeFileEditor.tsx lines 4-58):
```typescript
import CodeMirror from '@uiw/react-codemirror';
import { EditorView } from '@codemirror/view';
import {
  EDITABLE_BASIC_SETUP,
  EDITOR_BASE_EXTENSIONS,
  conflictMarkerDecorations,
  historyExtension,
  loadLanguageForFile,
  markdownEager,
  saveKeymap,
  teamSyncTheme,
} from '@/lib/codemirror/extensions';
```

**Phase 17 wiring:** Use `markdownEager()` (Issue body is always markdown), `EDITABLE_BASIC_SETUP`, `teamSyncTheme('dark')`. Skip language auto-detect (no per-file extension switching needed).

**Context-files sidebar:** New surface — render the list of `context_files` paths parsed from frontmatter. Each path opens via existing `/api/projects/[id]/repo/file` (route.ts) + reuses `CodeFileEditor` for inline edit.

---

### `code/src/components/inbox/CreateIssueForm.tsx`

**Analog:** `code/src/components/repo/NewFileModal.tsx` (modal form → POST → close + toast)

**Phase 17 fields:** title, body (CodeMirror), assignees (multi-select), labels (multi-select), context_files (path list), estimated_time (via EstimatePicker), priority.

---

### `code/src/components/inbox/EstimatePicker.tsx`

**Analog:** `code/src/components/ClassificationPicker.tsx`

**Why:** Small controlled-input picker — same UX (small button toggling a popover/dropdown). Phase 17 has three tiers but only the `manual` tier has UI; `claude_assistant` + `claude_centric` are schema-only (CONTEXT Area #4).

**Picker convention:** point-or-range toggle (CONTEXT: `{ value: 4, unit: 'hours' }` or `{ low: 2, high: 6, unit: 'hours' }`). Unit dropdown: `hours | days | weeks | months` only (no minutes, no years).

---

### `code/src/components/inbox/SubIssueRollup.tsx`

**Analog:** None close — closest is `code/src/components/HeartbeatGraph.tsx` (display + aggregation).

**Why no exact analog:** Sub-issue rollup is a new aggregation widget (sum-of-children with override). Default to RESEARCH.md patterns or invent.

**Convention to maintain:** Use the same inline-style + Tailwind v4 hybrid (PATTERNS Convention #8 from `InteractionsTimeline.tsx:18`). Badge surfaces "auto-summed" vs "manually pinned" state per CONTEXT Area #5.

---

### `code/src/components/inbox/CrossProjectInbox.tsx`

**Analog:** `code/src/components/NotificationList.tsx`

**Why:** Phase 17 embeds this component INTO the existing `/inbox` page (CONTEXT Area #12 — merge into existing route). Same visual chrome as `NotificationList` so users see one unified inbox.

**NotificationList tab structure** (lines 14-19, 32-63):
```typescript
const TABS: { label: string; value: NotificationTab }[] = [
  { label: 'ALL', value: 'all' },
  { label: 'UNREAD', value: 'unread' },
  { label: 'MENTIONS', value: 'mentions' },
  { label: 'DISMISSED', value: 'dismissed' },
];

// Tab bar + mark-all-read row at top
// → list of NotificationCards in scrollable div below
```

**Phase 17 tabs:** `ALL | OPEN | CLOSED | ASSIGNED-TO-ME`. Same `border-b` + uppercase tracking-widest styling.

---

### `code/src/components/project/ProjectTOC.tsx` (cross-cutting TOC navigator)

**Analog:** `code/src/components/TagScroller.tsx` (closest existing pattern — horizontal sticky strip at top of ProjectDetailClient, lines 446-455).

**Why partial:** No existing in-page anchor-scroll component. TagScroller is the closest visual primitive (horizontal sticky chip list). Plan-phase decides sidebar-vs-strip-vs-dropdown per CONTEXT Area #14.

**Per CONTEXT Area #14:** scope NOT pinned to Phase 17 alone — cross-cutting; benefits all Project detail sections.

---

## Modified File Excerpts (Current State at Extension Point)

### `code/src/app/inbox/page.tsx` (extension point)

Full current file (lines 1-37):
```typescript
'use client';
import { useEffect, useState } from 'react';
import NotificationList from '@/components/NotificationList';

export default function InboxPage() {
  const [accountId, setAccountId] = useState<string | null>(null);
  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((data) => setAccountId(data?.user?._id ?? null))
      .catch(() => {});
  }, []);
  if (!accountId) {
    return (
      <div className="px-6 py-8 max-w-2xl mx-auto">
        <p className="text-xs uppercase tracking-widest" style={{ color: '#A39C8F' }}>
          Loading...
        </p>
      </div>
    );
  }
  return (
    <div className="px-6 py-8 max-w-2xl mx-auto">
      <h1 className="text-sm uppercase tracking-widest font-semibold mb-6"
          style={{ color: '#EFECE7' }}>
        Inbox
      </h1>
      {/* PHASE 17 INSERTION POINT — embed <CrossProjectInbox /> here, above NotificationList */}
      <NotificationList accountId={accountId} />
    </div>
  );
}
```

**Inject point:** between line 33 and line 34 — wrap both surfaces in a `<div className="space-y-6">` and put `<CrossProjectInbox />` first.

---

### `code/src/app/projects/[id]/page.tsx` (extension point)

Current parallel-fetch block (lines 227-234):
```typescript
const [availableTags, currentUser, initialThreads, accounts, initialActivity, serverAccount] = await Promise.all([
  getAvailableTags(),
  getCurrentUser(),
  getThreads(id),
  getAccounts(),
  getActivity(id),
  getServerAccount(),
]);
```

**Phase 17 modification:** add `getInbox(id)` fetcher modeled on `getActivity` (lines 142-150) and append to the `Promise.all`. Pass `initialInbox` as a new prop into `ProjectDetailClient`.

---

### `code/src/models/Project.ts` (extension point)

**Interface (lines 32-50):** add field at end of `ProjectDocument`:
```typescript
export interface ProjectDocument extends Document {
  // ... existing fields ...
  todos: TodoItemDocument[];
  section_claims: SectionClaimDocument[];
  // Phase 17 (PC-03 INBOX-07): per-project permission override.
  // v2.1.1 ships 'github_default' only; 'project_lead_only' / 'rbac' scaffolded
  // with UI hidden until requested.
  inbox_permission_mode: 'github_default' | 'project_lead_only' | 'rbac';
}
```

**Schema (lines 93-150):** add field next to `section_claims` (line 149):
```typescript
section_claims: { type: [SectionClaimSchema], default: [] },
// Phase 17 (PC-03 INBOX-07).
inbox_permission_mode: {
  type: String,
  enum: ['github_default', 'project_lead_only', 'rbac'],
  default: 'github_default',
},
```

---

### `code/src/models/AuditLog.ts` (extension point)

**Union (lines 43-84):** append after `| 'legacy_yml_profile_warning';` (line 84):
```typescript
| 'legacy_yml_profile_warning'
// --- Phase 17 additions (Plan 17-01 per INBOX-01..09) ---
| 'inbox_item_created'        // create-issue via team-sync
| 'inbox_item_updated'        // edit body/labels/assignees/estimate
| 'inbox_item_closed'         // close via team-sync (state: 'closed')
| 'inbox_item_reopened'       // reopen via team-sync
| 'context_file_attached'     // path added to context_files frontmatter
| 'context_file_detached';    // path removed from context_files frontmatter
```

**Array (lines 93-135):** append after `'legacy_yml_profile_warning'` (line 134):
```typescript
'legacy_yml_profile_warning',
// Phase 17 additions
'inbox_item_created',
'inbox_item_updated',
'inbox_item_closed',
'inbox_item_reopened',
'context_file_attached',
'context_file_detached',
```

---

### `code/src/lib/audit.ts` (extension point — optional)

**Re-export (line 17):** `AuditAction` already re-exported — Phase 17 actions auto-flow through. No mandatory change.

**Optional:** add Phase 17 optional fields to `RecordAuditInput` (lines 35-78):
```typescript
// --- Phase 17 optional fields ---
/** Issue number for inbox_* rows. */
inbox_issue_number?: number;
/** Issue html_url for inbox_item_created rows (helpful for ops debugging). */
inbox_issue_url?: string;
/** Context file path for context_file_attached / detached rows. */
context_file_path?: string;
```

---

## Shared Patterns (cross-cutting — apply to all relevant Phase 17 files)

### Pattern S1: lib-gate (every API route goes through a lib module — never calls Octokit directly)

**Source:** `code/src/lib/github/write.ts` lines 1-15 (header comment establishes the contract); enforced by all `code/src/app/api/projects/[id]/repo/**/route.ts` files.

**Apply to:** every Phase 17 API route. Routes call `code/src/lib/inbox/issues.ts` / `search.ts` / `notifications.ts`; lib calls Octokit.

```typescript
// CORRECT — route delegates to lib
const result = await withFreshToken(user, async (accessToken) => {
  const octokit = makeGitHubClient(encryptToken(accessToken));
  return await createIssue({ /* args */, octokit, account: user });
});

// WRONG — route calling Octokit directly
const octokit = makeGitHubClient(decryptToken(user.github_oauth_token_enc));
await octokit.request('POST /repos/{owner}/{repo}/issues', { ... });  // ❌
```

---

### Pattern S2: withFreshToken wrap on every GitHub call

**Source:** `code/src/lib/github-app.ts` lines 338-388.

**Apply to:** every Phase 17 route or lib function that hits GitHub API. Wraps the call so an expired OAuth access token auto-refreshes via stored refresh token (D-NEW-3). Refresh failure surfaces as `session_expired` 401.

```typescript
try {
  const result = await withFreshToken(user, async (accessToken) => {
    return await issuesLib.createIssue({
      encryptedToken: encryptToken(accessToken),
      // ...
    });
  });
} catch (err) {
  if ((err as Error).message?.includes('GitHub OAuth refresh failed')) {
    return NextResponse.json({ error: 'session_expired' }, { status: 401 });
  }
  throw err;
}
```

---

### Pattern S3: withAuth on every API route

**Source:** `code/src/lib/auth.ts` lines 20-71.

**Apply to:** every Phase 17 route handler. Verifies JWT, checks denylist, fetches live `AccountDocument`, logs request.

```typescript
export const GET = withAuth(async (req, ctx, user) => { /* ... */ });
export const POST = withAuth(async (req, ctx, user) => { /* ... */ });
```

---

### Pattern S4: validateProjectAndRepo helper for project-scoped routes

**Source:** `code/src/app/api/projects/[id]/repo/file/write/route.ts` lines 86-133.

**Apply to:** every Phase 17 route under `/api/projects/[id]/inbox/**`. Centralizes: connectDB → findById → v2-mode check → token presence → repo-access check (with cache).

---

### Pattern S5: recordAudit on every state-changing operation

**Source:** `code/src/lib/audit.ts` lines 109-144; called from `code/src/lib/github/write.ts:205-214`.

**Apply to:** Phase 17 create/update/close/reopen/attach/detach. NEVER throws (D-NEW-7); safe to call at end of route or inside lib without try/catch.

```typescript
await recordAudit({
  account_id: user._id as mongoose.Types.ObjectId,
  action: 'inbox_item_created',
  repo: { owner, name },
  success: true,
  // Phase 17 optional fields
  inbox_issue_number: result.issue_number,
  inbox_issue_url: result.html_url,
});
```

---

### Pattern S6: Custom error classes + classified 4xx mapping in routes

**Source:** `code/src/lib/github/client.ts` lines 45-80 (error classes); `write/route.ts` lines 458-482 (mapWriteError).

**Apply to:** every Phase 17 lib + route. Lib throws `RateLimitError` / `ForbiddenError` / `NotFoundError` / `RemoteDivergedError`; route maps each to a typed 4xx response.

```typescript
function mapInboxError(err: unknown): NextResponse {
  if (err instanceof RemoteDivergedError) {
    return NextResponse.json({ conflict: true, remote_sha: err.remoteSha }, { status: 409 });
  }
  const e = err as Error;
  if (e?.name === 'ForbiddenError') {
    return NextResponse.json({ error: 'no_repo_access' }, { status: 403 });
  }
  if (e?.name === 'NotFoundError') {
    return NextResponse.json({ error: 'issue_not_found' }, { status: 404 });
  }
  if (e?.message?.includes('GitHub OAuth refresh failed')) {
    return NextResponse.json({ error: 'session_expired' }, { status: 401 });
  }
  return NextResponse.json({ error: 'inbox_failed', detail: e?.message ?? String(err) }, { status: 500 });
}
```

---

### Pattern S7: TTL-based read-through Mongo cache with If-Modified-Since / ETag

**Source:** `code/src/lib/github/cache.ts` lines 60-240 + `code/src/models/RepoCache.ts` lines 76-99.

**Apply to:** `code/src/lib/inbox/cache.ts` (new model + getOrFetch* functions for issue_list / issue / notifications / search_result).

**Key components:**
- Mongoose schema with `expires_at` + TTL index (`expireAfterSeconds: 0`).
- Pre-compute `expires_at = fetched_at + TTL_SECONDS` on every write.
- `findOneAndUpdate({...key}, {$set: {...}}, {upsert: true})` for single-trip upsert.
- 304 handling refreshes `expires_at` without re-storing payload.
- Serve-stale-on-rate-limit fallback when GitHub returns 403.
- Once-per-(scope, hour-bucket) audit emission via module-scope `Set`.

---

### Pattern S8: Background-refresh hook + BroadcastChannel cross-tab signal

**Source:** `code/src/hooks/useRepoRefresh.ts` lines 1-100.

**Apply to:** `code/src/components/inbox/InboxPanel.tsx` should use a new `useInboxRefresh` hook with the same StrictMode dedup + BroadcastChannel feature-detect pattern.

```typescript
const _refreshFiredAt = new Map<string, number>();
const _DEDUP_WINDOW_MS = 1000;

function shouldSkipDuplicateRefresh(key: string): boolean {
  const now = Date.now();
  const lastAt = _refreshFiredAt.get(key) ?? 0;
  if (now - lastAt < _DEDUP_WINDOW_MS) return true;
  _refreshFiredAt.set(key, now);
  return false;
}
```

---

### Pattern S9: CodeMirror 6 substrate (markdownEager + EDITABLE_BASIC_SETUP + teamSyncTheme)

**Source:** `code/src/lib/codemirror/extensions.ts` lines 36-100 (helpers); `code/src/components/repo/CodeFileEditor.tsx` lines 44-58 (consumption).

**Apply to:** Phase 17 Issue body editor + context-file inline editors. Use the SHARED extensions module — never inline CodeMirror config (per the extensions.ts header note).

```typescript
import CodeMirror from '@uiw/react-codemirror';
import {
  EDITABLE_BASIC_SETUP,
  markdownEager,
  saveKeymap,
  teamSyncTheme,
  historyExtension,
  conflictMarkerDecorations,
} from '@/lib/codemirror/extensions';

const extensions = [
  ...markdownEager(),
  historyExtension(),
  saveKeymap(handleSave),
  conflictMarkerDecorations,
  teamSyncTheme('dark'),
];
```

---

### Pattern S10: Visual chrome (dark palette + uppercase tracking-widest + inline-style hybrid)

**Source:** Throughout `code/src/components/**/*.tsx`; canonical colors: `#EFECE7` (fg), `#A39C8F` (muted), `#121212` (bg), `#232323` / `#2E2E2E` (borders), `#1C1C1C` (editor bg).

**Apply to:** All Phase 17 components. Tailwind classes for layout; inline `style={{}}` for dynamic palette values (per Convention #8 documented in `InteractionsTimeline.tsx:18`).

```typescript
<h1 className="text-sm uppercase tracking-widest font-semibold mb-6"
    style={{ color: '#EFECE7' }}>
  Inbox
</h1>
```

---

## No Analog Found

| File | Role | Notes |
|---|---|---|
| `code/src/components/inbox/SubIssueRollup.tsx` | aggregation widget | No existing sum-with-override widget. Closest is HeartbeatGraph (different domain). Planner should consult RESEARCH.md range-arithmetic patterns + invent UI. |
| `code/src/components/project/ProjectTOC.tsx` | in-page anchor-scroll nav | TagScroller is the closest existing horizontal-strip primitive but doesn't implement scroll-spy. Plan-phase per CONTEXT Area #14 decides sidebar-vs-strip-vs-dropdown. |

Files with strong-but-not-exact analogs (above) still derive scaffolding from listed analogs; only the two above need fresh patterns.

---

## Metadata

**Analog search scope:**
- `code/src/lib/github/**`
- `code/src/lib/inbox/**` (does not exist yet — confirmed empty)
- `code/src/app/api/**`
- `code/src/app/inbox/**` + `code/src/app/projects/[id]/**`
- `code/src/components/**` (especially `components/repo/**`)
- `code/src/models/**`
- `code/src/hooks/**`
- `code/src/types/**`

**Files scanned (read in full or by targeted range):**
- `code/src/lib/github/client.ts` (374 lines — read in full)
- `code/src/lib/github/cache.ts` (434 lines — read in full)
- `code/src/lib/github/write.ts` (478 lines — read in full)
- `code/src/lib/github/team-sync-yml.ts` (lines 1-200 — parser pattern)
- `code/src/lib/github/profile-schemas.ts` (read in full — frontmatter parser)
- `code/src/lib/github-app.ts` (703 lines — read in full — withFreshToken + OAuth helpers)
- `code/src/lib/audit.ts` (read in full)
- `code/src/lib/auth.ts` (lines 1-72 — withAuth)
- `code/src/lib/codemirror/extensions.ts` (lines 1-100 — shared extensions)
- `code/src/lib/notifications.ts` (lines 1-80 — createNotification pattern)
- `code/src/models/AuditLog.ts` (read in full)
- `code/src/models/Project.ts` (read in full)
- `code/src/models/RepoCache.ts` (read in full)
- `code/src/models/Notification.ts` (read in full)
- `code/src/app/inbox/page.tsx` (read in full — 37 lines)
- `code/src/app/projects/[id]/page.tsx` (read in full — 255 lines)
- `code/src/app/api/projects/[id]/repo/refresh/route.ts` (read in full)
- `code/src/app/api/projects/[id]/repo/file/route.ts` (read in full — 129 lines)
- `code/src/app/api/projects/[id]/repo/file/write/route.ts` (read in full — 483 lines)
- `code/src/app/api/projects/[id]/activity/route.ts` (read in full — simplest route example)
- `code/src/app/api/projects/[id]/todos/route.ts` (lines 1-25)
- `code/src/app/api/accounts/[id]/notifications/route.ts` (read in full)
- `code/src/components/ProjectDetailClient.tsx` (lines 1-100, 450-650 — page structure + body slot)
- `code/src/components/NotificationList.tsx` (lines 1-105)
- `code/src/components/repo/ProjectRepoView.tsx` (lines 1-120)
- `code/src/components/repo/CodeFileEditor.tsx` (lines 1-100)
- `code/src/components/repo/ContactsGrid.tsx` (lines 1-100)
- `code/src/components/repo/InteractionsTimeline.tsx` (lines 1-80)
- `code/src/components/repo/NotesList.tsx` (lines 1-50)
- `code/src/hooks/useRepoRefresh.ts` (lines 1-100)
- `code/src/lib/github/access-cache.ts` (read in full — in-process TTL cache)
- `code/package.json` (deps check — `yaml` v2.9, `@codemirror/*` 6.x, `@octokit/rest` v22)

**Key library confirmations:**
- ✅ `yaml` v2.9.0 already installed — use this, NOT gray-matter
- ✅ `@codemirror/lang-markdown` already installed
- ✅ `@octokit/rest` v22 + `@octokit/plugin-throttling` v11 already installed
- ✅ `@octokit/app` v16 already installed (installation tokens for bot-signed commits)

**Pattern extraction date:** 2026-05-26
