# Phase 14 — Independent Plan-Check (2026-05-21)

**Reviewer:** Independent `gsd-plan-checker` (fresh context, spawned post-inline-orchestrator)
**Phase:** 14 — SES Email Migration + Secrets Wiring (PC-02 middle)
**Artifacts reviewed:** 14-CONTEXT.md (20 D-decisions), 14-RESEARCH.md, 14-PATTERNS.md, 14-DISCUSSION-LOG.md, 14-01 through 14-07 PLAN.md (7 plans, ~35 tasks)
**Note:** Findings persisted by parent orchestrator from agent's verbatim response (agent's system instructions blocked direct write).

---

## Verdict: **PASS-WITH-NOTES (one BLOCKER)**

**Findings:** 1 BLOCKER + 1 HIGH + 5 MEDIUM + 4 LOW

Phase 14 plans achieve goal coverage for all 20 locked decisions and all 6 v2.0 requirements (MAIL-01..03, SEC-01..03, plus OPS-02 carry-forward). **3 cross-phase contract issues** must be addressed before execution; 5 medium issues warrant fixes during execution. None invalidates the phase goal; all are addressable via small edits.

---

## Goal-Backward Findings Table

| Goal | Where addressed | Status |
|---|---|---|
| D-01 Full email framework + template engine | 14-02 | COVERED |
| D-02 Handlebars 4.7.x | RESEARCH F1, 14-01, 14-02 | COVERED |
| D-03 Local-dev SMTP path | 14-02, 14-01 .env.example | COVERED |
| D-04 digest.ts → sendEmail() migration | 14-05 T05-1 | COVERED (minor schema gap — M2) |
| D-05 App Runner runtimeEnvironmentSecrets (4) | 14-03 T03-5 | COVERED |
| D-06 Whole-blob JSON for github-app + Zod parser | 14-03 T03-5 + 14-04 | COVERED |
| D-07 github-oauth-enc-key staging | 14-01 T01-7 (operator) | COVERED |
| D-08 Per-ARN IAM grants (replace `teamsync/*`) | 14-03 T03-2 | COVERED |
| D-09 SES subdomain verification | 14-03 T03-3, 14-07 T07-6 | COVERED |
| D-10 noreply@ from/reply-to | 14-02, 14-03 | COVERED |
| D-11 SES production access ticket | 14-07 T07-6 Step 5 | COVERED |
| D-12 SES → SNS → Lambda → MongoDB | 14-03 T03-3/03-4, 14-06 | COVERED |
| D-13 EmailEvent schema | 14-01 T01-2 | COVERED |
| D-14 Auto-suppress thresholds | 14-06 T06-1 | COVERED |
| D-15 Account.email_suppressed + digest skip | 14-01 T01-1, 14-05 T05-1 | COVERED |
| D-16 Admin "Recent failures" panel + manual unsuppress | 14-07 T07-1..05 | COVERED |
| D-17 Manual rotation only | Documented as deferred | COVERED |
| D-18 Anthropic graceful-fallback verification | 14-07 T07-7 | COVERED |
| D-19 SES TeamSync-DefaultConfigurationSet | 14-02, 14-03 | COVERED |
| D-20 Template hot-reload in dev | 14-02 loader.ts | COVERED |
| MAIL-01..03, SEC-01..03 | 14-02..07 | COVERED |

---

## DNS-Safety Check — Apex MX Preservation

**Verdict: PASS, with one warning (W-DNS-1, medium).**

- Plan 14-03 T03-3 provisions SES identity as `ses.Identity.domain('teamsync.example.com')` — strictly the subdomain.
- Plan 14-07 T07-6 Step 3 instructs operator to add records under Name `_amazonses.teamsync` and `<selector>._domainkey.teamsync` — strictly subdomain. GoDaddy auto-appends `.example.com` to produce subdomain-scoped records; apex MX untouched.
- DKIM CNAMEs scoped to `*._domainkey.teamsync.example.com` — different RR type + different label from apex MX, no conflict.
- RESEARCH F3 (SES inbound) explicitly SKIPPED — no MX record added on subdomain, **so no chance of apex MX being touched or shadowed.**
- RESEARCH F5 documents GoDaddy gotcha ("Don't include apex in Name field") — operator runbook explicit.

**W-DNS-1 (medium):** Plan 14-07 T07-6 acceptance does not include explicit verification that apex MX (`@` or `example.com`) is unchanged after DNS edits. **Fix:** Add `dig +short MX example.com` pre/post snapshot to acceptance criteria.

---

## digest.hbs Cross-PC Contract Verdict (Phase 12 consumer)

**Verdict: FAIL — contract mismatch requires fix before execution.**

### Issue C-1 (HIGH/BLOCKER)
Phase 12 Plan 12-05 imports `renderTemplate` from `@/lib/email/templates/loader` with signature `renderTemplate(name, vars, variant: 'text' | 'html'): string`. Phase 14 Plan 14-02 Task 02-1 exports only `getTemplate(name)` (returns `{text, html}` compiled delegates) and `loadTemplates()`. **Phase 12 will fail to compile.**

- Location: `.planning/phases/12-repo-write-path-markdown-editor/12-05-PLAN.md:84` (`import { renderTemplate } from '@/lib/email/templates/loader'`) vs. `14-02-PLAN.md:75-76` exports `getTemplate` + `loadTemplates`.
- **Fix:** add `renderTemplate(name, vars, variant)` convenience export to Plan 14-02 T02-1 that internally calls `getTemplate(name).text(vars)` or `.html(vars)`. Single-line addition.

