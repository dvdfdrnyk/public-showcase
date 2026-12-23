# Phase 11 - Independent Plan-Check ROUND 2 (2026-05-21)

**Reviewer:** Independent gsd-plan-checker (fresh context, round 2 verification of post-revision plans)
**Phase:** 11 - Repo Read Path + Conventions (PC-01 middle)
**Artifacts reviewed:** 11-CONTEXT.md post_plan_check_revision block, 11-01 through 11-05 PLAN.md (revised), Plan 10-01 + 10-04 (cross-phase prereq for repo_profile), Plan 12-03 (cross-phase consumer of extensions.ts), PLAN-CHECK-2026-05-21.md (round-1 findings).

---

## Verdict: **PASS-WITH-NOTES**

**Round-1 findings resolution:** 2/2 HIGH RESOLVED - 5/5 MED RESOLVED - 4/4 LOW addressed (2 RESOLVED, 2 ACCEPTED-AS-IS as planned)

**New round-2 findings:** 1 HIGH-NEW (TypeScript narrowing gap in Plan 11-05 T3) - 2 MED-NEW - 2 LOW-NEW

The revisions are substantively correct on the architectural pivot (drop the (as any) cast; extract CodeMirror module; install-the-App copy; frontmatter telemetry). The single HIGH-NEW is a downstream consequence of the cast drop that the planner partially missed: the cast was removed in **both** Plan 11-03 T1 (with a narrowing guard) and Plan 11-05 T3 (**without** a narrowing guard) - page.tsx will produce a tsc --noEmit error against its own acceptance criterion. Resolvable with a small fix-up.

Recommendation: Apply the 1 HIGH-NEW fix before execution begins. The MED/LOW items are fold-during-execution or accept-as-is.

---

## Section 1 - Round-1 Findings Resolution

