# Phase 11 — Research

**Generated:** 2026-05-21
**Phase:** 11 — Repo Read Path + Conventions
**Status:** Research complete — ready for planning
**Scope:** Implementation patterns + library selections + cross-phase decisions needed to plan Phase 11 well.

> Every decision here either selects a concrete technical approach OR commits to a default the CONTEXT did not lock. CONTEXT decisions (D-01..D-19) are NOT re-litigated — only the open implementation questions are answered.

---

## Validation Architecture

Phase 11 ships behind three orthogonal correctness gates:

1. **Schema-validator tests** (Wave 1) — Mongoose schema for `RepoCache` correctly enforces uniqueness, TTL, and discriminator semantics. Tests use `MongoMemoryServer` to assert index registration + TTL behavior.
2. **GitHub-client integration tests** (Wave 2+) — `client.ts` mocked Octokit responses verify: tree fetch happy path, blob fetch happy path, 304 conditional-request behavior, 403 rate-limit error shape, header capture (`x-ratelimit-remaining`).
3. **End-to-end UAT verification (final wave, `autonomous: false`)** — On a live linked repo (the developer's own test repo), open a project → verify all section renders → toggle manual refresh → induce rate-limit via mocked headers → verify banner + countdown → modify `.team-sync.yml` to invalid YAML → verify fallback + banner → modify repo to deviate from convention → verify deviation banner appears once + dismisses forever.

---

## Q1 — CodeMirror 6: scaffold placeholder vs direct integration in Phase 11?

**Context recap:** Per CONTEXT D-05, the coding profile's `Code` and `Tests` sections show "file-tree view of `src/` (folder expansion + syntax-highlighted file viewer for individual files; uses CodeMirror 6 read-only mode from Phase 12 dep)." Phase 12 introduces CodeMirror 6 as the inline editor. The orchestrator brief asks: "(a) scaffold CodeFileTree.tsx with a 'Code viewer landing in Phase 12' placeholder, OR (b) introduce CodeMirror 6 directly in Phase 11 (it's read-only here; editor surface in Phase 12)."

### Investigation

**CodeMirror 6 install footprint (bundle cost):**

CodeMirror 6 is intentionally modular. A minimal read-only viewer needs:
- `@codemirror/state` (~12 KB gzipped)
- `@codemirror/view` (~50 KB gzipped)
- One language pack per language displayed: `@codemirror/lang-{javascript,typescript,python,go,rust}` (~15 KB each)
- `@uiw/react-codemirror` React wrapper (~6 KB)

Per-language packs are tree-shakable and only loaded when a file of that extension is opened. Initial bundle add for the read-only viewer (no language packs eagerly loaded): **~70 KB gzipped**. With JS+TS+Python eagerly loaded: **~115 KB gzipped**.

This is comparable to the existing react-markdown stack (~80 KB) — not bundle-prohibitive.

**Re-work risk if Phase 11 ships a placeholder:**

If Phase 11 ships `<div>Code viewer landing in Phase 12</div>`:
- Phase 11 plan can SKIP all CodeMirror integration work.
- Phase 12 introduces CodeMirror — Phase 12's plan must do the full read-only viewer integration in `CodeFileTree.tsx` AND the editable surface in the editor component.
- The placeholder approach defers ~2 hours of CodeMirror integration work to Phase 12.

If Phase 11 ships the read-only viewer:
- Phase 11 plan owns CodeMirror install + the `CodeFileTree.tsx` read-only viewer integration.
- Phase 12 builds the editor on top of the read-only viewer (theming + readOnly flag toggle).
- No re-work; the surface area Phase 12 adds is just `readOnly: false` + edit-state management.

### Decision

**Option B — Direct CodeMirror 6 integration in Phase 11.** Reasons:

