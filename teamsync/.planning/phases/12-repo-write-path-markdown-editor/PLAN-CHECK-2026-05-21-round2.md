# Phase 12 Plan-Check Round 2 — Revision Verification

**Date:** 2026-05-21
**Reviewer:** independent gsd-plan-checker (round 2, FORCE stance)
**Scope:** Verify revisions resolved round-1 findings (HIGH-1, HIGH-2) AND scan for new defects introduced by the revisions. Cross-phase contract verification on D-NEW-12-A (suppressAudit + git_rename) and D-NEW-12-B (digest-to-git.ts as separate file).

---

## VERDICT: FAIL

The revision wave resolved HIGH-1 and HIGH-2 cleanly. Frontmatter and must_haves on Plan 12-03 were updated to reflect extensions.ts is EXTEND, not NEW. **However, Plan 12-03 Task T4's body was not updated to match the frontmatter:** the task still says "Create" and provides a full-file content template that does NOT include Phase 11's 5 locked exports (getLangExtension, READ_ONLY_BASIC_SETUP, EDITABLE_BASIC_SETUP, DARK_THEME_EXTENSION, EDITOR_BASE_EXTENSIONS). If the executor follows T4 literally, Phase 11's exports will be clobbered. The prompt explicitly flagged this as the round-2 acceptance gate.

| Severity | Count | Notes |
|----------|-------|-------|
| HIGH (blocker) | 1 NEW | Plan 12-03 T4 task body still says CREATE; will clobber Phase 11 exports |
| MEDIUM (warning) | 2 carried | WARN-1 (regex dead code + parity drift), WARN-2 (account_id sentinel still unresolved) |
| LOW (info) | carried | MED-1/2/5/LOW-1 explicitly out of revision scope per CONTEXT |

---

## Round-1 Findings Resolution Status

| Finding | Status | Evidence |
|---------|--------|----------|
| HIGH-1 (12-05 T3 broken outer-scope refs) | RESOLVED | 12-05 restructured per D-NEW-12-B. New file digest-to-git.ts (frontmatter line 26). T1 skeleton (lines 99-105) imports renderTemplate from Plan 14-02 and getYesterdayActivity from Plan 14-05. T2 (lines 199-282) uses byProject Map grouping. T1 acceptance line 170 and T2 acceptance lines 306-309 grep-assert forbidden free-vars are absent. Test #5 in T4 (lines 423-440) exercises multi-account-to-same-project grouping. |
| HIGH-2 (12-02 T1 retroactively extends 12-01 contract) | RESOLVED | 12-01 T1 + T3 lock suppressAudit on BOTH DeleteFileArgs (line 318-319) AND CommitAndPushArgs (line 286-287). AuditLog enum extension adds git_rename action (line 105) + from_path field (line 117). 12-01 T4 test #13 (line 374) exercises commitAndPush with suppressAudit. 12-02 T1 (lines 124-170) consumes locked contracts; acceptance lines 196-197 grep-assert no diff on Wave-1 files. |
| MED-1 (Conflict-marker regex duplicated) | NOT-ADDRESSED | CONTEXT.md line 95 explicitly defers. Plans 12-01 (write.ts line 200), 12-03 T4 (extensions.ts twice: line 238 unused, line 252 used), and 12-04 T6 (mentioned at line 387 but never sourced) still have 3-4 regex literal sites. See WARN-1. |
| MED-2 (markdown() eager for all files) | NOT-ADDRESSED | Same as MED-1 — fold during execution per revision block. |
| MED-3 (Zero-activity scoping ambiguity) | RESOLVED | CONTEXT.md line 94 clarifies "zero activity" = threads.length === 0 AFTER per-project grouping (PER-project skip). Plan 12-05 must_haves line 15 + T2 implementation line 213 + T4 test #5 (2 zero-activity projects → 2 separate skip audits). |
| MED-4 (account_id sentinel "system-bot") | NOT-ADDRESSED | CONTEXT.md does NOT include MED-4 in resolution scope. Plan 12-01 T1 does NOT widen account_id. Plan 12-05 T2 line 251 still passes account_id "system-bot" with deferring comment. See WARN-2. |
| MED-5 (requiredPrUrl cache scoping) | NOT-ADDRESSED | Plan 12-02 T2 line 244 still constructs requiredPrUrl server-side using query.path or empty; cache key is projectId:branch only. |
| LOW-1 (Loading syntax indicator) | NOT-ADDRESSED | Plan 12-04 T6 still has no loading indicator. |
| LOW-2 (UAT scenarios 9+10 cron skip risk) | PARTIALLY ADDRESSED | 12-05 T5 lines 463-491 adds UAT 9a-9e as it.todo blocks referencing admin-route trigger. |
| LOW-3 (existingFilenames source) | NOT-ADDRESSED | Acceptable per round-1 disposition. |

