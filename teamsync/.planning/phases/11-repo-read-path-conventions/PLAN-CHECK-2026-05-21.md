# Phase 11 — Independent Plan-Check (2026-05-21)

**Reviewer:** Independent `gsd-plan-checker` (fresh context, spawned post-inline-orchestrator)
**Phase:** 11 — Repo Read Path + Conventions (PC-01 middle)
**Artifacts reviewed:** 11-CONTEXT.md (19 D-decisions), 11-RESEARCH.md, 11-PATTERNS.md, 11-DISCUSSION-LOG.md, 11-01 through 11-05 PLAN.md (5 plans, ~28 tasks)
**Note:** Findings persisted by parent orchestrator from agent's verbatim response (agent's system instructions blocked direct write).

---

## Verdict: **PASS-WITH-NOTES**

**Findings:** 2 HIGH / 5 MEDIUM / 4 LOW

All 19 locked decisions are referenced. No deferred ideas leak into plans. Issues are quality / cross-phase integration defects, not coverage gaps.

---

## Goal-Backward: Decision → Plan Task Coverage

| Decision | Plan(s) | Covered? |
|---|---|---|
| D-01 Hybrid Trees + Contents API | 11-02 T3 | YES |
| D-02 RepoCache schema + TTL | 11-01 T1 | YES |
| D-03 Serve-stale-on-rate-limit + banner | 11-02 T4, 11-04 T6, 11-05 T2 | YES |
| D-04 File-size cap + extension allowlist | 11-02 T2/T4, 11-03 T2 | YES |
| D-05 Coding profile spec | 11-02 T2, 11-04 T5 | YES |
| D-06 Outreach profile spec | 11-02 T2, 11-04 T2/T3/T4 | YES |
| D-07 Visual polish deferral | 11-04 (T2-T6 explicitly mention) | YES |
| D-08 Outreach frontmatter spec | 11-02 T2, 11-04 T2/T3 | YES |
| D-09 `.team-sync.yml` schema | 11-02 T6 | YES |
| D-10 Validation rules | 11-02 T6 | YES |
| D-11 Malformed yml fallback + banner | 11-03 T1, 11-04 T6 | YES |
| D-12 yml cache lifetime (fetched on every view) | 11-03 T1 | YES |
| D-13 Cache-first + background refresh + toast | 11-02 T4, 11-04 T7, 11-05 T1/T2 | YES |
| D-14 BroadcastChannel cross-tab | 11-04 T7 | YES |
| D-15 Last-fetched footer | 11-05 T2 | YES |
| D-16 Manual refresh button | 11-03 T3, 11-05 T2 | YES |
| D-17 Convention deviation audit | 11-01 T2, 11-02 T5, 11-03 T1 | YES |
| D-18 Public/private repo handling | 11-03 T1 (403 → no_repo_access) | PARTIAL (see MED-1) |
| D-19 Deviation banner one-time + placeholder | 11-04 T6, 11-04 T8, 11-05 T2 | YES |

---

## Defects Found

### HIGH-1 — `Project.repo_profile` field never persisted by Phase 10; Phase 11 silently coerces every outreach project to coding rendering

Plans `11-03 T1` and `11-05 T3` both read `(project as any).repo_profile ?? 'coding'`. Phase 10 plans (`10-01`..`10-06`) confirm **no plan persists a profile field on the Project doc**. Phase 10 PATTERNS.md §13 specifies `Project.updateOne({ _id }, { $set: { github_repos: [{ owner, name, default_branch }] } })` — no `profile`, no `repo_profile`. Phase 10 wizard collects the profile (Step 2) and uses it for scaffolding only.

**Consequence:** every v2 project — including outreach repos — renders with the coding profile. ContactsGrid/InteractionsTimeline/NotesList never appear; the central feature of the outreach profile silently breaks. UAT Scenario 1 (outreach branch) would fail.

**Fix paths (any one):**
- Amend Plan 11-01 (or new sub-task in 11-04) extending `code/src/models/Project.ts` with `repo_profile: 'coding' | 'outreach'` AND patch Phase 10's `/link` endpoint to persist it.
- Treat as hard Phase 10 prereq; add pre-flight check to Plan 11-03 T1 that 412s if field missing.
- Make Plan 11-05 T5 Scenario 1 explicitly cover outreach in addition to coding so the gap surfaces in UAT.

The `(project as any).repo_profile` cast is the code-smell tell that the inline planner was aware but punted.

### HIGH-2 — Phase 12 forward-compat asserted but not enforced

CodeMirror `getLangExtension` + theme config are not extracted into a shared module in Plan 11-04 T5. Phase 12 will either duplicate `getLangExtension` and the theme config or refactor 11-04's component on the fly. The "no re-work risk" claim in RESEARCH Q1 is unverified.

**Fix:** Plan 11-04 T5 should extract `getLangExtension` + any theme tokens into a separate module (e.g., `code/src/lib/codemirror/extensions.ts`) so Phase 12 imports without retrofitting. Add explicit acceptance criterion.

### MED-1 — D-18 install-the-GitHub-App copy missing