1. **Bundle cost is acceptable** (~70-115 KB). The READ-04 5-minute cache means CodeMirror is loaded once per session per profile and stays warm.
2. **Zero re-work risk** — the Phase 11 `CodeFileTree.tsx` read-only viewer is exactly the substrate Phase 12 needs; Phase 12 adds `readOnly: false` toggle + edit/save handlers on top.
3. **D-07 visual-polish deferral applies here too** — ship a functional read-only viewer with default theme; Claude Design audit wave refines colors/typography.
4. **De-risks Phase 12** — discovering CodeMirror integration issues (e.g., Next.js 16 + React 19 compat) happens in Phase 11 with simpler read-only scope, not under Phase 12's writer-path pressure.

**Dependencies to add in Plan 11-04** (Wave 2 — render-side scaffolding):
```
@codemirror/state, @codemirror/view, @codemirror/lang-javascript,
@codemirror/lang-typescript, @codemirror/lang-python, @codemirror/lang-go,
@codemirror/lang-rust, @uiw/react-codemirror
```

Mark this decision in `CodeFileTree.tsx` plan's `<context>` block referencing `RESEARCH.md Q1` so the executor reads the rationale before installing.

**Cross-phase prereq for Phase 12 plan:** Phase 12's editor component imports + extends `CodeFileTree.tsx`'s CodeMirror integration. Phase 12 plan should not re-install or re-spec CodeMirror — Phase 11 owns the substrate.

---

## Q2 — YAML parser library: `js-yaml` vs `yaml`?

**Context recap:** `.team-sync.yml` parsing (D-09, D-10, D-11). Need a YAML parser with:
- Schema-version awareness
- Good error messages with line numbers (for D-11 banner message)
- TypeScript types
- Production-grade safety (no `js-yaml` "load" RCE issues — use `safeLoad`/`load` with `JSON_SCHEMA` only)

### Investigation

**`js-yaml` (v4.x):**
- Bundle: ~37 KB gzipped.
- Default `yaml.load()` is safe in v4+ (no longer executes constructors).
- Mature, battle-tested, used by ESLint, Webpack, npm, etc.
- Error messages include line + column.
- TypeScript types via `@types/js-yaml`.
- API: `yaml.load(content, { schema: yaml.JSON_SCHEMA })`.

**`yaml` (v2.x by eemeli):**
- Bundle: ~30 KB gzipped (smaller).
- Better structured-error API (returns `Document` with `errors` array AND optional warnings).
- TypeScript native (no `@types` needed).
- API: `YAML.parseDocument(content).errors` returns structured errors.

### Decision

**`yaml` v2.x.** Reasons:

1. **Structured error API matches D-10 semantics directly** — we need to distinguish "error" (top-level unknown key, schema_version mismatch) from "warn" (nested unknown key) and the `yaml` v2 `Document` API has a `warnings` field separate from `errors`.
2. **Smaller bundle** (30 KB vs 37 KB).
3. **TypeScript-native** — no `@types/` ceremony.
4. **Better positional error messages** — includes `linePos` for the banner D-11 wants ("Project's .team-sync.yml has errors: line 5 col 12: unknown key 'X'").

**Dependency to add in Plan 11-02:**
```
yaml@^2.0.0
```

Note: ONE codebase precedent — `js-yaml` is NOT currently in `code/package.json` deps (checked 2026-05-21); `yaml` is also not there. So this is a clean introduction either way; no conflict.

---

## Q3 — Octokit.js vs raw fetch for GitHub API?

**Context recap:** D-01 — Hybrid Trees + Contents API. CONTEXT references Octokit.js in canonical_refs.

### Investigation

**`@octokit/rest` (Octokit.js REST client):**
- Bundle: ~85 KB gzipped (heavyweight — includes ALL endpoints).
- Auto-pagination support (useful for large trees).
- Built-in conditional-request support (`If-Modified-Since` / `If-None-Match`).
- Throttling plugin (`@octokit/plugin-throttling`) handles secondary rate-limits.
- Typed responses (`@octokit/openapi-types`).
- Sub-package `@octokit/core` (smaller, ~15 KB) lets us hand-pick endpoints.

