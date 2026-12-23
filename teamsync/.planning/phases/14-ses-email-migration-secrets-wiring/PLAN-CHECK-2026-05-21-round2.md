# Phase 14 — Independent Plan-Check Round 2 (2026-05-21)

**Reviewer:** Independent gsd-plan-checker (fresh context, round-2 verification after revision)
**Phase:** 14 — SES Email Migration + Secrets Wiring (PC-02 middle)
**Round-1 file:** `PLAN-CHECK-2026-05-21.md` (1 BLOCKER + 1 HIGH + 5 MED + 4 LOW)
**Round-1 revisions:** D-NEW-14-A (helper/template contract), D-NEW-14-B (1 narrow ARN), D-NEW-14-C (self-heal AuditLog enum with 5 values)
**Artifacts re-reviewed:** 14-CONTEXT.md (post-revision block), 14-01..14-07 PLAN.md, REQUIREMENTS.md, ROADMAP.md, Phase 12 cross-contract (12-CONTEXT.md)
**Stance:** FORCE — assume revisions are flawed; cite line numbers where defects are found.
**Persistence note:** Agent's system instructions blocked direct write; persisted by parent orchestrator from agent's verbatim response (matches round-1 pattern).

---

## Verdict: **FAIL** — 1 NEW BLOCKER discovered (single-token fix in Plan 14-06)

Round-1 findings are ALL RESOLVED by D-NEW-14-A/B/C. However, the revision pass missed updating Plan 14-06's Lambda code to match the renamed enum values from D-NEW-14-C. The Lambda will write `action: 'email_suppressed_added'` to AuditLog, but Plan 14-01 T01-4 only adds `auto_suppressed` (and 4 others). Mongoose enum validation will REJECT the write → audit trail silently broken in production.

After the single-token fix (N-BLOCKER-1), verdict drops to **PASS-WITH-NOTES** with 2 NEW MEDIUMs + 3 NEW LOWs as in-execution fix items.

| Layer | Status |
|---|---|
| Round-1 findings (10 total) | 10 RESOLVED, 0 PARTIAL, 0 NOT-ADDRESSED |
| Cross-phase contract: `renderTemplate` signature | PASS (exact match in 14-02 + 12-CONTEXT) |
| Cross-phase contract: `getYesterdayActivity` shape | PASS (exact match in 14-05 + 12-CONTEXT) |
| Cross-phase contract: 1 narrow ARN grant | PASS (sid `GetSecretGithubOauthEncKey`; no wildcard) |
| Cross-phase contract: 5-value enum self-heal | PASS for protocol; FAIL for downstream consumer alignment (see N-BLOCKER-1) |
| W-DNS-1 apex MX preservation | PASS (PRE/POST snapshots in 07-6 Steps 0 + 4b) |
| New defects introduced by revisions | 1 BLOCKER, 2 MEDIUM, 3 LOW |

---

## Round-1 Findings Resolution Status

### BLOCKER B-1 (C-1 + C-2): Cross-phase contract gaps with Phase 12 → **RESOLVED**

**C-1 (renderTemplate export missing):** Resolved in Plan 14-02 Task 02-1 (`14-02-PLAN.md:69`). Loader exports `renderTemplate(name: string, vars: Record<string, unknown>, variant: 'text' | 'html'): string` with exact signature pinned. Acceptance check at lines 83-84 greps for both export AND the exact-signature literal. Phase 12 (`12-CONTEXT.md:36-40`) imports exactly this signature.

**C-2 (project_id missing from threadSummaries):** Resolved in Plan 14-05 Task 05-1 (`14-05-PLAN.md:33`). ThreadSummary declared as `{ project_id: string; project_name: string; title: string; synopsis: string }`. Acceptance checks at line 211 grep for `t.project_id.toString()` AND `t.project.name`. Phase 12 consumer (`12-CONTEXT.md:47-52`) expects threads array with `title`, `synopsis`, `project_id`, `project_name` — exact match.

### HIGH H-1: AuditLog enum extension conditional → **RESOLVED (mechanism); see N-BLOCKER-1 for consumer-name mismatch**

