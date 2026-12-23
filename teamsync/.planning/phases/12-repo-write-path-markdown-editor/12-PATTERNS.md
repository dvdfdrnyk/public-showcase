# Phase 12 — Pattern Map

**Generated:** 2026-05-21
**Source:** 12-CONTEXT.md + codebase scan of `code/src/` + Phase 11 PATTERNS + prior phase plans
**Purpose:** For every file Phase 12 must create or modify, identify the closest existing analog in the codebase (or in Phase 11's about-to-ship files) so the executor can mirror the established pattern rather than re-invent.

> Phase 12 is the **write path** for PC-01. The codebase has zero GitHub-write integration today. Phase 11 establishes the lib-gate (`code/src/lib/github/client.ts`), the RepoCache TTL model, and the CodeMirror 6 read-only substrate (`CodeFileTree.tsx`). Phase 12 EXTENDS each of these — the `recordManualActivity`-style shared-lib gate pattern is the same; only the surface widens to write methods.

---

## File classification

### Role categories

| Role | What it does | Phase-12 examples |
|------|-------------|-------------------|
| **Mongoose model (enum extension)** | Edit existing model to extend action enum | `AuditLog.ts` (modify — add 7 new actions; cumulative with Phase 10's 8 + Phase 11's 4 + Phase 14's 3 = up to 22) |
| **Lib utility (write gate)** | Pure server function; centralizes GitHub write API; AuditLog emission inside | `github/write.ts` (new) |
| **Lib utility (digest-git bridge)** | Composes Phase 14 template engine + Phase 12 write gate into a cron-side helper | `digest-git.ts` (new) |
| **Lib utility (editor extensions)** | Pure module exporting CodeMirror 6 extension factories | `codemirror/extensions.ts`, `codemirror/language-map.ts`, `codemirror/theme.ts` (all new) |
| **Authed API route** | `withAuth(handler)` wrapper | `/api/projects/[id]/repo/file/write/route.ts`, `.../repo/permissions/route.ts`, `.../repo/merge/route.ts` (all new) |
| **Modified server route handler** | Existing v1 page extended with new branch | `app/projects/[id]/page.tsx` (already touched by Phase 11; Phase 12 wires Edit button into `ProjectRepoView` ramp) |
| **Modified cron job** | Existing v1 job composed with new lib call | `code/src/jobs/digest.ts` (Phase 14 migrates email; Phase 12 ADDS sendDigestToGit call after) |
| **React client component (modal)** | Reusable UI piece — dirty-state form modal | `RemoteDivergedModal.tsx`, `NewFileModal.tsx`, `RenameFileModal.tsx` (all new) |
| **React client component (writable surface)** | Extends Phase 11's read-only CodeMirror with editing extensions + Save flow | `CodeFileEditor.tsx` (new) |
| **React client component (small ancillary)** | Toast, context menu, decoration helper | `SavedToast.tsx`, `FileContextMenu.tsx`, `ConflictMarkerHighlight.tsx` (all new) |
| **React hook** | `'use client'` hook with state + side effects | `useFilePermissions.ts` (new) |
| **Test file** | `*.test.ts` co-located, `it.todo` placeholders for v1 TDD pattern | one per new lib + route + model |

### Data flow buckets

- **Save & push (happy path)**: User edits in `CodeFileEditor` → Ctrl+S OR Save button → POST `/api/projects/[id]/repo/file/write` (PUT method) with `{path, content, sha, message?}` → route handler calls `write.commitAndPush(repo, path, content, sha, message, author)` → Octokit `repos.createOrUpdateFileContents` → on 200 → AuditLog `git_commit_pushed` → invalidate RepoCache row (`expires_at = now`) → response `{sha, htmlUrl}` → client shows `SavedToast` + posts BroadcastChannel `{kind: 'self_pushed', repo, path, new_sha}` → editor `isDirty=false`.

- **Save & push with remote divergence (D-06 explicit consent flow)**: Same as above, but Octokit returns 409 (sha conflict) → route handler returns 409 with `{conflict: true, remote_sha, remote_content?}` → client opens `RemoteDivergedModal` → user clicks `[Merge and save]` → client POSTs `/api/projects/[id]/repo/merge` with `{path, local_content, remote_sha}` → server runs `write.pullAndMerge(repo, branch, path, local_content)` → if auto-merge succeeds, server commits user CONTENT commit + bot MERGE commit (two commits per D-07) → AuditLog `merge_resolved_via_autopull` → return `{sha, htmlUrl, hadConflicts: false}` → client shows SavedToast. If auto-merge produces text conflicts → server returns `{sha: null, hadConflicts: true, merged_content}` with `<<<<<<<` markers in body → client replaces editor content + mounts `ConflictMarkerHighlight` → AuditLog `text_conflict_unresolved` → persistent toast tells user to resolve.

- **Save with unresolved markers (D-09 safety)**: User saves while `<<<<<<<` markers still present in content → server-side regex check FIRST (before any GitHub call) → 422 `{error: 'conflict_markers_present'}` → client toasts error; AuditLog NOT emitted (failed save, no state change).

- **Permission check on file-open (D-15)**: `CodeFileEditor` mounts → `useFilePermissions(projectId, branch)` calls GET `/api/projects/:id/repo/permissions?branch={branch}` → server uses Phase 11's `github/client.ts` to query GitHub Branch Protection API + check user's push access → returns `{canPush, branchProtected, requiredPrUrl?}` → editor branches:
  - `canPush: false` → read-only mode + banner with GitHub deep-link
  - `branchProtected: true, canPush: true` → editor normal, Save button → "Submit via PR →" deep-link to GitHub Compare-and-PR URL
  - `canPush: true, branchProtected: false` → normal Save & push

- **New file (D-16)**: User clicks `[+ New file]` in section header (only visible when `canPush: true`) → `NewFileModal` opens → user enters filename → validation (no path separators; auto-prefix section path; auto-append `.md`) → on Create → `CodeFileEditor` opens with empty buffer for the new path → Save & push uses POST method (signals "create new file") → Contents API `PUT /repos/{owner}/{repo}/contents/{path}` with no `sha` (which the API interprets as "create") → AuditLog `git_commit_pushed` with `target_path` set.

- **Rename (D-17)**: User right-clicks file → `FileContextMenu` shows Rename → modal asks for new name → on Confirm, PATCH `/api/projects/[id]/repo/file/write` with `{old_path, new_path}` → server does (1) read old content via Phase 11 cache, (2) DELETE old path with `git_file_deleted` audit, (3) PUT new path with content from step 1, (4) single AuditLog `git_commit_pushed` with rename message format (D-02) — two API calls but one logical user action.

- **Delete (D-17)**: User right-clicks → Delete → confirmation dialog → on Confirm, DELETE `/api/projects/[id]/repo/file/write` → server calls `write.deleteFile(repo, path, sha)` → Contents API `DELETE /repos/{owner}/{repo}/contents/{path}` → AuditLog `git_file_deleted` → invalidate RepoCache row → response → client REFETCHES file tree (NOT optimistic; D-17 explicitly rejects optimistic deletes).

- **Daily digest commit (D-18..D-21)**: Cron `runMorningDigest` fires → computes `threadSummaries` once → per account: `sendEmail({template:'digest', vars, to})` (Phase 14) → per linked-repo project: `sendDigestToGit({date, threadSummaries, project})`. Inside `sendDigestToGit`: if `threadSummaries.length === 0` → AuditLog `digest_skipped_no_activity` and RETURN (no commit per D-19). Otherwise: render Phase 14's `digest.hbs` template with same vars → call `write.commitAndPush(repo, 'digests/{date}.md', rendered, null, message)` with bot identity → AuditLog `digest_committed` on success OR `digest_commit_failed` on exception. Email and git paths are independent try/catch (D-21).

- **BroadcastChannel `self_pushed` event (D-04 + Phase 11 D-14 extension)**: After successful save, editor posts `{kind:'self_pushed', repo, path, new_sha}` to `project_repo:${owner}/${name}` channel. Phase 11's `useRepoRefresh` hook ALREADY subscribes to this channel for `kind:'updated'` events; Phase 12 EXTENDS the handler's switch statement to also handle `kind:'self_pushed'` (shows "Updated" toast in the other tab — same UX as remote update).

---

## Files to create

### 1. `code/src/models/AuditLog.ts` (MODIFY — enum extension; cumulative)

**Role:** Extend the `action` enum to include 7 new Phase 12 action types.

**Closest analog:** Phase 11 Plan 11-01 Task T2 already establishes the enum-widening pattern (4 new actions appended to Phase 10's original 8). Phase 12 follows the identical pattern.

**New action values to add (per CONTEXT.md D-22):**
- `git_commit_pushed` (D-04)
- `merge_resolved_via_autopull` (D-06/D-07)
- `text_conflict_unresolved` (D-09)
- `digest_committed` (D-18)
- `digest_skipped_no_activity` (D-19)
- `digest_commit_failed` (D-18 try/catch)
- `git_file_deleted` (D-17)

**Cumulative enum state after Phase 12 ships** (assuming Phase 10 + 11 + 14 + 12 all merged):
- Phase 10 (8): `oauth_signin`, `oauth_token_refresh`, `oauth_link`, `oauth_unlink`, `git_commit`, `git_push`, `repo_link`, `repo_unlink`
- Phase 11 (4): `convention_deviation_observed`, `team_sync_yml_invalid`, `team_sync_yml_unknown_key`, `github_rate_limit_reached`
- Phase 14 (3): `email_suppressed_added`, `email_suppression_removed`, `anthropic_unavailable_fallback`
- Phase 12 (7): `git_commit_pushed`, `merge_resolved_via_autopull`, `text_conflict_unresolved`, `digest_committed`, `digest_skipped_no_activity`, `digest_commit_failed`, `git_file_deleted`
- **Total: 22 enum values.** Phase 12 plan-checker must verify the enum extension is ADDITIVE (no rename, no removal).

**Schema additions for new optional fields used by these actions** (per RESEARCH Q9-like extension):
- `merge_sha?: string` — for `merge_resolved_via_autopull`, the bot's merge-commit sha
- `conflict_count?: number` — for `text_conflict_unresolved`, number of `<<<<<<<` regions detected
- `commit_message?: string` — for `git_commit_pushed`, the final commit message used (after Advanced override)
- `digest_project_count?: number` — for `digest_committed`, the count of distinct projects with activity (matches D-20's `{N}`)
- `digest_skip_reason?: 'zero_activity' | 'rate_limited' | 'permission_denied'` — for `digest_skipped_no_activity` / `digest_commit_failed`

All new fields are optional — existing AuditLog docs from Phases 10/11/14 continue to validate.

---

### 2. `code/src/lib/github/write.ts` (NEW)

**Role:** Centralized write-side gate for GitHub Contents API — the SOLE writer to GitHub from team-sync (PATTERNS §3 lib-gate). Three public functions: `commitAndPush`, `pullAndMerge`, `deleteFile`.

**Closest analogs:**
- **Phase 11's `code/src/lib/github/client.ts`** — same module family; `write.ts` IMPORTS the Octokit instance + AuditLog helpers from `client.ts`. Phase 12 SHOULD NOT instantiate a separate Octokit — reuse the per-request client cached in Phase 11.
- **`code/src/lib/recordManualActivity.ts`** (v1) — single-function entry-point lib that all callers use; same single-write-site pattern.
- **Phase 11's `code/src/lib/github/cache.ts`** — already handles cache invalidation; `write.ts` calls `cache.invalidate(repo, path)` after successful writes to mark the row `expires_at = now` (no schema change in Phase 12).

**Pattern excerpt (`code/src/lib/github/client.ts` from Phase 11, extended):**
```typescript
import { Octokit } from '@octokit/rest';
import { decryptToken } from '@/lib/encryption';
import { recordAudit } from '@/lib/audit';
import { invalidateCacheRow } from './cache';

export interface CommitAndPushArgs {
  repo: { owner: string; name: string };
  branch: string;
  path: string;
  content: string;        // UTF-8; client encodes to base64 before Contents API call
  sha?: string;           // base sha of existing file; null/undefined for new file creation
  message: string;        // auto-generated (D-02) or user-overridden (D-03)
  author: { name: string; email: string; githubLogin: string };  // user identity for content commit
}

export async function commitAndPush(args: CommitAndPushArgs): Promise<{ sha: string; htmlUrl: string }> {
  // 1. Get user's per-request Octokit (Phase 11 client.ts factory)
  // 2. Pre-flight: regex-scan content for unresolved conflict markers (D-09); throw ConflictMarkersPresentError if found
  // 3. Contents API: octokit.rest.repos.createOrUpdateFileContents({...})
  //    - If sha provided: update (PUT). If 409 returned, throw RemoteDivergedError with remote_sha.
  //    - If sha omitted: create (PUT with no sha; Contents API interprets as create).
  // 4. recordAudit({ action: 'git_commit_pushed', repo, target_path: path, branch, sha: result.commit.sha, commit_message: message })
  // 5. invalidateCacheRow(repo, path, branch)
  // 6. Return { sha: result.commit.sha, htmlUrl: result.commit.html_url }
}
```

**Two-commit merge model (D-07) for `pullAndMerge`:**
- The CONTENT commit uses the user's identity (`author` arg passed from route handler — from Phase 10 `account.github_username` + email).
- The MERGE commit uses the GitHub App bot identity (per Phase 10 D-16 — App's GPG-signed bot). Researcher confirms the bot identity is accessed via App's installation token, not the user's OAuth token.

---

### 3. `code/src/lib/digest-git.ts` (NEW)

**Role:** Bridges Phase 14's email-template engine to Phase 12's write gate. Used by cron `digest.ts`.

**Closest analog:**
- **Phase 14's `code/src/lib/email/index.ts` `sendEmail()`** — same lib-gate single-entry-point pattern. `sendDigestToGit` mirrors its shape (`{date, threadSummaries, project}` args; void return; internal try/catch logs to AuditLog rather than throwing).
- The CONTENT of the file body is REUSED verbatim from Phase 14's `digest.hbs` template — Phase 12 doesn't create a parallel template (D-18 explicitly REUSES the template).

**Pattern excerpt:**
```typescript
import { renderTemplate } from '@/lib/email/templates/loader';  // Phase 14 export
import { commitAndPush } from '@/lib/github/write';
import { recordAudit } from '@/lib/audit';

export interface SendDigestToGitArgs {
  date: string;                         // YYYY-MM-DD
  threadSummaries: ThreadSummary[];     // same type Phase 14's sendEmail consumes
  project: ProjectDocument;             // single project; cron iterates per linked-repo project
}

export async function sendDigestToGit(args: SendDigestToGitArgs): Promise<void> {
  // 1. Zero-activity check (D-19): if threadSummaries.length === 0, recordAudit({action:'digest_skipped_no_activity', repo:project.github_repos[0], digest_skip_reason:'zero_activity'}) and return.
  // 2. Render: const body = renderTemplate('digest', { date, threadSummaries, account: null /* digest body is project-scoped */ }, 'text');
  //    Note: only the TEXT variant — git-committed file is a .md, not multi-part.
  // 3. Path: `digests/${date}.md`. Commit message: `digest(${date}): ${distinctProjectCount} project updates from ${prevDate}` (D-20).
  //    distinctProjectCount = count of distinct projects in threadSummaries (NOT thread count).
  // 4. try { await commitAndPush({ repo: project.github_repos[0], branch: 'main', path, content: body, message, author: BOT_IDENTITY }); recordAudit({action:'digest_committed', repo, target_path: path, sha: result.sha, digest_project_count: distinctProjectCount}); }
  //    catch (err) { recordAudit({action:'digest_commit_failed', repo, target_path: path, error_message: err.message, digest_skip_reason: classifyError(err)}); /* do NOT re-throw — cron orchestration in digest.ts wraps in independent try/catch per D-21 */ }
}
```

---

### 4. `code/src/lib/codemirror/extensions.ts`, `language-map.ts`, `theme.ts` (NEW)

**Role:** Editor configuration for the writable surface (D-11..D-14).

**Closest analog:**
- **Phase 11's `CodeFileTree.tsx`** — already mounts CodeMirror in read-only mode (RESEARCH Q1 Option B). Phase 12 EXTRACTS the shared extension stack into `extensions.ts` so both Phase 11's read-only viewer AND Phase 12's writable surface can compose from the same factories.
- No prior CodeMirror lib helper exists today; this establishes the pattern.

**`extensions.ts` exports:**
- `markdownEager()` — returns the eager markdown bundle (CM core + markdown + lezer-markdown); ~50KB first-load (D-11).
- `lazyLanguageExtension(extension: string): Promise<Extension>` — dynamic-import wrapper around the 6 lazy languages (ts/js/json/yaml/html/css); returns Extension or empty extension if unknown.
- `historyExtension()` — wraps `@codemirror/commands` history with default 100-event depth (D-13).
- `saveKeymap(onSave: () => void)` — Mod-s binding with preventDefault: true (D-14); no-op when not dirty / in-flight (debounce inside the bound command).
- `conflictMarkerDecorations()` — returns Extension that scans content for `<<<<<<<`/`=======`/`>>>>>>>` regions and applies red-highlight via `@codemirror/view` decoration API (D-09).
- `teamSyncTheme(mode: 'light' | 'dark')` — composed theme extension imported from `theme.ts`.

**`language-map.ts`:** Pure map of file extensions to a dynamic-import factory; falls back to undefined (no highlighting; plain-text edit still works) for unknown extensions (per D-11).

**`theme.ts`:** Team-sync custom theme tweaks per D-12 — gray-50/gray-900 background palette; reactive to app theme context.

---

### 5. `code/src/components/repo/CodeFileEditor.tsx` (NEW — writable surface)

**Role:** The user-facing editor component. EXTENDS Phase 11's read-only CodeMirror substrate.

**Closest analogs:**
- **Phase 11's `code/src/components/repo/CodeFileTree.tsx`** — already wraps CodeMirror with `useRef` + `useEffect` mount/dismount pattern. Phase 12's `CodeFileEditor` follows the SAME wrapper shape but adds:
  - `useState` for dirty state, in-flight state, conflict-modal state
  - additional extensions from `code/src/lib/codemirror/extensions.ts` (history, saveKeymap, conflictMarkerDecorations)
  - Save button + Advanced expansion (D-03) toolbar
- **`code/src/components/ProjectModal.tsx`** (v1) — multi-step modal-with-dirty-state pattern (relevant for the New File and Rename modals; less so for the editor itself).
- **`code/src/components/MarkdownRenderer.tsx`** — unchanged; rendered on the Preview tab when not editing.

**Phase-12 deltas vs Phase 11's `CodeFileTree.tsx`:**
- CodeMirror state config includes `EditorView.editable.of(canPush)` (read-only when `canPush: false`).
- Mounts `useFilePermissions(projectId, branch)` on first render; gates Save button + edit mode on result.
- Top toolbar: file path label · `[Save & push]` primary button · `[Advanced ▼]` toggle · `[Cancel]` (closes editor without saving when dirty → confirm).
- Advanced expansion: 2-line textarea pre-filled with auto-generated commit message (D-02); editing replaces the auto-default (D-03).
- onSave handler does the regex pre-flight (`<{7} |={7}$|>{7} ` check) BEFORE network call to give immediate inline error.
- BroadcastChannel post on success (D-04) — see useRepoRefresh integration below.
- Conflict-resolution flow: 409 response → mount `RemoteDivergedModal`.

---

### 6. `code/src/components/repo/RemoteDivergedModal.tsx` (NEW)

**Role:** D-06 explicit-consent modal that fires when the server returns 409 conflict.

**Closest analog:** v1's `ConfirmDialog` pattern (used in v1 for delete confirmations). Same modal scaffolding (focus-trap, Esc-to-cancel, click-outside-to-dismiss). Phase 12's modal adds three actions instead of two (Merge / Save as new file / Cancel) and a multi-line body explaining the divergence (per D-06 copy).

**Props shape:**
```typescript
interface RemoteDivergedModalProps {
  isOpen: boolean;
  filePath: string;
  remoteSha: string;          // short-form for display in the message
  onMergeAndSave: () => void; // POST /api/projects/[id]/repo/merge
  onSaveAsNewFile: () => void;// opens RenameFileModal pre-filled with current name
  onCancel: () => void;
}
```

---

### 7. `code/src/components/repo/NewFileModal.tsx`, `RenameFileModal.tsx` (NEW)

**Role:** D-16 + D-17 modal-with-dirty-state for filename entry.

**Closest analog:** v1's `code/src/components/ProjectModal.tsx` — multi-step modal with form state (name input, validation feedback, OK/Cancel buttons).

**NewFileModal validation rules (D-16):**
- Input cannot contain `/` (auto-prefix happens automatically by the section)
- Auto-appends `.md` if no `.` extension in the input
- Blocks empty input
- Blocks names that already exist in the section (live check via Phase 11's structure cache)

**RenameFileModal:** Identical validation, plus the same blocks-existing-name rule applied to the NEW name (not the old). Initial value pre-filled with the current filename (without extension; user adds explicitly if changing extension).

---

### 8. `code/src/components/repo/FileContextMenu.tsx` (NEW)

**Role:** D-17 right-click menu with Rename + Delete actions.

**Closest analog:** No existing v1 context menu. Implement as an absolutely-positioned `<ul>` triggered by `onContextMenu` event on file-list items; uses a portal to body to avoid clipping. Visible only when `canPush: true` (from `useFilePermissions`); Delete triggers a confirmation dialog (NOT optimistic — per D-17 explicit rejection of optimistic UI for deletes).

---

### 9. `code/src/components/repo/SavedToast.tsx` (NEW)

**Role:** D-04 8-second toast confirming successful save, with a "View commit →" link.

**Closest analog:** Phase 11's `UpdatedToast.tsx` (created in Plan 11-05). Same toast shell; different copy + link target. Phase 12's variant shows the repo + commit URL: `https://github.com/{owner}/{name}/commit/{sha}`.

---

### 10. `code/src/components/repo/ConflictMarkerHighlight.tsx` (NEW — extension wrapper)

**Role:** D-09 CodeMirror decoration applied when content contains `<<<<<<<`/`=======`/`>>>>>>>` regions.

**Closest analog:** No prior decoration component in the codebase. The CM6 decoration API (`Decoration.mark().range()`) is documented in RESEARCH Q1. Component returns a CodeMirror extension factory; integrates into `CodeFileEditor.tsx` via the composition of `conflictMarkerDecorations()` from `extensions.ts`.

---

### 11. `code/src/hooks/useFilePermissions.ts` (NEW)

**Role:** D-15 client-side caching hook around `/api/projects/[id]/repo/permissions?branch={branch}`. 5-min in-memory cache per (projectId, branch); BroadcastChannel `permissions_changed` invalidation (rare; typically only after a Settings change).

**Closest analog:** Phase 11's `code/src/hooks/useRepoRefresh.ts` — same hook shape (returns state + refetch fn; BroadcastChannel subscription). Phase 12's hook is simpler — single GET endpoint, no polling, just cache + invalidate.

---

### 12. `code/src/app/api/projects/[id]/repo/file/write/route.ts` (NEW — multi-method route)

**Role:** Single route handler with 4 HTTP method exports (PUT save, POST create, PATCH rename, DELETE delete).

**Closest analogs:**
- **Phase 11's `/api/projects/[id]/repo/file/route.ts`** — sibling route; mirrors the same structure (withAuth wrapper, project.github_repos.length === 1 validation, error envelope shape).
- **`code/src/app/api/projects/[id]/route.ts`** (v1) — multi-method route example.

**All methods are `withAuth`-protected; all enforce `project.github_repos.length === 1`; all flow through `code/src/lib/github/write.ts`.**

---

### 13. `code/src/app/api/projects/[id]/repo/permissions/route.ts` (NEW)

**Role:** D-15 read-only endpoint that returns `{canPush, branchProtected, requiredPrUrl?}` for the file's branch.

**Closest analog:** Phase 11's `/api/projects/[id]/repo/refresh/route.ts` — same withAuth shape, single GET method, returns a small JSON shape.

**Implementation:** Calls Phase 11's `client.ts` to query GitHub Branch Protection API (`GET /repos/{owner}/{repo}/branches/{branch}/protection`) + collaborator permission level (`GET /repos/{owner}/{repo}/collaborators/{username}/permission`). 5-min in-memory cache shared with `useFilePermissions` (server doesn't need its own cache — Phase 11's RepoCache TTL semantics apply if we extend the RepoCache `kind` enum to include `'permissions'`, OR we use a simple in-process Map. Researcher recommends the latter for v2.0 simplicity; v2.X may consolidate).

---

### 14. `code/src/app/api/projects/[id]/repo/merge/route.ts` (NEW)

**Role:** D-06 explicit-consent merge endpoint. Called from `RemoteDivergedModal`'s "Merge and save" action.

**Closest analog:** None directly — this is new territory. Mirrors `/repo/file/write` PUT shape (auth, project validation, lib-gate call) but invokes `write.pullAndMerge` instead of `commitAndPush`.

**Response shapes:**
- Clean merge (no text conflicts): `{ status: 'merged', sha, htmlUrl, hadConflicts: false }`
- Text conflicts detected: `{ status: 'conflicts_present', sha: null, merged_content, hadConflicts: true, conflict_count }` — client REPLACES editor content with `merged_content` (which contains the standard `<<<<<<<` markers); user resolves manually.

---

### 15. `code/src/jobs/digest.ts` (MODIFY — compose with Phase 14)

**Role:** Extended to call `sendDigestToGit` after the email-loop completes (D-21 ordering).

**Closest analog:** N/A — Phase 14 Plan 14-05 already migrates this file to use `sendEmail()`. Phase 12 ADDS one block after Phase 14's email loop:
```typescript
for (const project of linkedRepoProjects) {
  try {
    await sendDigestToGit({ date: yesterday, threadSummaries, project });
  } catch (err) {
    // sendDigestToGit catches + logs internally; this is defensive in case it throws
    console.error('[digest] sendDigestToGit threw unexpectedly:', err);
  }
}
```

**Order constraint:** Plan 12 wave that touches this file MUST declare `depends_on: ["14-05"]`. If Phase 14's Plan 14-05 has not shipped, Phase 12's modification breaks compilation (digest.ts pre-migration still uses nodemailer; Phase 12's added block imports `sendDigestToGit` which doesn't conflict with nodemailer specifically, BUT the build expects the post-migration file shape).

---

### 16. Project page route handler — `app/projects/[id]/page.tsx` (MODIFY) + `ProjectRepoView.tsx` (MODIFY)

**Role:** Wire the Edit button into Phase 11's `ProjectRepoView` orchestrator. Phase 11 Plan 11-05 already added v1/v2 branching. Phase 12 EXTENDS `ProjectRepoView` to render an `[Edit]` button per rendered file (visible only when `canPush: true`); click → mounts `CodeFileEditor` inline.

**Closest analog:** Phase 11's `ProjectRepoView.tsx` — Phase 12 modifies it; does NOT create a parallel orchestrator.

**BroadcastChannel handler extension (Phase 11 D-14 → Phase 12 D-04):**
- Phase 11's `useRepoRefresh` hook subscribes to `project_repo:${owner}/${name}` and handles `kind: 'updated'`.
- Phase 12 EXTENDS the same hook's switch statement to handle `kind: 'self_pushed'` (same UX: show "Updated" toast).
- File modified: `code/src/hooks/useRepoRefresh.ts` (Phase 11 created it; Phase 12 extends the handler).

---

## Established patterns Phase 12 inherits from Phase 11

- **Centralized lib gate** (`code/src/lib/github/`): all GitHub API access — read OR write — flows through this directory. Phase 12 adds `write.ts` as a sibling to Phase 11's `client.ts` + `cache.ts`; route handlers never call Octokit directly.
- **`withAuth` HOF + `project.github_repos.length === 1` validation** on every API route (Phase 11 D-05/D-06 enforcement).
- **AuditLog as the single audit surface** — every git-touching action (read or write) emits via `code/src/lib/audit.ts` `recordAudit({action, ...})`.
- **RepoCache invalidation on write**: Phase 12 calls Phase 11's `cache.invalidate(repo, path)` after successful writes (`expires_at = now` row update).
- **CodeMirror 6 React-wrapper pattern**: `useRef` + `useEffect` for mount; extensions composed into `EditorState.create` config.
- **`it.todo()` test stubs as Wave 0** (v1 TDD pattern from earlier phases): every new lib + route + component ships with co-located `*.test.ts` containing `it.todo('...')` placeholders before implementation lands.
- **Tailwind v4 utility-first styling**: matches v1 aesthetic; visual polish deferred to Claude Design audit wave (same posture as Phase 11 D-07).

---

## Files Phase 12 does NOT create / does NOT touch

- **NO new template engine** — reuses Phase 14's `digest.hbs` verbatim.
- **NO new auth code** — `withAuth` from Phase 10 reused unchanged.
- **NO new Mongoose model** — only the AuditLog enum extension.
- **NO new top-level config** — environment vars added by Phase 10 + 14 cover everything Phase 12 needs (GitHub App credentials, OAuth encryption key already present).
- **NO direct Octokit calls outside `code/src/lib/github/`** — linted/grep-enforced by the plan-checker's lib-gate truth.
