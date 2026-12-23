# Phase 10 -- Independent Plan Check

**Date:** 2026-05-21
**Reviewer:** gsd-plan-checker (spawned out-of-band by user)
**Phase:** 10 -- GitHub Auth + Storage Hybrid Foundation
**Stance:** FORCE -- assume flawed until proven otherwise

---

## Independent Review Confirmation

This review is independent of the original inline self-check. I re-derived findings goal-backward from CONTEXT.md, REQUIREMENTS.md, and the canonical references.

---

## Verdict: PASS-WITH-NOTES

The 6 plans, executed in order, will deliver the bulk of what CONTEXT.md promises. 19/19 locked decisions and 10/10 requirements have implementing tasks. However, several HIGH-severity defects must be addressed before execution; they will surface during Phase 11/12 integration and be expensive to retro-fix.

---

## 1. Goal-Backward Coverage Matrix

### CONTEXT.md Locked Decisions

| Decision | Covered By | Quality | Notes |
|----------|------------|---------|-------|
| D-01 Bridge OAuth to JWT | 10-01 / 10-02 / 10-03 | Strong | JWT mint mirrors login route; withAuth unchanged |
| D-02 OAuth token encrypted at rest | 10-01, 10-02, 10-03 | Strong | AES-256-GCM with 12-byte IV |
| D-03 v1 link-prompt | 10-01 + 10-03 T2/T4/T8 | Strong | link_pending cookie threading concrete |
| D-04 Single-CTA login | 10-03 T7 | Strong | ?legacy=1 fallback preserved |
| D-05 github_repos length=1 | 10-01 T2 + 10-04 T4 | Strong | Schema validator + route check |
| D-06 Presence-based v1/v2 | 10-01 + 10-06 | Strong | |
| D-07 .team-sync.yml on-render | Phase 11 (deferred) | Acceptable | Plan correctly defers |
| D-08 v1 thread/reply in MongoDB | 10-01 + 10-05 T3 verifier read-only | Strong | |
| D-09 AuditLog schema + 365d TTL | 10-01 T3 | Strong | All 8 actions; TTL 31536000 |
| D-10 Audit scope writes + OAuth | 10-02 + 10-03 + 10-04 callers | Strong | |
| D-11 Structured console.log dual-write | 10-02 T4 | Strong | |
| D-12 4-step wizard | 10-04 T3/T4/T7 | Strong | |
| D-13 Always-offer scaffold + merge-or-skip | 10-04 T1/T4/T7 | PARTIAL | See HIGH-3: 3-way merge UX silently reduced |
| D-14 .team-sync.yml transitional | 10-04 T1 | Acceptable | |
| D-15 No bulk migrate / no auto-prompt | 10-05 + 10-06 | Strong | |
| D-16 App GPG signs commits | 10-02 T6 | Strong | Committer email pattern documented |
| D-17 Branch-protect audit + SETUP.md | 10-05 T1/T5 | Strong | Programmatic enforcement deferred to v2.X |
| D-18 Per-repo access denial | 10-03 + 10-06 T5/T6 | Strong | |
| D-19 Dedicated GITHUB_OAUTH_ENC_KEY | 10-02 T2 + 10-05 T5 | Strong | Cross-phase note for Phase 14 captured |

Coverage: 19/19 decisions have implementing tasks. No silent omissions detected.

### REQUIREMENTS.md Coverage

| Req | Covered By | Status |
|-----|------------|--------|
| GHAUTH-01..06 | 10-01/02/03/04/05 | OK -- GHAUTH-03/04 are doc-only enforcement; D-17 explicitly defers programmatic enforcement to v2.X CISO review |
| STOR-01..04 | 10-01 + 10-04 + 10-05 + 10-06 | OK -- read path is Phase 11; foundation laid here is correct |

---

## 2. Downstream-Consumer Contracts

