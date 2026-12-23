# Phase 19: PC-06 Wikilinks + Backlinks — Pattern Map

**Mapped:** 2026-05-26
**Files analyzed:** 16 new + 5 modified = 21 files
**Analogs found:** 21 / 21 (every file has at least one strong analog in the team-sync codebase)

---

## File Classification

### NEW files

| New File | Role | Data Flow | Closest Analog | Match Quality |
|---|---|---|---|---|
| `code/src/lib/wikilink/parse.ts` | `[[...]]` tokenizer (pure) | transform (pure) | `code/src/lib/parseMarkdown.ts` (line/regex tokenizer, pure) | exact (same role: pure string→structured-tokens parser, regex-driven, no IO) |
| `code/src/lib/wikilink/resolve.ts` | filename-match resolver (pure) | transform (pure) | `code/src/lib/github/profile-schemas.ts` `isAllowedFile` + basename helpers | role-match (pure path/basename classification over tree entries) |
| `code/src/lib/wikilink/index-builder.ts` | tree-wide `.md` scan + incremental diff | read-through + transform | `code/src/lib/github/cache.ts` `getOrFetchTree`/`getOrFetchBlob` consumers + `conventions.detectFrontmatterDeviations` (walks `.md` files via a fetchFile closure) | exact (detectFrontmatterDeviations already walks `.md` blobs via injected fetch — same scan loop) |
| `code/src/lib/wikilink/index-cache.ts` | read-through index access + freshness | read-through cache | `code/src/lib/github/cache.ts` (`getOrFetch*` peek→build→upsert) | exact (same peek-TTL/sha → build → upsert single-doc pattern) |
| `code/src/lib/wikilink/remark-wikilink.ts` | react-markdown remark transformer | AST transform | (no in-repo remark plugin yet) — closest is the `mdComponents` factory in `MarkdownRenderer.tsx` | partial (new pattern; render-integration sibling to existing components map) |
| `code/src/models/WikilinkIndex.ts` | per-`{repo,ref}` index doc | persistence | `code/src/models/RepoCache.ts` | exact (single-doc-per-compound-key, source_sha, built_at, mixed-payload maps) |
| `code/src/app/api/projects/[id]/wikilinks/backlinks/route.ts` | GET backlinks for a path | request-response | `code/src/app/api/projects/[id]/repo/file/route.ts` (GET ?path= + validate + lib-gate) | exact (same `withAuth` + path-param validate + lib call + shape) |
| `code/src/app/api/projects/[id]/wikilinks/resolve/route.ts` | GET resolve a target | request-response | `code/src/app/api/projects/[id]/repo/file/route.ts` | exact (query-param GET + lib-gate) |
| `code/src/app/api/projects/[id]/wikilinks/rebuild/route.ts` | POST full rebuild | request-response | `code/src/app/api/projects/[id]/repo/refresh/route.ts` (force path) | exact (force-bypass POST + lib call + structured result) |
| `code/src/app/api/projects/[id]/obsidian-mode/route.ts` | PATCH mode / POST write-gitignore | request-response | `code/src/app/api/projects/[id]/repo/file/write/route.ts` (multi-method + commitAndPush) | role-match (mode PATCH = simple field update; write-gitignore = commitAndPush flow) |
| `code/src/components/wikilink/DisambiguationPicker.tsx` | ambiguous-link modal picker | event-driven (select) | `code/src/components/inbox/EstimatePicker.tsx` / `ClassificationPicker.tsx` | role-match (small controlled picker → callback) |
| `code/src/components/wikilink/BacklinksPanel.tsx` | "Linked from N" list | display (fetch list) | `code/src/components/repo/InteractionsTimeline.tsx` (fetches + lists items with snippets) | exact (fetch-list-render with per-item path + snippet) |
| `code/src/components/wikilink/ContextFilesPanel.tsx` | dual-syntax resolved list | display (resolve + list) | `code/src/components/inbox/InboxItemDetail.tsx` sidebar region + `InteractionsTimeline` | role-match (resolved-path list with open-into-file action) |
| `code/src/hooks/useWikilinkResolver.ts` | fetch + memoize basename index / resolve | data hook | `code/src/hooks/useRepoRefresh.ts` / `useInboxIssues.ts` | role-match (client data-fetch hook with memo + dedup) |
| `code/src/lib/wikilink/parse.test.ts` / `resolve.test.ts` / `index-builder.test.ts` / `remark-wikilink.test.ts` | unit tests | test | `code/src/lib/inbox/frontmatter.test.ts` (vitest, pure-fn coverage) | exact |

