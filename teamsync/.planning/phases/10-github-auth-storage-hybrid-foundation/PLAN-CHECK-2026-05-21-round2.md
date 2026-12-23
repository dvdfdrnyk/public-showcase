# Phase 10 -- Independent Plan Check (Round 2)

**Date:** 2026-05-21
**Reviewer:** gsd-plan-checker (re-verification after revision pass)
**Phase:** 10 -- GitHub Auth + Storage Hybrid Foundation
**Stance:** FORCE -- assume revisions are flawed until proven otherwise
**Baseline:** PLAN-CHECK-2026-05-21.md (round 1, PASS-WITH-NOTES verdict, 5 HIGH + 6 MED + 5 LOW)

---

## Verdict: PASS-WITH-NOTES

The architectural pivot to GitHub-OAuth-ONLY is consistently applied across all 6 revised plans. All 5 HIGH-severity defects from round 1 are RESOLVED or have an explicit walkthrough decision applied. Cross-phase contracts for Phase 11 (withFreshToken<T>, Project.repo_profile, SYSTEM_ACTOR_ID) are concretely specified and discoverable in the plans. AuditLog enum is correctly expanded with oauth_signin_failed_not_in_org + oauth_signin_failed_no_verified_email per D-NEW-2/D-NEW-4 and the Phase 14 self-heal note is captured.

Two NEW issues surface from the revision itself -- neither blocks execution:
- **NEW-MED-1 (D-NEW-6 partial delivery via v1_content):** The "Mine" picker option in the 3-way merge UI will be permanently disabled in v2.0 because the wizard preview endpoint always returns v1_content: null, and no mechanism is specified for the wizard to populate it client-side. The promised 3-way merge collapses to a 2-way merge in practice. This is borderline scope-reduction (Dimension 7b) but is documented in the preview schema and the picker correctly handles the null case -- it is a documented partial, not a silent reduction.
- **NEW-LOW-1 (stale "bypass cache" wording in 10-06):** Plan 10-06 T3 references bypassing a "5-min in-memory cache" that is never built in Plan 10-02's github-app.ts (the access cache is a RESEARCH-Q10 future enhancement, not a Phase 10 deliverable). Misleading but not load-bearing.

Three MEDIUM / LOW findings from round 1 remain UNADDRESSED because they were not in scope for the OAuth-only pivot (MED-2 event delegation, MED-3 first-user-host race, MED-5 access-cache invalidation). These do not block execution; document them as known carry-overs.

Recommendation: **proceed to execute Wave 1 (10-01, 10-02)** without further revision. Treat NEW-MED-1 as a documented v2.0 cut and resolve it in Phase 11 follow-up (if v1_content sourcing becomes necessary) OR escalate now if user expects "Mine" to work for v2.0 ship.

---

## 1. Round-1 Findings -- Resolution Status

### HIGH findings