Plan 14-01 Task 01-4 (`14-01-PLAN.md:102-137`) now performs:
1. Reads file; `fs.existsSync` check (line 108).
2. Fails hard with exact stderr message + `process.exit(1)` if missing (line 108).
3. Parses enum array.
4. Idempotently extends with 5 values (line 112).
5. No-op + structured log line on full-presence (line 114).
6. typecheck guard (line 116).

Defense-in-depth: Plan 14-07 Task 07-6 (`14-07-PLAN.md:307-317`) re-runs the same `node -e` enum check BEFORE foundation deploy. Lines 425-432 re-run a SECOND time immediately before `cdk deploy TeamSync-app`. 5 enum values added: `bounce`, `complaint`, `auto_suppressed`, `email_unsuppressed`, `anthropic_unavailable_fallback`. **The MECHANISM is correct and idempotent; however the chosen 5-value list does not match what Plan 14-06's Lambda actually writes — see N-BLOCKER-1.**

### MEDIUM M-1 (OPS-02 ownership mismatch) → **RESOLVED (documented, not modified)**

Phase 14 explicitly owns OPS-02 via D-18 / Plan 14-07 T07-7. REQUIREMENTS.md line 218 still says `OPS-02 | Phase 15 | Pending`. Per 14-CONTEXT.md deferred.cross-phase prereqs block (line 408): "Phase 14 owns the verification" with "Phase 15 OPS-02 can mark this satisfied with a reference back to Phase 14's evidence." Resolution acceptable as plan-checker note — Phase 15's plan-phase will reconcile.

### MEDIUM M-2 (D-04 vs 14-05 var shape divergence / C-3) → **RESOLVED**

Plan 14-05 Task 05-1 (`14-05-PLAN.md:32`) explicitly renames template var key from `threads` → `threadSummaries`. Acceptance check at line 210 enforces an inverted-grep gate. Plan 14-02 Task 02-2 mirrors the rename inside `digest.hbs` (line 107, line 133 includes inverted-grep gate for legacy `threads` name). `account` correctly stays out of template vars (per D-NEW-14-A `personalizedTo` scope), used only as `to: account.email`.

### MEDIUM M-3 (XXXXXX placeholder pre-flight) → **RESOLVED**

Plan 14-03 Task 03-0 (`14-03-PLAN.md:59-103`) added as gating pre-flight. Reads both arrays from HANDOFF.json. FAIL HARD if `arn_suffix === "XXXXXX"` OR `=== "(pending)"` OR not 6-char alphanumeric. Plan 14-03 Task 03-1 acceptance gate at line 161 verifies an inverted grep for placeholders. Plan 14-01 Task 01-7 acceptance at line 213 also asserts the 6-char suffix via regex.

### MEDIUM M-4 (Lambda model schema duplication risk) → **RESOLVED (acknowledged as v2.X drift trigger)**

14-PATTERNS.md tracks the duplication; Plan 14-06 Task 06-1 (`14-06-PLAN.md:60-91`) acknowledges separate workspace requirement and inlines minimal schemas with explanatory comment (line 58). Acceptable for v2.0; drift-detection deferred to v2.X CISO review.

### MEDIUM M-5 (registerHelper missing from loader.ts) → **RESOLVED**

Plan 14-02 Task 02-1 (`14-02-PLAN.md:63`) explicit step 1 of loader action: registers the `eq` helper at module-load time (NOT inside `loadTemplates()`). Acceptance gate at line 86: `grep -q "registerHelper.*eq"`. Task 02-2 has a sanity-gate cross-check at line 137.

### LOW L-1 (bounceType scope in shouldAutoSuppress) → **RESOLVED**

Plan 14-06 Task 06-1 (`14-06-PLAN.md:128-129`) has `shouldAutoSuppress(recipient, eventType, bounceType: string | undefined)` with early-exit. Reading lines 216-220: `bounceType` is `let`-declared OUTSIDE the bounce branch and assigned inside it — passed after the block. Plan is explicit enough.

### LOW L-2 (require() inside getTransport) → **RESOLVED**

Plan 14-02 Task 02-5 (`14-02-PLAN.md:206`): "L-2 fold-in: use top-level ES imports for BOTH transport modules and switch on `EMAIL_PROVIDER` at call time. Do NOT use `require()` inside `getTransport()`." Acceptance gate at line 259: `grep "require(" code/src/lib/email/transport.ts` returns NO matches.