---

## NEW Findings

### HIGH-NEW-1 (BLOCKER) — Plan 12-03 Task T4 body says "Create extensions.ts" with full-file content; contradicts frontmatter EXTEND annotation

**Where:**
- 12-03-PLAN.md frontmatter line 26: "code/src/lib/codemirror/extensions.ts (EXTEND — created by Phase 11 Plan 11-04 with getLangExtension/READ_ONLY_BASIC_SETUP/EDITABLE_BASIC_SETUP/DARK_THEME_EXTENSION/EDITOR_BASE_EXTENSIONS; this plan ADDS markdownEager/lazyLanguageExtension/historyExtension/saveKeymap/conflictMarkerDecorations)"
- 12-03-PLAN.md frontmatter line 35: under files_modified (correctly moved from files_created)
- 12-03-PLAN.md Task T4 title line 191: "Create code/src/lib/codemirror/extensions.ts — the core extension factories" (still says CREATE)
- 12-03-PLAN.md Task T4 action line 200: "Create `code/src/lib/codemirror/extensions.ts` exporting 5 factory functions:" (still says CREATE)
- 12-03-PLAN.md Task T4 action body lines 202-266: provides a complete TypeScript file starting with import statements and ending with "export { teamSyncTheme } from './theme';". The provided file content has NO references to Phase 11's 5 locked exports.

**Cross-reference — Phase 11 Plan 11-04 (origin/main) creates these exports:**
- 11-04-PLAN.md lines 488-493 acceptance criteria grep-assert getLangExtension, READ_ONLY_BASIC_SETUP, EDITABLE_BASIC_SETUP, DARK_THEME_EXTENSION, EDITOR_BASE_EXTENSIONS.
- 11-04-PLAN.md lines 332-413 file body shows the 5 exports with javascript/python/go/rust language imports.

**Problem:** If executor follows Task T4 literally — "Create code/src/lib/codemirror/extensions.ts ... exporting 5 factory functions" plus paste the provided 65-line file template — the result will REPLACE Phase 11's extensions.ts byte-for-byte. The 5 locked Phase 11 exports will be deleted. Phase 11's CodeFileTree.tsx (which imports getLangExtension/READ_ONLY_BASIC_SETUP/EDITOR_BASE_EXTENSIONS per Plan 11-04 lines 440-443) will silently break at tsc.

**Compounding evidence — Task T4 acceptance criteria (lines 274-288) grep-asserts ONLY the Phase 12 exports** (markdownEager, historyExtension, saveKeymap, conflictMarkerDecorations, loadLanguageForFile, teamSyncTheme). It does NOT assert Phase 11's 5 exports still exist after T4 runs. So even the acceptance gates won't catch the clobber.

**Impact:** Plan 12-04 will fail at npx tsc --noEmit after Plan 12-03 ships, breaking Wave 4. The whole Phase 11 read-path also fails its tsc gate retroactively.