| # | Finding | R2 Status | Where Resolved | Confidence |
|---|---|---|---|---|
| HIGH-1 | Refresh-token persistence missing from Account schema | **RESOLVED** | 10-01 T1: github_oauth_refresh_token_enc field added with default null; 10-03 T2 step 7 encrypts both tokens; D-NEW-3 covers in CONTEXT | HIGH -- verified literal field declarations across 10-01 T1 action + acceptance + interface |
| HIGH-2 | withFreshToken<T> helper missing from github-app.ts exports | **RESOLVED** | 10-02 T6 export list now includes withFreshToken<T>; 10-02 T6 acceptance enumerates it explicitly; 10-02 T7 has it.todo cases covering refresh-on-401 + retry + audit emission | HIGH -- function name appears 27 times across plans; signature is concrete (account: AccountDocument, op: (accessToken: string) => Promise<T>): Promise<T> |
| HIGH-3 | Wizard Step 3 merge UX silently deferred | **RESOLVED with caveat** | 10-04 T7 rebuilds Step 3 as REAL 3-column diff with Mine/Theirs/Both/Custom picker per D-NEW-6; preview endpoint 10-04 T3 fetches existing repo content per template path; integration tests 10-04 T8 cover the picker behavior. **Caveat:** see NEW-MED-1 below -- v1_content always null means Mine is disabled; effectively 2-way merge | HIGH for structural fix; MEDIUM for full D-13 contractual delivery |
| HIGH-4 | Audit-failure policy contradiction (10-02 vs 10-03) | **RESOLVED** | 10-02 T4 implements non-throwing recordAudit with dual_write_failed flag per D-NEW-7; 10-03 T2 step 8 explicitly removes try/catch wrapper; truth statement updated in both plans; 10-05 SETUP.md documents the CloudWatch alarm path | HIGH -- implementation skeleton verified literal try/catch block at line 252-277 of 10-02 T4 action |
| HIGH-5 | SYSTEM_ACTOR_ID sentinel undocumented in surface artifacts | **RESOLVED** | 10-01 T3 exports SYSTEM_ACTOR_ID = '000000000000000000000000' from AuditLog.ts with JSDoc referencing D-NEW-2/D-NEW-4/D-NEW-8; 10-05 T5 SETUP.md section 4 documents the sentinel with 3 example CISO queries; 10-03 T2 callback imports and uses it for both failure paths | HIGH -- constant declaration is literal in 10-01 T3 action |

**All 5 HIGH defects RESOLVED.** The HIGH-3 caveat is reclassified as NEW-MED-1 below -- the structural fix shipped, but a follow-up sub-defect emerged from how v1_content is plumbed.

### MEDIUM findings

| # | Finding | R2 Status | Notes |
|---|---|---|---|
| MED-1 | Wave 2 wizard test requires Wave 3 badge wiring | **RESOLVED** | 10-04 T8 adds MigrateRepoWizard.test.tsx with jsdom + stubbed network -- no need for temporary test page or badge wiring. Wizard testable in isolation in Wave 2 |
| MED-2 | data-action=migrate-repo event-delegation pattern not documented in PATTERNS.md | **NOT-ADDRESSED** | Pattern survives unchanged in 10-06 T1 + T6. Acceptable carry-over -- no execution risk; document in PATTERNS.md at execution time |
| MED-3 | First-user-becomes-host race condition in callback | **NOT-ADDRESSED** | Plan 10-02 T6 findOrClaimV1Account inherits the v1 pattern (Account.findOne({ role: 'host' }) + isFirstUser = !host) without atomic findOneAndUpdate. Same race window survives. Acceptable for v2.0 (internal team; first-user-host event is one-time) |
| MED-4 | Email-or-github-id pre-validate may break test fixtures | **RESOLVED** | 10-01 T1 step 6 explicitly states 'DO NOT add the email-or-github-id pre-validate hook' under OAuth-only direction; the pre-revision validator is removed entirely. Fixture-breaking risk eliminated |
| MED-5 | Account.updateOne in unlink does not invalidate in-memory access cache | **NOT-ADDRESSED but moot** | No in-memory access cache exists in Plan 10-02 github-app.ts (RESEARCH-Q10 is a future enhancement). 10-06 T3 'bypass cache' wording is aspirational. See NEW-LOW-1 below |
| MED-6 | proxy.ts PUBLIC_PATHS matcher semantics need verification | **PARTIAL** | 10-03 T6 acceptance lists explicit paths but acknowledges 'If the matcher in proxy.ts uses startsWith semantics... If exact-match: list all paths explicitly.' The plan defers semantic discovery to execution. Acceptable -- implementer can read proxy.ts and adjust |

**3 MED resolved, 1 partial, 2 unaddressed (carry-overs).**

### LOW findings