| ID | Title | Status | Evidence |
|---|---|---|---|
| HIGH-1 | Project.repo_profile field never persisted by Phase 10; silent coerce to coding | **RESOLVED** | Phase 10 D-NEW-9 shipped (10-01 T2 lines 147-189 add repo_profile typed coding-or-outreach-or-null to Project schema; 10-04 wizard Step 4 persists it). Plan 11-03 T1 lines 138-145 drop the cast + add runtime guard returning 500 on null. Plan 11-05 T3 line 335 drops the cast. Plan 11-05 T5 splits UAT Scenario 1 into 1a (coding) + 1b (outreach) per 11-05-PLAN.md lines 486-499 - outreach branch will be exercised end-to-end. **Caveat: see HIGH-NEW-1 below - the cast drop in T3 is incomplete on narrowing.** |
| HIGH-2 | Phase 12 forward-compat asserted but not enforced | **RESOLVED** | Plan 11-04 T5 (lines 326-485) creates code/src/lib/codemirror/extensions.ts with all 5 required exports: getLangExtension, READ_ONLY_BASIC_SETUP, EDITABLE_BASIC_SETUP, DARK_THEME_EXTENSION, EDITOR_BASE_EXTENSIONS. Phase 12 Plan 12-03 must_haves line 26 correctly marks this file as **EXTEND**. CodeFileTree.tsx forbids local language/theme redefinition via negative-grep acceptance criteria (lines 500-501). |
| MED-1 | D-18 install-the-GitHub-App copy missing | **RESOLVED** | Plan 11-05 T3 lines 346-369 render the EXACT D-18 copy + an anchor element with the install URL as a clickable link. Acceptance grep (lines 414-416) enforces both the literal copy AND the URL appearing in an anchor element. UAT Scenario 9 (lines 556-561) verifies end-to-end. |
| MED-2 | default_branch rename invalidation undocumented | **RESOLVED** | Plan 11-02 T7 lines 1051-1053 add an it.todo + behavioral note documenting the stale-rows-TTL-out behavior. Acceptable accept-the-behavior closure for v2.0. |
| MED-3 | /structure returns source field that no client consumes | **RESOLVED** | Plan 11-03 T1 line 232 keeps source in the response. Plan 11-05 T2 line 175 threads source into ProjectRepoView props; line 209 surfaces it in the last-fetched footer tooltip. Acceptance criteria lines 310-311 enforce both props type AND tooltip presence. |
| MED-4 | recordAudit signature drift risk | **RESOLVED** | Plan 11-02 T1 lines 124-128 + acceptance lines 137-138 expanded to read audit.ts source and verify the input type accepts all 4 new action types + 5 new fields. Includes a TS-level smoke check via a temporary stub. |
| MED-5 | D-08 frontmatter deviation telemetry silently absent | **RESOLVED** | Plan 11-02 T5 lines 768-845 ship detectFrontmatterDeviations({profile, tree_entries, fetchFile}). Plan 11-03 T1 lines 208-222 wire it for outreach profile only; emits frontmatter_missing/frontmatter_invalid deviations through emitDeviationAudits (throttled dedupe). Test coverage added in 11-02 T7 (5 new it.todo) + 11-03 T4 (3 new it.todo). UAT Scenario 1b includes a frontmatter-telemetry assertion (line 498). |
| LOW-1 | truncated flag never propagated from TreeCacheResult | **RESOLVED** | Plan 11-02 T4 lines 470-548 propagate truncated from TreeResponse.truncated into TreeCacheResult.truncated AND persist it on the RepoCache row as tree_truncated for cache-hit replay. Plan 11-03 T1 line 234 surfaces it on the /structure response. Plan 11-05 T2 line 177 threads it into props. *Caveat: see MED-NEW-1 - schema-ownership ambiguity.* |
| LOW-2 | Wave 0 / TDD smoke-test gap | **ACCEPTED AS-IS** | Revision block explicitly tags LOW as fold-during-execution items. Per-task verify commands provide Nyquist coverage. |
| LOW-3 | team_sync_yml_unknown_key emitted with success:true | **ACCEPTED AS-IS** | Same - explicitly deferred. |
| LOW-4 | UAT rate-limit simulation path not shipped | **PARTIALLY ADDRESSED** | Plan 11-05 T5 Scenario 8 line 550 documents the mongosh seeding recipe note. No dev-only ?_simulate_rate_limit=1 query param hook shipped. Acceptable per revision block but verifier should be aware. |

---

## Section 2 - NEW Findings (Round 2)

### HIGH-NEW-1 - Plan 11-05 T3 reads project.repo_profile without TS narrowing - will produce tsc --noEmit error

**Where:** 11-05-PLAN.md lines 330-395, especially line 335.

**Problem:** The cast drop is applied correctly (const profile = project.repo_profile; instead of (project as any).repo_profile fallback to coding), but Project.repo_profile is typed coding-or-outreach-or-null per Phase 10 Plan 10-01 T2 line 148, AND the field is declared optional (repo_profile? on line 189). So in page.tsx, profile is typed coding-or-outreach-or-null-or-undefined.

The plan then passes profile={profile} to ProjectRepoView (line 392), whose props (Plan 11-05 T2 line 170) declare profile: ProfileId where ProfileId = coding-or-outreach (per profile-schemas.ts). TypeScript will reject null-or-undefined as not assignable to ProfileId. The acceptance criterion line 420 (cd code && npx tsc --noEmit exits 0) will FAIL.

The comment at lines 332-334 reads: "The /structure endpoint also validates this server-side and returns 500 on null, so by the time we render here the field is non-null."

This is a runtime-only argument; TypeScript performs static type checking and cannot infer the runtime narrowing. The /structure call happens AFTER const profile is captured (line 338), so even a structurally-correct narrowing on the /structure response would not help - profile has already been captured by then.