**Raw `fetch`:**
- Bundle: 0 KB (native).
- Manual header handling.
- Manual response parsing.
- No built-in retry/throttle.
- Manual typing.

### Decision

**`@octokit/rest` (full client).** Reasons:

1. **CONTEXT canonical_refs explicitly recommends Octokit.js** — sticking with the canonical choice.
2. **Conditional-request support is first-class** — `octokit.repos.getContent({ owner, repo, path, ref, headers: { 'if-none-match': etag } })` returns 304 cleanly.
3. **Rate-limit headers exposed via `response.headers`** — no manual extraction.
4. **Phase 10 callback route also uses Octokit** (Phase 10 PATTERNS.md §4: `@octokit/oauth-app` + `@octokit/rest`). Consistent client usage across PC-01 phases.
5. **Bundle cost is server-side only** — Octokit is in API route handlers, never client bundle.

**Dependencies to add in Plan 11-02 (or confirm exist from Phase 10):**
```
@octokit/rest@^21.0.0
@octokit/plugin-throttling@^9.0.0 (optional but recommended for D-03)
```

Cross-check at plan time: Phase 10's PATTERNS.md proposes `@octokit/rest` for `github-app.ts`. If Phase 10 already installed it, Plan 11-02 just imports.

---

## Q4 — gzip-compression threshold for `content_b64` blob storage?

**Context recap:** D-02 schema includes `content_b64?: string` with note "gzip-compressed if >10KB." Need to confirm or revise the threshold.

### Investigation

**MongoDB document size limit:** 16 MB hard limit per document.

**Typical markdown / code file sizes:**
- README.md: ~2-10 KB (small text).
- docs/architecture.md: ~5-30 KB.
- src/foo.ts: ~1-10 KB.
- src/big-component.tsx: up to ~50 KB.

**Gzip ratio on markdown/code:** ~3-5x compression typical.

**Sizes after base64 encoding:** Base64 adds 33% overhead. A 1 MB file → 1.33 MB base64. Within 16 MB easily.

**Threshold trade-off:**
- Below 10 KB: gzip overhead (~30 bytes header + minor CPU) outweighs gain.
- 10-100 KB: 3-5x compression worth it; CPU cost negligible.
- Above 100 KB: compression mandatory to keep total doc bytes reasonable.

### Decision

**Threshold: 10 KB raw content** (matches CONTEXT note verbatim). Implementation:

```typescript
// In cache.ts write path:
const raw = response.data.content; // GitHub Contents API returns base64
const decoded = Buffer.from(raw, 'base64');
let content_b64: string;
let compressed: boolean = false;
if (decoded.length > 10 * 1024) {
  const gz = zlib.gzipSync(decoded);
  content_b64 = gz.toString('base64');
  compressed = true;
} else {
  content_b64 = raw; // already base64 from GitHub
}
// store { content_b64, compressed } — schema needs a 'compressed: boolean' field

// In cache.ts read path:
let decoded: Buffer;
if (doc.compressed) {
  decoded = zlib.gunzipSync(Buffer.from(doc.content_b64, 'base64'));
} else {
  decoded = Buffer.from(doc.content_b64, 'base64');
}
return decoded.toString('utf-8');
```

**Schema addendum to D-02:** `compressed: boolean` field added to RepoCache schema (omitted from CONTEXT D-02 but implied by the gzip note — Plan 11-01 includes it explicitly).

**File-size cap (D-04):** 1 MB raw is the cap. Per the cap, files >1MB store first 1 MB + `truncated: true`. Combined with gzip, a 1 MB markdown file → ~200-300 KB stored. Well within MongoDB doc limits.

---

## Q5 — BroadcastChannel browser support matrix + fallback strategy?

**Context recap:** D-14 — BroadcastChannel for cross-tab signaling. CONTEXT says "gracefully no-ops on browsers that don't support it (mobile Safari pre-iOS 15 etc.)."

### Investigation