### LOW L-3 (trigger-auto-detect cleanup) → **RESOLVED**

Plan 14-07 Task 07-7 (`14-07-PLAN.md:566-579`) ends with `git rm code/src/app/api/admin/trigger-auto-detect/route.ts` + new commit + post-removal `npm run build`. Acceptance gate at line 607: `test ! -f` exits 0 AND a git commit on the branch contains the removal.

### LOW L-4 (process.exit + TypeScript control-flow) → **RESOLVED**

Plan 14-04 Task 04-1 (`14-04-PLAN.md:96-104`) explicit `exitWithError(...): never` helper recommended; choice between inline pattern and helper documented with TS-pacification rationale.

### Round-1 W-DNS-1 (apex MX snapshot evidence) → **RESOLVED**

Plan 14-07 Task 07-6 has explicit Step 0 (PRE-snapshot at lines 321-330) AND Step 4b (POST-snapshot at lines 393-405) writing to `14-VERIFICATION.md`. Byte-identical comparison + stop-if-different protocol. Acceptance criteria line 466 enforces evidence persistence.

---

## NEW Defects Introduced by Revisions

### N-BLOCKER-1 (NEW BLOCKER) — Lambda writes AuditLog action `email_suppressed_added`, which is NOT in the 5 enum values self-healed by Plan 14-01

**Where:**
- Plan 14-06 Task 06-1 (`14-06-PLAN.md:154`): `await AuditLog.create({ ... action: 'email_suppressed_added', ... })`
- Plan 14-06 Task 06-1 (`14-06-PLAN.md:159`): `console.log(JSON.stringify({ tag: 'audit', action: 'email_suppressed_added', ... }))`
- Plan 14-06 Task 06-3 test case 5 (`14-06-PLAN.md:324`): asserts `AuditLog.create called with action: 'email_suppressed_added'`
- Plan 14-06 must_haves (`14-06-PLAN.md:39`): "AuditLog write on suppression: Lambda writes an AuditLog doc with `action: 'email_suppressed_added'`"

But D-NEW-14-C revision (`14-CONTEXT.md:41`) lists the 5 values as: `bounce`, `complaint`, **`auto_suppressed`**, **`email_unsuppressed`**, `anthropic_unavailable_fallback`. The PRE-revision context (`14-CONTEXT.md:351`) said `email_suppressed_added`, `email_suppression_removed`, `anthropic_unavailable_fallback` — the revision renamed/replaced them. **Plan 14-06 was NOT updated to match the revised naming.**

**Failure mode:** Plan 14-01 Task 01-4 extends the enum with `auto_suppressed` (NOT `email_suppressed_added`). At production runtime, the Lambda's first hard-bounce-threshold suppression event triggers `AuditLog.create({ action: 'email_suppressed_added', ... })` → Mongoose enum validation REJECTS the write → Lambda logs an error → audit trail is missing for every suppression. Suppression itself still works (Account.email_suppressed=true is set by `applySuppression` BEFORE the audit write at line 144-148), but the auditability requirement under D-15 ("Lambda is SOLE WRITER... with audit-trail") is silently broken.

Plan 14-07 T07-7 verification (`14-07-PLAN.md:599`) reads `AuditLog.ts (current enum values...)` — the operator MIGHT catch this manually during D-18 verification, but the discovery path is reactive (after the production-broken state already exists), not preventive. The defense-in-depth pre-deploy gate in 07-6 (lines 307-317 and 425-432) checks for the 5 D-NEW-14-C values — it does NOT check the Lambda code's emitted action values, so a code/enum mismatch slips through.

**Severity:** BLOCKER. The whole point of the D-NEW-14-C revision was to align the enum with what the codebase emits. The Lambda still emits the old names. This silently breaks D-15 + D-NEW-14-C's joint intent.

**Fix path (one of):**
1. (CLEANEST) Plan 14-06 Task 06-1 changes `action: 'email_suppressed_added'` → `'auto_suppressed'` (lines 154 + 159). Plan 14-06 Task 06-3 test case 5 updates the assertion (line 324). Plan 14-06 must_haves rewords (line 39). Plan 14-07 Task 07-3's un-suppress endpoint already uses `'email_unsuppressed'` (matches the revised list); admin un-suppress endpoint is unaffected.
2. Plan 14-01 Task 01-4 adds `email_suppressed_added` to the 5 → 6 values total. Update D-NEW-14-C in CONTEXT.md. Update Plan 14-07 deploy gate.
3. Plan 14-01 Task 01-4 uses BOTH (additive, idempotent superset of old + new names). Update Plan 14-07 T07-6 + T07-7 to check the consumed names.