### MODIFIED files

| Modified File | Modification Type | Current Extension Point |
|---|---|---|
| `code/src/components/MarkdownRenderer.tsx` | Add `remarkWikilink` to `remarkPlugins`; extend `components.a` to detect `data-wikilink` | `renderMarkdown` (lines 197-207) sets `remarkPlugins={[remarkGfm, remarkBreaks]}`; `mdComponents` `a({href, children})` (lines 152-163) is the link renderer. Add the wikilink branch there. |
| `code/src/models/Project.ts` | Add `obsidian_commit_mode: 'gitignored' \| 'committed'` field (default `'gitignored'`) | Interface lines 32-52 (after `inbox_permission_mode` line 51); schema after `inbox_permission_mode` schema entry. Mirrors the Phase 17 additive-field precedent exactly. |
| `code/src/models/AuditLog.ts` | Append ~3 new actions (`wikilink_index_built`, `wikilink_index_oversized`, `obsidian_gitignore_written`) | Union + `AUDIT_LOG_ACTIONS` array (Phase 17 appended at the end; Phase 19 appends after). Additive-only. |
| `code/src/app/api/projects/[id]/repo/structure/route.ts` | Insert non-fatal `ensureIndexFresh(...)` after `detectDeviations`/`emitDeviationAudits` (≈ line 362) | `tree.sha`, `default_branch`, `account_id`, `user` all in scope; wrap in try/catch (mirror `emitDeviationAudits` best-effort). |
| `code/src/app/api/projects/[id]/repo/refresh/route.ts` | Insert non-fatal `ensureIndexFresh(...)` after the `updated` computation (≈ line 116) | Same in-scope vars; same best-effort wrap. |
| `code/src/components/inbox/InboxItemDetail.tsx` | Mount `<ContextFilesPanel>` + `<BacklinksPanel>` BELOW EstimatePicker/SubIssueRollup (AUGMENT, LM5) | The `void owner; void name; void default_branch;` stub (lines 85-87) is the reserved wiring point — Phase 19 now consumes those props for the real render. Sidebar region. |

---

## Pattern Assignments

### `code/src/lib/wikilink/parse.ts` (tokenizer)

**Analog:** `code/src/lib/parseMarkdown.ts`

**Why:** `parseMarkdown.ts` is the codebase's reference pure regex/line tokenizer (string in → structured fields out, no IO, fully unit-tested). The wikilink tokenizer follows the same shape: a single regex (`/(!?)\[\[...\]\]/g`), a typed token array out, exhaustive vitest coverage. **Server-safe** — NO `react-markdown`/remark import (so it is usable by the server-side index builder without dragging ESM into the esbuild bundle — Phase 19 RESEARCH Pitfall 7).

**Convention:** same export style as `parseMarkdown` (`export interface` + `export function`). Tests mirror `frontmatter.test.ts` (vitest, one `it()` per grammar case: bare, alias, heading, embed, multiple-per-line, code-fence-string-noop-at-tokenizer-level).

---

### `code/src/lib/wikilink/resolve.ts` (filename-match resolver)

**Analog:** `code/src/lib/github/profile-schemas.ts` (`isAllowedFile` + path helpers)