**Fix path (required before execution):**
1. Change Task T4 title from "Create" to "Extend code/src/lib/codemirror/extensions.ts — append Phase 12 factory functions to Phase 11's existing exports".
2. Change Task T4 action lead from "Create ... exporting 5 factory functions" to "APPEND to the existing code/src/lib/codemirror/extensions.ts (created by Phase 11 Plan 11-04 with getLangExtension/READ_ONLY_BASIC_SETUP/EDITABLE_BASIC_SETUP/DARK_THEME_EXTENSION/EDITOR_BASE_EXTENSIONS). DO NOT replace the file; ADD 5 new exports ...".
3. The provided code template (lines 202-266) should be re-framed as "append after Phase 11's existing exports" with imports merged into the existing import block (not a fresh import cascade at file top — e.g., EditorView is already imported by Phase 11; do not re-import).
4. Add acceptance criteria asserting Phase 11's 5 exports still exist after T4: grep-q "export.*getLangExtension", grep-q "export const READ_ONLY_BASIC_SETUP", grep-q "export const EDITABLE_BASIC_SETUP", grep-q "export const DARK_THEME_EXTENSION", grep-q "export const EDITOR_BASE_EXTENSIONS".
5. Add explicit non-clobber acceptance: no duplicate import statements; total exports count grows from 5 to ~10.

**Severity reasoning:** This is exactly the failure mode the prompt's pre-emptive guidance instructed me to surface: "If Task T4 still says 'Create' rather than 
Extend / Append exports to, flag it as HIGH. Commit 3987886 fixed the frontmatter but did NOT fix the task body. Frontmatter and task body are now in contradiction; executor will follow task body verbatim.

---

### WARN-1 (WARNING) -- Plan 12-03 T4 contains a dead-code regex literal AND the active regex differs from write.ts

**Where:**
- 12-03-PLAN.md T4 line 238: CONFLICT_MARKER_REGEX declared but never referenced in the rest of the snippet
- 12-03-PLAN.md T4 line 252: lineRegex variant with .* and gm flags -- the regex actually used by conflictMarkerDecorations
- 12-01-PLAN.md T3 line 200: write.ts uses /m flag, no .*, no g

**Problem:** The unused CONFLICT_MARKER_REGEX constant in extensions.ts line 238 is dead code. The function actually computes decorations via a different regex literal at line 252. The two regex patterns match an EQUIVALENT SET of lines but the literal divergence is real. The source-of-truth problem from round-1 MED-1 is now worse: the unused constant is the variant that SHOULD parity-test against write.ts, but it is never used. If a future maintainer changes write.ts (per v2.1 false-positive monitor) and only updates the unused constant, the actual lineRegex stays stale -- silent decoration drift.

Also: Plan 12-04 T6 line 387 says CodeFileEditor pre-flight uses the same regex with no source pinned. Acceptance criteria lines 412-426 do NOT require an import of containsConflictMarkers or any specific regex constant. So CodeFileEditor.tsx becomes a fourth literal site at executor discretion.

**Why not BLOCKER:** Plan 12-03 T5 test #4 lines 307-311 exercises both regex sets against sample strings -- the parity test would catch obvious drift. CONTEXT.md explicitly defers MED-1.

**Fix path:**
1. Delete the unused CONFLICT_MARKER_REGEX constant at line 238 of extensions.ts.
2. OR: extract to a shared module code/src/lib/conflict-markers.ts (original MED-1 fix path).
3. At minimum: Plan 12-04 T6 acceptance criteria should require importing the SAME regex from extensions.ts.

---

### WARN-2 (WARNING) -- Plan 12-05 T2 still passes account_id sentinel string but Plan 12-01 T1 does not widen AuditLog.account_id

**Where:**
- 12-05-PLAN.md T2 line 251: passes account_id "system-bot" with comment about coordinate with Plan 12-01
- 12-05-PLAN.md T2 line 290: implementation invariants section that defers to Plan 12-01
- 12-01-PLAN.md T1 action lines 93-130 and acceptance lines 132-151: NO changes to account_id field

**Problem:** Plan 12-05 T2 defers MED-4 resolution to coordinate with Plan 12-01 but Plan 12-01 was revised and did NOT pick up this coordination. CONTEXT.md line 95 explicitly excludes MED-4 from revision scope. The executor of Plan 12-05 will hit a Mongoose ObjectId cast error when recordAudit is called with account_id "system-bot" -- unless Phase 10 AuditLog schema already widens this field, which is unverified.