### Issue C-2 (HIGH/BLOCKER)
Phase 12 Plan 12-05 expects `threadSummaries` items to have a `project_id` field (`new Set(threadSummaries.map(t => t.project_id)).size` — distinct-project count). Phase 14 Plan 14-05 T05-1 builds `threadSummaries` as `{title, synopsis}` only. **Phase 12's distinct-project count silently returns 1 regardless of activity**, breaking D-20 (commit message format).

- Location: Plan 14-05 line 113-116 (`threadSummaries = threads.map((t) => ({ title, synopsis }))`) vs. Plan 12-05 line 119 (`new Set(threadSummaries.map(t => t.project_id)).size`).
- **Fix:** Plan 14-05 T05-1 includes `project_id: t.project_id.toString()` in `threadSummaries` mapping. Field already on `t` (used at line 85 for `projectsWithActivity`). No template change.

### Issue C-3 (MEDIUM)
Phase 14 CONTEXT D-04 spec says sendEmail vars are `{date, account, threadSummaries}`. Plan 14-05 ships `{date, threadCount, threads, appUrl}` — `account` dropped, `threadSummaries` renamed to `threads`. Phase 12 line 270 calls `sendDigestToGit({ date, threadSummaries, project })`. Either rename both sides consistently OR document the rename.

---

## Defects Found

**BLOCKER (1):** B-1: Cross-phase contract gaps with Phase 12 (C-1 + C-2 above).

**HIGH (1):** H-1: AuditLog enum extension conditional, no pre-flight gate

Plan 14-01 T01-4 says "if AuditLog.ts does NOT exist, surface to operator." But if Phase 10 ships AFTER Phase 14 in execution order (PC-01/PC-02 parallel tracks allow this), Phase 14 plans 14-05, 14-06, 14-07 emit AuditLog action values that don't exist in the enum yet → Mongoose `enum: [...]` validation REJECTS the writes, silently breaking suppression auditability.

**Fix:** Plan 14-01 add explicit pre-flight check OR Phase 14 verification (14-07 T07-6 prereq gate) verify AuditLog model contains all 3 new actions BEFORE deploy.

**MEDIUM (5):**

- **M-1:** OPS-02 ownership mismatch — REQUIREMENTS.md line 218 assigns OPS-02 to Phase 15; Plan 14-07 T07-7 takes it on. Update REQUIREMENTS.md or mark Phase 15's OPS-02 as "verified upstream in Phase 14."
- **M-2:** D-04 vs Plan 14-05 var shape divergence (C-3 above).
- **M-3:** Plan 14-03 T03-1 ARN placeholder `XXXXXX` requires manual sequencing. **Fix:** add pre-flight T03-0 that reads `HANDOFF.json staged_secrets[3].arn_suffix` and FAILS if still `XXXXXX`.
- **M-4:** Plan 14-06 Lambda model schema duplication risk. PATTERNS flags it. Track as v2.X drift-detection trigger.
- **M-5:** Plan 14-02 T02-2 verifies `registerHelper.*eq` in loader.ts, but T02-1 (which creates loader.ts) doesn't include `registerHelper` in action body. Fold `Handlebars.registerHelper('eq', (a, b) => a === b)` into T02-1.

**LOW (4):**

- **L-1:** Plan 14-06 T06-1 captures `bounceType` inside `if (eventType === 'bounce')` branch, passes to `shouldAutoSuppress` after — `undefined` on complaint branch is fine but worth a comment.
- **L-2:** Plan 14-02 T02-5 uses `require()` inside `getTransport` — in ESM-only Next.js repos, will fail. Default to top-level-import + conditional-instantiation pattern.
- **L-3:** Plan 14-07 T07-7 creates `code/src/app/api/admin/trigger-auto-detect/route.ts` as "one-off" — no cleanup task. Will remain in production. **Fix:** final step `git rm` the route, or make it a one-time fixture.
- **L-4:** Plan 14-04 T04-1 TypeScript control-flow with `process.exit(1)` — commit to `exitWithError` helper explicitly.

---

## Open Questions Flagged for User

1. **OPS-02 reassignment in REQUIREMENTS.md?** CONTEXT D-18 takes ownership; REQUIREMENTS still says Phase 15.
2. **Add `renderTemplate(name, vars, variant)` to Plan 14-02 loader.ts?** Phase 12 imports it.
3. **Preserve `project_id` in Plan 14-05's `threadSummaries`?** Phase 12 distinct-project count depends on it.
4. **Plan 14-06 T06-3 testing of inline-defined models** — commit to factoring out into `models.ts` upfront?
5. **Confirm v1 fallback log line phrasing** — Plan 14-07 T07-7 says "match existing v1 fallback log message" but doesn't grep v1 codebase.
6. **`--require-approval never` on Plan 14-03 + 14-07 stack deploys** — confirm no manual gate on IAM change?

---

## Independent Review Confirmation

Fresh context. All 7 PLAN.md files read in full. CONTEXT, RESEARCH, PATTERNS read in full. Cross-phase contracts verified against Phase 10 (carry-forward), Phase 12 (downstream consumer), Phase 13 (upstream foundation). Current v1 `code/src/jobs/digest.ts` source read to confirm migration target.

No PLAN.md, CONTEXT.md, or other artifact modified.
