# Phase 12: Repo Write Path + Markdown Editor - Context

**Gathered:** 2026-05-21
**Status:** Plans drafted; **revised post-plan-check on 2026-05-21** — see revision block below.
**Depends on:** Phase 11 (Repo Read Path + Conventions) for the GitHub client lib substrate, RepoCache, CodeMirror 6 read-only substrate; Phase 14 (SES + Email framework) for `renderTemplate` + `getYesterdayActivity` helpers reused by the git-digest path

---

<post_plan_check_revision>

## POST-PLAN-CHECK REVISION (2026-05-21)

Independent plan-check (`12-PLAN-CHECK-2026-05-21.md`) verdict: PASS-WITH-NOTES (2 HIGH / 5 MED / 3 LOW). User walkthrough locked 2 decisions affecting Phase 12. Phase 14's helper signatures (which Phase 12 consumes) are LOCKED on origin/main as of 2026-05-21 in commits 0fecddd..556cdda + 983def4 — those signatures are now contracts.

### D-NEW-12-A: `suppressAudit?` flag locked upfront in Plan 12-01 (resolves HIGH-2)

**Plan 12-01 T1 — `DeleteFileArgs` interface update:**
- ADD: `suppressAudit?: boolean` to `DeleteFileArgs` (default false when omitted).
- Rationale: a git "rename" = delete + create; rename-handler in Plan 12-02 needs to suppress the delete's audit row to avoid 2 rows for 1 logical rename. Lock the flag at file-creation time so Plan 12-02 doesn't retroactively modify the Wave 1 contract.

**Plan 12-01 T1 implementation:**
- `deleteFile(args: DeleteFileArgs)` internal logic: if `args.suppressAudit !== true`, call `recordAudit({ action: 'git_delete', ... })`. If `args.suppressAudit === true`, skip the audit row (rename-handler in Plan 12-02 will emit a single `git_rename` audit row instead).

**Plan 12-02 T1 update:**
- Remove the retroactive `DeleteFileArgs` modification (no longer needed — flag is on the interface from Wave 1).
- Rename-handler calls `deleteFile({ ...args, suppressAudit: true })` + `createFile({ ...newArgs })` + `recordAudit({ action: 'git_rename', from, to })`.

### D-NEW-12-B: Phase 12 owns `commitDigestsToGit()` entry point; reuses Phase 14 helpers (resolves HIGH-1 + Phase 14 BLOCKER C-1/C-2)

Phase 12's per-project git-digest cron is a **project-loop** (write `digests/YYYY-MM-DD.md` to each linked project's repo, skip-on-zero-activity); Phase 14's email digest is an **account-loop**. Phase 14 (already committed to origin/main as of revision wave 1) exposes the shared pieces; Phase 12 has its own entry point.

**Phase 14 contracts now LOCKED (from revised Plan 14-02 + Plan 14-05):**

```typescript
// from @/lib/email/templates/loader (Plan 14-02 T02-1)
export function renderTemplate(
  name: string,
  vars: Record<string, unknown>,
  variant: 'text' | 'html'
): string;

// from @/jobs/digest (Plan 14-05 T05-1)
export async function getYesterdayActivity(): Promise<Array<{
  account: AccountDocument;
  project_id: string;
  project_name: string;
  threads: Array<{
    title: string;
    synopsis: string;
    project_id: string;
    project_name: string;
  }>;
}>>;
```