| # | Finding | R2 Status | Notes |
|---|---|---|---|
| LOW-1 | audit-v1-projects.ts lacks read-only header comment | **PARTIAL** | 10-05 T3 action says '// Read-only verifier. Outputs CSV...' as a header comment -- acceptance criterion does not enforce it but the action specifies it. RESOLVED in spirit |
| LOW-2 | MigrateRepoWizard lacks progress indicator during multi-file PUT loop | **NOT-ADDRESSED** | 10-04 T7 mentions 'loading on click' but no per-file progress for the scaffolding loop. Carry-over |
| LOW-3 | GITHUB_APP_PRIVATE_KEY env-var newline escaping sanity check | **NOT-ADDRESSED** | 10-02 T6 getApp() does not add a sanity check on the PEM format. Carry-over -- common deploy footgun |
| LOW-4 | audit.ts setOctokitFactory pattern lacks AccountModel-injection equivalent | **NOT-ADDRESSED** | Test scaffolding for findOrClaimV1Account + withFreshToken uses MongoMemoryServer instead of model injection (per 10-02 T7 read_first). Acceptable -- Mongo-memory-server is a sufficient seam |
| LOW-5 | SETUP.md missing key-rotation procedure for GITHUB_OAUTH_ENC_KEY | **NOT-ADDRESSED** | 10-05 T5 covers env-var listing + AuditLog query reference but no rotation runbook for GITHUB_OAUTH_ENC_KEY. Carry-over -- operational concern, not a blocker for v2.0 ship |

**1 LOW partial, 4 unaddressed (carry-overs).**

### Architectural Pivot Verification

| Check | Status | Evidence |
|---|---|---|
| /api/auth/login POST returns 410 in v2.0 | YES | 10-03 T5 action + acceptance |
| /api/auth/register POST returns 410 in v2.0 | YES | 10-03 T5 action + acceptance |
| No email/password fields on /login page | YES | 10-03 T8 acceptance 'Page contains NO email input, NO password input, NO ?legacy=1 conditional' |
| No ?legacy=1 query param branch | YES | 10-03 T8 explicit removal |
| No link_pending cookie | YES | 10-03 T1 + T2 + T10 explicit removal acknowledged |
| verifyOrgMembership gate at callback (D-NEW-2) | YES | 10-02 T6 exports + 10-03 T2 step 4 |
| getPrimaryVerifiedEmail gate at callback (D-NEW-4) | YES | 10-02 T6 exports + 10-03 T2 step 5 |
| v1 claim flow (D-NEW-1) | YES | 10-03 T2 case C + 10-03 T3 confirm-claim endpoint + 10-03 T9 /login/claim page |
| Refresh-token persisted (D-NEW-3) | YES | 10-01 T1 schema + 10-03 T2 step 7 encrypts both + 10-03 T4 unlink clears both |
| AuditLog action enum includes failure actions | YES | 10-01 T3 enumerates all 10 actions including oauth_signin_failed_not_in_org + oauth_signin_failed_no_verified_email |
| Project.repo_profile persisted (D-NEW-9) | YES | 10-01 T2 schema + 10-04 T4 link route persists alongside github_repos + 10-04 T5 unlink clears |
| SYSTEM_ACTOR_ID sentinel exported (D-NEW-8) | YES | 10-01 T3 export + 10-05 T5 SETUP.md docs |
| Phase 14 enum self-heal note captured | YES | 10-01 T3 action: 'Phase 14 will self-extend this enum with bounce, complaint, auto_suppressed, email_unsuppressed, anthropic_unavailable_fallback per Plan 14-01 -- that is Phase 14 responsibility, not Phase 10' |

**OAuth-only pivot consistently applied. No stale email/password sign-in references survive.** (All grep hits for 'password' / 'email/password' / 'legacy=1' / 'link_pending' / 'bcrypt' are intentional -- claim-flow descriptions, retirement language, or explicit removal documentation.)

---

## 2. NEW Findings (introduced by revision or pivot)

### NEW-MED-1 -- D-NEW-6 partial delivery: v1_content always null collapses 3-way merge to 2-way

**Severity:** MEDIUM (borderline BLOCKER if user expects 'Mine' to function in v2.0)