| Consumer | Required | Located? |
|----------|----------|----------|
| Phase 11 read path | getInstallationOctokit, checkRepoAccess | OK -- BUT see HIGH-2: withFreshToken MISSING from exports |
| Phase 11 | decryptToken | 10-02 T2 OK |
| Phase 11 | oauth_token_refresh emission | Enum present; caller is Phase 11 responsibility |
| Phase 12 write | putRepoFileContents signed | 10-02 T6 OK |
| Phase 12 | recordAudit git_push | OK |
| Phase 13 App Runner | Env-var list | 10-05 T5 SETUP.md OK |
| Phase 14 Secrets | teamsync/github-oauth-enc-key | OK |
| Phase 15 CloudWatch | tag:audit structured-line shape | 10-02 T4 OK |


---

## 3. Defects Found

### HIGH (must fix before execute)

**HIGH-1: Refresh-token persistence is MISSING from the Account schema.**
- Where: 10-01 T1 (schema) + 10-03 T2 (callback).
- Problem: RESEARCH Q1 explicitly states GitHub App user tokens DO expire when "Expire user authorization tokens" is enabled on the App config. Token exchange returns refresh_token, expires_in, refresh_token_expires_in. RESEARCH Q5 documents the refresh flow: re-encrypt + persist new access token, retry. But Plan 10-01 only adds github_oauth_token_enc (a single field for the access token). There is NO field for refresh_token. When the access token expires 8h later and refreshUserToken(refresh_token) needs to be called, no refresh_token exists on the Account doc.
- Impact: Phase 11 read path silently fails 8h after every sign-in. The "transparent refresh" promised by D-02 does not work.
- Fix: Either (a) add github_oauth_refresh_token_enc to Account schema in 10-01 T1 AND update encrypt-on-callback in 10-03 T2 to store both; or (b) confirm via App config that "Expire user tokens" is OFF and remove refreshUserToken from exports. Recommend (a).

**HIGH-2: withFreshToken<T>(account, op) helper from RESEARCH Q5 is NOT in github-app.ts exports.**
- Where: 10-02 T6 lists 9 exported functions; withFreshToken is NOT among them.
- Problem: RESEARCH Q5 commits to withFreshToken as the per-request 401-refresh wrapper. Phase 11 read path will call it.
- Impact: Phase 11 forced to duplicate refresh logic or loop back to Phase 10.
- Fix: Add withFreshToken<T>(account, op) to 10-02 T6 export list + corresponding it.todo in 10-02 T7.

**HIGH-3: Wizard Step 3 merge UX is silently deferred.**
- Where: 10-04 T7 wizard step 3 description.
- Problem: D-13 contractually promises three actions, including Merge (file exists with different content; show 3-way merge diff; user picks final content). The plan delivers (Create / textarea / Skip) -- it does NOT deliver a 3-way merge diff. The Merge button shows TEMPLATE content in a textarea, NOT the repo current content alongside the template.
- Impact: SCOPE REDUCTION failure mode (Dimension 7b). Wizard checks the D-13 box but does not deliver the merge UX the user signed off on. A user merging into a populated repo will lose existing file content unless they manually paste it in.
- Fix options:
  1. (Recommended) Add server endpoint /api/projects/[id]/github/file?owner&name&path that returns current repo content; wire step 3 to fetch on Merge; show side-by-side current vs template.
  2. Escalate to user as explicit scope reduction: v2.0 wizard ships create-or-skip only; 3-way merge deferred to v2.1.

**HIGH-4: Audit-failure semantics in callback are INCONSISTENT with the locked must_have.**
- Where: 10-03 T2 action step 8 footnote wraps recordAudit in try/catch.
- Problem: Plan 10-02 T4 must_haves.truths says "console.log failure cannot block but DB failure throws (audit is critical evidence)." Plan 10-03 contradicts by adding try/catch around recordAudit so DB failures during sign-in do NOT propagate. Policy fork between plans on the same wave-dependency chain.
- Impact: Phase 12 will 500 on audit DB failures; OAuth callback will swallow them. Either policy defensible, but plans must agree.
- Fix: Pick one policy. Pragmatic choice: change audit.ts contract to log + does not throw, with dual_write_failed flag in structured log so CloudWatch can alarm on lost rows. Update 10-02 T4 must_haves and acceptance.