D-18 mandates exact copy: "Team-sync requires the teamsync-app GitHub App to be installed on this repo. Ask the repo owner to install it from https://github.com/apps/teamsync-app/installations/new." Plan 11-05 T3 renders a "No repo access" panel with generic message + link to GitHub — the required copy + app-install URL are absent.

**Fix:** Plan 11-05 T3 page.tsx panel should include the locked copy and the install URL.

### MED-2 — `default_branch` rename invalidation undocumented

Cache key uniqueness is `{repo_owner, repo_name, path, ref}`; `ref` could be any branch/tag/sha. System silently locks every project to its `default_branch` with no plan or test covering "what if default_branch changes" (e.g., main → master rename). No invalidation strategy specified.

**Fix:** Note in Plan 11-02 (or test in 11-02 T7 cache.test.ts) covering: when a Project's `default_branch` changes upstream, stale rows under the old `ref` sit until TTL eviction — acceptable but should be documented.

### MED-3 — `/structure` returns `source` field that no client consumes

Plan 11-03 T1 returns `source: 'cache_hit' | 'cache_miss_fetched' | 'cache_stale_rate_limited' | 'cache_refreshed_304'`. Plan 11-05 T2's `ProjectRepoView` props omit `source` from `initial` type. Dead data on the wire.

**Fix:** Either drop `source` from response, or thread it into type and use it to drive banner state.

### MED-4 — `recordAudit` signature drift risk

Plan 11-02 T4 emits `recordAudit({ ..., rate_limit_resets_at })`. T5 emits `({ ..., deviation_type, expected, actual })`. T1 emits `({ ..., yml_error_message })`. All Phase 10 schema fields, but Phase 10's `audit.ts` lib may type-narrow input. Plan 11-02 T1 acceptance is only `test -f code/src/lib/audit.ts` — never reads the actual signature.

**Fix:** Plan 11-02 T1 expanded to read `audit.ts` and ensure input type includes new fields/actions.

### MED-5 — D-08 frontmatter deviation telemetry silently absent

Plan 11-04 T2 says contact with missing required frontmatter logs to AuditLog as `convention_deviation_observed` "handled by conventions.ts emitter." But Plan 11-02 T5's `detectDeviations` only checks scaffold files + unexpected root files — never walks contact frontmatter. D-17's `frontmatter_missing` / `frontmatter_invalid` enum values are defined but no plan emits them.

**Fix:** Add task to Plan 11-02 T5 (or new lib function called from 11-03 T1 after fetching contact files) that walks frontmatter per outreach section spec and emits the appropriate deviation.

### LOW-1 — `truncated` flag never propagated from `TreeCacheResult`

`tree_truncated` deviation in AuditLog enum, but Plan 11-02 T4's `getOrFetchTree` never propagates `truncated` from GitHub response to cache result. Plan 11-03 T1 does `'truncated' in tree ? (tree as any).truncated : false` — always false.

**Fix:** Add `truncated: boolean` to `TreeCacheResult` and thread it through cache lib.

### LOW-2 — Wave 0 / TDD smoke-test gap

No Wave 0 smoke test before lib implementation. Plans rely on `tsc --noEmit` + `vitest run` per task. Passes Nyquist dimension 8 narrowly via per-task verify.

### LOW-3 — `team_sync_yml_unknown_key` emitted with `success: true`

Warning event (yml had nested unknown key). Downstream queries filtering on `success: false` would miss these. Acceptable.

### LOW-4 — UAT rate-limit simulation path not shipped

Plan 11-05 T5 Scenario 8 says "induce rate-limit by modifying User-Agent... OR mock the response in dev." Neither path shipped. Verifier has no clean way to force the rate-limit code path without a real GitHub incident.

**Fix:** Add `?_simulate_rate_limit=1` dev-only query param on `/refresh` OR document `mongosh` recipe to seed stale RepoCache + `MOCK_RATE_LIMIT=1` env-var path.

---

## Open Questions Flagged for User

1. **HIGH-1 fix preference:** Phase 10 amended (adds `Project.repo_profile` + persists in wizard), Phase 11 owns the field (defensive add + migration on first read), or block Phase 11 execution until Phase 10 re-planned?
2. **MED-5 — D-08 frontmatter deviation telemetry:** in scope for v2.0 (planner missed it) or implicitly deferred?
3. **LOW-4 — rate-limit simulation:** want a `?_simulate_rate_limit` dev hook, or trust UAT verifier to use mongosh seeding?

---

## Independent Review Confirmation

Fresh agent context spawned solely to plan-check Phase 11. Read all 5 PLAN.md files, CONTEXT, RESEARCH, PATTERNS, and cross-referenced Phase 10's plans + live `code/src/lib/auth.ts` to confirm `withAuth` semantics. The inline self-check did not detect HIGH-1 (Project.repo_profile gap) or MED-5 (frontmatter telemetry gap); the cast `(project as any).repo_profile` is evidence the earlier reviewer missed it.

**Net:** Plans are high-quality and goal-aligned. HIGH-1 should be addressed before execution begins (otherwise outreach branch silently breaks). HIGH-2 is execution-time hygiene. The five MED findings are tractable in-line during execution if surfaced now.