**Why not BLOCKER per CONTEXT decision:** Revision block explicitly defers this to execution time. Can be resolved with a small Wave-5 edit to Plan 12-01.

**Fix path:**
1. Plan 12-01 T1 widens account_id to Schema.Types.Mixed OR accepts ObjectId or sentinel string. Document in must_haves.
2. OR: Plan 12-01 T1 introduces a reserved bot Account document with fixed ObjectId at seed time.

---

## Cross-Phase Contract Verification

### D-NEW-12-A -- suppressAudit on DeleteFileArgs + CommitAndPushArgs + AuditLog enum extension

All 12 contract points LOCKED across plans 12-01 (definition) and 12-02 (consumer):

- DeleteFileArgs.suppressAudit?: boolean -- Plan 12-01 T3 line 318-319 LOCKED
- CommitAndPushArgs.suppressAudit?: boolean (symmetric) -- Plan 12-01 T3 line 286-287 LOCKED
- deleteFile() audit gate -- Plan 12-01 T3 line 264 LOCKED
- commitAndPush() audit gate -- Plan 12-01 T3 line 324 LOCKED
- AuditLog enum extended with git_rename -- Plan 12-01 T1 line 105 LOCKED
- AuditLog field from_path?: string -- Plan 12-01 T1 line 117 LOCKED
- 12-01 T4 test #12 (deleteFile suppressAudit) -- Plan 12-01 T4 line 373 LOCKED
- 12-01 T4 test #13 (commitAndPush suppressAudit, NEW) -- Plan 12-01 T4 line 374 LOCKED
- 12-02 T1 PATCH calls both with suppressAudit: true -- Plan 12-02 T1 lines 130-156 LOCKED
- 12-02 T1 PATCH emits single git_rename audit with from_path -- Plan 12-02 T1 lines 158-168 LOCKED
- 12-02 T4 test #4 (rename emits exactly one git_rename audit) -- Plan 12-02 T4 lines 317-322 LOCKED
- 12-02 acceptance: no diff on write.ts / AuditLog.ts -- Plan 12-02 T1 lines 196-197 LOCKED

D-NEW-12-A verdict: FULLY HONORED. No contract drift between plans 12-01 and 12-02.

### D-NEW-12-B -- commitDigestsToGit() in NEW file code/src/jobs/digest-to-git.ts

All 13 contract points LOCKED in Plan 12-05:

- Phase 12 owns commitDigestsToGit() entry point -- T1 line 123 + frontmatter line 11 LOCKED
- File location: code/src/jobs/digest-to-git.ts (NEW) -- frontmatter line 26 LOCKED
- Phase 14 digest.ts NOT modified -- T1 acceptance line 171, T2 line 310, T3 line 381 LOCKED
- Imports renderTemplate from @/lib/email/templates/loader (Plan 14-02 contract) -- T1 line 99 LOCKED
- Imports getYesterdayActivity from @/jobs/digest (Plan 14-05 contract) -- T1 line 100 LOCKED
- NO outer-scope refs to projects / threadSummaries / linkedRepoProjects -- T1 line 158 and T2 acceptance lines 306-309 LOCKED
- Per-project byProject grouping using Map -- T2 lines 198-207 LOCKED
- Per-project zero-activity skip with audit row -- T2 lines 211-220 LOCKED
- Bot author = TEAM_SYNC_BOT_AUTHOR -- T2 line 258 LOCKED
- Distinct-project count via Set of project_ids -- T2 line 230 LOCKED
- Cron registration AFTER runMorningDigest -- T3 lines 353-366 LOCKED
- Per-project commit failure does not abort loop -- T2 lines 268-280 LOCKED
- Test #5 covers multi-account-to-same-project grouping + multi-project skip -- T4 lines 423-440 LOCKED

D-NEW-12-B verdict: FULLY HONORED. New file correctly scoped; Phase 14 helpers imported, not re-implemented; per-project semantics explicit; cron timing preserved.