**Where:**
- 10-04-PLAN.md line 222: `// v1_content_map?: Record<string, string>;   // OPTIONAL -- wizard may send v1 markdown content per 'logical path' for the 3-way comparison. v2.0 ship: omit if no v1-to-template mapping exists; the wizard derives v1_content client-side from existing Project paths.`
- 10-04-PLAN.md line 241: Server builds preview entries with `v1_content: null /* v1_content placeholder -- wizard may supply this client-side for paths that map from v1 markdown */`
- 10-04-PLAN.md line 496: Step 3 component renders v1 column 'may be null -- if so, omit this column and the diff is 2-way template-vs-repo'
- 10-04-PLAN.md line 499: Mine picker is 'disabled if v1_content is null'

**Problem:** The D-NEW-6 walkthrough decision restored the 'REAL 3-way merge UX' specifically because the pre-revision plan reduced D-13 to a template-only textarea. The revised plan delivers the structural fix (3-column diff component, Mine/Theirs/Both/Custom picker) -- but the mechanism to populate v1_content is never specified. The server returns null; the client-side derivation is a comment ('wizard may supply this') with no implementing task. The picker will run with 'Mine' permanently disabled, making the 3-way merge UI effectively a 2-way merge (template vs. existing repo) in v2.0 production.

**Is this scope reduction (Dimension 7b)?** Borderline:
- AGAINST: The reduction is documented explicitly in three places (preview schema, server-side comment, client-side rendering instruction). The picker correctly handles the null case. CONTEXT.md D-NEW-6 itself says 'Left column: v1 markdown / profile template / existing repo' -- the wizard exposes the column structure but v2.0 cannot populate the v1 side.
- FOR: A user reading D-NEW-6 in CONTEXT.md sees '3-way merge with Mine option' as a contractual commitment; the plan silent decision that 'Mine = disabled' reduces that commitment without an explicit walkthrough.

**Impact:** Users migrating populated repos will see the Mine option grayed out. The Both option (which concatenates v1_content + separator + repo content) will produce only the separator + repo content (because v1_content is null). User experience is two of four picker options non-functional.

**Fix options:**
1. (Recommended) Add a Plan 10-04 sub-task: server preview endpoint accepts an optional v1_paths_map: Record<string,string> body param; wizard client populates it from the current Project paths field (the v1 markdown content collection). Server returns the v1_content value alongside template/existing. Roughly +1 task in Plan 10-04 or extend T3 + T7.
2. Accept as documented v2.0 cut; escalate explicitly: 'Mine + Both picker options non-functional in v2.0; v1 content surfacing deferred to v2.1'. Add a 2026-05-21-v21-wizard-mine-option.md todo.
3. Hide the Mine + Both picker options entirely in v2.0 wizard (only Theirs + Custom available). Removes the disabled-state confusion at the cost of further reducing UX surface.

**Recommendation:** Option 1 if user expects D-NEW-6 to ship fully; Option 2 with explicit user acknowledgment otherwise.

### NEW-LOW-1 -- Plan 10-06 T3 references nonexistent '5-min in-memory cache'

**Severity:** LOW (wording issue only)

**Where:** 10-06-PLAN.md line 197: 'Call checkRepoAccess(token, owner, name) (BYPASS the 5-min cache by calling the github-app.ts function directly; cache is in-process and the lib function does not cache by default per RESEARCH Q10).'

**Problem:** No in-memory cache is built in Plan 10-02 github-app.ts. The cache RESEARCH-Q10 describes is a future enhancement (referenced in MED-5 carry-over). The 'BYPASS the 5-min cache' wording is aspirational and misleading -- checkRepoAccess just hits GitHub on every call already.

**Impact:** Implementer may waste cycles searching for a cache layer that does not exist. Minor docs hygiene issue.

**Fix:** Reword to 'checkRepoAccess hits GitHub on every call; this endpoint is the same as the preview endpoint access check but accepts only project_id (no owner/name body)' -- drop the 'bypass cache' framing.

### NEW-LOW-2 -- Plan 10-03 T6 PUBLIC_PATHS matcher semantics deferred to execution

**Severity:** LOW (already flagged in round-1 MED-6 partial resolution; surfaced again here for tracking)

