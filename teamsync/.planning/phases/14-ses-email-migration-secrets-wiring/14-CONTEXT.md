# Phase 14: SES Email Migration + Secrets Wiring - Context

**Gathered:** 2026-05-21
**Status:** Plans drafted; **revised post-plan-check on 2026-05-21** — see revision block below.
**Depends on:** Phase 13 (App Runner CDK + Hosting Surface — just completed planning); Phase 10 D-19 carry-forward (github-oauth-enc-key)

---

<post_plan_check_revision>

## POST-PLAN-CHECK REVISION (2026-05-21)

Independent plan-check (`14-PLAN-CHECK-2026-05-21.md`) surfaced 1 BLOCKER + 1 HIGH + 5 MED + 4 LOW. User walkthrough locked 3 decisions affecting Phase 14. Original D-01..D-20 block preserved for traceability; revisions below are authoritative.

### D-NEW-14-A: Phase 14 exposes 2 helpers for Phase 12 reuse (resolves Phase 14 C-1 + C-2 BLOCKER and Phase 12 HIGH-1)

Phase 12's per-project git-digest cron is a **project-loop**; Phase 14's email digest is an **account-loop**. They share data (yesterday's thread activity) and template (`digest.hbs`) but iterate differently. Phase 14 exposes the shared pieces; Phase 12 has its own entry point.

**Plan 14-02 T02-1 — extend `code/src/lib/email/templates/loader.ts` exports:**
- KEEP: `getTemplate(name): { text: (vars) => string, html: (vars) => string }` (existing planned export)
- KEEP: `loadTemplates(): void` (existing planned export)
- ADD: `renderTemplate(name: string, vars: Record<string, unknown>, variant: 'text' | 'html'): string` — convenience export that internally calls `getTemplate(name)[variant](vars)`. Single-line implementation. This is what Phase 12 imports.

**Plan 14-05 T05-1 — `code/src/jobs/digest.ts` data-shape changes:**
- `threadSummaries` map MUST include `project_id: t.project_id.toString()` AND `project_name: t.project.name` AND existing `title` + `synopsis`. Phase 12 reads `project_id` for its distinct-project commit-message format.
- EXTRACT helper: `export async function getYesterdayActivity(): Promise<Array<{ account: AccountDocument, project_id: string, project_name: string, threads: ThreadSummary[] }>>` — Phase 12 imports this to drive its project-loop. Account-loop in Phase 14's `runMorningDigest()` consumes the same helper (group-by-account).
- Email digest var shape: `{ date, threadCount, threadSummaries, appUrl }` (rename `threads` → `threadSummaries` for consistency with Phase 12 + with CONTEXT D-04). `account` field stays on per-account local scope (used in `personalizedTo` field of sendEmail call); NOT in template vars.

### D-NEW-14-B: Each phase grants the Secrets Manager secrets it stages (resolves Phase 13 H-1 BLOCKER)

**Plan 14-03 T03-2 — IAM grant scope:**
- Plan 13-02 T02-6 will be revised to grant **3 specific ARNs** for pre-staged secrets (jwt-secret, mongodb-uri, github-app) — NOT `secret:teamsync/*` wildcard.
- Plan 14-03 T03-2 ADDS exactly 1 specific ARN: `arn:aws:secretsmanager:us-east-1:<aws-account-id>:secret:teamsync/github-oauth-enc-key-{suffix}` (suffix backfilled from `HANDOFF.json staged_secrets_v2_0_pre_flight` after T01-7 stages it).
- Net result: 4 narrow grants total on `AppRunnerInstanceRole`. No wildcard. Each phase owns the grants for secrets IT stages. App Runner can start on first deploy.

### D-NEW-14-C: Plan 14-01 self-heals AuditLog enum (resolves Phase 14 HIGH-1)

**Plan 14-01 T01-4 — replace conditional "surface to operator" path with:**
1. Read `code/src/models/AuditLog.ts`.
2. If file does NOT exist → FAIL HARD (`process.exit(1)` with message *"Phase 10 must ship AuditLog model before Phase 14 can extend its enum"*). This treats Phase 10 as a hard prereq.
3. If file exists, parse the `action` enum array. If `bounce` / `complaint` / `auto_suppressed` / `email_unsuppressed` / `anthropic_unavailable_fallback` are missing, idempotently extend the enum array in-place via the existing PATTERNS.md "extending Mongoose enum" pattern. Commit the extension. (Note: `anthropic_unavailable_fallback` is Phase 14's responsibility per D-18 graceful-fallback verification; folded into D-NEW-14-C post-revision.)
4. If all 5 values already present, no-op + log "AuditLog enum already extended; skipping".
5. **Plan 14-07 T07-6 deploy gate** ALSO verifies enum contains all 5 values before App Runner deploy (defense-in-depth; catches cases where someone reverted the model file).

### Medium findings to fold into the gsd-planner revision pass

- **W-DNS-1:** Plan 14-07 T07-6 acceptance adds `dig +short MX example.com` pre/post snapshot verification (apex MX preservation evidence).
- **M-3:** Plan 14-03 adds new T03-0 pre-flight task: read `HANDOFF.json staged_secrets_v2_0_pre_flight` (and the new entry staged in T01-7); FAIL HARD if `arn_suffix === "XXXXXX"` or missing.
- **M-5:** Fold `Handlebars.registerHelper('eq', (a, b) => a === b)` into Plan 14-02 T02-1 action body (currently the registration check is in T02-2's acceptance but T02-1 doesn't actually register).
- **L-2:** Plan 14-02 T02-5 commits to top-level-import + conditional-instantiation pattern (no `require()` inside `getTransport`).
- **L-3:** Plan 14-07 T07-7 ends with `git rm code/src/app/api/admin/trigger-auto-detect/route.ts` cleanup (or convert to verification fixture not committed to production).

### What's UNCHANGED

D-01..D-20 from the original block stand for everything not touched above. CONTEXT remains authoritative for Handlebars 4.7.x, subdomain SES isolation, bounce/complaint thresholds, etc.

### Open question — operator-confirm before Plan 14-07 execute

- **`--require-approval never` flag** on `cdk deploy` calls: confirm no manual gate desired on IAM change at deploy time. If gate desired, switch to `--require-approval any-change` on Plan 14-07 T07-6 stack deploys.

</post_plan_check_revision>

---

<domain>
## Phase Boundary

Phase 14 delivers two intertwined PC-02 capabilities:

1. **SES Email Migration** — Replace the v1 nodemailer-SMTP transport (in `code/src/jobs/digest.ts`) with AWS SES SDK. Port 25 is blocked outbound from App Runner by default (C-03), so SMTP isn't usable in production. SES gives us native-AWS bounce/complaint metrics + better deliverability + no SMTP credential management.

2. **Secrets Wiring** — Wire all 4 secrets from Secrets Manager into App Runner's runtime env vars (zero plaintext in container config). The 4 secrets:
   - `teamsync/jwt-secret` — HS256 JWT signing
   - `teamsync/mongodb-uri` — Atlas connection string with embedded `teamsync-app` DB user credentials
   - `teamsync/github-app` — JSON blob: app_id, installation_id, client_id, client_secret, private_key_pem (shape may evolve in v2.1)
   - `teamsync/github-oauth-enc-key` — **NEW (carry-forward from Phase 10 D-19)** — AES-256-GCM key for encrypting `Account.github_oauth_token_enc` at rest

**Scope expanded beyond C-03's "~1hr swap" estimate**: User direction in discussion locked a full email-framework + template-engine approach (Phase 14 D-01..D-04), not a minimal nodemailer→SES swap. Phase 14 ships meaningful email infrastructure that PC-03 inbox notifications (v2.1) will plug into.

**In scope:**
- `code/src/lib/email/transport.ts` provider abstraction (`EMAIL_PROVIDER=ses|smtp` env switch)
- `code/src/lib/email/templates/` directory with template engine (Handlebars OR similar — researcher picks based on bundle-size + tree-shaking + dev ergonomics)
- Named templates per email type: `digest.hbs` (text + html) for v2.0; placeholder stubs for `mention.hbs`, `task_assigned.hbs` etc. (v2.1 PC-03 wires these)
- Generic `sendEmail({template, vars, to})` function used by digest.ts; ready for PC-03 inbox emails
- SES verified domain `teamsync.example.com` (TXT records in GoDaddy as one-time setup)
- SES "From" = `noreply@teamsync.example.com`; Reply-To same; replies auto-bounce
- SES production access request filed during deploy runbook (24-48hr AWS lead time)
- SES SNS topic for bounce/complaint events → Lambda subscriber → `EmailEvent` MongoDB collection
- Admin Settings panel: "Recent email failures" (read-only list of EmailEvent entries; filter by event_type + recipient)
- Auto-suppression: `account.email_suppressed: boolean` field (3 hard bounces in 30d OR 1 complaint → set true); digest job skips email send when true; in-app notifications unchanged
- Admin manual un-suppress UI control
- App Runner Secrets Manager wiring via CDK `runtimeEnvironmentSecrets` — whole-blob JSON for `teamsync/github-app`; per-key for the other 3
- `TeamSync-AppRunnerInstanceRole` IAM grants extended with `secretsmanager:GetSecretValue` on the 4 specific secret ARNs (no broader namespace grant)
- Phase 13's per-service SES cost alarm starts firing once SES traffic begins (alarm was pre-configured per Phase 13 D-09)
- Anthropic API key gracefully-missing verification (OPS-02 carryover): deploy without ANTHROPIC_API_KEY, trigger runAutoDetect manually, confirm no-throw + AuditLog entry with action `anthropic_unavailable_fallback`

**Out of scope (Phase 14 specifically):**
- New CDK stacks (Phase 13 already created TeamSync-foundation + TeamSync-app; Phase 14 extends them)
- New IAM roles (Phase 13's AppRunnerInstanceRole gets extended; no new role)
- Auto-rotation of secrets via Secrets Manager rotation Lambdas (v2.X CISO trigger)
- Per-user email preferences UI beyond v1 (digest opt-out exists in v1; Phase 14 does NOT add new prefs)
- HTML email design polish — templates ship functional (sane defaults); visual audit deferred to Claude Design wave
- PC-03 inbox-specific email templates (those land in v2.1.1 PC-03 plan-phase; Phase 14 ships only the infrastructure + digest)
- Webhook secret support — anticipated `teamsync/github-app` shape evolution; v2.1 webhooks trigger

</domain>

<decisions>
## Implementation Decisions

### Email Abstraction + Local-Dev Story (Area #1)

- **D-01: Full email framework with template engine.** User direction: invest upfront rather than refactor in v2.1. Phase 14 ships:
  - `code/src/lib/email/transport.ts` — provider abstraction; reads `EMAIL_PROVIDER` env var (`ses` | `smtp`); returns a `{ send(message): Promise<void> }` interface implementation
  - `code/src/lib/email/templates/` directory containing per-email-type template files (Handlebars `.hbs` default — researcher confirms; alternatives MJML for HTML-first, mustache for simpler engine)
  - `code/src/lib/email/index.ts` — public `sendEmail({ template: 'digest', vars: {...}, to: account.email })` function. Looks up template by name, interpolates vars, calls transport.send
  - Template structure: each template ships TWO files — `{name}.hbs` (text) and `{name}.html.hbs` (HTML). `sendEmail` always sends both as multipart/alternative
  - Template variables typed via TypeScript interfaces per template (`DigestTemplateVars { date, projects, threads }`)
  - Tests mock `sendEmail` at the public-API level (not at transport level); transport tests live in `transport.test.ts` and mock the SDK directly

- **D-02: Template engine choice — defer to researcher.** Plan-phase researcher picks between Handlebars (mature, widely-used), MJML (HTML-email-specific with responsive design built-in), Mustache (minimal). Decision criteria: bundle-size impact, tree-shaking story, type-safety with TS, dev ergonomics for template editing. Defaulting to Handlebars in plan-phase if researcher finds no clear winner.

- **D-03: Local-dev keeps SMTP path.** When `EMAIL_PROVIDER=smtp` (default for local), transport uses nodemailer with SMTP config from `SMTP_HOST/PORT/USER/PASS` env vars. Developer can run a local mailcatcher (`mailhog` or similar) and see digest emails locally without AWS SES dependency. When `EMAIL_PROVIDER=ses` (default in App Runner), transport uses `@aws-sdk/client-ses` SendEmailCommand.

- **D-04: digest.ts migration.** Existing `code/src/jobs/digest.ts` swap:
  ```typescript
  // BEFORE (v1):
  await transporter.sendMail({
    from: process.env.EMAIL_FROM,
    to: account.email,
    subject: `Your team-sync digest for ${yesterday}`,
    text: buildEmailText(yesterday, threadSummaries),
  });

  // AFTER (Phase 14):
  await sendEmail({
    template: 'digest',
    vars: { date: yesterday, account, threadSummaries },
    to: account.email,
  });
  ```
  `buildEmailText()` is moved into the `digest.hbs` template body (same content, Handlebars interpolation syntax). HTML version (`digest.html.hbs`) added — sane defaults (table-based layout for cross-client compat); visual polish deferred to Claude Design audit wave.

### Secrets Injection Mechanism (Area #2)

- **D-05: App Runner native `runtimeEnvironmentSecrets` for all 4 secrets.** No container-side SecretsManagerClient calls. CDK extends `TeamSync-app` stack's App Runner service config:
  ```typescript
  runtimeEnvironmentSecrets: {
    JWT_SECRET: Secret.fromSecretsManager(jwtSecret),
    MONGODB_URI: Secret.fromSecretsManager(mongodbSecret),
    GITHUB_OAUTH_ENC_KEY: Secret.fromSecretsManager(githubOauthEncSecret),
    GITHUB_APP_SECRET: Secret.fromSecretsManager(githubAppSecret), // WHOLE BLOB (per D-06)
  }
  ```
  Container reads `process.env.JWT_SECRET`, `process.env.MONGODB_URI` etc. normally. Zero code change for the simple-string secrets vs v1 env-var pattern.

- **D-06: Whole-blob JSON injection for `teamsync/github-app`.** Rationale: user-stated direction — "the shape will definitely change soon" (anticipated additions: webhook secret for v2.1, possibly additional fields). Per-key injection in CDK would require CDK redeploy on every shape change. Blob injection isolates schema evolution to application code.
  - `process.env.GITHUB_APP_SECRET` contains the full JSON: `{"app_id": "<github-app-id>", "installation_id": "<installation-id>", "client_id": "...", "client_secret": "...", "private_key_pem": "-----BEGIN..."}`
  - Container `code/src/lib/github/app-secret.ts` parses on boot: `const config = parseGitHubAppSecret(process.env.GITHUB_APP_SECRET)` with shape validation via Zod or manual checks
  - On parse failure or missing required field: log error + exit non-zero (App Runner restarts; health check fails until secret is fixed) — fail-fast preferred to silent partial init
  - Validation tests live in `app-secret.test.ts`; cover missing-field, malformed-JSON, type-mismatch cases

- **D-07: `teamsync/github-oauth-enc-key` staging.** Carry-forward from Phase 10 D-19. Phase 14 stages this 4th secret in Secrets Manager with:
  - Generated value: 256-bit hex (use `openssl rand -hex 32` or AWS Secrets Manager's `generate_secret_string` Lambda)
  - Same KMS encryption (AWS-managed default for Secrets Manager) as other 3 secrets
  - Captured in 1Password (<vault> vault) per the established backup pattern
  - Phase 10 code (`code/src/lib/encryption.ts`) reads `process.env.GITHUB_OAUTH_ENC_KEY` for AES-256-GCM key
  - Pre-flight check: Phase 14 deploy fails closed if secret value is missing or wrong length (32 bytes hex)

- **D-08: IAM grant scope.** `TeamSync-AppRunnerInstanceRole` (defined in Phase 13's `TeamSync-foundation` stack) gets extended with `secretsmanager:GetSecretValue` on the 4 specific secret ARNs:
  ```typescript
  secretArns.forEach(arn => instanceRole.addToPolicy(new PolicyStatement({
    effect: Effect.ALLOW,
    actions: ['secretsmanager:GetSecretValue'],
    resources: [arn],
  })));
  ```
  NEVER use `arn:aws:secretsmanager:us-east-1:<aws-account-id>:secret:teamsync/*` — keep grants per-ARN for least-privilege. Adding the Anthropic secret in v2.1 means appending one entry to the array.

### "From" Address + SES Production Access (Area #3)

- **D-09: SES domain verification at `teamsync.example.com` (full subdomain).** Verify the SUBDOMAIN, not just the apex example.com. Reason: subdomain isolation; doesn't conflict with corporate email at @example.com; SES can verify any subdomain independently of apex MX records (Microsoft 365 owns the apex MX per HANDOFF.json `email_host`).
  - GoDaddy TXT records: `_amazonses.teamsync.example.com` (verification token) + 3 DKIM CNAME records (DKIM signing)
  - Set up during Phase 14 deploy runbook; operator copies records from SES console into GoDaddy DNS UI
  - DKIM-signed emails improve deliverability — Microsoft, Gmail, etc. trust DKIM-signed senders
  - Domain verification is one-time; subsequent SES sends from ANY address `*@teamsync.example.com` work without per-address verification

- **D-10: From + Reply-To = `noreply@teamsync.example.com`.** Same address in both headers.
  - "noreply" semantics: replies should not be expected to be read
  - Optional SES inbound rule: catch incoming emails to noreply@ and auto-respond with `"Reply intentionally not accepted; use team-sync app to comment on threads."` then drop. Implementation choice — researcher confirms SES inbound rule cost (likely ~$0.10/1000 messages) + whether the catch-and-bounce flow is worth it vs default SMTP 550 reject (free, slightly less friendly).
  - Default for v2.0: SES inbound rule NOT configured — replies receive standard SMTP 550. Polish item flagged as v2.X trigger.

- **D-11: SES Production Access path locked in deploy runbook.** SES starts in sandbox mode (can only send to verified addresses; rate-limited to ~200 emails/day). Production access:
  1. File AWS support ticket from the team-sync account console: "Request production access for SES" with justification template (internal team productivity tool, daily digest emails, ~10 recipients, ~10 messages/day expected volume)
  2. AWS approves in 24-48hr (typical); ticket may request additional info
  3. Once approved, sandbox restrictions lifted automatically
  - Phase 14 plan-phase researcher prepares the exact justification text to copy/paste into the ticket
  - Deploy runbook step explicitly waits for production access approval before "v2.0 cutover" timing per HOST-05 — cannot cutover from local Docker until SES production access is active

### Bounce/Complaint Handling (Area #4)

- **D-12: SES → SNS → Lambda → MongoDB EmailEvent.**
  - SES configuration set with destination = SNS topic `TeamSync-EmailEvents`
  - SNS topic subscribed by Lambda `TeamSync-EmailEventProcessor`
  - Lambda parses SNS message, extracts event type (`bounce` | `complaint` | `delivery` | `send`), writes to MongoDB `EmailEvent` collection
  - Lambda runs in the team-sync VPC config (or no VPC + Mongo Atlas 0.0.0.0/0 allowlist for v2.0 simplicity per C-02 path 1)
  - Lambda has its own IAM role with MongoDB Atlas access via the same `teamsync-app` DB user (least-privilege already in place)

- **D-13: `EmailEvent` MongoDB schema:**
  ```typescript
  {
    _id: ObjectId,
    event_type: 'send' | 'delivery' | 'bounce' | 'complaint',
    recipient: string,                  // email address
    timestamp: Date,
    template_name?: string,             // 'digest' etc.
    ses_message_id?: string,            // SES tracking ID
    bounce_type?: 'Permanent' | 'Transient' | 'Undetermined',  // SES bounce classification
    bounce_subtype?: string,            // e.g., 'General', 'MailboxFull', 'NoEmail'
    complaint_feedback_type?: 'abuse' | 'fraud' | 'virus' | 'other',
    diagnostic_code?: string,           // SMTP diagnostic from receiving server
    expires_at: Date,                   // for TTL: 90 days
  }
  ```
  Indexes: `{ recipient: 1, timestamp: -1 }`, `{ event_type: 1, timestamp: -1 }`, TTL on `expires_at`.

- **D-14: Auto-suppression thresholds (locked from discussion):**
  - **3 hard bounces in 30d → suppress.** Query: count `EmailEvent` docs where `recipient === account.email AND event_type === 'bounce' AND bounce_type === 'Permanent' AND timestamp > now - 30d`. If count >= 3, set `account.email_suppressed = true`.
  - **1 complaint → suppress immediately.** Any `event_type: 'complaint'` event triggers immediate suppression regardless of count or window. Zero tolerance protects SES sender reputation (AWS suspends sending if domain-level complaint rate >0.1%).
  - Transient bounces (mailbox full, server down) do NOT count toward suppression — these get retried by SES's own retry logic; team-sync ignores them for suppression decisions
  - Lambda is the SOLE writer of `account.email_suppressed` — direct call to Account.updateOne after writing the EmailEvent (transactional or with idempotency guard)

- **D-15: `Account.email_suppressed` field + digest skip logic.**
  - New field on Account: `email_suppressed: { type: Boolean, default: false }`
  - `digest.ts` adds: skip `sendEmail` when `account.email_suppressed === true`; still write in-app notification (`createNotification` for digest_ready); log `[digest] Skipping email for {email} (suppressed)` for observability
  - In-app notification path UNCHANGED — suppression only affects external email; user still gets digest in `/digest` page + notification badge

- **D-16: Admin Settings panel — "Recent email failures".**
  - New tab in admin Settings (host-only access; reuse existing v1 Phase 6 host-only access gating)
  - Lists recent EmailEvent docs with `event_type` in `['bounce', 'complaint']`
  - Filter by recipient (text input), event_type (radio), date range (last 7d/30d/90d)
  - Per-recipient view: aggregate count of bounces/complaints + current `email_suppressed` status + action button "Remove suppression" (sets `account.email_suppressed = false`; logs audit entry `email_suppression_removed`)
  - No pagination for v2.0 (assumed: low volume; ~10 team members; rare incidents). v2.X trigger if volume grows.

### Claude's Discretion (defaults locked without discussion)

- **D-17: Manual secret rotation for v2.0.** No auto-rotation Lambdas. Rotation runbook:
  1. Generate new secret value externally (e.g., `openssl rand -hex 32` for `jwt-secret`)
  2. Update value in Secrets Manager via AWS console or CLI
  3. Force App Runner deployment (`aws apprunner start-deployment --service-arn ...`) — new instance picks up new secret value
  4. Old instance terminates; new instance serves traffic
  5. JWT secret rotation: existing valid JWTs become invalid → users forced to re-authenticate (acceptable; usage is internal; signal to team via Slack first)
  Auto-rotation via Lambda flagged as v2.X CISO review wave trigger; rotation Lambdas need careful design for jwt-secret (graceful overlap window with multiple valid keys) and github-oauth-enc-key (re-encrypt existing tokens) — non-trivial work.

- **D-18: Anthropic graceful-fallback verification methodology (OPS-02 verify).** Phase 14 includes a verification task (`autonomous: false`):
  1. Confirm `ANTHROPIC_API_KEY` is NOT set in App Runner's `runtimeEnvironmentSecrets` (per session-locked Anthropic deferral to v2.1)
  2. Deploy Phase 14 changes
  3. Manually trigger `runAutoDetect` via a temporary admin route OR by waiting for nightly cron run (faster: temporary admin route)
  4. Confirm in App Runner logs: `[auto-detect] Anthropic API key missing; synopsis fallback applied` log line
  5. Confirm in MongoDB: at least one new Update doc with `synopsis_fallback: true` field and null synopsis (or filename-based heuristic; v1 schema)
  6. Confirm AuditLog: at least one entry with action `anthropic_unavailable_fallback` (NEW action enum entry; Phase 14 adds to AuditLog action enum)
  7. UI verification: `/projects/{id}` shows a thread with "Retry synopsis generation" button (per v1 ThreadCard pattern from Phase 7)
  Marks OPS-02 as verified; documented in `14-VERIFICATION.md` evidence section.

- **D-19: SES configuration set name.** `TeamSync-DefaultConfigurationSet` — applied to every SES send via `ConfigurationSetName` on SendEmailCommand. Configuration set has SNS event destination pointing at `TeamSync-EmailEvents` topic. Single config set for v2.0 (per-template config sets are a v2.X polish if needed).

- **D-20: Local-dev email template editing.** Templates in `code/src/lib/email/templates/` are version-controlled. Devs edit `.hbs` files locally → `npm run dev` picks up changes on file save (no template compilation cache in dev). Production templates are bundled into the Docker image at build time. Template parse errors at runtime → log error + skip the email send (per-message failure isolated); does NOT crash the digest job.

### Cross-Phase Carry-Forward Items Captured

- **From Phase 10 D-19:** `teamsync/github-oauth-enc-key` staged in Phase 14 D-07 ✓
- **From Phase 13 D-15:** `TeamSync-AppRunnerInstanceRole` extended (NOT new role) in Phase 14 D-08 ✓
- **From Phase 13 D-09:** SES per-service cost alarm pre-configured in Phase 13 starts firing once Phase 14 ships SES ✓
- **From Phase 13 D-09 budget anchor verification:** $50/mo target was VERIFIED by Phase 13 background research; Phase 14 expected ADDITION to monthly: SES ~$0.10-1.00 (10 users × 30 emails = 300 messages/month at $0.10/1000), SNS ~$0.01, Lambda invocations ~$0.01 (rare event triggers). Total Phase 14 monthly impact: <$2/month. Falls well within Phase 13's billing alarm tiers.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### v2 Scope + Locked Decisions (Phase 14-specific)
- `.planning/research/V2-SCOPING-REGISTRY.md` § "C-03 — AWS port-25 outbound block + SMTP path" (line 185) — locked SES SDK swap
- `.planning/research/V2-SCOPING-REGISTRY.md` § "PC-02 — AWS hosting migration" (line 894-940) — D-5 (SES SDK), D-6 (cron concurrency)
- `.planning/research/V2-SCOPING-REGISTRY.md` § "C-09 — Scheduler observability" + "C-10 — Run cost" — cost expectations
- `.planning/phases/13-app-runner-cdk-hosting-surface/13-CONTEXT.md` — Phase 13 decisions D-08 (8-tier billing), D-09 (per-service SES alarm pre-configured), D-15 (3 IAM roles, AppRunnerInstanceRole extended in Phase 14)
- `.planning/phases/10-github-auth-storage-hybrid-foundation/10-CONTEXT.md` — Phase 10 D-19 carry-forward (github-oauth-enc-key)

### v2.0 Requirements
- `.planning/REQUIREMENTS.md` § "PC-02 — Email (SES SDK Swap)" → MAIL-01..03
- `.planning/REQUIREMENTS.md` § "PC-02 — Secrets Management" → SEC-01..03
- `.planning/REQUIREMENTS.md` § "PC-02 — Operational" → OPS-02 (Anthropic graceful fallback verification belongs to Phase 14 verify, not Phase 15)

### Pre-flight Identifiers
- `.planning/HANDOFF.json` `critical_identifiers_for_v2_buildout.secrets_manager` — 3 pre-staged secrets ARN suffixes (jwtSecret: <suffix>, mongodbUri: <suffix>, githubApp: <suffix>)
- `.planning/HANDOFF.json` `critical_identifiers_for_v2_buildout.aws.deploy_region` (us-east-1) and `team_sync_account_id` (<aws-account-id>)
- `.planning/HANDOFF.json` `critical_identifiers_for_v2_buildout.domain` — `teamsync.example.com` (SES domain target), GoDaddy DNS for v2.0, Microsoft 365 apex MX preservation note

### v1 Assets Phase 14 Touches
- `code/src/jobs/digest.ts` — sole nodemailer caller; Phase 14 D-04 migrates this to `sendEmail({template, vars, to})`
- `code/src/jobs/digest.test.ts` — currently mocks nodemailer; Phase 14 migrates mocks to `sendEmail` at public-API level
- `code/src/models/Account.ts` — Phase 14 D-15 adds `email_suppressed` field
- `code/.env.example` — Phase 14 updates: removes SMTP_HOST/PORT/USER/PASS (still kept for local dev), adds `EMAIL_PROVIDER` switch, documents `noreply@teamsync.example.com` "from" address

### New Files Phase 14 Creates
- `code/src/lib/email/transport.ts` — provider abstraction
- `code/src/lib/email/transports/ses-transport.ts` — `@aws-sdk/client-ses` SendEmailCommand impl
- `code/src/lib/email/transports/smtp-transport.ts` — nodemailer SMTP impl (local-dev)
- `code/src/lib/email/index.ts` — public `sendEmail()` function + template loader
- `code/src/lib/email/templates/digest.hbs` (text body)
- `code/src/lib/email/templates/digest.html.hbs` (HTML body)
- `code/src/lib/email/templates/_partials/` — shared template partials (header, footer)
- `code/src/lib/github/app-secret.ts` — D-06 JSON parser + validator for `GITHUB_APP_SECRET` env var
- `code/src/models/EmailEvent.ts` — D-13 Mongoose model
- `code/src/app/api/admin/email-events/route.ts` — D-16 admin listing endpoint
- `code/src/components/admin/EmailFailuresPanel.tsx` — D-16 admin Settings tab
- `infra/lib/stacks/foundation-stack.ts` — Phase 13 already created; Phase 14 extends: adds 4th secret (github-oauth-enc-key), extends AppRunnerInstanceRole grants
- `infra/lib/stacks/app-stack.ts` — Phase 13 already created; Phase 14 extends: adds runtimeEnvironmentSecrets binding
- `infra/lib/stacks/email-events-stack.ts` — NEW (or fold into foundation stack); SES configuration set + SNS topic + Lambda for D-12

### Codebase Maps
- `.planning/codebase/tech.md`, `arch.md`, `quality.md`

### AWS SES + SDK Reference (for researcher)
- AWS SDK v3 `@aws-sdk/client-ses`: `https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/ses/`
- SES SendEmailCommand: `https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/ses/command/SendEmailCommand/`
- SES domain identity verification: `https://docs.aws.amazon.com/ses/latest/dg/creating-identities.html#verify-domain-procedure`
- SES production access request: `https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html`
- SES bounce + complaint notifications via SNS: `https://docs.aws.amazon.com/ses/latest/dg/configure-sns-notifications.html`
- App Runner runtimeEnvironmentSecrets: `https://docs.aws.amazon.com/apprunner/latest/dg/manage-secrets.html`

### Template Engine Comparison (for researcher to pick)
- Handlebars: `https://handlebarsjs.com/` (mature, widely used, simple syntax, ~25KB)
- MJML: `https://mjml.io/` (HTML-email-specific, responsive built-in, larger ~150KB)
- Mustache: `https://mustache.github.io/` (logic-less, minimal, ~10KB)

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets

- **`code/src/jobs/digest.ts`** — single migration target; currently uses `nodemailer.createTransport` + `transporter.sendMail`. Replace the `sendMail` call with `sendEmail({template, vars, to})`. `buildEmailText()` content moves into `digest.hbs` template body.

- **`code/src/jobs/digest.test.ts`** — uses `vi.mock('nodemailer')` to mock the entire module. Phase 14 migrates to mocking the abstraction layer: `vi.mock('@/lib/email')` with `sendEmail = vi.fn()`. Test assertions check `sendEmail` was called with correct template name + vars + recipient; less brittle than asserting against SES SDK shape.

- **`withAuth` HOF** — admin Settings panel (D-16) endpoints are `withAuth`-protected with the host-only role check (existing v1 Phase 6 pattern).

- **AuditLog model (created in Phase 10)** — Phase 14 extends the action enum with new entries: `email_suppressed_added`, `email_suppression_removed`, `anthropic_unavailable_fallback`.

### Established Patterns

- **Centralized lib gate pattern** (from v1): `recordManualActivity`, `addTagToProject`, `createNotification`. Phase 14's `sendEmail()` follows this — single entry point; all email sends MUST flow through it; direct nodemailer/SES SDK calls anywhere else are anti-pattern (linted).

- **Environment-config object** (from Phase 13 D-01 + 23-street/infra pattern) — Phase 14 may extend `infra/lib/config/environments.ts` with email-specific config (SES region, configuration set name, "from" address).

- **Wave 0 `it.todo()` stubs** — Phase 14 plan-phase should follow v1 TDD: stub test files for all new functions (`sendEmail`, `parseGitHubAppSecret`, template loader, Lambda handler) before implementation.

### Integration Points

- **Phase 13 dependency**: Phase 14 cannot start CDK changes until Phase 13's foundation + app stacks ship. Phase 14 plan-phase plans assume `TeamSync-AppRunnerInstanceRole` exists with its base IAM grants; Phase 14 EXTENDS it.

- **Phase 10 dependency**: `github-oauth-enc-key` stage in Phase 14 D-07 needs to coordinate with Phase 10 Plan 10-02 (which creates `code/src/lib/encryption.ts` that READS this env var). If Phase 14 ships before Phase 10's Plan 02, the secret exists but no code reads it — fine. If Phase 10 ships before Phase 14, Phase 10 code throws on missing env var — Phase 10 must include a clear error message + Phase 14's deploy runbook lists the secret-stage step.

- **Health check semantics (cross-phase note from Phase 13)**: Phase 13 noted that `/api/health` returns 200 always (not DB-aware as CONTEXT.md 13 D-13 described). Phase 14 deploy verification can leverage health probe but should NOT depend on it for Anthropic-fallback verification (D-18) — Anthropic state isn't reflected in /api/health. Use AuditLog query instead.

- **AuditLog action enum extension** — Phase 14 adds: `email_suppressed_added`, `email_suppression_removed`, `anthropic_unavailable_fallback`. These are admin/observability events, not security-sensitive writes — fit naturally alongside Phase 10/11's audit actions.

</code_context>

<specifics>
## Specific Ideas

- **User-stated scope expansion (D-01):** "Full email framework with template engine" chosen over narrow swap. The user is investing in email infrastructure upfront so v2.1 PC-03 inbox emails plug in without refactor. This expands Phase 14 beyond C-03's "~1hr swap" estimate to ~1-2 days of work. Plan-phase plans should reflect this scope; researcher confirms template-engine choice (Handlebars likely; MJML if HTML-email-specific features matter).

- **User-stated rationale for whole-blob JSON secret (D-06):** "the shape will definitely change soon" — anticipated github-app secret evolution (webhook secret for v2.1, possibly other fields). Blob injection isolates schema change to app code; per-key CDK config would require redeploy on every shape change.

- **Subdomain `teamsync.example.com` for SES, not apex (D-09):** Doesn't conflict with personal corporate email at @example.com; Microsoft 365 apex MX records preserved (per HANDOFF.json `email_host` note); subdomain DKIM is independent.

- **Zero-tolerance complaint policy (D-14):** AWS SES suspends sending domain if complaint rate >0.1%. Internal team tool means each complaint is a meaningful signal — better to suppress immediately + investigate than risk domain suspension. Aligns with user's pattern of conservative operational defaults (e.g., Phase 13 tag-only deploys, 8-tier billing alarms).

- **Phase 14 monthly cost impact: <$2** added to Phase 13's $20-50/mo baseline. Well within Phase 13's billing alarm tiers; no anchor adjustment needed.

</specifics>

<deferred>
## Deferred Ideas

### v2.X upgrade triggers
- **Auto-rotation Lambdas for secrets** (D-17 deferred) — v2.X CISO review wave. Non-trivial: jwt-secret rotation needs graceful overlap window (multiple valid keys); github-oauth-enc-key rotation needs re-encryption of all stored OAuth tokens.
- **Per-template SES configuration sets** (D-19 deferred polish) — useful if different email types need different event tracking. Trigger: when 5+ template types exist.
- **HTML email visual design polish** — current `digest.html.hbs` ships functional sane defaults (table-based layout for cross-client compat). Polish deferred to Claude Design audit wave (same wave as PC-01 UI polish).
- **SES inbound rule for friendly bounce on noreply replies** (D-10 alternative) — incoming-email-handling polish; default for v2.0 is standard SMTP 550 reject. Trigger: if users start complaining about confusing bounce messages.
- **EmailEvent pagination + advanced filtering** in admin panel (D-16) — current v2.0 has no pagination assuming low volume. Trigger: when admin Settings panel becomes hard to use.

### v2.1+ feature waves
- **PC-03 inbox-specific templates** (mention, task_assigned, task_due, etc.) — Phase 14 ships placeholder stubs; v2.1.1 PC-03 plan-phase wires them.
- **Webhook secret field in `teamsync/github-app`** — anticipated shape evolution. v2.1 webhook trigger work updates the JSON shape; container-side parser tolerates additional fields gracefully via Zod-style schema or selective-key extraction.
- **Anthropic API key restoration** (Anthropic deferral resolved) — v2.1; D-18 verification confirms v2.0 fallback works so v2.1 can safely add the key.

### Visual polish (deferred to Claude Design audit wave)
- HTML email template styling — colors, typography, button design, responsive breakpoints
- Admin Settings "Recent email failures" panel layout + interaction states

### Cross-phase prereqs (for downstream phases)
- **Phase 15 OBS verification**: Phase 14 D-18's Anthropic-fallback verification is OPS-02 work. If Phase 14 plan-phase pushes the verification into Phase 15 (which owns OPS-01..03), that's also defensible — both phases share the post-cutover verification surface. Decision: Phase 14 owns the verification (it's the SES + Secrets phase that proves the missing-Anthropic case works end-to-end with the new secrets wiring). Phase 15 OPS-02 can mark this satisfied with a reference back to Phase 14's evidence.

### Reviewed Todos (not folded)
- `2026-05-20-anthropic-teams-console-unification.md` — already linked to v2.1 wave (not Phase 14 specifically). Phase 14 D-18 verifies the v2.0 fallback works correctly; v2.1 PC-03/v2.1 anthropic work can build on that verified baseline.

</deferred>

---

*Phase: 14-SES Email Migration + Secrets Wiring*
*Context gathered: 2026-05-21*