**HIGH-5: Sentinel ObjectId pattern for no-account audit rows is undocumented in surface artifacts.**
- Where: 10-02 T4 action footnote uses sentinel ObjectId 000000000000000000000000.
- Problem: Sentinel is a valid lookup target. AuditLog account_id is required ObjectId ref. .populate(account_id) silently fails on these rows. CISO-review queries on account_id may miss not-in-org events because the auditor does not know about the sentinel.
- Impact: Q-10-SENTINEL-ID already user-approved; primary concern is operability.
- Fix: Accept as-is BUT mandate one mitigation: 10-01 T3 must export SYSTEM_ACTOR_ID = 000000000000000000000000 as a literal constant; 10-05 T5 SETUP.md audit-log section must document the sentinel value so CISO-query writers know to filter on it.

### MEDIUM (should fix)

- MED-1: Cross-plan task order in Wave 2 (10-03 vs 10-04) under-documented for parallel execution. End-to-end wizard test requires Wave 3 badge wiring. Fix: add note "For Wave 2 only, trigger wizard via temporary test-page button."
- MED-2: data-action=migrate-repo event-delegation pattern (10-06 T1/T6) is not documented in PATTERNS.md. Fix: refactor to onMigrateClick prop drilling (recommended) or add PATTERNS.md footnote.
- MED-3: First-user-becomes-host logic in 10-03 T2 step 7 has a race condition. Two parallel new-user OAuth callbacks could both observe no-host and both create themselves as host. Inherits v1 pattern. Fix: atomic findOneAndUpdate or document as known v2.0 limitation.
- MED-4: Email-or-github-id pre-validate (10-01 T1 step 5) may break existing test fixtures. Fix: add acceptance "cd code && npx vitest run exits 0 -- no regression in fixture-creating tests."
- MED-5: Account.updateOne in unlink route (10-03 T3) does not invalidate the in-memory access cache (RESEARCH Q10). Fix: add clearAccessCacheForAccount(accountId) export in github-app.ts; call from unlink. Or document 5-min TTL as bound.
- MED-6: proxy.ts PUBLIC_PATHS matcher semantics need verification (exact-match vs startsWith). Fix: add to 10-03 T5 acceptance.

### LOW (consider)

- LOW-1: audit-v1-projects.ts (10-05 T3) lacks a header comment indicating it is read-only.
- LOW-2: MigrateRepoWizard.tsx (10-04 T7) has no progress indicator during multi-file PUT loop.
- LOW-3: GITHUB_APP_PRIVATE_KEY env-var newline escaping is a common deploy footgun; 10-02 T6 getApp() should sanity-check.
- LOW-4: audit.ts setOctokitFactory pattern lacks AccountModel-injection equivalent for symmetry.
- LOW-5: SETUP.md (10-05 T5) does not include rotating-key procedure for GITHUB_OAUTH_ENC_KEY.

---

## 4. Open Questions Flagged for User

### Already-documented agent-chosen defaults (per spawn brief)

| Q-ID | Default | Assessment |
|------|---------|------------|
| Q-10-AUDIT-FAIL | try/catch + console-only fallback | Reasonable; resolve via HIGH-4 consistency fix |
| Q-10-SENTINEL-ID | 000000000000000000000000 sentinel | Reasonable but needs doc surface (HIGH-5) |
| Q-10-LOGOUT-AUDIT | logout = no audit; unlink IS audited | Reasonable; aligns with D-10 |

### NEW questions surfaced by this review

Q-NEW-1: Is the GitHub App configured with "Expire user authorization tokens" ON or OFF? Determines whether HIGH-1 requires the schema change. If OFF: remove refreshUserToken (dead code). If ON: refresh field is mandatory. **User must confirm App config.**

Q-NEW-2: Does wizard Step 3 ship without 3-way merge in v2.0 (HIGH-3 option 2), or must it deliver full 3-way merge (option 1)? D-13 contractually promises the full merge UX; plan as-written silently reduces it. **User must approve scope reduction or require full delivery.**

---

## 5. Security / Threat-Model Spot Checks