**Where:** 10-03-PLAN.md lines 513-514: 'If the matcher in proxy.ts uses startsWith semantics (verify by reading the file): /login will match /login/claim, /login/denied, /login/no-email. If exact-match: list all paths explicitly. The acceptance criterion below covers both possibilities.'

**Problem:** The plan defers semantic discovery to execution. If the matcher is exact-match AND the implementer forgets to add /login/claim, /login/denied, /login/no-email to PUBLIC_PATHS, those D-NEW-1/D-NEW-2/D-NEW-4 redirect pages will hit the auth middleware and 401.

**Impact:** Possible runtime 401 on D-NEW-2 / D-NEW-4 rejection redirects if matcher is exact and implementer misses the explicit listing.

**Fix:** Plan 10-03 T6 should require the implementer to read code/src/proxy.ts first and verify the matcher type, then update the acceptance criterion to be specific about which paths must be listed.

---

## 3. Cross-Phase Contract Verification

| Contract | Phase 10 Provider | Phase 10 Status | Phase 11/12/14 Consumer Aware? |
|---|---|---|---|
| withFreshToken<T> exported from @/lib/github-app | Plan 10-02 T6 exports + T7 it.todo | YES -- task action lists it; acceptance enumerates it | Plan 11-CONTEXT.md references it; Phase 11 read path will consume |
| Project.repo_profile field on Project schema | Plan 10-01 T2 adds enum field + default null; Plan 10-04 T4 link route persists it | YES -- D-NEW-9 explicitly resolves Phase 11 HIGH-1 cross-phase defect | Plan 11-03 T1 + Plan 11-05 T3 will drop (as any) cast (per CONTEXT.md 'Phase 11 follow-up') |
| SYSTEM_ACTOR_ID exported from @/models/AuditLog | Plan 10-01 T3 exports const | YES -- used by Plan 10-03 T2 (org-gate + no-email failures) + 10-05 SETUP.md docs | Phase 14 may use for system-generated audit rows |
| AuditLog action enum includes oauth_signin_failed_not_in_org + oauth_signin_failed_no_verified_email | Plan 10-01 T3 enumerates 10 values | YES | Phase 14 will self-extend enum per D-NEW-14-C (acknowledged in 10-01 T3 action footnote) |
| dual_write_failed: true flag in structured audit log | Plan 10-02 T4 emits | YES -- 10-05 T5 SETUP.md documents the CloudWatch alarm | Phase 15 metric filter will alarm on this flag |
| GITHUB_OAUTH_ENC_KEY env var | Plan 10-02 T2 reads at call time | YES -- 10-05 T5 SETUP.md documents | Phase 14 SEC-01 will pre-stage in Secrets Manager (cross-phase note captured in CONTEXT.md deferred block) |
| getRepoFileContent helper in github-app.ts | Plan 10-02 T6 exports | YES -- used by Plan 10-04 T3 preview endpoint for D-NEW-6 | N/A (Phase 10-internal contract) |
| findOrClaimV1Account discriminated union return | Plan 10-02 T6 exports | YES -- used by Plan 10-03 T2 callback for D-NEW-1 branching | N/A (Phase 10-internal contract) |

**All cross-phase contracts are concretely specified in the plans and discoverable to downstream consumers.** No vague hand-wave on consumer-side requirements.

---

## 4. CONTEXT.md Decision Coverage (post-revision)

### Original D-block (post-supersede)