**Browser support (as of 2026-05):**
- Chrome 54+: yes
- Firefox 38+: yes
- Safari 15.4+: yes (mobile + desktop)
- Edge 79+: yes
- Mobile Safari iOS <15.4: no
- Samsung Internet 5.4+: yes

**Internal team-sync user base:** Internal tool, modern browsers expected. Mobile usage is occasional but iOS pre-15.4 is exceedingly rare in 2026.

### Decision

**Feature-detect and silent no-op.** Implementation:

```typescript
// In useRepoRefresh.ts:
useEffect(() => {
  if (typeof BroadcastChannel === 'undefined') return; // silent no-op
  const channel = new BroadcastChannel(`project_repo:${owner}/${name}`);
  channel.onmessage = (event) => { /* ... */ };
  return () => channel.close();
}, [owner, name]);
```

**No polyfill.** The localStorage-event fallback (`window.addEventListener('storage')`) is feasible but adds complexity for a single corner case (mobile Safari iOS <15.4 internal users). Per orchestrator brief on "looks reasonable, behaves correctly," skipping the polyfill is acceptable — the affected user sees background refresh in their current tab only.

---

## Q6 — Trees API: recursive flag and tree-truncation handling?

**Context recap:** D-01 — `GET /repos/{owner}/{repo}/git/trees/{tree_sha}?recursive=1`. GitHub docs note recursive responses may be truncated at 100 KB tree size OR 100,000 entries.

### Investigation

**Truncation behavior:** GitHub returns `truncated: true` in the response when the tree exceeds the limits. For team-sync's expected repo sizes (a few hundred files max for outreach + coding profiles), truncation is unlikely.

**Defensive handling:** If `truncated: true`:
- Log a warning audit (`convention_deviation_observed` with `deviation_type: 'tree_truncated'` — extend the deviation enum).
- Fall back to per-folder Contents API calls for any folder we can't see in the truncated tree.

### Decision

**Always pass `recursive=1`. Defensive: detect `truncated: true` in response, log to AuditLog, but proceed with truncated tree** — the rendering may show fewer files than the repo actually has. For Phase 11, this is acceptable since:
1. Outreach profile expected file counts: tens, not thousands.
2. Coding profile expected file counts: hundreds at most.
3. The 100 KB / 100k-entry threshold is generous.

**Future Phase 11.x trigger:** If observed `truncated: true` audits become frequent, add per-folder fallback. Defer to v2.1.

---

## Q7 — Octokit error-shape for 403 rate-limit vs 403 forbidden (other reasons)?

**Context recap:** D-03 — distinguish rate-limit-exceeded from other 403s (e.g., user lost repo access).

### Investigation

GitHub returns 403 in multiple scenarios:
- Rate-limit exceeded: response body contains `"message": "API rate limit exceeded for..."`. Headers include `x-ratelimit-remaining: 0`.
- Secondary rate-limit (abuse detection): response body contains `"message": "You have exceeded a secondary rate limit"`.
- User lost access: response body contains `"message": "Resource not accessible by personal access token"` or similar.

Octokit normalizes errors via `RequestError`: `error.status === 403`, `error.message` contains the GitHub message, `error.response.headers['x-ratelimit-remaining']` is accessible.

### Decision

**Classify 403s in `github/client.ts`:**

```typescript
try {
  const res = await octokit.git.getTree({...});
  return { entries: res.data.tree, rate_limit: { remaining: Number(res.headers['x-ratelimit-remaining']), resets_at: new Date(Number(res.headers['x-ratelimit-reset']) * 1000) }};
} catch (err) {
  if (err.status === 403) {
    const remaining = err.response?.headers['x-ratelimit-remaining'];
    if (remaining === '0' || err.message.includes('rate limit exceeded')) {
      throw new RateLimitError({ resets_at: new Date(Number(err.response.headers['x-ratelimit-reset']) * 1000) });
    }
    if (err.message.includes('secondary rate limit')) {
      throw new RateLimitError({ resets_at: new Date(Date.now() + 60_000) }); // secondary = retry after 1 min default
    }
    // Else: actual forbidden — not rate limited
    throw new ForbiddenError(err.message);
  }
  if (err.status === 404) throw new NotFoundError(err.message);
  if (err.status === 304) return { not_modified: true };
  throw err;
}
```