**Recommended:** Option 1. Single-token rename across 4 lines in `14-06-PLAN.md` (lines 39, 154, 159, 324). Tightest fix.

---

### N-MED-1 (NEW MEDIUM) — Phase 12 cross-render of `digest.hbs` produces empty `{{appUrl}}` in the footer partial

**Where:** Plan 14-02 Task 02-2 (`14-02-PLAN.md:98`) defines `_partials/footer.hbs` containing `\n--\nteam-sync · {{appUrl}} · You're receiving this because you follow projects.\n`. The footer is included via `{{> footer}}` in `digest.hbs` (line 112).

**Problem:** Phase 12's `commitDigestsToGit()` in `12-CONTEXT.md:81` renders the same `digest.hbs` template with vars `{ date: yesterday(), project_name, threads }` — **no `appUrl` field**. Handlebars renders undefined as empty string by default, so committed `digests/YYYY-MM-DD.md` will contain a degraded footer:

```
team-sync ·  · You're receiving this because you follow projects.
```

with a stray double-space and an email-only sentence ("you're receiving this") that makes no sense in a committed git file (the audience is a git repo viewer, not an email recipient).

**Severity:** MEDIUM. Visible-in-production cosmetic defect in git-committed files that lives forever in commit history. Not flagged in round 1 because Phase 12's `commitDigestsToGit()` was not yet specified — it was unblocked by D-NEW-14-A in this revision wave.

**Fix path:** Make footer content conditional in Plan 14-02 Task 02-2. E.g., `{{#if appUrl}}team-sync · {{appUrl}} · You're receiving this...{{else}}team-sync — daily digest{{/if}}`. Single-line edit; no Phase 12 ripple.

---

### N-MED-2 (NEW MEDIUM) — Plan 14-07 deploy-gate enum check is fragile (string-presence-only)

**Where:** Plan 14-07 Task 07-6 (`14-07-PLAN.md:307-317` and `14-07-PLAN.md:425-432`) deploy gate.

**Problem:** The check only verifies the string literal appears SOMEWHERE in the file via `src.includes(\`'${v}'\`)`. It does NOT verify:
- The literal is inside the Mongoose `enum: [...]` array (could be in a comment, a different field, a docstring)
- The literal is also in the TypeScript union (D-NEW-14-C step 4 requires BOTH)

Plan 14-01 Task 01-4 acceptance gates (line 133) use the same string-presence-only approach, so this defect compounds.

**Failure mode:** If a developer adds `// TODO: remove 'bounce' from enum` while reverting the schema, the gate passes but the schema rejects writes at runtime. The first bounce event would error: `ValidationError: bounce is not a valid enum value for path action`.

**Severity:** MEDIUM. The first-write failure surfaces immediately and is loud — but it surfaces in production.

**Fix path:** Replace string-presence with runtime schema introspection. E.g., `tsx code/scripts/audit-enum-check.ts` that imports `AuditLog` and inspects `AuditLog.schema.path('action').options.enum`. 5 lines of script; removes the parse-vs-presence gap entirely.

---

### N-LOW-1 (NEW LOW) — `runMorningDigest()` implicit `connectDB` dependency

**Where:** Plan 14-05 Task 05-1 (`14-05-PLAN.md:110-184`). The refactored `runMorningDigest()` directly calls `getYesterdayActivity()` (line 111) without an explicit `await connectDB()` first. The inner `getYesterdayActivity()` (line 84) calls `connectDB()` at step 1.

**Severity:** LOW. Works correctly today; cosmetic / documentation issue. If a future caller of `runMorningDigest()` reorders or wraps it inside an existing transaction, the dependency is non-obvious.

**Fix path:** One-line comment in `runMorningDigest()` body: `// connectDB() handled inside getYesterdayActivity()`.

---