| Decision | Status | Covered By |
|---|---|---|
| D-01 (SIMPLIFIED bridge) | Covered | 10-03 T2 mints JWT directly; withAuth unchanged |
| D-02 (encrypted token at rest) | Covered | 10-01 T1 schema + 10-02 T2 encryption.ts |
| D-03 (v1 password migration) | SUPERSEDED to D-NEW-1 | -- |
| D-04 (sign-in UX + ?legacy=1) | SUPERSEDED to D-NEW direction | -- |
| D-05 (github_repos length=1) | Covered | 10-01 T2 schema validator + 10-04 T4 route validation |
| D-06 (presence-based v1/v2) | Covered | 10-01 T2 + 10-06 T2/T6 mixed list |
| D-07 (.team-sync.yml on-render) | Deferred to Phase 11 (acceptable) | -- |
| D-08 (v1 thread/reply in MongoDB) | Covered | 10-05 T3 read-only verifier |
| D-09 (AuditLog schema + 365d TTL) | Covered | 10-01 T3 |
| D-10 (audit scope) | Covered | 10-02 T4 + caller sites |
| D-11 (structured console.log dual-write) | Covered | 10-02 T4 |
| D-12 (4-step wizard) | Covered | 10-04 T3/T4/T7 |
| D-13 (always-offer scaffold + merge-or-skip) | Covered (D-NEW-6 restored REAL 3-way merge) | -- |
| D-14 (.team-sync.yml transitional) | Covered | 10-04 T1 |
| D-15 (no bulk migrate / no auto-prompt) | Covered | 10-05 T3 read-only + 10-06 T6 user-driven |
| D-16 (GitHub App GPG signs) | Covered | 10-02 T6 committer email pattern |
| D-17 (branch-protect audit + SETUP.md) | Covered | 10-05 T1 + T5 |
| D-18 (per-repo access denial) | Covered | 10-03 T2 callback + 10-06 T3/T6 no-access panel |
| D-19 (dedicated GITHUB_OAUTH_ENC_KEY) | Covered | 10-02 T2 + 10-05 T5 SETUP.md |

### D-NEW block (post-revision)

| Decision | Status | Covered By | Quality |
|---|---|---|---|
| D-NEW-1 (v1 claim flow) | Covered | 10-02 T6 findOrClaimV1Account + 10-03 T2 case C + 10-03 T3 confirm-claim + 10-03 T9 /login/claim page | STRONG |
| D-NEW-2 (org-membership gate) | Covered | 10-02 T6 verifyOrgMembership + 10-03 T2 step 4 + 10-03 T9 /login/denied page + 10-05 SETUP.md docs | STRONG |
| D-NEW-3 (refresh-token persistence + withFreshToken) | Covered | 10-01 T1 schema + 10-02 T6 withFreshToken + 10-03 T2 step 7 encrypts both | STRONG |
| D-NEW-4 (email + email-verification handling) | Covered | 10-02 T6 getPrimaryVerifiedEmail + 10-03 T2 step 5 + 10-03 T9 /login/no-email page | STRONG |
| D-NEW-5 (Account schema deltas full enumeration) | Covered | 10-01 T1 declares all 6 new fields + unique index on github_id + non-unique on github_login | STRONG |
| D-NEW-6 (wizard step 3 REAL 3-way merge) | Covered (with NEW-MED-1 caveat) | 10-04 T3 expanded preview endpoint + T7 3-column UI + T8 integration tests | PARTIAL -- v1_content always null collapses to 2-way merge in practice |
| D-NEW-7 (audit-failure policy log-only) | Covered | 10-02 T4 non-throwing recordAudit + 10-03 T2 step 8 try/catch removal + 10-05 SETUP.md CloudWatch alarm docs | STRONG |
| D-NEW-8 (SYSTEM_ACTOR_ID sentinel) | Covered | 10-01 T3 export + 10-05 T5 AuditLog query reference + 3 example CISO queries | STRONG |
| D-NEW-9 (Project.repo_profile field) | Covered | 10-01 T2 schema + 10-04 T4 link persists + 10-04 T5 unlink clears + 10-05 audit-v1-projects CSV column | STRONG |

**18/19 original decisions covered (1 SUPERSEDED + 1 deferred to Phase 11). 9/9 D-NEW decisions covered, with D-NEW-6 carrying a partial-delivery caveat surfaced as NEW-MED-1.**

---

## 5. REQUIREMENTS.md Coverage

Roadmap Phase 10 requirements: GHAUTH-01..06, STOR-01..04 (10 total).