By contrast, Plan 11-03 T1 (lines 141-145) handles this correctly with an explicit null guard BEFORE the capture: it checks (project.repo_profile === null || project.repo_profile === undefined) and returns a 500 response, THEN captures const profile (now narrowed to coding-or-outreach).

Plan 11-05 T3 is missing the same guard.

**Severity rationale:** HIGH because the failure is a hard tsc --noEmit block that prevents Plan 11-05 from completing its own acceptance criterion AND prevents the rest of the codebase from building. It is not a theoretical race or runtime-only concern.

**Latent-risk caveat:** If the getProject(id) helper invoked at the top of page.tsx returns a loosely-typed any rather than a typed Project document (not verified against live code/src/lib/projects.ts), TypeScript would not flag the error and the build would pass - but the loose-typing would itself be a code-smell. Either way, the plan should narrow explicitly.

**Fix path:** Plan 11-05 T3 step 1 should narrow before BOTH the /structure fetch AND the render. Specifically: inside the 'if (project.github_repos && project.github_repos.length === 1)' branch, add a check 'if (project.repo_profile == null) return data-integrity error render' BEFORE 'const profile: ProfileId = project.repo_profile;'. Add 'import type { ProfileId } from "@/lib/github/profile-schemas";' at the top of page.tsx. Update acceptance criteria to require a positive grep for the null narrowing guard in page.tsx.

---

### MED-NEW-1 - tree_truncated field added to RepoCache schema by Plan 11-02 T4 instead of Plan 11-01 (schema-owner ambiguity)

**Where:** 11-02-PLAN.md line 490 + 11-01-PLAN.md lines 67-103 acceptance.

**Problem:** Plan 11-02 T4 line 490 says: "Plan 11-01 RepoCache schema MUST include an optional tree_truncated:boolean field (default false for legacy rows). If Plan 11-01 shipped without this field, the executor adds it here in T4 as a schema patch with a default of false so existing rows remain valid."

But Plan 11-01 T1 acceptance criteria (lines 105-113) does NOT include tree_truncated in the required-field list. The literal fields required are: repo_owner, repo_name, path, ref, kind, sha, tree_entries, etag, fetched_at, expires_at, content_b64, compressed - tree_truncated is absent. Plan 11-01 will ship without it.

The fallback in 11-02 T4 puts schema work into a lib plan. Executable correctness is preserved; only authorial clarity suffers - the field is invisible from Plan 11-01 files_modified / acceptance.

**Severity rationale:** MED because the field is type-additive (backward-compatible), the fallback path is explicit (not silent), and runtime correctness is preserved.

**Fix path:**
- **(A) Add to 11-01.** Append tree_truncated?:boolean to the RepoCacheDocument interface in 11-01 T1 step 2, add it to the schema body in step 3, append to the acceptance grep on line 107. Drop the fallback paragraph from 11-02 T4 line 490.
- **(B) Lift the schema work in 11-02 T4 to its own task** so the schema modification is visible at task granularity.

Option A is cleaner since the field naturally belongs to the schema plan.

---

### MED-NEW-2 - Plan 11-04 T1 does NOT install @codemirror/commands despite cross-phase contract mentioning it

**Where:** 11-04-PLAN.md Task T1 lines 126-131 install list; orchestrator brief; Phase 12-03 line 71.

**Problem:** The orchestrator brief states: "Plan 11-04 must depend correctly on whatever CodeMirror npm packages are required (CM core, @codemirror/view, @codemirror/state, @codemirror/commands at minimum)." Plan 12-03 context note line 71 says: "Phase 11 Plan 11-04 introduced CodeMirror 6 dependencies (CM core, @codemirror/view, @codemirror/state, @codemirror/commands)."

Plan 11-04 T1 actual install command (line 128) installs @codemirror/state @codemirror/view @codemirror/lang-javascript @codemirror/lang-python @codemirror/lang-go @codemirror/lang-rust @uiw/react-codemirror - **@codemirror/commands is NOT included.**

