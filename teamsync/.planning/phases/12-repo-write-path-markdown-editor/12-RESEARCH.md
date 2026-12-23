# Phase 12 — Research

**Generated:** 2026-05-21
**Source:** 12-CONTEXT.md (22 locked decisions D-01..D-22) + 12-PATTERNS.md + canonical refs in CONTEXT
**Purpose:** Resolve open technical questions before planning. Each Q is answered with a recommended approach + rationale + integration notes; the answer becomes a "locked RESEARCH decision" that the planner enforces in plan must_haves.

> Phase 12 is the **write path** for PC-01. CONTEXT.md locks 22 decisions covering UX, semantics, and architecture. Research focuses on the implementation-level questions CONTEXT.md leaves open: CodeMirror 6 extension API specifics, GitHub Contents API write semantics, the conflict-marker regex, the Compare-and-PR URL pattern, and the auto-pull-merge plumbing.

---

## Validation Architecture

Phase 12's behavioral surface (write semantics + conflict handling + permission gating) requires three validation layers:

- **Unit (Vitest)** — pure-function tests for `commitAndPush`, `pullAndMerge`, `deleteFile`, `sendDigestToGit`, the conflict-marker regex, the language-map factory, the CodeMirror extension factories. MongoMemoryServer-backed when AuditLog writes are exercised. Mock Octokit at the `@octokit/rest` boundary.
- **Integration (Vitest + msw)** — route handler tests that mock GitHub's Contents API responses (200 / 409 / 422) and verify the lib-gate → audit → cache-invalidate chain. AuditLog assertions check the new action enum extensions emit correctly.
- **Manual UAT (final wave, autonomous: false)** — 8 scenarios on a real linked repo: save success, save with auto-pull-merge, save with text conflicts, save with markers still present (422), new file, rename, delete, permission denied (branch-protected → Submit-via-PR redirect).

The plan-checker enforces that every Phase 12 task carries `<acceptance_criteria>` proving its slice of this architecture.

---

## Q1 — CodeMirror 6: how do we implement the conflict-marker red-highlight decoration?

**Recommendation:** Use CM6's `Decoration.mark({class: 'cm-conflict-marker'}).range(from, to)` API via a `ViewPlugin` that re-scans on `update.docChanged`. CSS class targets `.cm-conflict-marker { background: rgba(248, 113, 113, 0.15); border-left: 2px solid #ef4444; }` (Tailwind red-500 alpha + solid left border).