### Conflict-marker regex literal -- client vs server parity

Four sites:
- Server write.ts (Plan 12-01 T3 line 200): the authoritative pre-flight check. Variant A with /m flag, no dotstar, no g.
- Client extensions.ts CONFLICT_MARKER_REGEX (Plan 12-03 T4 line 238): same as variant A -- but DEAD CODE, never used.
- Client extensions.ts lineRegex (Plan 12-03 T4 line 252): variant B with dotstar and gm flags -- actually used by ViewPlugin.
- Client CodeFileEditor.tsx (Plan 12-04 T6): unspecified -- via the same regex with no source pinned. NOT asserted at acceptance.

Parity verdict: PASS-WITH-NOTES. Pattern-equivalent (same anchoring) but 3 literal sites plus 1 unspecified site. MED-1 carried over per CONTEXT line 95 explicit defer.

---

## Other Spot Checks

- Plan 12-01 enum cumulative count -- 15 prior + 8 new = 23. Verified line 151. PASS.
- Plan 12-01 T4 test count -- 13 tests enumerated lines 360-374. PASS.
- Plan 12-02 T1 rename partial-failure branch -- documented at line 173-174. Defensive. PASS.
- Plan 12-05 T3 scheduler locator -- uses grep approach at line 327-329. Acceptable defer-to-execution. PASS.
- Two-commit identity model (12-01 T3 pullAndMerge) -- content commit via user-Octokit + merge commit via getBotOctokit; clean isolation preserved from round-1. PASS.
- Plan 12-06 dependency closure -- depends_on 12-04, 12-05, 11-04, 11-05; complete coverage. PASS.

---

## Recommendation

**Action required before /gsd:execute-phase 12:**

1. FIX Plan 12-03 Task T4 body (HIGH-NEW-1) -- rewrite the task title and action lead to Extend semantics; merge imports rather than duplicating Phase 11s; add acceptance criteria asserting Phase 11s 5 exports still exist. The 3987886 commit fixed the frontmatter but did NOT fix the task body. Without this fix, executor will follow the task body verbatim and clobber Phase 11.

2. OPTIONAL but recommended -- surface MED-4 in Plan 12-01 (WARN-2) -- widen AuditLog account_id to accept the system-bot sentinel string OR reserve a bot Account ObjectId at seed time.

3. OPTIONAL -- clean WARN-1 dead code -- delete the unused CONFLICT_MARKER_REGEX constant in Plan 12-03 T4 extensions.ts template.

If only fix 1 is applied, verdict upgrades to PASS-WITH-NOTES. The remaining MEDs (MED-1, MED-4, MED-5) and LOWs are all in CONTEXT explicit fold-during-execution scope.

---

## Independent Review Confirmation

- Read all 6 plan files, 12-CONTEXT.md (including post_plan_check_revision block), and round-1 PLAN-CHECK independently.
- Cross-referenced Phase 11 Plan 11-04 lines 330-485 to verify the 5 locked exports Plan 12-03 must not clobber.
- Verified commit 3987886 only modified Plan 12-03 frontmatter (2 lines); Task T4 body was untouched.
- Traced D-NEW-12-A contract through Plan 12-01 (definition) and Plan 12-02 (consumer) -- bidirectional locked at Wave 1.
- Traced D-NEW-12-B contract through Plan 12-05 -- no inline-into-Phase-14; no forbidden free-variable refs; per-project semantics consistent.
- Verified MED-3 zero-activity scoping is now unambiguous per-project -- locked in CONTEXT line 94 and reinforced by Plan 12-05.
- Confirmed MED-1, MED-2, MED-4, MED-5, LOW-1, LOW-3 are explicitly out of revision scope per CONTEXT line 95.

**Final verdict: FAIL** -- one BLOCKER (HIGH-NEW-1) prevents /gsd:execute-phase 12. Resolve Plan 12-03 T4 body wording + add non-clobber acceptance criteria, then re-pass for PASS-WITH-NOTES.

---

End of PLAN-CHECK-2026-05-21-round2.md