For Plan 11-04 itself this is benign - the shared module extensions.ts only imports Extension (type-only) from @codemirror/state and EditorView from @codemirror/view. Neither it nor the read-only CodeFileTree.tsx needs @codemirror/commands.

The cross-phase contract concern is that Phase 12-03 will install @codemirror/commands itself when it ships historyExtension() (which uses history() from @codemirror/commands). Phase 12-03 T1 install list (lines 88-93) does NOT explicitly list @codemirror/commands either - it relies on transitive resolution via @uiw/react-codemirror basicSetup, which is fragile.

**Severity rationale:** MED because @uiw/react-codemirror brings @codemirror/commands as a transitive dep in practice (installs would not fail at runtime); Phase 11 own surface does not need the package directly; the contract mismatch surfaces in Phase 12.

**Fix path:** Add @codemirror/commands to Plan 11-04 T1 install list, OR document in Plan 12-03 T1 that it is a direct dep added by 12-03. Phase 12-03 plan-check is the better venue.

---

### LOW-NEW-1 - getLangExtension import-pattern mismatch between Phase 11 (synchronous all-lang-pack import) and Phase 12 (dynamic-import lazy load)

**Where:** 11-04-PLAN.md T5 step 1 (lines 332-340) vs 12-03-PLAN.md Task T2 lines 113-125.

**Problem:** Plan 11-04 T5 shared module statically imports all 4 language packs (javascript, python, go, rust) at module load. Plan 12-03 T2 language-map.ts re-defines a separate LANGUAGE_LOADERS map using dynamic import() for lazy-load - covering different languages (ts/tsx/js/json/yaml/yml/html/css). Two language-loading systems coexist; @codemirror/lang-javascript is imported twice (eager + lazy). Webpack/turbopack may dedupe at the chunk level, but the lazy import() will not benefit from already-loaded code.

**Severity rationale:** LOW - authorial-consistency issue, not a correctness defect. Phase 11 read-only viewer ships fine; Phase 12 can extend with its own loader without breaking.

**Fix path:** Not required for v2.0. Optional v2.1 cleanup: unify language-loading in code/src/lib/codemirror/extensions.ts.

---

### LOW-NEW-2 - Plan 11-05 T3 data_integrity_violation API-error branch becomes dead code once HIGH-NEW-1 is fixed

**Where:** 11-05-PLAN.md T3 lines 374-383 vs the HIGH-NEW-1 fix.

**Problem:** Once HIGH-NEW-1 is fixed, page.tsx will have TWO surfaces that render "Project data integrity error": a local check before /structure fetch, and an API-error check after. The local check shadows the API check because it runs first. The /structure 500 path becomes effectively unreachable.

**Severity rationale:** LOW because both paths produce the same UX; defense-in-depth is acceptable.

**Fix path:** When applying HIGH-NEW-1 fix, optionally drop the API-error branch (lines 374-383) OR document as defense-in-depth.

---

## Section 3 - Cross-Phase Contract Verification

