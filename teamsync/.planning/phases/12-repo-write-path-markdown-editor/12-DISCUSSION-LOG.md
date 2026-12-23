# Phase 12: Repo Write Path + Markdown Editor - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in `12-CONTEXT.md` — this log preserves the alternatives considered.

**Date:** 2026-05-21
**Phase:** 12-repo-write-path-markdown-editor
**Areas discussed:** #1 Commit + push UX flow, #2 Auto-pull-merge implementation details, #3 CodeMirror 6 editor configuration, #4 digest commit format + cron behavior

**Areas at Claude's discretion (not discussed):** #5 Multi-tab write coordination, #6 Permission denial UX, #7 File rename / new-file flow

---

## Area #1 — Commit + Push UX Flow

**Initial selection (gray-area pick):** Locked the single "Save & push" button + auto-generated commit message + optional "Advanced..." expansion for custom message.

**Sub-decision asked:** Post-save behavior — what does user experience after a successful Save & push?

| Option | Description | Selected |
|--------|-------------|----------|
| Toast 'Saved to {repo}' — editor stays open | 8s toast with "View commit →" link; editor in edit mode; cursor preserved. BroadcastChannel `self_pushed` event. | ✓ |
| Auto-exit edit mode + return to rendered view | Editor closes after save; user sees fresh rendered content; explicit Edit again click for next change. | |
| Stay in edit mode + inline 'Just saved 2s ago' indicator | Subtle dimmed indicator in toolbar; no toast; harder to notice failures. | |

**User's choice:** Option 1 (toast + editor stays open).

**Notes:** Minimal disruption pattern. User can keep editing immediately after save. View commit deep-link provides verification + audit trail without adding admin-feeling UX. Captured in CONTEXT.md D-01..D-05.

---

## Area #2 — Auto-Pull-Merge Implementation Details

**Initial selection (gray-area pick):** Locked merge identity, message format, text-conflict markers + editor highlighting.

**Sub-decision asked:** User's in-editor state when remote diverged and merge fires?

| Option | Description | Selected |
|--------|-------------|----------|
| Auto-reload editor with merged content | Server pulls + merges + commits → client replaces editor content with merged result. Cursor jumps to top. Silent for clean merges; toast warning for conflicts. | |
| Show 'remote diverged' modal before merge | Server returns 409 → modal asking explicit consent before merge fires. On Merge: server-driven merge → editor reloads. On Cancel: user keeps unsaved work. | ✓ |
| Refuse save, show diff side-by-side, force manual resolve | Side-by-side diff UI; user picks final content per hunk; closest to git CLI rebase --interactive. Significantly larger UI scope. | |

**User's choice:** Option 2 (modal before merge).

**Notes:** Explicit consent preferred over silent content swap. Better mental model for what's happening — user knows when team-sync is taking automated action on their behalf. Modal includes "Save as new file..." secondary option for users who'd rather sidestep the merge entirely. Captured in CONTEXT.md D-06..D-10.

---

## Area #3 — CodeMirror 6 Editor Configuration

**Initial selection (gray-area pick):** Locked themes synced with app, languages (md + 6 others), basic history, Ctrl+S Save shortcut, no autocomplete.

**Sub-decision asked:** Bundle size strategy — eager all languages, code-split per file open, or trim language list?

| Option | Description | Selected |
|--------|-------------|----------|
| Code-split per language: lazy-load on file open | Markdown eager (~50KB first-load); other 6 languages lazy via dynamic import (~20-30KB each); cached after first load. | ✓ |
| Ship all 7 languages eagerly | ~150-200KB single bundle; simpler config; every editor open instant. Cost: bundle paid even when no editor opened. | |
| Trim to markdown + ts + json for v2.0 | ~80KB bundle; drops less-common langs to v2.X. Risk: some files render as plain text. | |

**User's choice:** Option 1 (code-split per language).

**Notes:** Best of both worlds — fast initial editor open + full language coverage as user explores files. Lazy-load latency is small enough (~50-100ms) to be imperceptible after the initial click. File-extension mapping table at `code/src/lib/codemirror/language-map.ts`. Captured in CONTEXT.md D-11..D-14.

---

## Area #4 — Digest Commit Format + Cron Behavior