| Threat | Mitigation | Status |
|--------|------------|--------|
| OAuth CSRF | State cookie + HMAC, single-use | OK |
| XSS token exfiltration | httpOnly cookie + token-at-rest encrypted | OK |
| DB-dump token exfiltration | AES-256-GCM at rest | OK |
| OAuth code replay | State cookie consumed first callback | OK |
| GCM tag tamper | decryptToken validates tag | OK |
| First-user-host race | MED-3 flagged | Flagged |
| Side-channel timing on decrypt | N/A | OK |
| JWT-secret rotation invalidating OAuth tokens | Dedicated encryption key per D-19 | OK |
| Stolen link_pending cookie ATO | JWT-signed; 15min TTL; OAuth state HMAC | OK |

Threat model coverage is solid. Missing: token-at-rest key-rotation runbook (LOW-5).

---

## 6. Pattern Alignment

Each plan task references the documented PATTERNS.md analog. Spot checks:

- 10-01 T1 to Account.ts extend pattern OK
- 10-01 T3 to RequestLog.ts TTL + idempotent OK
- 10-02 T4 to notifications.ts centralization OK
- 10-03 T2 to login/route.ts JWT mint OK
- 10-03 T3 to logout/route.ts denylist OK
- 10-04 T1 to upload-constants.ts OK
- 10-04 T7 to ProjectModal + ProjectForm OK
- 10-05 T1 to accounts/[id]/status host-only OK
- 10-06 T1 to TagChip.tsx OK

No pattern reinvention. New patterns: encrypted-at-rest (no codebase analog; acceptable); event-delegation via data-attribute (see MED-2).

---

## 7. Atomic-Task Quality

| Plan | Tasks | Files | Atomicity |
|------|-------|-------|-----------|
| 10-01 | 4 | 7 | OK |
| 10-02 | 7 | 7 | T6 large (9 functions); could split T6a + T6b |
| 10-03 | 9 | 9 | T2 large (~200 lines) but coupling justifies |
| 10-04 | 7 | 9 | T7 large UI; cohesive |
| 10-05 | 5 | 4 | OK |
| 10-06 | 6 | 7 | OK |

Generally good. No tasks need forcible split.

---

## 8. Dependency Graph

Wave 1: 10-01, 10-02 (parallel)
Wave 2: 10-03, 10-04 (parallel; depend on 01+02)
Wave 3: 10-05, 10-06 (depend on 01+02+04)

No cycles. No forward references. Wave numbers match depends_on max+1.

Soft concern: 10-06 depends on 10-04 but not 10-03. Transitively-fine.

---

## 9. Verification Steps

Each plan has a verification block; all use TSC + vitest + appropriate manual checks. 10-06 explicitly requires manual UAT (autonomous: false). Adequate but a phase-level checklist should be lifted into a 10-SUMMARY.md at completion.

---

## 10. Top 3 Concerns (Summary for spawn-caller)

1. **HIGH-1 (refresh-token persistence):** Schema does not store github_oauth_refresh_token_enc; transparent refresh will not work past 8h. Blocker for Phase 11 integration.
2. **HIGH-3 (wizard merge UX scope reduction):** D-13 promises 3-way merge diff; plan delivers template-textarea only. User decision required.
3. **HIGH-2 (withFreshToken missing):** RESEARCH-Q5 commits to this helper; not exported. Phase 11 forced to duplicate or return here.

---

## 11. Recommendation

PASS-WITH-NOTES: proceed to execute Wave 1 (10-01, 10-02), but revise BEFORE Wave 2 to address:

1. HIGH-1: add refresh-token field to schema (small 10-01 patch).
2. HIGH-2: add withFreshToken export (small 10-02 patch).
3. HIGH-3: user decision required.
4. HIGH-4: harmonize audit-failure policy (text-only patch).
5. HIGH-5: document SYSTEM_ACTOR_ID sentinel (two-line patches).

Medium/low findings can be folded during execution.

Wave 1 can ship in parallel with revising Waves 2-3 -- none of the HIGH defects affect 10-01 or 10-02 except as additive patches.

---

*Independent plan-check complete.*
*Reviewer: gsd-plan-checker (independent of inline self-check)*
*Date: 2026-05-21*
