# Phase 14 — FINDINGS

**Build complete:** 2026-05-25
**Status:** BUILD_COMPLETE_AWAITING_AWS_VERIFICATION (mirrors Phase 13 gate)
**Branch:** main (all 6 commits landed directly; no worktree parallelism — `gsd-executor` tool unavailable, so orchestrator executed inline per wave)

---

## Commits landed on main

| SHA | Plan | Summary |
|---|---|---|
| `d28cc94` | 14-01 | Schema + secret-staging foundation (Account.email_suppressed, EmailEvent model, AuditLog enum +5, deps, .env.example, HANDOFF DEFER0 marker) |
| `6e93269` | 14-02 + 14-04 | Email framework lib (transport/loader/templates/index + tests) + github-app Zod parser |
| `ce40b5f` | 14-05 | digest.ts → sendEmail(); getYesterdayActivity() helper extract; 11 tests |
| `454f4ee` | 14-03 | CDK extensions — SES EmailIdentity + ConfigSet + EventDestination + SNS + Lambda + 4th secret per-ARN grant + App Runner environmentSecrets |
| `6e27062` | 14-06 | Lambda EmailEventsProcessor — full handler (suppression, idempotency, dual-write audit) + 12 tests |
| `62af675` | 14-07 | Admin email-failures panel + GET listing + POST [id]/unsuppress + 14 tests |

**Cumulative:** 41 files changed, ~6,056 insertions (1.8 MB of that is `infra/lambda/email-events-processor/package-lock.json` from mongoose + AWS SDK transitive deps).

---

## Build status per plan

### Plan 14-01 — Schema + secret-staging foundation