**Plan 12-05 T3 (or new task) — `commitDigestsToGit()` cron entry point:**
- Location: `code/src/jobs/digest-to-git.ts` (NEW file; do NOT inline into Phase 14's `digest.ts`).
- Cron schedule: same as email digest (morning) or configurable; specify in plan.
- Implementation:
  ```typescript
  import { renderTemplate } from '@/lib/email/templates/loader';
  import { getYesterdayActivity } from '@/jobs/digest';
  import { createFile, getProject } from '@/lib/git-write';

  export async function commitDigestsToGit(): Promise<void> {
    const activity = await getYesterdayActivity();
    // Group by project_id (Phase 14's helper returns flat list per account)
    const byProject = new Map<string, { project_name: string; threads: ThreadSummary[] }>();
    for (const { project_id, project_name, threads } of activity) {
      const existing = byProject.get(project_id);
      if (existing) {
        existing.threads.push(...threads);
      } else {
        byProject.set(project_id, { project_name, threads: [...threads] });
      }
    }
    for (const [project_id, { project_name, threads }] of byProject) {
      if (threads.length === 0) continue;  // D-19 skip-on-zero-activity
      const project = await getProject(project_id);
      if (!project.github_repos?.length) continue;  // v1 project; skip
      const md = renderTemplate('digest', { date: yesterday(), project_name, threads }, 'text');
      const path = `digests/${formatDate(yesterday())}.md`;
      await createFile({ project, path, content: md, identity: 'bot', commitMessage: `chore(team-sync): daily digest ${formatDate(yesterday())} — ${threads.length} threads across ${new Set(threads.map(t => t.project_id)).size} project(s)` });
    }
  }
  ```
- **NO outer-scope references to `projects`, `threadSummaries`, `linkedRepoProjects`** (the original Plan 12-05 T3 defect). All data flows through the locked Phase 14 helpers.
- Distinct-project count for commit message: `new Set(threads.map(t => t.project_id)).size` — `project_id` IS preserved in Phase 14's `threads[]` shape per the locked contract above.

**Plan 12-05 T1/T2 update:** Remove the original inline references that assumed inlining into `digest.ts`. Plan 12-05 T1 might just become "Create `code/src/jobs/digest-to-git.ts` with the `commitDigestsToGit()` skeleton and its cron registration" + T2 "implement the project-loop logic." Drop T3 if its scope is fully absorbed into T1+T2.

### Medium findings to fold

- **MEDIUM-3 zero-activity scoping clarity:** Plan 12-05 should document explicitly: "zero activity" = `threads.length === 0` AFTER per-project grouping. This is per-project skip (D-19), not global. If 2 projects have activity and 5 don't, the 2 projects get digest commits; the 5 don't.
- **Other MEDIUMs (M1, M2, M4, M5):** fold during execution; no revision-time decision needed.

### Plans NOT modified

Plans 12-03, 12-04, 12-06 are unaffected by this revision wave — leave them as-is. The gsd-planner revision should not touch them.

</post_plan_check_revision>

---

<domain>
## Phase Boundary

Phase 12 delivers the **write path** for PC-01: users edit `.md` and code files inside team-sync; saves commit + push to the linked GitHub repo. Push conflicts auto-resolve via pull + merge-commit (Phase 10 D-04 / C-18). CodeMirror 6 inline editor handles syntax highlighting + Save flow. Bot-attributed daily digest commits land in `digests/` folder (Phase 10 D-14 / C-14).

**In scope:**
- `CodeFileEditor.tsx` writable surface — extends Phase 11's read-only CodeMirror substrate
- Save & push flow: single button → atomic commit + push via team-sync's GitHub client lib
- Auto-generated commit messages with optional custom-message override (Advanced expansion)
- "Remote diverged" modal: explicit user consent before server-driven pull + merge-commit
- Text-conflict handling: standard `<<<<<<<`/`=======`/`>>>>>>>` markers written into file when merge can't auto-resolve hunks; CodeMirror highlights conflict regions; user manually edits + re-saves
- CodeMirror 6 editor config: code-split language packages (markdown eager; ts/js/json/yaml/html/css lazy-loaded on file-open); light/dark theme synced with app; basic history; Ctrl+S / Cmd+S = Save & push
- BroadcastChannel extension: new `kind: 'self_pushed'` event; other tabs viewing same project see "Updated" toast (reuses Phase 11 toast pattern)
- Permission denial UX: edit-mode checks write access + branch protection on file-open; disables Save with explanation OR shows "Submit PR via GitHub →" deep-link
- New file / rename / delete file flow: "+ New file" button in section header; right-click Rename + Delete menus; all routed through same write API
- Daily digest git commit: `sendDigestToGit({date, threadSummaries})` lib function reuses Phase 14's Handlebars `digest.hbs` template; commits to `digests/YYYY-MM-DD.md`; bot-identity authored; signed via GitHub App GPG; **SKIPS commit on zero-activity days** (email still sends)
- AuditLog action enum extension: `git_commit_pushed`, `merge_resolved_via_autopull`, `text_conflict_unresolved`, `digest_committed`, `digest_skipped_no_activity`

**Out of scope (Phase 12 specifically):**
- In-app side-by-side diff conflict UI → C-18 v2.2+ trigger (Phase 10 D-04 already documented)
- Autocomplete / LSP integration in editor → v2.X polish trigger
- Real-time collaboration (multiple users editing same file simultaneously) → v3.0+ trigger
- Visual design polish on editor toolbar / modal / toast → Claude Design audit wave
- MS Suite binary file editing → C-17 / OQ-05 v2.X trigger (Phase 11 already excludes binaries from rendering)
- Git operations beyond commit/push/pull (rebase, cherry-pick, branch management) → not in PC-01 scope
- Webhook-driven freshness for write path → v2.1 C-19/C-23 trigger

</domain>

<decisions>
## Implementation Decisions

### Commit + Push UX Flow (Area #1)

- **D-01: Single "Save & push" button.** Editor toolbar has one primary action: "Save & push". Click → atomic commit + push from the user's POV (server handles the underlying git operations). Disabled when no changes since last save (`isDirty === false`); disabled when user has no write access (per D-15); disabled while a save is in-flight.

- **D-02: Auto-generated commit message format.** Default commit subject: `docs({path}): update via team-sync`, where `{path}` is the repo-relative path (e.g., `docs({docs/architecture.md}): update via team-sync`). For new files: `docs({path}): create via team-sync`. For renames (which are delete + create internally): `docs({path}): rename from {old_path} via team-sync`. For deletes: `docs({path}): delete via team-sync`.

- **D-03: Advanced expansion for custom commit messages.** Editor toolbar has an "Advanced..." disclosure (collapsed by default). Expanded: a 2-line textarea pre-filled with the auto-generated subject; user can edit. If user edits, their version is used; otherwise the auto-generated default is used. Custom message is NOT persisted across save sessions — each save starts fresh.

- **D-04: Post-save UX = toast + editor stays open.** On successful save:
  - Toast (8s, top-right): "Saved to {repo_owner}/{repo_name}" with a "View commit →" link to `https://github.com/{owner}/{name}/commit/{sha}`
  - Editor remains in edit mode; cursor position preserved; `isDirty` resets to false
  - BroadcastChannel posts `{ kind: 'self_pushed', repo: {owner, name}, path, new_sha }` to `project_repo:${owner}/${name}` channel; other tabs show "Updated" toast (reuses Phase 11 D-14 BC handler with kind branching)
  - RepoCache for this file gets `expires_at = now` (invalidates) so next fetch from any tab returns fresh content
  - AuditLog entry: `git_commit_pushed` action with `repo`, `target_path`, `branch`, `sha` fields

- **D-05: Ctrl+S / Cmd+S keyboard shortcut.** Standard save shortcut triggers Save & push. Captured at editor-component level (CodeMirror's `keymap` extension). Prevents default browser save-page dialog. If isDirty is false, shortcut is a no-op (does not trigger save). If save is in-flight, shortcut is ignored.

### Auto-Pull-Merge Implementation (Area #2)

- **D-06: "Remote diverged" modal BEFORE merge fires.** Server detects push conflict (returns 409 with remote ref info) → client shows modal:
  - Title: "Remote has new changes"
  - Body: "The {path} file has been updated since you started editing. Pull and merge before pushing your changes? Your edits will be preserved; if there are conflicts, you'll see them in the editor."
  - Actions: `[Merge and save]` (primary) | `[Save as new file...]` (secondary, opens rename dialog) | `[Cancel]`
  - On `Merge and save`: server-driven merge attempt → editor reloads with merge result + appropriate toast
  - On `Save as new file...`: prompt for new filename → save as new file via standard flow (no merge needed)
  - On `Cancel`: dismiss modal, user keeps unsaved work in editor, can retry later

- **D-07: Merge-commit author = GitHub App bot (signed).** When the auto-pull-merge succeeds, the resulting MERGE commit is authored by the GitHub App's bot identity, signed via GHApp GPG (per Phase 10 D-16). The user's CONTENT commit (their actual changes) remains authored by their identity. Two commits land per merge-resolved save: (1) user's content commit; (2) bot's merge commit.

- **D-08: Merge-commit message format.** Standardized text: `Merge remote changes via team-sync auto-resolve`. Body (optional, populated if remote sha differs significantly): `Auto-resolved divergence from {remote_sha[:8]} during {user_email}'s save of {path}.`

- **D-09: Text-conflict resolution = standard markers + editor highlights.** When the auto-merge can't cleanly resolve a hunk (same line edited locally + remotely with different content):
  - The file content returned to client contains standard git conflict markers: `<<<<<<< local\n{user_content}\n=======\n{remote_content}\n>>>>>>> remote`
  - Editor renders these regions with red-highlighted background (CodeMirror decoration extension)
  - Toast (persistent, dismissible): "Merge conflicts detected. Resolve in the editor and save again."
  - AuditLog entry: `text_conflict_unresolved` action with `repo`, `target_path`, `conflict_count`
  - User manually edits to resolve conflicts (removes markers, picks final content), then clicks Save & push again → fresh save attempt
  - If user saves WITHOUT resolving (markers still present): server detects markers via regex → returns 422 with message "Conflict markers detected in saved content. Please resolve all conflicts first." → toast shows error; save fails

- **D-10: Side-by-side diff UI deferred to v2.2+ per Phase 10 D-04.** Phase 12 ships the standard-markers approach for conflicts. Future trigger: when users report friction with text markers OR when conflict frequency justifies the larger UI investment.

### CodeMirror 6 Editor Configuration (Area #3)

- **D-11: Code-split language packages.**
  - **Eager bundle (shipped with editor):** CM core (~30KB) + markdown language (~10KB) + lezer-markdown (~5KB) = ~50KB first-load cost when ANY file editor opens
  - **Lazy-loaded on first file-open of each type** (via dynamic `import()` with React Suspense for the loading state):
    - `typescript` (~25KB)
    - `javascript` (~20KB)
    - `json` (~10KB)
    - `yaml` (~15KB)
    - `html` (~15KB)
    - `css` (~15KB)
  - Total budget if user opens one of each type: ~150KB across the session
  - File extension → language mapping lives in `code/src/lib/codemirror/language-map.ts`; falls back to no-highlighting for unknown extensions (file still editable as plain text)

- **D-12: Theme synced with app.** App's existing v1 theme context (light/dark mode toggle in Settings) drives CodeMirror's theme. Two CM theme bundles: `@codemirror/theme-one-dark` (dark) + default light. Theme swap on app-theme-change is reactive (CM extension re-applied via React effect). Custom team-sync theme tweaks (matching the app's gray-50/gray-900 background palette) live in `code/src/lib/codemirror/theme.ts`.

- **D-13: Basic history only — no autocomplete in v2.0.**
  - History extension enabled (Ctrl+Z / Ctrl+Shift+Z work normally; CodeMirror's default 100-event history depth retained)
  - **NO** autocomplete extension (`@codemirror/autocomplete` NOT installed in v2.0)
  - **NO** linting extension (`@codemirror/lint` NOT installed)
  - **NO** multi-cursor / search-and-replace beyond CodeMirror's built-in defaults
  - LSP / IDE-feel features = v2.X polish trigger; current scope is "good Markdown editor, decent code editor"

- **D-14: Ctrl+S / Cmd+S = Save & push.**
  - CodeMirror `keymap` extension binds `Mod-s` to a custom command that calls `handleSave()` on the editor's React parent (via a ref or context)
  - `Mod-s` covers Cmd-S (macOS) and Ctrl-S (Windows/Linux)
  - `preventDefault: true` so the browser's save-page dialog never appears
  - No-op when `isDirty === false` (already saved) OR when save is in-flight (debounce protection)

### Permission Denial UX (Claude's Discretion — locked from #6 default)

- **D-15: Edit-mode write-access + branch-protection check on file-open.**
  - When user opens any file in edit mode, client calls `GET /api/projects/:id/repo/permissions?branch={branch}` (new Phase 12 endpoint)
  - Endpoint returns `{ canPush: boolean, branchProtected: boolean, requiredPrUrl?: string }`:
    - `canPush: false` → user lacks write access to the repo. Editor opens in READ-ONLY mode with a banner: "You have read-only access to this repo. Ask the project owner to add you on GitHub →" + GitHub URL link
    - `branchProtected: true` + `canPush: true` → user has push access but branch protection requires a PR. Editor opens NORMALLY but Save button is replaced with "Submit via PR →" which routes to GitHub's "Compare & Pull Request" UI for the file's branch with the user's content pre-staged (uses GitHub's `?compare=` URL pattern). Phase 12 does NOT build an in-app PR creation flow (v2.X trigger).
    - `canPush: true` + `branchProtected: false` → normal Save & push flow
  - Permission cache: API response cached for ~5 min per repo (matches Phase 11's RepoCache TTL); BroadcastChannel `kind: 'permissions_changed'` event invalidates cache when user updates anything related

### New File / Rename / Delete Flow (Claude's Discretion — locked from #7 default)

- **D-16: "+ New file" button in section header.**
  - Each rendered section (per Phase 11 D-05/D-06 profile-driven sections) has a `[+ New file]` button in the top-right of the section header
  - Click → modal asking for filename (validated: no path separators in the input; auto-prefixes with the section's path; auto-appends `.md` if no extension)
  - On Create → opens CodeFileEditor for the new file (initially empty); Save & push creates the file via Contents API (`PUT /repos/{owner}/{repo}/contents/{path}`)
  - Visibility on the section: button only shows when `canPush: true` (per D-15 check)

- **D-17: Rename + Delete via right-click context menu.**
  - File-list items (in any section's rendered list) have a right-click context menu with: `Rename...`, `Delete`
  - **Rename:** modal w/ new-filename input → on Confirm, server does delete-then-create via Contents API (a single `git_commit_pushed` AuditLog entry with message format from D-02; reflects the rename semantically)
  - **Delete:** confirmation dialog ("Delete {filename}? This will commit the deletion to the repo.") → on Confirm, Contents API `DELETE /repos/{owner}/{repo}/contents/{path}`; AuditLog entry: `git_file_deleted` action
  - Context menu only shows the destructive actions when `canPush: true`
  - **Optimistic UI removed:** v2.0 does NOT do optimistic deletion (the file persists in UI until the server confirms via fresh fetch); avoids "vanished file" UX bug if the server-side delete fails

### Digest Commit Format + Cron Behavior (Area #4)

- **D-18: `sendDigestToGit({date, threadSummaries})` lib function.**
  - New file: `code/src/lib/digest-git.ts`
  - Takes the SAME parameters as the email digest (so the digest cron has both `sendEmail(...)` and `sendDigestToGit(...)` calls; both fire on the same cron tick after threadSummaries is computed once)
  - Inside: if `threadSummaries.length === 0`, return early (NO commit) → see D-19
  - Otherwise: renders Handlebars `digest.hbs` template (REUSES Phase 14's template; identical body to email text version)
  - Iterates through each linked-repo Project and commits `digests/YYYY-MM-DD.md` to its repo (one commit per repo per day; all signed by the GitHub App bot)
  - Wrapped in try/catch; failures log to AuditLog with action `digest_commit_failed` but DO NOT fail the cron job; email digest path runs independently (one or the other can fail without taking down the other)

- **D-19: Skip git commit on zero-activity days.**
  - When `threadSummaries.length === 0` for a given (project, date) combo: NO commit to `digests/`
  - Email digest still sends with v1's "No activity to report" body
  - Reason: keeps `digests/` folder clean of noise commits; one commit = something actually happened. Weekend + holiday periods don't produce a long chain of identical "nothing happened" commits.
  - Audit trail: AuditLog entry with action `digest_skipped_no_activity` for each (project, date) skip (so we can prove the cron ran without the file being committed)

- **D-20: Commit message format.** `digest({date}): {N} project updates from {date_minus_1}`, e.g., `digest(2026-05-22): 3 project updates from 2026-05-21`. `{N}` is the count of distinct projects with activity for the day (NOT the count of threads — that would be misleading because one project might have 5 threads). Body of the commit message optionally lists the project slugs (decided at plan-phase).

- **D-21: Cron timing — git commit AFTER email send.**
  - Existing v1 cron schedule fires `runMorningDigest` at the configured `CRON_DIGEST_TIME` (env var)
  - Within `runMorningDigest`: (1) compute threadSummaries once; (2) call `sendEmail(...)` per account; (3) call `sendDigestToGit(...)` per linked-repo project
  - Step ordering: email FIRST, then git commit. Reason: email is user-facing primary value; git commit is secondary archival. If git commit fails, email already landed.
  - Both wrapped in independent try/catch; one failing doesn't block the other.

### AuditLog Action Enum Extension (Cross-Phase)

- **D-22: Phase 12 adds 5 new actions** to `code/src/models/AuditLog.ts` (initial enum created in Phase 10; Phase 11 extended it; Phase 14 extends it; Phase 12 extends it):
  - `git_commit_pushed` — successful Save & push (D-04)
  - `merge_resolved_via_autopull` — auto-pull-merge succeeded cleanly with no text conflicts (D-06/D-07)
  - `text_conflict_unresolved` — auto-merge produced markers user must resolve (D-09)
  - `digest_committed` — successful daily digest commit (D-18)
  - `digest_skipped_no_activity` — zero-activity day; no commit (D-19)
  - `digest_commit_failed` — caught try/catch in `sendDigestToGit` (D-18)
  - `git_file_deleted` — file deletion via Contents API (D-17)

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### v2 Scope + Locked Decisions (Phase 12-specific)
- `.planning/research/V2-SCOPING-REGISTRY.md` § "PC-01 — GitHub-backed project storage" (lines 846-891) — locked decision 2 (read-write edit direction) + 4 (refresh model)
- `.planning/research/V2-SCOPING-REGISTRY.md` § "C-14 — Cron jobs interaction with git mutations" — digest commits to git per locked-resolution
- `.planning/research/V2-SCOPING-REGISTRY.md` § "C-18 — Git push conflict UX" — auto-pull + merge-commit for v2.0; in-app conflict resolution UI v2.2+
- `.planning/research/V2-SCOPING-REGISTRY.md` § "C-22 — Markdown editor surface in team-sync" — CodeMirror 6 locked

### Prior Phase CONTEXTs (Hard Dependencies)
- `.planning/phases/10-github-auth-storage-hybrid-foundation/10-CONTEXT.md` — Phase 10 D-04 (auto-pull-merge), D-13 (digest commits in `digests/` folder), D-14 (cron split), D-16 (GitHub App GPG bot signs all commits), D-17 (branch protection documentation), D-19 (encryption key for OAuth tokens; not directly relevant but shared infra)
- `.planning/phases/11-repo-read-path-conventions/11-CONTEXT.md` — Phase 11 D-13 (cache-first render), D-14 (BroadcastChannel cross-tab), D-17 (AuditLog reuse for convention-deviation telemetry), D-18 (private repo + App install only)
- `.planning/phases/14-ses-email-migration-secrets-wiring/14-CONTEXT.md` — Phase 14 D-01 (template engine = Handlebars), D-04 (digest.hbs template); Phase 12 reuses the SAME `digest.hbs` template for the git-committed digest file

### v2.0 Requirements
- `.planning/REQUIREMENTS.md` § "PC-01 — Write Path" → WRITE-01..05
- `.planning/REQUIREMENTS.md` § "PC-01 — Markdown Editor (In-App)" → MD-01..03
- `.planning/REQUIREMENTS.md` Traceability table (WRITE-01..05 + MD-01..03 → Phase 12)

### Existing v1 Assets Phase 12 Builds On
- `code/src/components/MarkdownRenderer.tsx` — preview-mode render (unchanged)
- `code/src/lib/auth.ts` — `withAuth` HOF for all Phase 12 API routes
- `code/src/jobs/digest.ts` — Phase 14 migrates the email path; Phase 12 ADDS a `sendDigestToGit` call after the email path (same threadSummaries computation reused)
- `code/src/models/Account.ts` — `github_id`, `github_username` fields added in Phase 10 (used for content-commit author identity)
- `code/src/models/Project.ts` — `github_repos: []` array from Phase 10; Phase 12 routes enforce length=1 (same as Phase 11)
- `code/src/models/AuditLog.ts` — Phase 12 extends action enum (D-22)

### New Files Phase 12 Creates
- `code/src/lib/github/write.ts` — `commitAndPush(repo, path, content, message, author)` + `pullAndMerge(repo, branch)` lib functions on top of Phase 11's `code/src/lib/github/client.ts`
- `code/src/lib/digest-git.ts` — `sendDigestToGit({date, threadSummaries})` lib function (D-18)
- `code/src/lib/codemirror/extensions.ts` — editor configuration (history, keymap, theme, conflict-region decoration)
- `code/src/lib/codemirror/language-map.ts` — file-extension → language lazy-import map
- `code/src/lib/codemirror/theme.ts` — team-sync custom theme tweaks
- `code/src/components/repo/CodeFileEditor.tsx` — writable surface (extends Phase 11 read-only `CodeFileTree.tsx`)
- `code/src/components/repo/RemoteDivergedModal.tsx` — D-06 explicit-consent modal
- `code/src/components/repo/NewFileModal.tsx` — D-16 new-file flow
- `code/src/components/repo/RenameFileModal.tsx` — D-17 rename flow
- `code/src/components/repo/FileContextMenu.tsx` — D-17 right-click menu
- `code/src/components/repo/SavedToast.tsx` — D-04 toast variant with "View commit →" link
- `code/src/components/repo/ConflictMarkerHighlight.tsx` — D-09 CodeMirror decoration for `<<<<<<<` regions
- `code/src/app/api/projects/[id]/repo/file/write/route.ts` — PUT (save existing file), POST (new file), PATCH (rename), DELETE
- `code/src/app/api/projects/[id]/repo/permissions/route.ts` — D-15 write-access + branch-protection check
- `code/src/app/api/projects/[id]/repo/merge/route.ts` — D-06 explicit-merge-on-confirm endpoint
- `code/src/hooks/useFilePermissions.ts` — D-15 client-side caching hook

### Codebase Maps
- `.planning/codebase/tech.md`, `arch.md`, `quality.md`

### CodeMirror 6 + GitHub API References (for researcher)
- CodeMirror 6 main docs: `https://codemirror.net/docs/ref/`
- CodeMirror 6 packages overview: `https://codemirror.net/docs/ref/#@codemirror/view`
- `@codemirror/state` (state management): https://codemirror.net/docs/ref/#state
- `@codemirror/view` (editor view): https://codemirror.net/docs/ref/#view
- `@codemirror/commands` (history + commands): https://codemirror.net/docs/ref/#commands
- `@codemirror/language` (lang infra): https://codemirror.net/docs/ref/#language
- `@codemirror/theme-one-dark` (dark theme): https://github.com/codemirror/theme-one-dark
- GitHub Contents API write operations: `https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents`
- GitHub Contents API delete: `https://docs.github.com/en/rest/repos/contents#delete-a-file`
- GitHub Branch Protection API (D-15 readability check): `https://docs.github.com/en/rest/branches/branch-protection#get-branch-protection`
- GitHub Compare & Pull Request URL pattern: `https://github.com/{owner}/{repo}/compare/{base}...{head}?quick_pull=1`

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets

- **Phase 11's GitHub client lib (`code/src/lib/github/client.ts`)** — Phase 12 extends with write methods (`commitAndPush`, `pullAndMerge`, `deleteFile`). NO direct write API calls outside this lib (centralized-gate pattern from v1: `recordManualActivity` / `addTagToProject` / `createNotification` analog).

- **Phase 11's RepoCache** — Phase 12 invalidates affected cache entries on successful write (`expires_at = now` for the just-saved file's cache row).

- **Phase 11's CodeFileTree.tsx (CodeMirror 6 read-only substrate)** — Phase 12's `CodeFileEditor.tsx` extends with editing extensions (history, keymap, conflict-decoration) and Save flow. CodeMirror packages already installed in Phase 11.

- **Phase 11's BroadcastChannel `project_repo:${owner}/${name}` channel** — Phase 12 posts `{ kind: 'self_pushed', ... }`. Phase 11's existing BC handler updates to branch on `kind`.

- **Phase 14's `sendEmail()` and `digest.hbs` template** — Phase 12's `sendDigestToGit()` reuses `digest.hbs` directly (same Handlebars template for the email body and the git-committed file content).

- **`withAuth` HOF** — all Phase 12 API routes are withAuth-protected.

- **AuditLog model** — Phase 12 extends action enum with 7 new entries (D-22).

### Established Patterns

- **Centralized lib-gate pattern** — `code/src/lib/github/write.ts` is the SOLE writer to GitHub from team-sync. Route handlers call it; no direct `octokit.repos.createOrUpdateFileContents(...)` anywhere else.

- **Mongoose connection pattern** — All new API routes use `connectDB()` from `code/src/lib/db.ts` (v1 pattern unchanged).

- **CodeMirror React integration pattern** — Phase 11 establishes the React-wrapper pattern (`useRef` + `useEffect` to mount/dismount editor); Phase 12 extends with additional `useEffect`s for save handling and conflict-region highlighting.

- **Optimistic UI explicitly REJECTED for deletes (D-17)** — server-confirms-then-UI-updates is the pattern. Saves can be more optimistic (show "Saving..." state in toolbar) but the file content stays as-typed until server returns.

### Integration Points

- **Phase 11 dependency**: Phase 12 cannot start API integration until Phase 11's `code/src/lib/github/client.ts` + `RepoCache` model ship. PLAN.md files must declare this dependency explicitly.

- **Phase 14 dependency**: Phase 12's `sendDigestToGit` reuses Phase 14's Handlebars `digest.hbs` template. Plans must declare Phase 14 ordering (Phase 14's Wave 2 — email framework lib — must ship before Phase 12's Wave that introduces sendDigestToGit).

- **Cron job extension (`code/src/jobs/digest.ts`)** — Phase 14 modifies this file to use `sendEmail()`; Phase 12 ADDS the `sendDigestToGit` call. Plan task ordering: Phase 14 Wave 5 modifies digest.ts FIRST → Phase 12 Wave that adds sendDigestToGit call composes onto Phase 14's result. Tests for `digest.ts` cover both code paths after both phases ship.

- **Project page route handler (`/projects/[id]`)** — Phase 11 already added v1-vs-v2 branching for read mode. Phase 12 adds edit-mode entry point on each rendered file ("Edit" button per file, visible only when `canPush: true` per D-15). The edit button opens CodeFileEditor inline (NOT a separate page).

</code_context>

<specifics>
## Specific Ideas

- **"Save & push" semantic** (D-01): "Save" without "push" is meaningless in this storage model — git is the source of truth (Phase 10 D-02 / STOR-01). Don't introduce a "local-only draft" state.

- **Bot identity vs user identity** (D-07): two-commit model preserves user accountability for content (their commit) while showing team-sync as the merge mechanism (bot commit). Auditors can trace WHO authored each content change without confusion about WHO initiated the merge.

- **Code-split is the bundle-budget answer** (D-11): markdown bundle covers ~80%+ of team-sync's expected editor opens; lazy-load amortizes the rest. Caching means subsequent file opens of the same type are instant.

- **"+ New file" button placement** (D-16): section header (NOT global header). The section's render config determines the file path prefix; users don't need to specify a folder. Aligns with Phase 11's profile-driven section model.

- **Skip digest commit on zero activity** (D-19): conservation of git history. Per user direction in Area #4 discussion: "one commit = something happened". Weekend/holiday periods don't generate identical no-op commits.

- **Conflict markers in file, not in metadata** (D-09): standard git convention. Anyone reviewing the repo history sees the conflict markers if they were committed accidentally; the regex-based 422 reject prevents that committal.

</specifics>

<deferred>
## Deferred Ideas

### v2.X upgrade triggers
- **Side-by-side diff conflict resolution UI** (D-10) — Phase 10 D-04 already locked this as v2.2+ trigger. Triggered when users report friction with text-marker resolution OR when conflict frequency justifies the UI investment.
- **In-app PR creation flow** (D-15 alternative) — currently Phase 12 routes branch-protected saves out to GitHub's Compare-and-Pull-Request UI. v2.X trigger: build a team-sync-native PR creation flow with title + description + reviewers selection.
- **LSP / autocomplete in editor** (D-13) — v2.X polish trigger.
- **Optimistic UI for file operations** (D-17 rejected for deletes) — currently server-confirms-then-UI-updates. v2.X trigger: investigate latency budget; introduce careful optimistic state with rollback-on-failure.
- **Webhook-driven write-path freshness** — currently relies on D-04 page-view + manual refresh + BroadcastChannel `self_pushed`. v2.1 trigger (per C-19/C-23) introduces webhooks for instant cross-user freshness.

### Visual polish (deferred to Claude Design audit wave)
- Editor toolbar visual treatment, button hierarchy
- "Remote diverged" modal styling
- Toast variants (success / error / persistent)
- Conflict-region red-highlight styling intensity
- "+ New file" button placement and visual weight
- Right-click context menu styling

### Cross-phase prereqs (for downstream phases)
- **Phase 15 OBS-02 / OBS-03**: Phase 12 emits 7 new AuditLog action types. Phase 15's CloudWatch metric filter pattern on `[scheduler] Firing X` won't be affected — different metric pattern. No coordination needed.

### Reviewed Todos (not folded)
None — none of the remaining pending todos had `resolves_phase: 12`.

</deferred>

---

*Phase: 12-Repo Write Path + Markdown Editor*
*Context gathered: 2026-05-21*