**Why:** Same family — pure functions classifying repo paths. `buildBasenameIndex(mdPaths)` + `resolveWikilink(target, idx)` mirror the allowlist/path-helper style. No IO; the tree entry list is passed in (caller already has it from `getOrFetchTree`).

**Convention:** case-insensitive basename + exact-path keys; return a discriminated union `{ kind: 'resolved'|'unresolved'|'ambiguous' }`. Skip `.obsidian/` paths at index-build time (WIKI-08).

---

### `code/src/lib/wikilink/index-builder.ts` (scan + incremental diff)

**Analog:** `code/src/lib/github/conventions.ts` `detectFrontmatterDeviations` + `code/src/lib/github/cache.ts` consumers

**Why:** `detectFrontmatterDeviations` ALREADY walks `.md` blobs via an injected `fetchFile(path)` closure (structure/route.ts lines 331-351) — the exact scan loop the index builder needs. The builder injects the same `getOrFetchBlob`-backed fetch closure, tokenizes each `.md` with `parseWikilinks`, and assembles forward+reverse maps. Incremental diff uses a `{path: sha}` map (analogous to RepoCache's per-entry sha) to re-scan only changed entries.

**Pattern excerpt (analog — structure/route.ts 331-351):**
```typescript
const fmDevs = await detectFrontmatterDeviations({
  classification, tree_entries: tree.entries,
  fetchFile: async (path) => {
    const blob = await withFreshToken(user, async (token) =>
      getOrFetchBlob({ encryptedToken: encryptToken(token), account_id, owner, name, path, ref: default_branch }));
    return blob.content;
  },
});
```

**Phase 19 builder** uses the identical `fetchFile` closure shape; filters `tree.entries` to `.md` blobs not under `.obsidian/`; diffs each entry sha vs `prevIndex.entrySha[path]`.

**Size guard (OPEN-4):** before upsert, if serialized index > ~12 MB → emit `wikilink_index_oversized` audit + truncated store.

---

### `code/src/lib/wikilink/index-cache.ts` (read-through index)

**Analog:** `code/src/lib/github/cache.ts` (`getOrFetchTree` peek→build→upsert)

**Why:** Same read-through discipline: `findOne({repo_owner, repo_name, ref})`; if `source_sha === currentSha` return it; else `buildIndex(...)` + upsert. `ensureIndexFresh({...currentSha})` is the freshness entry point called by the read-path hooks + the backlinks route (self-healing). Best-effort error handling mirrors the cache lib's serve-stale discipline.

**Audit throttle:** reuse the module-scope `Set` once-per-`(repo, hour-bucket)` pattern from `cache.ts` lines 73-77 for `wikilink_index_built`.

---

### `code/src/lib/wikilink/remark-wikilink.ts` (transformer)

**Analog:** none in-repo (first remark plugin). Closest sibling: the `mdComponents` factory in `MarkdownRenderer.tsx`.

**Why partial:** No prior in-repo remark transformer. Authored fresh per RESEARCH Pattern 2 (manual mdast walk; skip `code`/`inlineCode` nodes; replace `text` nodes containing tokens with interleaved `text` + link-shaped nodes carrying `data.hName='a'` + `data.hProperties['data-wikilink']`). CLIENT-side only (imported by `MarkdownRenderer`, which is `'use client'`). Tests assert the produced hast properties for resolved/unresolved/ambiguous/embed/code-fence cases.

**Convention to maintain:** zero new package — manual recursive tree walk (do NOT import `unist-util-visit` as a new direct dep, RESEARCH Standard Stack note).

---

### `code/src/models/WikilinkIndex.ts`

**Analog:** `code/src/models/RepoCache.ts`

**Why:** exact structural twin — compound unique key (`{repo_owner, repo_name, ref}`), `source_sha`, `built_at`, `expires_at` (optional TTL), plus the payload maps (`forward: {source: [targets]}`, `reverse: {target: [sources]}`, `entry_sha: {path: sha}`) as `Schema.Types.Mixed`. Mirror the `mongoose.models.X ?? mongoose.model(...)` guard + unique index pattern (RepoCache.ts 76-104).

**Schema sketch:**
```typescript
WikilinkIndexSchema.index({ repo_owner: 1, repo_name: 1, ref: 1 }, { unique: true });
// source_sha: string (tree sha at last build); built_at: Date;
// forward / reverse / entry_sha: Schema.Types.Mixed; oversized?: boolean
```

---

### `code/src/app/api/projects/[id]/wikilinks/backlinks/route.ts`

**Analog:** `code/src/app/api/projects/[id]/repo/file/route.ts`

**Why:** exact shape — `withAuth` + `?path=` query-param validate (+ path-traversal guard) + project v2-mode check + lib call (`ensureIndexFresh` then read `reverse[path]`) + structured JSON. Reuse the path-validation block (file/route.ts 54-66) verbatim.

**Response:** `{ backlinks: [{ source_path, snippet }], built_at, source_sha }`.

---

### `code/src/app/api/projects/[id]/wikilinks/resolve/route.ts`

**Analog:** `code/src/app/api/projects/[id]/repo/file/route.ts`

**Why:** query-param GET (`?target=`) + lib-gate. Returns `{ kind, path?, paths? }` from `resolveWikilink` against the current tree's basename index (built from `getOrFetchTree`). Used by the client renderer/picker.

---

### `code/src/app/api/projects/[id]/wikilinks/rebuild/route.ts`

**Analog:** `code/src/app/api/projects/[id]/repo/refresh/route.ts` (force branch)

**Why:** POST that forces a full rebuild (ignores `prevIndex`). Mirrors refresh's `force_bypass` semantics. Returns `{ rebuilt: true, source_sha, file_count, edge_count }`. May emit `wikilink_index_built`.

---

### `code/src/app/api/projects/[id]/obsidian-mode/route.ts`

**Analog:** `code/src/app/api/projects/[id]/repo/file/write/route.ts` (multi-method + commitAndPush) + `code/src/app/api/projects/[id]/route.ts` (simple field update)

**Why:** PATCH = update `Project.obsidian_commit_mode` (simple field write, analog: the project update route). POST `{action:'write_gitignore'}` = read `.gitignore` via `getOrFetchBlob`, append `.obsidian/` if absent, `commitAndPush` (LM8 user-OAuth, analog: write/route.ts). Emits `obsidian_gitignore_written` on the commit path. NO auto-commit elsewhere (OPEN-5).

---

### `code/src/components/wikilink/BacklinksPanel.tsx`

**Analog:** `code/src/components/repo/InteractionsTimeline.tsx`

**Why:** fetch-then-list-with-snippets shape. `InteractionsTimeline` fetches paths + renders per-item cards; BacklinksPanel fetches `/wikilinks/backlinks?path=` + renders "Linked from N" with each `source_path` + context snippet, each row opening the file view. Same dark-palette chrome (Convention S10 below).

---

### `code/src/components/wikilink/ContextFilesPanel.tsx`

**Analog:** `code/src/components/inbox/InboxItemDetail.tsx` sidebar region + `InteractionsTimeline`

**Why:** renders the dual-syntax `context_files` list. Each entry resolved via `useWikilinkResolver` (path passthrough or `[[wikilink]]` resolve): resolved → link; unresolved → muted/broken; ambiguous → opens `DisambiguationPicker`. Mounted in the InboxItemDetail sidebar (the `void owner/name/default_branch` reserved wiring point) — AUGMENT below existing chrome (LM5).

---

### `code/src/components/wikilink/DisambiguationPicker.tsx`

**Analog:** `code/src/components/inbox/EstimatePicker.tsx` / `ClassificationPicker.tsx`

**Why:** small controlled picker — receives `paths[]`, renders a modal/popover list, calls back with the chosen path. Same picker UX family + dark palette.

---

### `code/src/hooks/useWikilinkResolver.ts`

**Analog:** `code/src/hooks/useRepoRefresh.ts` / `useInboxIssues.ts`

**Why:** client data hook — fetches the resolve/basename data for the current project + memoizes a `resolve(target)` closure used by the remark transformer config + the panels. Same StrictMode-dedup discipline as `useRepoRefresh`.

---

## Modified File Excerpts (Current State at Extension Point)

### `code/src/components/MarkdownRenderer.tsx` (extension point)

`renderMarkdown` (lines 197-207):
```typescript
function renderMarkdown(content: string, onImageClick?: (src: string) => void) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkBreaks]}              // ← add remarkWikilink(opts)
      rehypePlugins={[rehypeRaw, [rehypeSanitize, sanitizeSchema]]}
      components={mdComponents(onImageClick)}                 // ← components.a gains data-wikilink branch
    >
      {content}
    </ReactMarkdown>
  );
}
```
`components.a` (lines 152-163) is the link renderer; add: if `data-wikilink` present → render in-app link (resolved class) / broken-link class / ambiguous click → picker. **Resolution data is threaded via the `resolve` closure passed into `remarkWikilink` at render time** (from `useWikilinkResolver`), so `MarkdownRenderer` gains an optional `resolveWikilink` prop. Default (no prop) = wikilink rendering OFF (back-compat for the many existing callers — only the v2 file view + InboxItemDetail pass the resolver).

### `code/src/models/Project.ts` (extension point)

Interface (after line 51 `inbox_permission_mode`):
```typescript
// Phase 19 (PC-06 WIKI-08): .obsidian/ commit handling; default 'gitignored'.
obsidian_commit_mode: 'gitignored' | 'committed';
```
Schema (after the `inbox_permission_mode` schema entry):
```typescript
obsidian_commit_mode: {
  type: String, enum: ['gitignored', 'committed'], default: 'gitignored',
},
```

### `code/src/models/AuditLog.ts` (extension point)

Append after the Phase 17 block in BOTH the union and `AUDIT_LOG_ACTIONS`:
```typescript
// --- Phase 19 additions (Plan 19-01 per WIKI-04..08) ---
| 'wikilink_index_built'
| 'wikilink_index_oversized'
| 'obsidian_gitignore_written'
```

### `code/src/app/api/projects/[id]/repo/structure/route.ts` (extension point)

After `emitDeviationAudits` (≈ line 362, before the `return NextResponse.json`):
```typescript
// Phase 19 WIKI-05: keep the wikilink index fresh on page-view fetch.
// Best-effort — MUST NOT break the read path on failure.
try {
  await ensureIndexFresh({ owner, name, ref: default_branch, account: user, currentSha: tree.sha });
} catch (e) { console.error('[19] wikilink index refresh failed (non-fatal)', e); }
```

### `code/src/app/api/projects/[id]/repo/refresh/route.ts` (extension point)

After the `updated` computation (≈ line 116, before `return`): same best-effort `ensureIndexFresh` call (vars in scope: `owner`, `name`, `default_branch`, `user`, `tree.sha`).

### `code/src/components/inbox/InboxItemDetail.tsx` (extension point)

Lines 85-87 stub:
```typescript
void owner; void name; void default_branch;  // ← Phase 19 consumes these
```
Phase 19 passes `owner/name/default_branch/project_id` into `<ContextFilesPanel>` + `<BacklinksPanel>` mounted in the sidebar BELOW EstimatePicker + SubIssueRollup (AUGMENT, LM5 — no existing element removed/moved).

---

## Shared Patterns (cross-cutting)

### S1: lib-gate (every route reads GitHub via `@/lib/github/cache`)
**Source:** Phase 11 `cache.ts` + every `/repo/**` route. **Apply to:** all Phase 19 routes — the index builder consumes `getOrFetchTree`/`getOrFetchBlob`; routes never call Octokit directly.

### S2: withFreshToken wrap on every GitHub call
**Source:** `github-app.ts` 338-388. **Apply to:** the `fetchFile` closure in the index builder + the `.gitignore` `commitAndPush` (LM8).

### S3: withAuth on every API route
**Source:** `lib/auth.ts` 20-71. **Apply to:** backlinks / resolve / rebuild / obsidian-mode routes.

### S4: v2-mode + path-traversal validation
**Source:** `repo/file/route.ts` 54-87 (path guard) + structure/route.ts 104-117 (v2-mode + token check). **Apply to:** backlinks (`?path=`) + resolve (`?target=`) routes.

### S5: recordAudit on state-changing ops (never throws)
**Source:** `lib/audit.ts` 109-144. **Apply to:** `wikilink_index_built`, `wikilink_index_oversized` (builder), `obsidian_gitignore_written` (commit path).

### S6: best-effort non-fatal enhancement in the hot read path
**Source:** `structure/route.ts` `emitDeviationAudits` + the yml-audit try/catch + dedup maps. **Apply to:** `ensureIndexFresh` in `/structure` + `/refresh` — wrap in try/catch, log, continue.

### S7: single-doc-per-compound-key Mongo cache + TTL/sha freshness
**Source:** `RepoCache.ts` + `cache.ts`. **Apply to:** `WikilinkIndex` model + `index-cache.ts`.

### S8: additive mongoose field with default (no migration)
**Source:** Phase 17 `Project.inbox_permission_mode` (Project.ts 50-51, schema). **Apply to:** `obsidian_commit_mode` (identical shape).

### S9: client data hook with StrictMode dedup
**Source:** `hooks/useRepoRefresh.ts`. **Apply to:** `useWikilinkResolver`.

### S10: visual chrome (dark palette + uppercase tracking-widest + inline-style hybrid)
**Source:** throughout `components/**`; colors `#EFECE7`/`#A39C8F`/`#121212`/`#232323`/`#2E2E2E`/`#1C1C1C`. **Apply to:** BacklinksPanel, ContextFilesPanel, DisambiguationPicker, ObsidianToggle. Wikilink link style: resolved = standard link color `#EFECE7` underline; broken/unresolved = muted `#A39C8F` dashed-underline.

---

## No Analog Found

| File | Role | Notes |
|---|---|---|
| `code/src/lib/wikilink/remark-wikilink.ts` | react-markdown remark transformer | First in-repo remark plugin. Authored fresh per RESEARCH Pattern 2 (manual mdast walk, zero new package). Tests assert produced hast properties. |

All other files have strong-or-exact analogs above.

---

## Metadata

**Analog search scope:** `code/src/lib/**`, `code/src/lib/github/**`, `code/src/lib/inbox/**`, `code/src/app/api/projects/[id]/**`, `code/src/components/**` (esp. `repo/**`, `inbox/**`), `code/src/models/**`, `code/src/hooks/**`.

**Files read (verification basis):** `MarkdownRenderer.tsx` (full), `parseMarkdown.ts` (full), `lib/inbox/frontmatter.ts` (full), `models/RepoCache.ts` (full), `lib/github/cache.ts` (1-120), `repo/structure/route.ts` (full), `repo/refresh/route.ts` (full), `repo/file/route.ts` (full), `inbox/InboxItemDetail.tsx` (1-208), `inbox/[issueNumber]/context-files/route.ts` (full), `models/Project.ts` (32-151), `code/package.json` (full).

**Key library confirmations:** ✅ react-markdown v10 + remark-gfm/remark-breaks + rehype-raw/rehype-sanitize installed; ✅ no wikilink/remark-wiki-link package (hand-roll, LM4); ✅ `yaml` v2.9 (Phase 17 frontmatter); ✅ RepoCache + getOrFetch* scan substrate; ✅ `inbox_permission_mode` additive-field precedent.

**Pattern extraction date:** 2026-05-26