### N-LOW-2 (NEW LOW) — Phase 12 cross-render distinct-project-count cosmetic

**Where:** `12-CONTEXT.md:83`: `commitMessage: chore(team-sync): daily digest ${formatDate(yesterday())} — ${threads.length} threads across ${new Set(threads.map(t => t.project_id)).size} project(s)`

**Problem:** Phase 12 derives "across N project(s)" from `new Set(threads.map(t => t.project_id)).size` where `threads` is the per-project group (after `byProject` reduction lines 77-85). The distinct project count is ALWAYS 1 inside that loop iteration. The commit message would always read "across 1 project(s)" — defeating the cross-project visibility intent.

**Severity:** LOW. Cosmetic — the digest content is correct. Not Phase 14's responsibility.

**Fix path:** Flag for Phase 12 plan-check. Phase 14 plans are NOT impacted.

---

### N-LOW-3 (NEW LOW) — Plan 14-06 Task 06-3 doesn't commit to factoring Lambda models

**Where:** Plan 14-06 Task 06-3 (`14-06-PLAN.md:350-352`): "Researcher recommendation: factor out into `infra/lambda/email-events-processor/models.ts` exported from `index.ts`. If factoring isn't tractable, use `vi.spyOn`..."

**Problem:** The plan leaves the factoring choice to execution time. Tests may end up brittle because Mongoose model definitions inline in `index.ts` are awkward to mock.

**Severity:** LOW. Execution-time decision documented; planning-detail flag, not goal-blocker.

**Fix path:** Plan 14-06 picks "factor models into `models.ts`" upfront so tests can `vi.mock('./models')`. Minor refactor; folds into Task 06-1.

---

## Cross-Phase Contract Verification (Detailed Table)

### Contract 1: `renderTemplate(name, vars, variant)` exact signature

| Site | Expected | Found | Verdict |
|---|---|---|---|
| Plan 14-02 T02-1 action body (line 69) | `(name: string, vars: Record<string, unknown>, variant: 'text' \| 'html'): string` | Exact match | PASS |
| Plan 14-02 T02-1 acceptance (line 84) | Grep for exact signature literal | Present | PASS |
| Phase 12 `12-CONTEXT.md:36-40` | Same signature | Same | PASS |
| Plan 14-02 verification (line 356) | Exit 0 on grep | Present | PASS |

**Verdict: PASS.**

### Contract 2: `getYesterdayActivity()` return shape

| Site | Expected | Found | Verdict |
|---|---|---|---|
| Plan 14-05 T05-1 action body (lines 75-81) | `Promise<Array<{ account; project_id; project_name; threads: ThreadSummary[] }>>` | Exact match | PASS |
| Plan 14-05 ThreadSummary (lines 68-73) | `{ project_id; project_name; title; synopsis }` | Match | PASS |
| Phase 12 `12-CONTEXT.md:43-53` | Same outer shape; threads inner items have `title; synopsis; project_id; project_name` | Match | PASS |
| Acceptance (line 207) | Grep multi-key signature literal | Present | PASS |

**Verdict: PASS.**

### Contract 3: 1 narrow ARN grant in Plan 14-03

| Site | Expected | Found | Verdict |
|---|---|---|---|
| Plan 14-03 T03-2 (lines 178-184) | Single `addToPolicy` with sid `GetSecretGithubOauthEncKey`, resources `[props.config.secrets.githubOauthEncKeyArn]` | Exact | PASS |
| Plan 14-03 T03-2 acceptance (line 206) | Synth check: ≥4 ARN-scoped Resource fields (3 from Phase 13 + 1 from Phase 14) | Present | PASS |
| Plan 14-03 T03-2 wildcard sanity (line 207) | Zero `teamsync/*` in any synth Resource field | Present | PASS |
| Phase 13 sid convention (`13-02-PLAN.md:391-393`) | `GetSecretJwtSecret`, `GetSecretMongodbUri`, `GetSecretGithubApp` (3 sids); Phase 14 adds `GetSecretGithubOauthEncKey` (4th sid) | Match | PASS |

**Verdict: PASS.**

### Contract 4: 5-value AuditLog enum self-heal + defense-in-depth