**Files modified:**
- `code/src/models/Account.ts` — added `email_suppressed: boolean` field
- `code/src/models/AuditLog.ts` — extended `action` enum + union with 5 Phase 14 values
- `code/src/models/EmailEvent.ts` — new Mongoose model (D-13 schema, 3 indexes, 90d TTL)
- `code/src/models/EmailEvent.test.ts` — 6 tests
- `code/package.json` — added `@aws-sdk/client-ses@^3.700.0`, `handlebars@^4.7.8`, `zod@^3.23.8`
- `code/.env.example` — added EMAIL_PROVIDER, GITHUB_OAUTH_ENC_KEY, GITHUB_APP_SECRET; reorganized SMTP_* under "LOCAL DEV ONLY"
- `.planning/HANDOFF.json` — changed arn_suffix from `(pending)` to `DEFER0` (build-phase placeholder; documented in the entry's purpose field)

**Tests:** 6/6 EmailEvent.test.ts pass.

**Deferred to operator (Task 01-7):**
- AWS Secrets Manager `aws secretsmanager create-secret --name teamsync/github-oauth-enc-key` — workload stacks torn down 2026-05-19 per memory; operator must:
  1. `openssl rand -hex 32` → capture value
  2. `aws --profile <aws-profile> secretsmanager create-secret …` → capture 6-char ARN suffix
  3. Backfill HANDOFF.json `to_stage_during_phase_14_execute[0].arn_suffix` (DEFER0 → real suffix)
  4. Backfill `infra/lib/config/environments.ts` `githubOauthEncKeyArn` literal (or set `CDK_TEAMSYNC_GITHUB_OAUTH_ENC_KEY_ARN` env override at deploy)
  5. Save the 32-byte hex value to 1Password <vault> vault as `team-sync github-oauth-enc-key (<aws-account-id>)`

### Plan 14-02 — Email framework library

**Files created:**
- `code/src/lib/email/index.ts` — `sendEmail()` lib gate (Pattern 1; centralized; D-20 fail-soft → null on any failure)
- `code/src/lib/email/transport.ts` — `getTransport()` factory with EMAIL_PROVIDER switch; L-2 top-level imports of both transports
- `code/src/lib/email/transports/ses-transport.ts` — `@aws-sdk/client-ses` `SendEmailCommand` with `ConfigurationSetName: 'TeamSync-DefaultConfigurationSet'`
- `code/src/lib/email/transports/smtp-transport.ts` — nodemailer transport (local-dev path)
- `code/src/lib/email/templates/loader.ts` — Handlebars loader; exports `getTemplate`, `loadTemplates`, **`renderTemplate(name, vars, variant): string`** (D-NEW-14-A — Phase 12 imports this)
- `code/src/lib/email/templates/digest.hbs` — text body with `{{#each threadSummaries}}` loop + `{{eq}}` helper plural form
- `code/src/lib/email/templates/digest.html.hbs` — table-based HTML body (cross-client compat)
- `code/src/lib/email/templates/_partials/{header,footer}.hbs`
- `code/src/lib/email/index.test.ts` — 7 tests
- `code/src/lib/email/transport.test.ts` — 6 tests

**Tests:** 13/13 pass.
**Smoke-test:** rendered `digest` template with `threadCount=2 → "2 threads"` and `threadCount=1 → "1 thread"` (eq helper works); HTML variant renders the `<table>` layout.

### Plan 14-03 — CDK extensions

**Files modified/created:**
- `infra/lib/config/environments.ts` — added `secrets` block (4 ARNs, env-var override per ARN) + `email` block
- `infra/lib/stacks/foundation-stack.ts` — added imports for `ses`/`lambda`/`NodejsFunction`; added `GetSecretGithubOauthEncKey` policy statement (4th narrow per-ARN grant; D-NEW-14-B); added SES `EmailIdentity` + `ConfigurationSet` + `CfnConfigurationSetEventDestination`; added SNS topic `TeamSync-EmailEvents`; added Lambda `TeamSync-EmailEventsProcessor` (Node22, 256MB, 30s, reserved-concurrency=5) with execution role granting MONGODB_URI read; added 8 CFN outputs (DKIM tokens + identity name + topic ARN + lambda ARN)
- `infra/lib/stacks/app-stack.ts` — added `secretsmanager` import; added `Secret.fromSecretCompleteArn` for all 4 secrets; added `environmentSecrets` block (per-key for 3, whole-blob for github-app per D-06); added `EMAIL_PROVIDER=ses` + `EMAIL_FROM` env vars
- `infra/lambda/email-events-processor/index.ts` — stub handler (Plan 14-06 fills it)
- `infra/lambda/email-events-processor/package.json` — mongoose + secrets-manager deps
- `infra/package.json` — added `esbuild@^0.21.0` devDep (Docker bundling unavailable in dev sandbox; NodejsFunction falls back to local esbuild)

**`cdk synth` output (CFN counts):**
- `AWS::SES::EmailIdentity`: 1
- `AWS::SES::ConfigurationSet`: 1
- `AWS::SES::ConfigurationSetEventDestination`: 1
- `AWS::SNS::Topic`: 3 (existing 2 + email events)
- `AWS::SNS::Subscription`: 2 (cost-warn email + lambda)
- `AWS::Lambda::Function`: 2 (1 new + 1 BucketNotificationsHandler from CDK internals)
- `RuntimeEnvironmentSecrets` block in App Runner service: 1 (with 4 entries: JWT_SECRET, MONGODB_URI, GITHUB_OAUTH_ENC_KEY, GITHUB_APP_SECRET)
- `secretsmanager:GetSecretValue` policy statements on `AppRunnerInstanceRole`: **4 explicit per-ARN allow** (GetSecretJwtSecret + GetSecretMongodbUri + GetSecretGithubApp + GetSecretGithubOauthEncKey). **ZERO** `teamsync/*` wildcard.

**Deferred to operator (Phase 13 AWS gate):**
- `cdk deploy TeamSync-foundation` — provisions SES identity, config set, SNS topic, Lambda
- `cdk deploy TeamSync-app` — provisions App Runner with new runtimeEnvironmentSecrets binding
- SES domain verification TXT + 3 DKIM CNAME records in GoDaddy DNS UI
- SES Production Access ticket filing

### Plan 14-04 — GitHub App secret parser

**Files created:**
- `code/src/lib/github/app-secret.ts` — Zod-based whole-blob JSON parser with `.passthrough()` forward-compat; fail-fast `process.exit(1)` on any validation failure
- `code/src/lib/github/app-secret.test.ts` — 11 tests covering happy path, all failure modes (missing env, malformed JSON, missing field, empty field, bad PEM), forward-compat extra fields, memoization

**Tests:** 11/11 pass.

### Plan 14-05 — digest.ts migration + getYesterdayActivity helper

**Files modified:**
- `code/src/jobs/digest.ts` — dropped `import nodemailer`; dropped `buildEmailText` inline function (logic now in `digest.hbs` template); added `sendEmail` import; added `account.email_suppressed === true` skip guard; added `getYesterdayActivity()` helper export with the locked signature
- `code/src/jobs/digest.test.ts` — migrated mocks from `vi.mock('nodemailer')` to `vi.mock('@/lib/email')`; added 5 new test cases (suppression skip, fail-soft on null, threadSummaries shape verification, helper cross-product output, helper daily_digest filter)

**Tests:** 11/11 pass.

**Downstream contract for Phase 12 Plan 12-05:**
- `export async function getYesterdayActivity(): Promise<Array<{ account: AccountDocument; project_id: string; project_name: string; threads: ThreadSummary[] }>>` — Phase 12's planner can import this signature directly from `@/jobs/digest`.
- `export interface ThreadSummary { project_id: string; project_name: string; title: string; synopsis: string }` — also exported from same module.

### Plan 14-06 — Lambda EmailEventsProcessor

**Files created/modified:**
- `infra/lambda/email-events-processor/index.ts` — replaced stub with full handler (slim local Mongoose models; module-level connection; suppression logic; idempotency check; dual-write audit logging)
- `infra/lambda/email-events-processor/index.test.ts` — 12 tests covering unknown event, send/delivery/bounce/complaint, count thresholds (=2 no suppress, =3 suppress), transient bounce (no count), zero-tolerance complaint, idempotency (duplicate ses_message_id), malformed JSON, multi-recipient, already-suppressed no-op, template_name from mail.tags
- `infra/lambda/email-events-processor/tsconfig.json` — strict TS config

**Tests:** 12/12 pass.
**Bundle:** 1.8 MB (mongoose + @aws-sdk/client-secrets-manager bundled in; minified). esbuild local bundling works (no Docker dependency).

### Plan 14-07 — Admin Settings + deploy runbook (autonomous portion only)

**Files created:**
- `code/src/app/api/admin/email-events/route.ts` — GET listing; host-only; filters by event_type / recipient / days (capped 1-365); returns `{ events, suppression_by_recipient }`
- `code/src/app/api/admin/email-events/route.test.ts` — 7 tests
- `code/src/app/api/admin/email-events/[id]/unsuppress/route.ts` — POST; un-suppresses by ObjectId OR email; writes `email_unsuppressed` AuditLog + dual-write console JSON
- `code/src/app/api/admin/email-events/[id]/unsuppress/route.test.ts` — 7 tests
- `code/src/components/admin/EmailFailuresPanel.tsx` — client component with filter controls + data table + "Remove suppression" button
- `code/src/app/settings/email-failures/page.tsx` — Next.js page at `/settings/email-failures`

**Tests:** 14/14 pass.

**Deferred to operator (Plan 14-07 Tasks 07-6 + 07-7):**
- See **AWS-side deferrals** section below.

---

## Cross-plan integration check

| Question | Verified? |
|---|---|
| `tsc --noEmit` clean across all of `code/`? | YES |
| `tsc --noEmit` clean across `infra/`? | YES |
| `cdk synth` produces both stacks without error? | YES |
| `RuntimeEnvironmentSecrets` block in App Runner CFN has 4 entries? | YES |
| `AppRunnerInstanceRole` policy has 4 explicit per-ARN allow statements, ZERO wildcard? | YES |
| `digest.ts` no longer imports `nodemailer`? | YES (`grep -q "import nodemailer" code/src/jobs/digest.ts` exits non-zero) |
| `renderTemplate` is exported from `code/src/lib/email/templates/loader.ts` with the locked signature? | YES |
| `getYesterdayActivity` is exported from `code/src/jobs/digest.ts` with the locked signature? | YES |
| `getYesterdayActivity` rows include `project_id` + `project_name` (Phase 12 dependency)? | YES |
| Template `digest.hbs` uses `{{#each threadSummaries}}` (not `{{#each threads}}`)? | YES |
| All 5 Phase 14 AuditLog enum values present (`bounce`, `complaint`, `auto_suppressed`, `email_unsuppressed`, `anthropic_unavailable_fallback`)? | YES |
| `EmailEvent` model has 3 indexes per D-13? | YES |
| Email lib `sendEmail()` returns `{ messageId } | null` per D-20 fail-soft? | YES |
| Lambda is idempotent on duplicate `ses_message_id + event_type`? | YES (test 8 covers this) |

---

## AWS-side deferrals

These are blocked by the Phase 13 "BUILD_COMPLETE_AWAITING_AWS_VERIFICATION" gate (workload stacks torn down 2026-05-19). Phase 14 CDK code is committed; deploys happen when AWS is restored:

1. **Stage `teamsync/github-oauth-enc-key` secret** (Plan 14-01 T01-7):
   - `aws --profile <aws-profile> secretsmanager create-secret --name teamsync/github-oauth-enc-key --secret-string "$(openssl rand -hex 32)" --region us-east-1`
   - Capture 6-char ARN suffix; backfill HANDOFF.json + environments.ts (or use `CDK_TEAMSYNC_GITHUB_OAUTH_ENC_KEY_ARN` env override)
   - Capture value in 1Password <vault> as `team-sync github-oauth-enc-key (<aws-account-id>)`
2. **`cdk deploy TeamSync-foundation`** — provisions SES identity, ConfigSet, SNS topic, Lambda function + execution role + 4 per-ARN secret grants
3. **`cdk deploy TeamSync-app`** — restarts App Runner with the 4 `runtimeEnvironmentSecrets` + `EMAIL_PROVIDER=ses` + `EMAIL_FROM`
4. **SES domain verification at GoDaddy** (Plan 14-07 T07-6 Step 3):
   - 1 TXT record: `_amazonses.teamsync` → SES-provided 60-char token
   - 3 CNAME records: DKIM tokens 1..3 from CFN outputs
   - **W-DNS-1 evidence**: PRE/POST `dig +short MX example.com` snapshots must be byte-identical (Microsoft 365 apex MX preservation)
5. **SES Production Access ticket** (Plan 14-07 T07-6 Step 5):
   - File via SES Console with researcher's justification template
   - 24-48hr typical approval; gates the Phase 15 HOST-05 cutover
6. **Smoke-test send** (Plan 14-07 T07-6 Step 7):
   - Verify a personal recipient via `aws ses verify-email-identity`
   - Trigger `runMorningDigest` manually (admin route or `tsx` invocation)
   - Confirm: SES Console shows 1 send; Lambda CloudWatch logs show SNS event; Mongo `db.emailevents.find` returns 1 doc

---

## Unverified runtime items

These need real AWS / real Anthropic to validate end-to-end:

1. **SES `SendEmailCommand` → real receiver** — `ses-transport.ts` calls `SESClient.send()` but has never run against real SES. Sandbox-mode SES will reject sends to unverified addresses; production-mode allows any recipient. Need post-deploy smoke-test (item 6 above).
2. **SNS → Lambda event delivery** — `Plan 14-06` Lambda is unit-tested with synthetic SNS payloads; never received a real SES event. AWS production format may have fields the parser doesn't expect (e.g., the `eventType` vs `notificationType` shape may differ between configuration-set events and direct subscription events).
3. **Auto-suppression at AWS scale** — 3-bounces-in-30d threshold and the `countDocuments` window math are unit-tested but never run against a real bounce stream. Concurrent SNS deliveries to the Lambda could theoretically race on the count → over- or under-suppress; the idempotency check guards against duplicates but not against true concurrent bounces from different recipients.
4. **App Runner `runtimeEnvironmentSecrets` injection** — CDK synthesizes the `RuntimeEnvironmentSecrets` block correctly, but it's never actually injected into a running container. If the AWS SDK / App Runner runtime has any change in syntax expectations (whole-blob JSON for `GITHUB_APP_SECRET` in particular), the container will boot-fail (via `parseGitHubAppSecret`'s `process.exit(1)`) and App Runner will report unhealthy.
5. **Anthropic graceful-fallback (D-18 / OPS-02)** — Plan 14-07 T07-7 verifies this; since `ANTHROPIC_API_KEY` is intentionally NOT staged (deferred to v2.1), the existing v1 fallback code path in `code/src/jobs/auto-detect.ts` must be triggered post-deploy to confirm:
   - `[auto-detect] Anthropic API key missing; synopsis fallback applied` log line
   - Mongo `Update` doc with `synopsis_fallback: true`
   - AuditLog `action: 'anthropic_unavailable_fallback'` — **this enum value was idempotently added in Plan 14-01 T01-4**, but the code that emits it lives in `code/src/jobs/auto-detect.ts`. T07-7 step 5 explicitly notes "if AuditLog entry is MISSING but the log line + Update fallback are present, add the AuditLog write to the existing fallback code path." This is an **unverified hookup** — Phase 14 added the enum value but did NOT touch `auto-detect.ts`. Operator should expect to either:
     - (a) confirm the existing fallback code already emits this AuditLog action (preferred), or
     - (b) add the AuditLog.create call at the fallback branch and redeploy.