| Req | Covered By | Round-2 Status |
|---|---|---|
| GHAUTH-01 | 10-01 + 10-02 + 10-03 | Covered (single app handles both flows) |
| GHAUTH-02 | 10-03 + 10-06 (org-gate enforces) | Covered |
| GHAUTH-03 | 10-05 T1 + T5 SETUP.md (doc-only per D-17) | Covered |
| GHAUTH-04 | 10-05 T5 SETUP.md (doc-only per D-17) | Covered |
| GHAUTH-05 | 10-02 T6 putRepoFileContents signed | Covered |
| GHAUTH-06 | 10-01 T3 + 10-02 T4 + 10-05 T5 | Covered |
| STOR-01 | 10-01 T2 (github_repos) + 10-04 (wizard) | Covered |
| STOR-02 | 10-05 T3 verifier (read-only confirms) | Covered |
| STOR-03 | Foundation laid; read path is Phase 11 | Deferred (acceptable) |
| STOR-04 | 10-04 (wizard) + 10-05 T3 (no bulk) | Covered |

10/10 requirements covered or properly deferred.

---

## 6. Atomic-Task Quality (revised plans)

| Plan | Tasks | Files | Atomicity | R2 Notes |
|---|---|---|---|---|
| 10-01 | 4 | 7 | OK | T1 dense (6 field additions + 3 indexes) but cohesive |
| 10-02 | 7 | 7 | OK | T6 still large (13 exported functions vs. round-1 of 9); could split T6a (OAuth + org/email gates) + T6b (installation + signed commits + getRepoFileContent) but cohesion argument still valid |
| 10-03 | 10 | 13 | OK | One additional task vs round-1 (T3 confirm-claim + T9 new claim/denied/no-email pages). T2 callback ~250 lines but the D-NEW-1..4 branching justifies cohesion |
| 10-04 | 8 | 10 | OK | T7 (wizard) large but explicit step-by-step decomposition; T8 separates integration tests cleanly |
| 10-05 | 5 | 4 | OK | T5 SETUP.md large but doc-only |
| 10-06 | 6 | 7 | OK | Mixed UI + UAT scenarios; UAT block is 10 scenarios, well-decomposed |

**Plan 10-03 grew from 9 tasks (round-1) to 10 tasks (round-2) -- adding T3 (confirm-claim endpoint) and net-new pages. Within the 5-task soft cap caveats: still acceptable given the strict per-task atomicity. Plan 10-02 grew from 7 to 7 tasks but T6 added 4 new exported functions -- borderline split-recommended.**

---

## 7. Dependency Graph (re-verified)

- Wave 1: 10-01 (no deps), 10-02 (no deps)
- Wave 2: 10-03 (depends on 10-01 + 10-02), 10-04 (depends on 10-01 + 10-02)
- Wave 3: 10-05 (depends on 10-01 + 10-02 + 10-04), 10-06 (depends on 10-01 + 10-02 + 10-04)

No cycles. No forward references. Wave numbers match max(deps)+1.

Soft concern (carried from round-1): 10-06 does not list 10-03 as a dependency but mounts D-NEW-1/D-NEW-2/D-NEW-4 UAT scenarios that exercise 10-03 callback. **Resolution:** This is acceptable -- Plan 10-06 autonomous: false UAT block is human-driven; the actual UI integration code (T1-T6) only depends on 10-01/02/04 artifacts. The UAT scenarios fail-soft if 10-03 is not deployed yet (sign-in will not work, but the UI code compiles).

---

## 8. Security / Threat-Model Spot Checks (revised plans)