`RateLimitError`, `ForbiddenError`, `NotFoundError` are custom error classes exported from `client.ts`.

---

## Q8 — Throttle of `github_rate_limit_reached` audit emission?

**Context recap:** D-03 — every rate-limit event triggers audit. Naïve: emit one per blocked request (could be hundreds per hour-bucket).

### Decision

**Throttle to one audit per hour-bucket per `${owner}/${name}`.** Implementation:

```typescript
// In cache.ts:
const rateLimitAuditEmitted = new Set<string>(); // module-scope; reset per process restart

function shouldEmitRateLimitAudit(owner: string, name: string, resets_at: Date): boolean {
  const hourBucket = `${owner}/${name}:${Math.floor(resets_at.getTime() / 3_600_000)}`;
  if (rateLimitAuditEmitted.has(hourBucket)) return false;
  rateLimitAuditEmitted.add(hourBucket);
  return true;
}
```

App Runner restart clears the Set (acceptable — rate-limit incidents survive a restart only rarely; and audit + console.log emits at most one per restart per bucket).

---

## Q9 — Cross-phase: AuditLog action enum extension prereq

**Findings:** Per CONTEXT D-17 and orchestrator brief: 4 new actions to add to `code/src/models/AuditLog.ts` (created in Phase 10 Plan 10-01).

**New action values:**
- `convention_deviation_observed`
- `team_sync_yml_invalid`
- `team_sync_yml_unknown_key`
- `github_rate_limit_reached`

**Plan reference:** Plan 11-01 (Wave 1 schema) extends the AuditLog enum + adds the optional fields (`deviation_type`, `expected`, `actual`, `rate_limit_resets_at`, `yml_error_message`). Every plan that emits these actions declares Plan 11-01 as a prereq via `depends_on: [11-01]`.

**Compatibility:** Existing Phase 10 AuditLog docs (with the 8 original actions) continue to pass schema validation after the enum is widened. No data migration needed.

---

## Q10 — Phase 12 forward-compat: does `CodeFileTree.tsx` ship with `readOnly: true` or is the prop deferred?

**Decision:** `CodeFileTree.tsx` is built read-only in Phase 11 — no `editable` prop exposed. Phase 12's editor is a SEPARATE component (`CodeFileEditor.tsx`) that wraps the same CodeMirror primitives but provides the writable surface. This:
- Keeps Phase 11 simple (no toggle logic).
- Lets Phase 12 own the editor's full feature set (save, conflict-resolution, etc.) without retrofitting Phase 11's component.
- Mirrors the React pattern of separate read-only / editable variants.

**Cross-phase note for Phase 12 plan:** Phase 12 reuses Phase 11's CodeMirror extension imports (theme, lang packs) — should not re-install.

---

## Q11 — Existing v1 project page (`/projects/[id]`) branching strategy?

**Context recap:** Code Context section: "branch on `project.github_repos.length === 0` (v1 mode, current rendering) vs `length === 1` (v2 mode, Phase 11 rendering)."

### Decision

**Server-side branch in `code/src/app/projects/[id]/page.tsx`.** After fetching `project`:

```typescript
if (project.github_repos && project.github_repos.length === 1) {
  // v2 mode — fetch structure via API + render ProjectRepoView
} else {
  // v1 mode — existing ProjectDetailClient render unchanged
}
```

No `renderProjectByMode()` helper function — the branch is a single `if`. Simpler. The pattern matches Phase 10's existing v1/v2-aware route handlers.

**`ProjectRepoView.tsx`** (new client component, Plan 11-05) is the v2-mode top-level orchestrator. It wraps the section list, banners, footer, manual refresh button, and mounts `useRepoRefresh`.

---

## Q12 — `.team-sync.yml` fetch path: dedicated endpoint or inline in structure endpoint?