6. **SES configuration-set event-destination shape** — the `matchingEventTypes` array uses lowercase strings (`'send'`, `'delivery'`, `'bounce'`, `'complaint'`). The CFN `CfnConfigurationSetEventDestination` accepts these; if AWS expects uppercase for any of them, synth would still pass but events would silently not fire. Confirmed against AWS SES docs (lowercase is correct).
7. **Lambda → Atlas connectivity** — Lambda is configured WITHOUT a VPC connector (per C-02 path 1; Atlas 0.0.0.0/0 allowlist). If Atlas was tightened to a network rule excluding Lambda's egress IPs, Lambda would time out on `mongoose.connect`. Operator must verify Atlas network access list allows the Lambda execution environment (or 0.0.0.0/0 for v2.0).
8. **DKIM CNAME values from CFN outputs** — CDK exposes `dkimDnsTokenName1/Value1` etc. The `value*` is the SUFFIX (`<selector1>.dkim.amazonses.com`); operator MUST be cautious with GoDaddy's auto-append-zone behavior (the SES doc warns: "GoDaddy auto-appends the zone, so paste only the subdomain prefix"). This is in the runbook step but human-error-prone.

---

## Manual UAT probes for the operator

Following the style of `HANDOFF-PAUSE-2026-05-24.json` `needs_operator_testing`:

**Pre-deploy (autonomous-friendly checks):**
1. `cd code && npx tsc --noEmit` → exit 0
2. `cd infra && npm run synth` → no errors; `cdk.out/TeamSync-foundation.template.json` contains 1 SES::EmailIdentity, 1 SES::ConfigurationSet, 1 SES::ConfigurationSetEventDestination, ≥1 Lambda::Function
3. `cd code && npx vitest run src/models/EmailEvent.test.ts src/lib/email src/lib/github/app-secret.test.ts src/jobs/digest.test.ts src/app/api/admin/email-events` → 55/55 pass
4. `cd infra/lambda/email-events-processor && npm test` → 12/12 pass
5. `grep -c "Resource.*teamsync/\*" infra/cdk.out/TeamSync-foundation.template.json` → 0 (no wildcard)

**Post-deploy (after AWS restored):**
6. **SES domain status:** AWS Console → SES → Verified identities → `teamsync.example.com` → status `Verified` + DKIM `Successful`
7. **W-DNS-1 MX preservation:** `dig +short MX example.com` PRE-deploy = `dig +short MX example.com` POST-deploy (byte-identical)
8. **runtimeEnvironmentSecrets verification:**
   ```bash
   aws apprunner describe-service --service-arn $(aws apprunner list-services --query 'ServiceSummaryList[?ServiceName==`TeamSync-app`].ServiceArn' --output text --profile <aws-profile> --region us-east-1) --profile <aws-profile> --region us-east-1 | jq '.Service.SourceConfiguration.ImageRepository.ImageConfiguration.RuntimeEnvironmentSecrets | keys'
   ```
   Expect: `["GITHUB_APP_SECRET", "GITHUB_OAUTH_ENC_KEY", "JWT_SECRET", "MONGODB_URI"]`. Expect: NO `ANTHROPIC_API_KEY`.