| Threat | Mitigation | R2 Status |
|---|---|---|
| OAuth CSRF | state cookie + HMAC, single-use | OK -- 10-03 T1 short-lived state cookie + T2 byte-for-byte comparison |
| XSS token exfiltration | httpOnly cookie + at-rest encrypted | OK -- both access AND refresh tokens encrypted per D-NEW-3 |
| DB-dump token exfiltration | AES-256-GCM at rest | OK |
| OAuth code replay | state cookie consumed first callback | OK |
| GCM tag tamper | decryptToken validates tag | OK |
| First-user-host race | MED-3 carry-over (unchanged) | Acceptable -- internal team |
| JWT-secret rotation invalidating OAuth tokens | Dedicated encryption key per D-19 | OK |
| Stolen claim_pending cookie ATO | JWT-signed; 15min TTL; OAuth state HMAC | NEW under D-NEW-1 -- 10-03 T2 step 8 signs claim_pending with JWT_SECRET. **Acceptable**: ATO window is 15min and requires both (a) intercepting the cookie + (b) clicking Confirm. No worse than session-cookie ATO |
| Org gate bypass via skipping callback | callback is the sole gate | OK -- /api/auth/github/callback is the only path that mints the token cookie |
| No-verified-email bypass | callback gate at step 5 | OK -- D-NEW-4 gate runs before any Account lookup |
| Refresh token leak via /api/auth/me | both token fields stripped from response | OK -- 10-03 T7 destructures both fields |

**Threat model coverage strong. New threat surface from D-NEW-1 claim flow (stolen claim_pending cookie) adequately mitigated.**

---

## 9. Top Concerns (Summary for plan-phase orchestrator)

1. **NEW-MED-1 (D-NEW-6 partial delivery):** Mine picker option permanently disabled in v2.0 wizard because v1_content is always null. The 3-way merge UI ships structurally but acts as a 2-way merge. Borderline scope reduction. User decision needed: deliver fully (Option 1), accept as documented v2.0 cut (Option 2), or hide Mine/Both options entirely (Option 3).
2. **NEW-LOW-1 (10-06 T3 stale bypass-cache wording):** Misleading reference to a 5-min in-memory cache that is never built in Plan 10-02. Minor docs hygiene.
3. **NEW-LOW-2 (10-03 T6 PUBLIC_PATHS matcher semantics):** Deferred to execution. Minor risk if matcher is exact-match and implementer misses listing /login/claim/denied/no-email explicitly. 401 on rejection-redirect pages otherwise.

Carry-overs from round 1 (acceptable):
- MED-2: data-action event-delegation pattern undocumented in PATTERNS.md
- MED-3: first-user-host race (inherited v1 pattern)
- MED-5: access-cache invalidation on unlink (moot -- no cache exists)
- LOW-2..5: progress indicator, PEM newline sanity, model-injection symmetry, key-rotation runbook

---

## 10. Recommendation

**PASS-WITH-NOTES -- proceed to execute Wave 1 (10-01, 10-02) without further revision.**

The architectural pivot is consistent. All 5 HIGH defects from round 1 are RESOLVED. Cross-phase contracts are concretely specified. AuditLog enum is correctly expanded. Phase 14 self-heal is acknowledged.

**Before Wave 2 (10-03, 10-04 execution):**
- (Optional) Surface NEW-MED-1 to user. If user expects D-NEW-6 to ship fully with all four picker options functional, apply Option 1 (add v1_paths_map to preview endpoint + wizard client-side population). If user accepts the documented v2.0 cut, log a 2026-05-21-v21-wizard-mine-option.md todo.
- (Recommended) Fix NEW-LOW-1 wording in 10-06 T3 -- 2-line edit, no execution risk.
- (Recommended) Add a 10-03 T6 acceptance criterion: implementer must read proxy.ts matcher semantics before adding paths, and the acceptance must enumerate explicit paths if matcher is exact-match.

**During execution:**
- Watch for the v1_content gap during T7 wizard testing -- UAT Scenario 8 explicitly tests Mine/Both picker behavior, which will fail or be N/A under the current plan.
- Document any newly discovered MED-2/MED-3/MED-5/LOW-2..5 issues in the SUMMARY.md at completion; carry forward to v2.1 grooming.

Wave 1 can ship in parallel with addressing NEW-MED-1 -- no Wave 1 plan touches the wizard or check-access endpoint.

---

*Independent plan-check round 2 complete.*
*Reviewer: gsd-plan-checker (re-verification after revision)*
*Date: 2026-05-21*