**Decision:** **Inline in `/api/projects/[id]/repo/structure`** — single trip. The structure endpoint fetches the tree, sees `.team-sync.yml` in the tree, fetches the blob, parses it, applies overrides, and returns the final section list. Faster than two client round-trips.

Per CONTEXT D-12: `.team-sync.yml` "is fetched on every page-view via Trees API listing (cheap — one entry in the tree response). Parsed once per render."

---

## Q13 — Deviation banner state — server-side or client-side dismissal flag?

**Context recap:** D-19 — one-time-dismissible per-user-per-project banner. Orchestrator brief: "localStorage `teamsync.deviation_banner_dismissed.${project_id}` so it stays dismissed across reloads."

### Decision

**Client-side localStorage only.** Reasons:
- Per-user, per-browser dismissal is the typical UX.
- No server-side dismissal table needed (avoids new Mongoose model + endpoint).
- Cross-device "I dismissed it once on my laptop and it should stay dismissed on my phone" is NOT a requirement — local dismissal is fine.
- Per CONTEXT D-19: "dismissed forever once clicked" applies per-browser; that's good enough.

**Implementation in `ConventionDeviationBanner.tsx`:**

```typescript
'use client';
export function ConventionDeviationBanner({ project_id, profile, deviation_count }) {
  const [dismissed, setDismissed] = useState(true); // start hidden until we check localStorage
  useEffect(() => {
    const flag = localStorage.getItem(`teamsync.deviation_banner_dismissed.${project_id}`);
    if (!flag) setDismissed(false);
  }, [project_id]);
  const onDismiss = () => {
    localStorage.setItem(`teamsync.deviation_banner_dismissed.${project_id}`, '1');
    setDismissed(true);
  };
  if (dismissed) return null;
  return <div>... View structure analysis → ... [×]</div>;
}
```

**Link target `/projects/[id]/structure`:** per orchestrator brief, ship banner WITHOUT functional target. Page (Plan 11-05) shows a "Coming soon" placeholder. Future Phase 11.x triggered todo will fill in the actual audit page.

---

## Q14 — File-extension allowlist (D-04): centralized constant?

**Decision:** Centralize the allowlist in `code/src/lib/github/profile-schemas.ts` as a const:

```typescript
export const ALLOWED_FILE_EXTENSIONS = [
  '.md', '.txt', '.json', '.yml', '.yaml',
  '.js', '.ts', '.tsx', '.jsx', '.py', '.go', '.rs', '.rb',
  '.css', '.scss', '.html',
] as const;

export function isAllowedFile(path: string): boolean {
  const ext = path.toLowerCase().match(/\.[a-z0-9]+$/)?.[0];
  return ext ? (ALLOWED_FILE_EXTENSIONS as readonly string[]).includes(ext) : false;
}
```

Used by:
- `/api/projects/[id]/repo/file` route handler — 415 for disallowed extensions.
- `conventions.ts` `buildSectionsFromProfile` — filter out disallowed files from section file lists.
- `RateLimitBanner` (not applicable).

---

## Q15 — Last-fetched footer time formatting (D-15)?

**Decision:** Client-side relative-time formatting in JS — no external lib (date-fns / dayjs / luxon). The existing v1 codebase formats relative times inline (e.g., "2m ago") via small inline helpers — match that pattern.

```typescript
function formatRelative(fetched_at: Date): string {
  const ms = Date.now() - fetched_at.getTime();
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return fetched_at.toISOString().slice(0, 10); // fall back to date
}
```

Hover tooltip: full ISO timestamp + source SHA via `title={...}` attribute.

---

## Q16 — Convention-deviation audit emission throttle?

**Context recap:** D-17 telemetry. Naïve emission would write an audit per file per page-view — could spike write volume.

### Decision

**Emit once per `(repo_owner, repo_name, deviation_type, actual)` tuple per hour-bucket.** Same throttle pattern as Q8 rate-limit audits:

```typescript
const deviationAuditEmitted = new Set<string>();

function shouldEmitDeviationAudit(owner, name, deviation_type, actual): boolean {
  const key = `${owner}/${name}:${deviation_type}:${actual}:${Math.floor(Date.now() / 3_600_000)}`;
  if (deviationAuditEmitted.has(key)) return false;
  deviationAuditEmitted.add(key);
  return true;
}
```

Telemetry remains useful (distinct deviation types captured) without write-amplifying.

---

## Q17 — Server-side render vs client-side render for repo sections?

**Decision:** **Cache-first server-side render** with skeleton loaders on cold cache. Per CONTEXT D-13:

> "On page view: server reads from RepoCache (cache may be expired); renders project page immediately (no blocking on GitHub fetch). Cold cache (first view ever) → server-side blocking fetch with skeleton loaders; subsequent views non-blocking."

Implementation:
- `app/projects/[id]/page.tsx` (server component) calls `getOrFetchTree` with `force_bypass: false`.
- If cache exists (even expired) → return immediately with `source: 'cache_hit'` or `source: 'cache_stale_rate_limited'`.
- If no cache row exists (cold) → block on GitHub fetch (`source: 'cache_miss_fetched'`). Render skeleton loaders while waiting.
- Client `useRepoRefresh` hook handles background refresh + toast.

---

## Q18 — Error-boundary placement?

**Decision:** No new Error Boundaries added in Phase 11. The Next.js 16 default error boundary at the route level catches uncaught server-component errors. For client-side render failures in `ContactsGrid` / `CodeFileTree` / etc., a render error means a single section fails — the page still works for other sections. This is acceptable for v2.0 functional-correctness scope per D-07.

If Phase 11 audit (`/gsd:ui-phase 11`) calls for per-section error boundaries later, add them then.

---

## Key cross-phase decisions summary

| Decision | Choice | Affects |
|---|---|---|
| Q1: CodeMirror 6 timing | Direct integration in Phase 11 (Option B) | Plan 11-04; Phase 12 substrate |
| Q2: YAML parser | `yaml` v2.x (eemeli) | Plan 11-02 deps |
| Q3: GitHub client | `@octokit/rest` (matches Phase 10) | Plan 11-02 deps |
| Q4: gzip threshold | 10 KB raw content; add `compressed` field to RepoCache schema | Plan 11-01 schema |
| Q5: BroadcastChannel fallback | Feature-detect + silent no-op, no polyfill | Plan 11-04 hook |
| Q6: Trees API truncation | `recursive=1`, log audit on truncation, proceed with truncated tree | Plan 11-03 route |
| Q7: 403 error classification | `RateLimitError` / `ForbiddenError` / `NotFoundError` custom classes | Plan 11-02 client lib |
| Q8: Rate-limit audit throttle | One per hour-bucket per repo | Plan 11-02 cache lib |
| Q9: AuditLog enum extension | Plan 11-01 extends; all emitters declare 11-01 as prereq | Plan 11-01 + 11-02 + 11-03 |
| Q10: CodeFileTree readOnly | Phase 11 ships read-only only; Phase 12 separate editor component | Phase 12 forward |
| Q11: v1/v2 branch | Server-side `if` in `app/projects/[id]/page.tsx`, no helper fn | Plan 11-05 |
| Q12: yml fetch path | Inline in `/structure` endpoint, single trip | Plan 11-03 |
| Q13: Deviation dismissal | Client-side localStorage only; no server-side state | Plan 11-04 banner |
| Q14: File extension allowlist | Centralized const in `profile-schemas.ts` | Plan 11-02 |
| Q15: Last-fetched footer | Client-side relative-time helper, no external lib | Plan 11-05 |
| Q16: Deviation audit throttle | One per `(repo, type, actual)` per hour-bucket | Plan 11-02 |
| Q17: SSR vs CSR for sections | Cache-first SSR + skeleton on cold cache | Plan 11-05 |
| Q18: Error boundaries | None added; Next.js default suffices | N/A |

---

## RESEARCH COMPLETE