| Contract | Status | Evidence |
|---|---|---|
| code/src/lib/codemirror/extensions.ts exists with 5 named exports | **VERIFIED** | Plan 11-04 T5 lines 332-413 implements all 5: getLangExtension, READ_ONLY_BASIC_SETUP, EDITABLE_BASIC_SETUP, DARK_THEME_EXTENSION, EDITOR_BASE_EXTENSIONS. Acceptance criteria lines 488-495 enforce each via grep. |
| Plan 11-04 marks extensions.ts as NEW in files_created (line 43); Phase 12-03 marks it as EXTEND in files_modified (line 35) | **VERIFIED** | No double-create. Phase 12-03 must_haves line 26 explicitly states (EXTEND - created by Phase 11 Plan 11-04 with ...). Commit 3987886 brought 12-03 into line. |
| Cast (project as any).repo_profile dropped in Plan 11-03 T1 + Plan 11-05 T3 | **PARTIALLY VERIFIED** | Cast is removed in both files (negative-grep acceptance criteria in 11-03 line 502 + 11-05 line 608). However, the **TypeScript narrowing follow-through** is only present in 11-03 T1 - 11-05 T3 has the cast removed but no narrowing guard, producing the HIGH-NEW-1 type error. |
| Plan 11-04 T1 installs the CodeMirror packages needed by the shared module | **PARTIALLY VERIFIED** | Required packages for extensions.ts itself (@codemirror/state, @codemirror/view, @codemirror/lang-javascript/python/go/rust) are installed. @codemirror/commands mentioned in the orchestrator brief is NOT installed - flagged as MED-NEW-2. |
| withFreshToken<T> imported from Phase 10 for rate-limit-eligible GitHub API calls | **NOT VERIFIED IN ROUND 2** | Round-2 revisions do not touch the token-refresh path. Plan 11-02 client.ts calls decryptToken from Phase 10 but does not invoke withFreshToken<T> - the Octokit instance is short-lived per request and re-decrypts each time. If the brief intent is "any GitHub call must be wrapped by withFreshToken<T> for token-rotation safety," that is NOT enforced. Out of round-2 scope; flagged for orchestrator awareness. |

---

## Section 4 - Recommendation

**Action:** Apply ONE fix before execution begins:

1. **HIGH-NEW-1 (must-fix):** Plan 11-05 T3 step 1 - narrow project.repo_profile == null BEFORE capturing const profile and rendering ProjectRepoView. Add explicit ProfileId type annotation. Update acceptance criteria to require the narrowing grep.

**Optional cleanup (recommended, not blocking):**

2. **MED-NEW-1 (recommended-fix):** Move tree_truncated field declaration from Plan 11-02 T4 fallback paragraph into Plan 11-01 T1 schema definition + acceptance grep. Keep the lib-layer reading in 11-02; only the schema definition moves.
3. **MED-NEW-2 (recommended-fix):** Add @codemirror/commands to Plan 11-04 T1 install list, OR document in Plan 12-03 T1 that it is a direct dep added by 12-03. Phase 12-03 plan-check is the better venue for this.
4. **LOW-NEW-2 (housekeeping):** When applying HIGH-NEW-1, drop the now-shadowed data_integrity_violation API-error branch in Plan 11-05 T3 lines 374-383 OR document as defense-in-depth.

**LOW-NEW-1** is a v2.1 cleanup target; no Phase 11 action required.

**Stance verification:** I assumed every revision was flawed until evidence proved otherwise. The 5 substantive resolutions (cast drop, CodeMirror extraction, install URL copy, MED-3 source threading, MED-5 frontmatter telemetry) all carry concrete evidence - code-level snippets in the action blocks + negative/positive grep acceptance criteria. The single HIGH-NEW is a subtle downstream consequence of the cast drop that surfaces only when you read the TypeScript types end-to-end across page.tsx -> ProjectRepoView props -> ProfileId. This kind of cross-file narrowing miss is exactly what a FORCE-stance review should catch.

**Net:** Plans are substantially correct. One fix-up needed in Plan 11-05 T3. Recommend the planner apply the HIGH-NEW-1 fix and the optional cleanups, then proceed to execution.

---

## Independent Review Confirmation

Fresh agent context spawned solely to round-2-check Phase 11 revisions. Loaded round-1 findings, the post_plan_check_revision block, all 5 revised PLAN.md files, Phase 10 plans 10-01 + 10-04 + 10-05 for cross-phase contract verification, and Phase 12-03 to confirm the extensions.ts EXTEND marking. No conversation with the user or the round-1 reviewer. Findings classified explicitly per severity rubric (BLOCKER / WARNING) - HIGH-NEW-1 is a BLOCKER (acceptance criterion failure); MED-NEW-1/-2 + LOW-NEW-1/-2 are WARNINGS.