**Initial selection (gray-area pick):** Locked path (`digests/YYYY-MM-DD.md`), content (reuses Phase 14's `digest.hbs`), commit message format, cron timing (after email send).

**Sub-decision asked:** Behavior on zero-activity days — commit empty digest, skip git commit, or commit minimal placeholder?

| Option | Description | Selected |
|--------|-------------|----------|
| Skip the git commit entirely on zero-activity days | Email still sends ('No activity to report'); `digests/` folder stays clean. AuditLog entry confirms cron ran. One commit = something happened. | ✓ |
| Commit a minimal 'no activity' placeholder | Always commit. Predictable cadence (1/day). Noisy on weekends + holidays. | |
| Commit a full digest including 'No activity' as content | Full template-rendered file even on empty days. Most consistent (file matches email exactly). Same noise downside. | |

**User's choice:** Option 1 (skip git commit on zero-activity).

**Notes:** "Conservation of git history" — keeps `digests/` folder semantically meaningful. AuditLog entry `digest_skipped_no_activity` proves the cron ran even when no file landed. Captured in CONTEXT.md D-18..D-21.

---

## Claude's Discretion (defaults locked without discussion)

### #5 — Multi-tab write coordination
- Extend Phase 11's BroadcastChannel `project_repo:${owner}/${name}` channel with new event `kind: 'self_pushed'` (D-04 in CONTEXT)
- Other tabs viewing same project receive event and show same "Updated" toast as Phase 11's update-detection pattern
- No fully new channel needed; just extending the existing handler with `kind` branching

### #6 — Permission denial UX
- Edit-mode UI calls new endpoint `GET /api/projects/:id/repo/permissions?branch={branch}` on file-open
- Returns `{ canPush, branchProtected, requiredPrUrl? }`
- `canPush: false` → read-only editor + banner with GitHub access request deep-link
- `branchProtected: true` + `canPush: true` → editor opens normally; Save button replaced with "Submit via PR →" linking to GitHub Compare-and-Pull-Request UI (with content pre-staged via `?compare=` URL pattern)
- In-app PR creation flow deferred to v2.X (D-15 deferred in CONTEXT)
- Permission cache: ~5 min TTL per repo (matches Phase 11's RepoCache pattern)

### #7 — File rename / new-file flow
- "+ New file" button in section header (per Phase 11 D-05/D-06 profile-driven sections); auto-prefixes with section's path
- Right-click context menu on file-list items: Rename + Delete
- Rename = delete-then-create via Contents API (one AuditLog entry with rename semantic in commit message)
- Delete = confirmation dialog → Contents API DELETE; AuditLog `git_file_deleted` action
- Optimistic UI explicitly REJECTED for deletes (server-confirms-then-UI-updates; avoids "vanished file" UX bug if delete fails)

---

## Deferred Ideas

### v2.X upgrade triggers
- **Side-by-side diff conflict resolution UI** (Phase 10 D-04 already locked as v2.2+ trigger)
- **In-app PR creation flow** (branch-protected saves currently redirect to GitHub Compare UI)
- **LSP / autocomplete / linting** in editor (v2.X polish trigger)
- **Optimistic UI for file operations** (v2.X latency-budget investigation)
- **Webhook-driven write-path freshness** (v2.1 C-19/C-23 trigger; eliminates BroadcastChannel-only model)

### Visual polish (deferred to Claude Design audit wave)
- Editor toolbar layout, button hierarchy
- "Remote diverged" modal styling
- Toast variants
- Conflict-region red-highlight styling
- "+ New file" button placement + weight
- Right-click context menu styling

### Cross-phase prereqs noted for downstream
- **Phase 14 dependency**: `sendDigestToGit()` reuses Phase 14's Handlebars `digest.hbs` template. Plan task ordering: Phase 14 Wave 5 (digest.ts migration) ships BEFORE Phase 12's wave that adds `sendDigestToGit` call.
- **Phase 11 dependency**: All Phase 12 GitHub-write operations extend Phase 11's `code/src/lib/github/client.ts`. Hard prereq.
- **Phase 15 OBS-02 / OBS-03**: Phase 12's 7 new AuditLog action types don't affect Phase 15's `[scheduler] Firing X` metric pattern. No coordination needed.

### Folded Todos
None — no pending todos had `resolves_phase: 12`.

---

*Phase: 12-repo-write-path-markdown-editor*
*Discussion logged: 2026-05-21*