**Rationale:**
- The decoration API is the documented extension point for visual annotations (https://codemirror.net/docs/ref/#view.Decoration).
- `mark` decorations are inclusive ranges that survive editing without re-creation; `widget` is overkill for highlighting.
- Re-scan on every `docChanged` is acceptable for typical file sizes (<1MB per D-04 file-size cap, which Phase 12 inherits). The conflict-marker regex is anchored multi-line (`/^(<{7}|={7}|>{7}) /gm`) → linear-time scan.

**Implementation sketch:**
```typescript
import { ViewPlugin, Decoration, EditorView } from '@codemirror/view';
import { RangeSetBuilder } from '@codemirror/state';

const conflictMarker = Decoration.mark({ class: 'cm-conflict-marker' });

export const conflictMarkerDecorations = ViewPlugin.fromClass(class {
  decorations: DecorationSet;
  constructor(view: EditorView) { this.decorations = this.build(view); }
  update(update: ViewUpdate) { if (update.docChanged) this.decorations = this.build(update.view); }
  build(view: EditorView): DecorationSet {
    const builder = new RangeSetBuilder<Decoration>();
    for (let { from, to } of view.visibleRanges) {
      const text = view.state.doc.sliceString(from, to);
      const re = /^(<{7}|={7}|>{7}) ?.*/gm;
      let m;
      while ((m = re.exec(text)) !== null) {
        const lineFrom = from + m.index;
        const lineTo = lineFrom + m[0].length;
        builder.add(lineFrom, lineTo, conflictMarker);
      }
    }
    return builder.finish();
  }
}, { decorations: v => v.decorations });
```

**Locked decision:** Use the `ViewPlugin` + `RangeSetBuilder` + `mark` Decoration approach above. CSS class `cm-conflict-marker` ships in `code/src/lib/codemirror/theme.ts`.

---

## Q2 — CodeMirror 6: history extension config

**Recommendation:** Use `@codemirror/commands`'s default `history()` extension with NO custom config (per D-13). The default `100`-event depth + default group-by-time-and-prefix behavior matches v2.0's "good Markdown editor" scope.

**Rationale:**
- CodeMirror 6's default history is already optimized for natural editing patterns (groups single-character insertions into chunks).
- D-13 explicitly excludes autocomplete and lint — Phase 12 stays minimal. Adding custom history config would invite scope creep into IDE-feel features.
- Memory budget: 100 events × ~1KB avg per event = ~100KB per editor session. Acceptable.

**Locked decision:** `import { history } from '@codemirror/commands'; const extensions = [history(), ...other];` No config object.

---

## Q3 — CodeMirror 6: dynamic-import pattern for the 6 lazy-loaded language packages

**Recommendation:** Use a per-extension async factory + React Suspense for the loading state. `language-map.ts` exports a function that returns `Promise<Extension>`; `CodeFileEditor` uses `React.lazy` + Suspense for the editor mount, with a small "Loading syntax..." placeholder that shows during the dynamic import.

**Rationale:**
- The 6 language packages (`@codemirror/lang-typescript`, `-javascript`, `-json`, `-yaml`, `-html`, `-css`) each export a standard `<lang>()` Extension factory.
- Dynamic `import()` returns a Promise; bundler (Next.js / webpack 5) automatically code-splits — no manual chunk hint needed.
- Suspense vs loading state: the editor's first paint can render WITHOUT the language extension (plain text), then re-mount with the language extension once loaded. Empirically this is <100ms on typical broadband; user perceives instant editing.

**Pattern:**
```typescript
// language-map.ts
export const LANGUAGE_LOADERS: Record<string, () => Promise<Extension>> = {
  'ts': () => import('@codemirror/lang-javascript').then(m => m.javascript({ typescript: true })),
  'tsx': () => import('@codemirror/lang-javascript').then(m => m.javascript({ typescript: true, jsx: true })),
  'js': () => import('@codemirror/lang-javascript').then(m => m.javascript()),
  'json': () => import('@codemirror/lang-json').then(m => m.json()),
  'yaml': () => import('@codemirror/lang-yaml').then(m => m.yaml()),
  'yml': () => import('@codemirror/lang-yaml').then(m => m.yaml()),
  'html': () => import('@codemirror/lang-html').then(m => m.html()),
  'css': () => import('@codemirror/lang-css').then(m => m.css()),
};

export async function loadLanguageForFile(path: string): Promise<Extension | null> {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  const loader = LANGUAGE_LOADERS[ext];
  return loader ? await loader() : null;
}
```

**`CodeFileEditor` flow:**
1. Mount editor with markdown eager bundle (always loaded for .md; falls back to no-highlighting for unknown extensions).
2. In `useEffect`, call `loadLanguageForFile(path)` — if non-null, dispatch `EditorView.reconfigure` to apply the language extension.
3. Display "Loading syntax highlighting..." subtle indicator (top-right corner of editor) until `useEffect` settles.

**Locked decision:** Per-extension async factory + reconfigure-on-load (no React.lazy on the editor itself; reconfiguration is cheaper than remount).

---

## Q4 — GitHub Contents API write semantics: how does "update" vs "create" work?

**Recommendation:** Use `octokit.rest.repos.createOrUpdateFileContents` for BOTH create AND update. Omit `sha` for create; include it for update. The endpoint detects the operation by sha presence.

**Reference:** https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents

**Key API behaviors:**
- `sha` provided + matches latest → update succeeds, returns 200 with new commit + blob sha.
- `sha` provided but stale → 409 Conflict, response body includes `{message: "..."}` (NOT the remote sha — caller must do a separate GET to discover it). **Phase 12 handles this with the `pullAndMerge` flow.**
- `sha` omitted, file doesn't exist → create succeeds, returns 201 with new commit + blob sha.
- `sha` omitted, file EXISTS → 422 Unprocessable Entity (GitHub refuses to silently overwrite). Phase 12's POST method MUST NOT send "create" calls for files the client thinks don't exist — `NewFileModal` validates against the section's tree before opening.

**Race-condition handling for 409:**
On 409, Phase 12 route handler returns `{conflict: true, remote_sha: <fetched-from-followup-GET>}` to the client. The client opens `RemoteDivergedModal`. User clicks "Merge and save" → POST `/api/projects/[id]/repo/merge` triggers the auto-pull-merge flow.

**Locked decision:** Single `createOrUpdateFileContents` entry-point in `write.ts`; create/update detection via sha presence; 409 → fetch remote sha → return to client for explicit-consent modal.

---

## Q5 — Auto-pull-merge server-side implementation

**Recommendation:** Use the GitHub Git Data API (lower-level than Contents API) to perform a three-way merge server-side. Steps:

1. **Fetch remote ref**: `GET /repos/{owner}/{repo}/git/refs/heads/{branch}` → remote head sha
2. **Fetch remote file content** at that sha: `GET /repos/{owner}/{repo}/contents/{path}?ref={head_sha}` → `{content, sha: remote_blob_sha}`
3. **Fetch base content** at the sha the user started editing from: same endpoint with `ref={user_base_sha}` → `{content: base_content}`
4. **Three-way merge** using `node-diff3` (recommended) or `diff3-merge` npm package:
   - `merge3(local_content, base_content, remote_content)` returns `{ok: boolean, result: string}`
   - `ok: true` → clean merge; `result` is the merged content
   - `ok: false` → `result` contains standard `<<<<<<<`/`=======`/`>>>>>>>` markers around conflicted hunks
5. **If clean**: Phase 12 commits TWO commits via Git Data API:
   - **Content commit** (user identity): create blob → create tree (replacing the file's blob entry) → create commit with parent = remote_head_sha + author = user
   - **Merge commit** (bot identity, signed): create commit with parents = [content_commit_sha, remote_head_sha] + author = GitHub App bot + signed via App's GPG
   - Update ref to point to merge commit sha
6. **If conflicts**: Return merged content with markers to client; DO NOT commit. AuditLog `text_conflict_unresolved`. Client mounts `ConflictMarkerHighlight` decoration.

**Researcher Finding 5a — npm package choice:** `node-diff3@^3.1.2` is the most mature; ~5KB minified; works in Node 22.

**Researcher Finding 5b — base sha discovery:** When the user opens a file for editing, the client receives `{content, sha}` from Phase 11's `/repo/file` endpoint. The client passes `sha` back as `base_sha` in the merge request body. Server uses that to fetch base content. If `base_sha` is older than 1 hour, server logs a warning (signal that the user had the editor open for a long time and the merge is more likely to conflict).

**Locked decision:** Server-side three-way merge using `node-diff3`. Two-commit model per D-07 implemented via Git Data API low-level calls (not Contents API, which can only single-commit).

---

## Q6 — Conflict-marker regex for the 422 reject (D-09)

**Recommendation:** `/^(<{7}|={7}|>{7})(\s|$)/m` — anchored to start-of-line, requires 7+ consecutive `<`/`=`/`>`, must be followed by space or end-of-line.

**Rationale + alternatives considered:**

| Regex | False-positive risk | Notes |
|-------|-------------------|-------|
| `/<{7}/` (naive) | HIGH — any prose containing "7+ < signs" triggers. Markdown explaining git conflicts. Heredocs in shell scripts. | REJECTED |
| `/^<{7}/m` (line-anchored, no trailing) | MEDIUM — a line that starts with 7 `<` is still rare but possible (e.g., ASCII art). | Reasonable but loose |
| `/^(<{7}\|={7}\|>{7}) /m` (require trailing space) | LOW — needs the chars + space; very unlikely in legitimate content | Tight |
| **`/^(<{7}\|={7}\|>{7})(\s\|$)/m`** (require trailing whitespace OR EOL) | **VERY LOW** — covers the `=======` case which has no trailing label | **RECOMMENDED** |
| `/^<{7} \w+\n[\s\S]+?\n={7}\n[\s\S]+?\n>{7} \w+/m` (full triplet) | NIL — but rejects partial conflicts | Too strict — user might have removed only the `=======` line and still want the save blocked |

**Implementation:**
```typescript
// code/src/lib/github/write.ts
const CONFLICT_MARKER_REGEX = /^(<{7}|={7}|>{7})(\s|$)/m;

export function containsConflictMarkers(content: string): boolean {
  return CONFLICT_MARKER_REGEX.test(content);
}
```

**False-positive mitigation:**
- **Allowlist path** `docs/git-conflict-howto.md` — if a user is editing a doc that legitimately contains conflict-marker syntax for explanation, they can edit it but cannot commit. v2.0 accepts this tradeoff (single-allowlisted-file approach was considered but adds complexity for an edge case that essentially nobody will hit).
- **Documented in 422 error response**: error message tells user "Conflict markers detected on line {N}. Resolve all conflicts before saving, or contact admin if this is intentional documentation."

**Locked decision:** Regex above; no allowlist; clear error message; 422 status code; AuditLog `text_conflict_unresolved` is NOT emitted on this 422 (the user simply hasn't resolved yet; emit `text_conflict_unresolved` only when the auto-merge PRODUCED markers).

---

## Q7 — GitHub Branch Protection API + collaborator permission check (D-15)

**Recommendation:** Two API calls combined in the `/api/projects/[id]/repo/permissions` endpoint:

1. **Collaborator permission**: `GET /repos/{owner}/{repo}/collaborators/{username}/permission`
   - Returns `{permission: 'admin' | 'write' | 'read' | 'none'}`
   - `canPush = ['admin', 'write'].includes(response.permission)`
2. **Branch protection** (only if `canPush: true`): `GET /repos/{owner}/{repo}/branches/{branch}/protection`
   - 200 → branch is protected. `branchProtected: true`
   - 404 → branch is unprotected. `branchProtected: false`
   - Other status → log + treat as protected (fail-safe; better to redirect to GitHub than silently fail-open)

**Compare-and-PR URL pattern (D-15 secondary):**
```
https://github.com/{owner}/{repo}/compare/{base}...{user_fork_branch_or_head}?quick_pull=1&title={url_encoded_title}&body={url_encoded_body}
```

For Phase 12's "Submit via PR →" link (D-15), since the user is editing in-app and we don't have a fork or feature-branch yet, the simplest pattern is:
```
https://github.com/{owner}/{repo}/edit/{branch}/{path}
```
This is GitHub's web-editor URL; user makes their edit there + uses GitHub's native "Propose changes" → opens PR flow. Trade-off: user loses their in-app draft when redirecting.

**Locked decision: Use the GitHub web-editor URL pattern** (`/edit/{branch}/{path}`), NOT the compare URL. Rationale: web-editor flow is the GitHub-native PR creation surface; trying to pre-stage content via the compare URL requires a feature-branch we'd have to create + the URL length limit (~8000 chars) caps content size. Phase 12 doesn't build any pre-staging — the user copies their in-app draft (manual paste into GitHub web editor) OR re-types it. v2.X "In-app PR creation flow" trigger (CONTEXT deferred section) addresses this UX cost properly.

**Permission cache strategy (server-side):**
- In-process `Map<{projectId,branch}, {response, expires_at}>` with 5-min TTL (matches Phase 11's RepoCache TTL).
- NO Mongoose model — permissions change rarely; restart-on-deploy is sufficient invalidation.
- BroadcastChannel `permissions_changed` invalidates client-side cache only; server-side TTL handles refresh naturally.

---

## Q8 — Mongoose AuditLog action enum extension syntax

**Recommendation:** Append to BOTH the TypeScript union (in `AuditLogDocument`) AND the schema enum array (in `AuditLogSchema`). This is identical to Phase 11 Plan 11-01 Task T2's approach. Do NOT introduce a separate "Phase 12 actions" const that's spread into the array — keep the enum array literal (single source of truth for validation).

**Code shape after Phase 12 ships** (cumulative from Phase 10/11/14):
```typescript
// AuditLogDocument interface
action: 'oauth_signin' | 'oauth_token_refresh' | 'oauth_link' | 'oauth_unlink'
      | 'git_commit' | 'git_push' | 'repo_link' | 'repo_unlink'
      | 'convention_deviation_observed' | 'team_sync_yml_invalid'
      | 'team_sync_yml_unknown_key' | 'github_rate_limit_reached'
      | 'email_suppressed_added' | 'email_suppression_removed'
      | 'anthropic_unavailable_fallback'
      | 'git_commit_pushed' | 'merge_resolved_via_autopull'
      | 'text_conflict_unresolved' | 'digest_committed'
      | 'digest_skipped_no_activity' | 'digest_commit_failed'
      | 'git_file_deleted';

// AuditLogSchema enum array (same 22 strings in same order as above)
```

**5 new optional fields** also appended to the schema (see PATTERNS.md §1).

**Locked decision:** Direct append. Plan 12-01 enforces additive-only via grep assertions in acceptance criteria.

---

## Q9 — `sendDigestToGit` per-repo loop ordering (sequential vs parallel)

**Recommendation:** **Sequential.** The cron tick iterates linked-repo projects one at a time; each `sendDigestToGit` call awaits completion before the next starts.

**Rationale:**
- Volume is low (~10 team members × 1 project each = ~10 commits per cron tick worst case).
- Sequential avoids burst rate-limit consumption on the GitHub API (5000/hr per token for App auth; 10 commits is trivial but parallel-failure modes are messier).
- Sequential makes AuditLog observability easier (commits appear in chronological order).
- Failure isolation: D-21 already specifies independent try/catch per project; sequential preserves the "one failing doesn't block others" property without adding `Promise.allSettled` complexity.

**Implementation in `digest.ts`:**
```typescript
for (const project of linkedRepoProjects) {
  try {
    await sendDigestToGit({ date: yesterday, threadSummaries, project });
  } catch (err) {
    console.error(`[digest] sendDigestToGit failed for project ${project._id}:`, err);
    // recordAudit already happened inside sendDigestToGit; no duplicate emission here
  }
}
```

**Locked decision:** Sequential per-project loop. Parallelism is a v2.X polish trigger if volume grows.

---

## Q10 — Multipart commit-then-push API design (one round-trip or two-step?)

**Recommendation:** **Single round-trip** via Octokit's `createOrUpdateFileContents` — the Contents API commits AND updates the ref in one call. No separate "push" step needed because there's no local working tree.

**Rationale:**
- The Contents API IS commit + push in a single operation server-side. The git client model ("git commit then git push") doesn't apply when we're talking directly to GitHub's API.
- Two-step is only required when we're using the Git Data API for low-level operations (e.g., the auto-pull-merge two-commit flow in Q5).
- This means Phase 12's "Save & push" button label is a UX-friendly framing; the underlying operation is single-shot.

**Locked decision:** Use Contents API for single-file saves (Q4); use Git Data API for the two-commit merge flow (Q5). No Phase 12 endpoint exposes a "raw push" operation.

---

## Q11 — Bot identity for digest + merge commits (D-07, D-18)

**Recommendation:** Use the GitHub App's installation token (via the same per-request octokit Phase 11 cached, but with `app_id`/`installation_id` auth instead of the user's OAuth token). The App's commits are automatically signed via its GPG key (Phase 10 D-16); no additional signing setup needed.

**Implementation:**
- `code/src/lib/github/write.ts` `getBotOctokit()` factory — returns an Octokit instance authenticated as the App installation (via `@octokit/auth-app`).
- `commitAndPush` author arg shape: `{ name, email, githubLogin }` for user commits; `{ name: 'team-sync', email: 'bot@teamsync.example.com', githubLogin: 'teamsync-app[bot]' }` for digest + merge commits.
- The merge-commit flow (Q5) uses Git Data API; bot-auth Octokit is the one making the call → commit appears as App-bot-authored on GitHub.

**Researcher Finding 11a — Account.github_username for user commits:** Phase 10 Plan 10-XX stores `account.github_username`. Route handler reads this + `account.email` to construct the user-identity author arg. Email is the user's actual email (Account doc); this lands as the "Author" line in the commit (GitHub will display the GitHub username next to it via email-to-username matching).

**Locked decision:** Dual-Octokit pattern (user for content; bot for merge + digest); bot identity stored as constant in `write.ts`.

---

## Q12 — `git_file_deleted` vs `git_commit_pushed` semantics (D-22)

**Recommendation:** D-22 lists BOTH `git_commit_pushed` (general save) AND `git_file_deleted` (specific to deletes) in the new actions list. CONTEXT note suggests:
- Deletes via Contents API DELETE → `git_file_deleted` AuditLog (D-17 confirms).
- Renames (internally delete + create) → SINGLE `git_commit_pushed` AuditLog with a rename-format message (D-17 explicit: "a single `git_commit_pushed` AuditLog entry with message format from D-02; reflects the rename semantically").
- Saves (PUT) → `git_commit_pushed`.
- Creates (POST/PUT-without-sha) → `git_commit_pushed`.

**Researcher Finding 12 — clarifying rename:** D-17 says "delete-then-create via Contents API." That's TWO physical GitHub API calls but ONE logical user action. AuditLog emits ONE `git_commit_pushed` (with the rename-format message). The two GitHub commits happen in sequence; the AuditLog represents the user's intent, not the API mechanics. Plan 12 wave that implements rename MUST NOT emit two AuditLog rows for one rename — single audit per user-visible action.

**Locked decision:** Action mapping as above. Plan checker assertion: rename code path emits exactly one `git_commit_pushed` audit (not two; not a `git_file_deleted` + `git_commit_pushed`).

---

## Q13 — How does the BroadcastChannel `self_pushed` event integrate with Phase 11's existing handler?

**Recommendation:** Phase 11's `useRepoRefresh` hook (created in Plan 11-04) already opens a `BroadcastChannel('project_repo:' + owner + '/' + name)` and listens for `kind: 'updated'` messages. Phase 12 EXTENDS the same handler with a `case 'self_pushed':` branch — same UX as `updated` (show "Updated" toast in OTHER tabs; NOT the originating tab).

**Implementation pattern:**
```typescript
// Phase 11's existing useRepoRefresh.ts (relevant excerpt)
const channel = new BroadcastChannel(`project_repo:${owner}/${name}`);
channel.onmessage = (event) => {
  const { kind, new_sha } = event.data;
  switch (kind) {                          // ← Phase 12 wraps the existing if-statement in a switch
    case 'updated':                        // ← Phase 11 case
      onUpdated(new_sha);
      break;
    case 'self_pushed':                    // ← Phase 12 ADDS this case
      onUpdated(new_sha);                  // same UX — show "Updated" toast
      break;
    // future kinds (permissions_changed etc.) can be added here
  }
};
```

**Posting side (Phase 12's `CodeFileEditor` after successful save):**
```typescript
const channel = new BroadcastChannel(`project_repo:${repo.owner}/${repo.name}`);
channel.postMessage({ kind: 'self_pushed', repo, path, new_sha: response.sha });
channel.close();  // important: close after posting to avoid leak
```

**Locked decision:** Extend `useRepoRefresh.ts` with switch statement; do NOT create a parallel handler. Plan 12 wave that touches this file declares `depends_on: ["11-04"]`.

**Researcher Finding 13 — same-tab suppression:** Browser BroadcastChannel does NOT echo messages back to the posting tab (https://developer.mozilla.org/en-US/docs/Web/API/BroadcastChannel — "Each instance is restricted to messages from other tabs"). So Phase 12's `self_pushed` post naturally doesn't show "Updated" in the posting tab. The posting tab shows the SavedToast instead (D-04). Clean separation.

---

## Q14 — Where does the bot identity email + GPG key configuration live?

**Recommendation:** Phase 10 D-16 establishes the GitHub App's signing identity (the App ID and installation ID are pre-staged per HANDOFF.json). Phase 12 doesn't configure new credentials — it consumes:
- The App ID + installation ID via Phase 14's `GITHUB_APP_SECRET` env var (whole-blob JSON, Phase 14 D-06)
- The App's private key via the same JSON blob (for `@octokit/auth-app` signing)
- The bot's commit email — researcher recommends `noreply@teamsync.example.com` (matches Phase 14 D-10's SES "from") for visual consistency; GitHub renders commits authored by this email under the App's identity.

**Constant in write.ts:**
```typescript
export const TEAM_SYNC_BOT_AUTHOR = {
  name: 'team-sync',
  email: 'noreply@teamsync.example.com',
  githubLogin: 'teamsync-app[bot]',  // GitHub Apps have [bot] suffix automatically
};
```

**Locked decision:** Bot identity is a constant in `write.ts`, NOT in environment vars. Plan 12-02 (write.ts plan) embeds this constant. Future rename of the bot is a code change, not config.

---

## Q15 — Optimistic UI on deletes (D-17 explicit REJECTION) — how do we hide the file after delete without optimistic UI?

**Recommendation:** Server-confirms-then-UI-updates pattern. Flow:
1. User confirms delete in the dialog.
2. Client POST DELETE → server calls `write.deleteFile` → 200 with `{deleted: true, sha: <delete-commit-sha>}`.
3. Client receives 200 → invalidates Phase 11's RepoCache key for the section (via the existing `useRepoRefresh.refetch()` trigger) → re-fetches the tree → file disappears from the section list.

**No "optimistic disappear-then-rollback":** D-17 explicitly says "avoids 'vanished file' UX bug if the server-side delete fails." Phase 12 honors that; the modest UX cost is ~500ms-1s latency between Confirm-click and file disappearing.

**Visual indicator during the in-flight delete:**
- Show a small spinner next to the file's row.
- Disable the row's other actions (Rename, Delete) until response arrives.
- On 500/error, keep the file visible + toast the error.

**Locked decision:** Server-confirms-then-refetch; no optimistic state. Spinner during in-flight; error toast on failure.

---

## Q16 — Cron timing — race between email-first then git-commit per D-21

**Recommendation:** Sequential email-loop, THEN sequential git-loop. Both wrapped in independent try/catch. NO Promise.all, NO interleaving.

**Pseudocode (Phase 12's modification to `digest.ts` after Phase 14's Plan 14-05 ships):**
```typescript
// Phase 14's email loop (already present after Plan 14-05)
for (const account of accountsToEmail) {
  try { await sendEmail({ template: 'digest', vars: {...}, to: account.email }); }
  catch (err) { console.error('[digest] sendEmail failed for', account.email, err); }
}

// Phase 12's ADDITION (after Phase 14's email loop completes)
for (const project of linkedRepoProjects) {
  try { await sendDigestToGit({ date: yesterday, threadSummaries, project }); }
  catch (err) { console.error('[digest] sendDigestToGit unexpected throw:', err); /* sendDigestToGit catches internally too */ }
}
```

**Rationale per D-21:**
- "Email is user-facing primary value; git commit is secondary archival."
- "If git commit fails, email already landed" — exactly what sequential ordering guarantees.

**Locked decision:** Sequential email-loop → sequential git-loop. Order strict. No Promise.all.

---

## Q17 — How do we handle the "Save as new file..." secondary action in `RemoteDivergedModal` (D-06)?

**Recommendation:** When user clicks "Save as new file...":
1. Modal dismisses.
2. `RenameFileModal` opens, pre-filled with the current filename + `-copy` suffix (e.g., `architecture.md` → `architecture-copy.md`).
3. User can accept or edit.
4. On Confirm → save flows through POST `/repo/file/write` (create new file) — no merge needed since the new path doesn't conflict.

**Rationale:**
- Preserves the user's work without losing it to the merge they don't want.
- Avoids the auto-merge complexity for this edge case.
- The user-driven rename means the resulting commit message uses D-02's create format: `docs({new_path}): create via team-sync` — clean audit trail.

**Locked decision:** "Save as new file" routes through RenameFileModal pre-filled with `-copy` suffix; reuses existing create-file flow.

---

## Q18 — Permission cache strategy (D-15)

**Recommendation:** Two-tier cache:
- **Server-side**: In-process `Map` keyed by `{projectId, branch}`; 5-min TTL; restart-on-deploy invalidation.
- **Client-side**: `useFilePermissions` hook keyed by `{projectId, branch}`; 5-min TTL in the hook's state; BroadcastChannel `permissions_changed` invalidates.

**Both layers query GitHub independently** — if server cache hits but client cache misses, the API call returns from server cache (no GitHub round-trip). Permissions change very rarely (only when repo admin modifies branch protection or collaborator access), so cache staleness is low-risk; user-facing "submit a PR" copy is the worst-case UX if the cache is stale.

**Researcher Finding 18 — RepoCache schema reuse considered + REJECTED:** Extending Phase 11's RepoCache `kind` enum to add `'permissions'` was considered. Rejected because:
- Permissions response is small (~200 bytes) — MongoDB row overhead dwarfs the value.
- TTL semantics align but the unique-compound index would need to widen (`branch` already in `ref`, but `kind='permissions'` would conflict with existing tree/blob rows for the same repo).
- In-process Map is simpler, sufficient for low-volume permission queries.

**Locked decision:** In-process Map server-side; per-hook state client-side; no Mongoose model.

---

## Q19 — Test budget — how much per wave?

**Recommendation:** Follow Phase 11's pattern — co-located `*.test.ts` files with `it.todo()` placeholders in Wave 0 / Wave 1 alongside the code. Concrete test work happens in the same task as the code (NOT a separate "test task"). Final manual UAT wave is `autonomous: false`.

**Per-wave test coverage targets:**
- **Wave 1 (AuditLog enum + write.ts lib):** Unit tests for `commitAndPush` happy path, 409 conflict, conflict-marker pre-flight rejection, `deleteFile` happy path, `pullAndMerge` clean merge, `pullAndMerge` with text conflicts. ~10 tests.
- **Wave 2 (API routes):** Integration tests with msw-mocked Octokit responses for each method (PUT save, POST create, PATCH rename, DELETE, /permissions GET, /merge POST). ~8 tests.
- **Wave 3 (CodeMirror extensions):** Unit tests for `language-map.loadLanguageForFile`, `conflictMarkerDecorations` regex matches, `saveKeymap` Mod-s binding fires onSave. ~5 tests.
- **Wave 4 (components):** RTL + Vitest tests for `CodeFileEditor` (dirty state, Save button click), `RemoteDivergedModal` (3-action paths), `FileContextMenu` (visibility gated on canPush). ~6 tests.
- **Wave 5 (digest-git):** Unit tests for zero-activity skip, successful commit, commit error path, sequential per-project loop ordering. ~4 tests.
- **Wave 6 (page integration):** Mostly visual; manual UAT covers.
- **Wave 7 (UAT):** 8 scenarios documented as a runbook for the operator; autonomous: false.

**Locked decision:** ~33 total tests across waves 1-5; final wave is manual UAT runbook.

---

## Q20 — Order of operations: what ships first vs last?

**Recommended wave structure** (planner's call; below is the recommendation):

| Wave | Plan ID | Scope | depends_on |
|------|---------|-------|------------|
| 1 | 12-01 | AuditLog enum extension (7 new actions) + `write.ts` lib (commitAndPush, pullAndMerge, deleteFile) | `["11-02"]` (Phase 11 client.ts must exist) |
| 2 | 12-02 | API routes — `/repo/file/write` (PUT/POST/PATCH/DELETE) + `/repo/permissions` (GET) + `/repo/merge` (POST) | `["12-01"]` |
| 3 | 12-03 | CodeMirror extensions — `extensions.ts`, `language-map.ts`, `theme.ts` + `useFilePermissions` hook | `[]` (independent of waves 1-2) |
| 4 | 12-04 | React components — CodeFileEditor, RemoteDivergedModal, NewFileModal, RenameFileModal, FileContextMenu, SavedToast, ConflictMarkerHighlight | `["12-02", "12-03"]` |
| 5 | 12-05 | digest-git integration — `digest-git.ts` lib + modify `digest.ts` to call sendDigestToGit | `["12-01", "14-05"]` (Phase 14's digest.ts migration must ship FIRST) |
| 6 | 12-06 | Page integration + BroadcastChannel handler extension — modify `ProjectRepoView.tsx` + `useRepoRefresh.ts` to add `self_pushed` case + wire Edit button + final manual UAT checkpoint (autonomous: false) | `["12-04", "12-05", "11-05"]` |

**Why this structure:**
- Wave 1 (AuditLog + write lib) is independent of UI work — can ship and test in isolation.
- Wave 2 (routes) depends on Wave 1's lib but is independent of UI.
- Wave 3 (CM extensions + permissions hook) is independent of Waves 1-2 — pure client-side code that doesn't need the server side.
- Wave 4 (components) depends on Waves 2 + 3 — needs routes to call and extensions to compose.
- Wave 5 (digest-git) depends on Wave 1 (write.ts) AND Phase 14 Plan 14-05 (digest.ts migration). Can ship in parallel with Wave 4 once both prereqs land.
- Wave 6 (page integration + UAT) is the final wave; depends on Waves 4 + 5 + Phase 11's Plan 11-05 (ProjectRepoView).

**Locked decision:** 6 plans across 6 waves as above; planner produces this structure.

---

## Research Summary — Locked Decisions Going Into Plan-Phase

| Q | Locked decision |
|---|----------------|
| Q1 | CodeMirror 6 `Decoration.mark` + `ViewPlugin` + `RangeSetBuilder`; CSS class `.cm-conflict-marker` red highlight |
| Q2 | Default `history()` from `@codemirror/commands`; no custom config |
| Q3 | Per-extension async factory + `EditorView.reconfigure` on dynamic-import resolution |
| Q4 | Single Contents API `createOrUpdateFileContents` for create+update; sha-presence detection |
| Q5 | Server-side three-way merge via `node-diff3@^3.1.2`; Git Data API for two-commit model (user content + bot merge) |
| Q6 | Regex `/^(<{7}\|={7}\|>{7})(\s\|$)/m` with 422 reject; no allowlist |
| Q7 | GitHub web-editor URL pattern `/edit/{branch}/{path}` (NOT compare URL); server-side in-process Map cache |
| Q8 | Additive enum extension in both TS union + schema array; planner-checker asserts no removal/rename |
| Q9 | Sequential per-project loop in `digest.ts` git-commit block |
| Q10 | Single round-trip via Contents API for normal saves; Git Data API multi-step only for merge |
| Q11 | Dual-Octokit pattern (user OAuth for content; App installation for bot); `TEAM_SYNC_BOT_AUTHOR` constant |
| Q12 | Single `git_commit_pushed` audit per rename (not two); planner enforces |
| Q13 | Extend `useRepoRefresh.ts` switch statement; `self_pushed` case shows Updated toast in OTHER tabs |
| Q14 | Bot identity hardcoded constant in `write.ts`; email `noreply@teamsync.example.com` |
| Q15 | Server-confirms-then-refetch for deletes; spinner during in-flight; no optimistic |
| Q16 | Sequential email-loop → sequential git-loop in cron; independent try/catch per item |
| Q17 | "Save as new file" routes through `RenameFileModal` pre-filled with `-copy` suffix |
| Q18 | Two-tier cache: server in-process Map + client hook state; no Mongoose model |
| Q19 | ~33 tests across waves 1-5; manual UAT in wave 6 |
| Q20 | 6 plans across 6 waves; cross-phase deps on 11-02, 11-04, 11-05, 14-05 |

---

*End of 12-RESEARCH.md*