| Site | Expected | Found | Verdict |
|---|---|---|---|
| Plan 14-01 T01-4 file-existence guard (line 108) | `fs.existsSync` + exact stderr + `process.exit(1)` | Present | PASS |
| Plan 14-01 T01-4 idempotent extension (lines 112-114) | In-place append; no-op branch with log | Present | PASS |
| Plan 14-01 T01-4 acceptance (lines 127-135) | All 5 string literals grep + node parse | Present | PASS |
| Plan 14-07 T07-6 pre-foundation-deploy gate (lines 307-317) | Same 5-value `node -e` check | Present | PASS |
| Plan 14-07 T07-6 pre-app-deploy gate (lines 425-432) | Re-check immediately before `cdk deploy TeamSync-app` | Present | PASS |
| Idempotency proof | Running pre-flight twice produces same file; no-op log on 2nd run | Step 5 (line 114) | PASS |
| **Consumer alignment** | All values consumed in 14-06 + 14-07 match the 5 | Lambda emits `email_suppressed_added` (NOT in 5) | **FAIL → N-BLOCKER-1** |

**Verdict: PASS-WITH-NOTE for the mechanism.** Self-heal protocol is correct and idempotent. **FAIL on consumer alignment** — see N-BLOCKER-1.

---

## Summary of Findings

| Severity | Count | Items |
|---|---|---|
| BLOCKER (NEW) | 1 | N-BLOCKER-1 (Lambda action name mismatch with revised enum) |
| MEDIUM (NEW) | 2 | N-MED-1 (footer.hbs appUrl in git context), N-MED-2 (string-presence enum check) |
| LOW (NEW) | 3 | N-LOW-1 (connectDB implicit dep), N-LOW-2 (Phase 12 distinct count cosmetic), N-LOW-3 (Lambda model factoring) |
| Round-1 BLOCKER | 0 unresolved | All resolved |
| Round-1 HIGH | 0 unresolved | All resolved |
| Round-1 MEDIUM | 0 unresolved | All resolved |
| Round-1 LOW | 0 unresolved | All resolved |

---

## Recommendation

1. **MANDATORY (BLOCKER):** Fix N-BLOCKER-1 by renaming `email_suppressed_added` → `auto_suppressed` in Plan 14-06 must_haves (line 39), Task 06-1 (lines 154, 159), and Task 06-3 test 5 (line 324). Single-token revision across 4 lines.
2. **RECOMMENDED (MEDIUM):** Fold N-MED-1 fix into Plan 14-02 Task 02-2 (conditional `{{#if appUrl}}` in `footer.hbs`).
3. **RECOMMENDED (MEDIUM):** Replace Plan 14-07 T07-6 string-presence enum check with runtime schema introspection (N-MED-2).
4. **OPTIONAL (LOW):** N-LOW-1, N-LOW-3 are cosmetic/documentation; flag during execution but do not gate.
5. **OPTIONAL (LOW):** N-LOW-2 is a Phase 12 surface; carry to Phase 12 plan-check.

After the N-BLOCKER-1 fix: verdict = **PASS-WITH-NOTES**, plans are EXECUTION-READY.

---

## Independent Review Confirmation

Fresh context. All 7 PLAN.md files re-read in full. 14-CONTEXT.md `<post_plan_check_revision>` block read in full. Round-1 PLAN-CHECK file read in full. Phase 12's 12-CONTEXT.md cross-checked for the locked contracts. Phase 13's 13-02-PLAN.md cross-checked for sid naming convention compatibility. REQUIREMENTS.md + ROADMAP.md re-read for goal-backward verification. HANDOFF.json `staged_secrets_v2_0_pre_flight` + `to_stage_during_phase_14_execute` confirmed populated as Plan 14-03 T03-0 expects (3 + 1 entries; suffix backfill protocol intact).

No PLAN.md, CONTEXT.md, or other artifact modified.

**Reasonable defaults documented:**
- N-BLOCKER-1 is classified as BLOCKER (not WARNING) because it produces a silent audit-trail break in production — D-NEW-14-C's whole purpose was to align enum with codebase; this gap defeats that purpose.
- N-MED-1 is MEDIUM (not LOW) because the broken footer rendering lives forever in committed git history — non-trivially recoverable.
- N-MED-2 is MEDIUM (not LOW) because the failure surfaces only in production after first event, but the failure IS loud once it occurs.