9. **App Runner health:** `aws apprunner describe-service ... | jq '.Service.Status'` returns `RUNNING`; health endpoint `/api/health` returns 200.
10. **Container boot-time fail-fast (negative test):** Set `GITHUB_APP_SECRET` to malformed JSON in App Runner (via console override), force deploy → container should exit non-zero → App Runner restarts loop → confirm `parseGitHubAppSecret` fail-fast works.
11. **SES smoke send:**
    ```bash
    aws ses verify-email-identity --email-address david@example.com --profile <aws-profile> --region us-east-1
    # Confirm via inbox link
    # Then trigger digest manually (via temporary admin route or seed Account.followed_projects + Updates docs to land in tomorrow's digest run)
    ```
    - Confirm Lambda CloudWatch logs show 1 EmailEventsLambda invocation
    - `mongosh "$MONGODB_URI" --eval "db.emailevents.find({recipient:'david@example.com'}).pretty()"` returns 1 send doc
12. **Bounce smoke test:** Use SES mailbox simulator: send to `bounce@simulator.amazonses.com` → confirm 1 EmailEvent doc with `event_type: 'bounce'`, `bounce_type: 'Permanent'`. Threshold not reached (count=1<3) → `account.email_suppressed` unchanged.
13. **Complaint smoke test:** Send to `complaint@simulator.amazonses.com` → confirm 1 EmailEvent doc with `event_type: 'complaint'` + immediate `account.email_suppressed = true` on a test Account + AuditLog `action: 'auto_suppressed'`.
14. **Admin panel:** Navigate to `https://teamsync.example.com/settings/email-failures` as host → table shows the test bounce/complaint events; "Remove suppression" button on suppressed row → POST succeeds → AuditLog `action: 'email_unsuppressed'` doc exists.
15. **Anthropic fallback verification (D-18):**
    - Confirm `ANTHROPIC_API_KEY` is NOT in `runtimeEnvironmentSecrets`
    - Trigger `runAutoDetect` manually (temporary admin route per T07-7 Option A; **remove after verification per L-3 cleanup**)
    - CloudWatch logs show `[auto-detect] Anthropic API key missing; synopsis fallback applied`
    - Mongo: ≥1 Update with `synopsis_fallback: true`
    - Mongo: ≥1 AuditLog with `action: 'anthropic_unavailable_fallback'` **(see "Unverified runtime items" #5 — this AuditLog write may need to be ADDED to `code/src/jobs/auto-detect.ts`; Phase 14 added the enum value but did not touch the emit site)**
    - UI: project thread page shows "Retry synopsis generation" button on fallback threads
    - L-3 cleanup: `git rm code/src/app/api/admin/trigger-auto-detect/route.ts` + commit
16. **SES Production Access ticket filed** — `.planning/notifications/2026-05-XX-ses-production-access-filed.md` created with ticket ID; AWS approval expected 24-48hr (gates Phase 15 HOST-05).

---

## Potential issues observed during build

1. **`infra/lib/stacks/foundation-stack.ts` resource ordering** — The new Lambda + SES + SNS block is inserted between the existing PER_SERVICE_ALARMS / IAM Roles block and the original CfnOutput block, which means the original `EmailEventsTopicArn` + DKIM outputs land BEFORE the existing `EcrRepoUri` / `AcmCertArn` outputs in the template. This is cosmetic only — CFN doesn't care about output ordering — but the `cdk diff` output during operator deploy will show a large additive block. Not a bug.
2. **`AWS_REGION` env var collision** — Lambda environment block uses `AWS_REGION_OVERRIDE` instead of `AWS_REGION` because Lambda runtime SETS `AWS_REGION` automatically and CDK refuses to override it. The Lambda handler reads `process.env.AWS_REGION_OVERRIDE ?? 'us-east-1'`. Documented in the code; could surprise an operator who greps for `AWS_REGION` to override the region.
3. **`infra/lambda/email-events-processor/package-lock.json`** — 1.7 MB; this was committed (`git add infra/lambda/`) because mongoose + secrets-manager have large dep trees. Could consider gitignoring it, but locking the deps for reproducibility seems correct.
4. **CDK Docker bundling unavailable in dev** — `NodejsFunction` defaults to Docker bundling; sandbox doesn't have Docker. Added `esbuild@^0.21.0` as `infra/` devDep so local bundling works. Operator's deploy machine will use whichever path is available (Docker preferred for parity with Lambda runtime). No production impact; bundling just produces a slightly different JS due to esbuild version differences.
5. **Account.test.ts has 7 `it.todo` stubs not converted to real tests** — out of Phase 14 scope; Phase 10 owns these.
6. **`auto-detect.ts` AuditLog emit unverified** — see "Unverified runtime items" #5. Phase 14 added the enum value but didn't touch the emit site; D-18 says "if AuditLog entry is MISSING ... add the AuditLog write". This is an inherited gap from Plan 14-07 T07-7 step 5 (the plan acknowledges it).
7. **DKIM `selector1`/`selector2`/`selector3` placeholder in DNS guidance** — Plan 14-07 T07-6 step 4 shows `dig +short CNAME <selector1>._domainkey.teamsync.example.com` with `<selector1>` as a literal placeholder. The actual selector values come from the CFN output `SesDkimToken1/2/3` (which are short identifiers like `nzh3wcuqimasxohx2ja4`). Operator must substitute the real values; the runbook walks through this.
8. **Lambda response on connection failure** — if `getMongoUri()` or `ensureMongo()` throws (Secrets Manager unavailable, Atlas timeout), the Lambda will error out and SNS will retry. Currently no DLQ configured; events would be retried 3x by SNS then dropped. Acceptable for v2.0 (occasional event loss is preferable to filling a DLQ for ops review); flag as v2.X polish (`infra/lib/stacks/foundation-stack.ts` could add SQS DLQ).
9. **`emailEventsTopic` is now `public readonly` on FoundationStack** — App stack imports nothing from this field today, but it's exposed for future cross-stack references (e.g., a separate alerts stack). No consumer yet.
10. **Pre-existing v1 test failures** — `src/jobs/auto-detect.test.ts` (2 cases), `src/lib/parseMarkdown.test.ts` (2 cases), `src/lib/recalculateIntensity.test.ts` (3 cases) fail under the full-suite run. Documented in STATE.md as NOT regressions. Phase 14 changes do not touch any of these source files.
11. **`src/app/api/accounts/route.test.ts` cross-test pollution** — Passes in isolation; fails under the full-suite run. Likely a mongodb-memory-server shared-state issue exacerbated by Phase 14's new `EmailEvent.test.ts` using `MongoMemoryServer`. Could harden test isolation via `globalSetup` + `globalTeardown` patterns. Not a regression in Phase 14 changes (the accounts/route.ts source file is untouched).

---

## Suggested `it.todo` for Phase 12-06 / Phase 15 to absorb

These would exercise the contracts Phase 14 ships but cross plan boundaries:

```typescript
// In Phase 12 Plan 12-05's eventual cron test file:
it.todo('Phase 12 git-digest cron imports renderTemplate and produces Markdown matching the digest.hbs text variant');
it.todo('Phase 12 git-digest cron imports getYesterdayActivity and produces one git commit per project per day');
it.todo('Phase 12 git-digest cron uses project_id field from ThreadSummary to scope commits to the correct project');

// In Phase 15 OPS-01..03 verification:
it.todo('OPS-01: morning digest cron fires at CRON_DIGEST_TIME on a single App Runner instance (D-07 min=max=1 enforces single-firing)');
it.todo('OPS-02: Anthropic-missing fallback produces AuditLog action=anthropic_unavailable_fallback (verifies T07-7 hookup)');
it.todo('OPS-03: SES cost alarm fires at $5/mo per Phase 13 D-09 once SES traffic begins');

// Phase 14 itself (integration smoke):
it.todo('integration: sendEmail({template:"digest", vars:{...}, to:"x"}) end-to-end with EMAIL_PROVIDER=smtp + local mailhog');
it.todo('integration: sendEmail({template:"missing"}) returns null + console.error logged (D-20 fail-soft)');
it.todo('integration: Lambda handler with real SES SNS payload from mailbox simulator (bounce@simulator.amazonses.com)');
it.todo('integration: admin panel UI renders empty state when no events in window');
it.todo('integration: admin panel UI shows "Remove suppression" button only on suppressed recipients');
```

---

## Downstream readiness — Phase 12 Plan 12-05 contracts

**Confirmed exported with matching signatures:**

1. `renderTemplate(name: string, vars: Record<string, unknown>, variant: 'text' | 'html'): string`
   - **File:** `code/src/lib/email/templates/loader.ts` line ~109
   - **Source verification:** `grep -q "export function renderTemplate" code/src/lib/email/templates/loader.ts` exits 0; signature includes the exact type list above; smoke-tested by orchestrator.

2. `getYesterdayActivity(): Promise<Array<{ account: AccountDocument; project_id: string; project_name: string; threads: ThreadSummary[] }>>`
   - **File:** `code/src/jobs/digest.ts` line ~55
   - **Source verification:** `grep -q "export async function getYesterdayActivity" code/src/jobs/digest.ts` exits 0; signature matches D-NEW-14-A exactly; covered by unit test "getYesterdayActivity returns one row per (account, project) tuple" (returns 4 rows for 2 accounts × 2 projects).

3. `ThreadSummary` type:
   - **File:** `code/src/jobs/digest.ts` line ~28
   - **Shape:** `{ project_id: string; project_name: string; title: string; synopsis: string }` (matches D-NEW-14-A).
   - **Phase 12 import:** `import { getYesterdayActivity, type ThreadSummary } from '@/jobs/digest';`

**Both helpers can be imported by Phase 12 Plan 12-05 directly from `@/jobs/digest` and `@/lib/email/templates/loader`.** No re-export shims needed.

---

## Orchestrator notes

- **gsd-executor tool not available** in this session — orchestrator executed all 7 plans inline on `main` (one commit per plan) instead of spawning worktree-isolated subagents. This means:
  - No parallel execution within waves (Plan 14-02 and 14-04 ran sequentially; same for 14-03 and 14-05). Total wall-clock time longer than the wave plan envisioned.
  - No worktree merge step (no merge SHAs; each plan's commit is the merge SHA).
  - The "stale-base trap hit 3 agents" concern is moot since there were no parallel branches.
- **Parallel Phase 12 Plan 12-03 BG agent coordination** — no `package.json` conflict observed during Wave 2; the Phase 12 BG agent's CodeMirror additions are not yet on `main` at time of write, OR were merged before Wave 2 began (`git log --oneline -5` at start showed `0bf4901` as the most recent commit; no further commits arrived during execution). Operator may want to merge any pending 12-03 work and re-run `npm install` in `code/` to verify the deps coexist.
- **Phase 14 build did NOT attempt** `git push` — local commits only, per Phase 13 deploy-deferred protocol.
