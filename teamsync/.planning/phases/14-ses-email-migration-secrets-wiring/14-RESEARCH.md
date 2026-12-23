# Phase 14: SES Email Migration + Secrets Wiring — Research

**Researched:** 2026-05-21
**Status:** Research complete
**Phase:** 14 — SES Email Migration + Secrets Wiring

---

## Research Objective

Answer "What do I need to know to PLAN this phase well?" given:
- All 20 implementation decisions (D-01..D-20) are pre-locked in `14-CONTEXT.md`.
- Cross-phase carry-forwards: Phase 10 D-19 (github-oauth-enc-key staging), Phase 13 D-15 (extend AppRunnerInstanceRole, no new role).
- 6 requirements (MAIL-01..03, SEC-01..03) must end up covered by plans, plus OPS-02 verification owed by Phase 14.
- CONTEXT explicitly defers template-engine choice + SES-inbound-rule cost analysis + SES production-access ticket template to the researcher.

The unknowns research must resolve:

1. **Template engine pick** (Handlebars vs MJML vs Mustache) per D-02 decision criteria.
2. **AWS SDK v3 `@aws-sdk/client-ses` SendEmailCommand exact API** + how to attach `ConfigurationSetName`.
3. **SES inbound rule cost vs default SMTP 550 reject** for noreply@ replies — value-of-money decision per D-10.
4. **SES production access request justification text** for the 10-user / ~300 emails-per-month team-sync use case.
5. **GoDaddy DNS UI workflow** for SES TXT (verification) + 3 DKIM CNAME records — operator-runbook ergonomics.
6. **SNS → Lambda → MongoDB Atlas connection pattern** (Lambda needs Atlas DB user access; per C-02 path 1 the Atlas allowlist is `0.0.0.0/0` so VPC config isn't needed in v2.0).
7. **`Account.email_suppressed` migration approach** (Mongoose default vs explicit one-shot script).
8. **JSON.parse fail-fast vs Zod schema validation** for the whole-blob `teamsync/github-app` secret.

---

## Finding 1 — Template Engine: Handlebars (selected)

### Comparison

| Criterion | Handlebars 4.7.x | MJML 4.15.x | Mustache 4.x |
|---|---|---|---|
| Bundle size (production minified) | **~25 KB** | ~280 KB (with parser) | ~9 KB |
| Tree-shaking | Partial (CommonJS by default, ESM via wrapper) | Poor (designed as a build-time tool) | Good |
| TS-friendly | Yes — `@types/handlebars` is mature; can type template vars by passing typed input to `template(input: T)` | Yes (`mjml`'s own `.d.ts`) | Yes |
| Partials support | First-class (`{{> partial}}`) | First-class (`<mj-include>`) | First-class (`{{> partial}}`) |
| Helpers / conditionals | Rich (`{{#if}}`, `{{#each}}`, `{{#unless}}`, registerHelper) | Markup-only; no logic in templates | None (logic-less philosophy) |
| Use case fit | General-purpose text + HTML email | HTML-email-specific with responsive layout primitives | Logic-less; multi-language |
| Dev ergonomics for `.hbs` editing | Mature VS Code extension, syntax highlighting, partials autocomplete | XML-tag-based; less ergonomic to edit; usually compiled to HTML first | Minimal — fine for simple cases, awkward for conditional logic |

### Decision: Handlebars

**Rationale:**
- **Bundle size** is small enough (25 KB) to not matter for a server-side digest job — this is not a client-bundled cost.
- **Dev ergonomics** beat MJML for hand-editing `.hbs` files in VS Code; D-20 mandates devs can edit templates and see hot-reload locally.
- **Logic in templates** (Mustache's anti-feature) IS needed for v2.1 PC-03 templates (conditional rendering based on notification type, threading) — Handlebars supports this; Mustache forces logic into TypeScript wrapper code which fragments template behavior across two surfaces.
- **MJML** would be the right choice IF HTML-email visual polish were Phase 14's priority — but D-04 explicitly defers HTML polish to the Claude Design audit wave. Sane defaults via table-based HTML are easy in Handlebars; MJML's responsive primitives are not yet needed.
- **TypeScript story**: Handlebars compiles templates to functions; we wrap each template's compile result with a TS interface (`DigestTemplateVars`). Mismatched vars surface at the call site, not at the template parse site — acceptable since templates are reviewed in PR.

### Recommended dependency

```json
{
  "dependencies": {
    "handlebars": "^4.7.8",
    "@aws-sdk/client-ses": "^3.700.0",
    "zod": "^3.23.8"
  }
}
```

(`zod` for Finding 8 below; already in many Next.js stacks but verify before adding.)

### Template loader shape

```typescript
// code/src/lib/email/templates/loader.ts
import Handlebars from 'handlebars';
import fs from 'node:fs';
import path from 'node:path';

interface Compiled {
  text: HandlebarsTemplateDelegate;
  html: HandlebarsTemplateDelegate;
}

const cache = new Map<string, Compiled>();

export function loadTemplates(): void {
  // Register partials first
  const partialsDir = path.join(__dirname, '_partials');
  if (fs.existsSync(partialsDir)) {
    for (const file of fs.readdirSync(partialsDir)) {
      if (!file.endsWith('.hbs')) continue;
      const name = file.replace(/\.hbs$/, '');
      Handlebars.registerPartial(name, fs.readFileSync(path.join(partialsDir, file), 'utf-8'));
    }
  }

  // Compile templates
  const templatesDir = __dirname;
  for (const file of fs.readdirSync(templatesDir)) {
    if (!file.endsWith('.hbs') || file.includes('.html.')) continue;
    const name = file.replace(/\.hbs$/, '');
    const textTpl = fs.readFileSync(path.join(templatesDir, file), 'utf-8');
    const htmlPath = path.join(templatesDir, `${name}.html.hbs`);
    const htmlTpl = fs.existsSync(htmlPath) ? fs.readFileSync(htmlPath, 'utf-8') : textTpl;
    cache.set(name, {
      text: Handlebars.compile(textTpl, { strict: false }),
      html: Handlebars.compile(htmlTpl, { strict: false }),
    });
  }
}

export function getTemplate(name: string): Compiled | null {
  if (cache.size === 0) loadTemplates();  // lazy init
  return cache.get(name) ?? null;
}
```

### Local-dev hot-reload (per D-20)

`getTemplate` in dev mode (`NODE_ENV !== 'production'`) re-reads files on each call (no cache); in prod reads once at boot. Implementation detail: gate the `cache.set` write behind `NODE_ENV === 'production' ? cache : new Map()` swap.

---

## Finding 2 — AWS SDK v3 `@aws-sdk/client-ses` SendEmailCommand API

### Exact call shape

```typescript
import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';

const ses = new SESClient({ region: process.env.AWS_REGION ?? 'us-east-1' });

const command = new SendEmailCommand({
  Source: 'noreply@teamsync.example.com',          // verified identity
  ReplyToAddresses: ['noreply@teamsync.example.com'],
  Destination: {
    ToAddresses: [recipient],
  },
  Message: {
    Subject: { Data: subject, Charset: 'UTF-8' },
    Body: {
      Text: { Data: textBody, Charset: 'UTF-8' },
      Html: { Data: htmlBody, Charset: 'UTF-8' },
    },
  },
  ConfigurationSetName: 'TeamSync-DefaultConfigurationSet',  // wires SNS event destination
  Tags: [
    { Name: 'template', Value: templateName },               // for filtering in CloudWatch / SNS
  ],
});

const result = await ses.send(command);
// result.MessageId is the SES message ID — store with EmailEvent docs
```

### Key things to know

1. **`Source`** is the From; must be a verified SES identity (domain or email). Domain verification per D-09 covers all `*@teamsync.example.com`.
2. **`ConfigurationSetName`** is the bridge to event publishing. The configuration set has an SNS event destination configured in CDK (Phase 14 D-12).
3. **`Tags`** array — key/value pairs forwarded to SES event payloads via SNS. The Lambda parser reads `mail.tags.template` to populate `EmailEvent.template_name`.
4. **`SendRawEmailCommand`** is an alternative for full MIME control (custom headers, attachments). Not needed for Phase 14 — `SendEmailCommand` handles multipart/alternative natively when both `Text` and `Html` are provided.
5. **IAM action required**: `ses:SendEmail`. Per Phase 13 Plan 13-02, the `AppRunnerInstanceRole` already has `ses:SendEmail` on `*` (resource constraint is awkward for SES — sender identity is verified out-of-band). Phase 14 keeps this; no narrowing.

### Throttling + retry

SES default sending rate (post-production-access): 14 messages/sec, 50000 messages/day. team-sync's ~10 messages/day is far below the limit; no client-side throttling needed for v2.0. `@aws-sdk/client-ses` does automatic retry with exponential backoff for transient SES 5xx errors.

### Error handling

```typescript
try {
  await ses.send(command);
} catch (err: any) {
  if (err.name === 'MessageRejected') {
    // Recipient is suppressed at SES level (suppression list) — log + skip
  } else if (err.name === 'AccountSendingPausedException') {
    // SES paused our account — escalate
  }
  throw err;  // re-throw for caller (digest.ts) to log
}
```

---

## Finding 3 — SES Inbound Rule for Friendly Bounce: NOT worth it for v2.0

### Cost analysis

| Component | Cost |
|---|---|
| SES inbound message reception | $0.10 / 1000 messages |
| SES receive rule action (custom code via Lambda) | $0.0000167 / 100 ms × execution time |
| MX record change | Free (DNS) |

Expected inbound volume: ~5 replies/year (internal team tool; users don't expect to reply). At that volume, the inbound infrastructure cost is sub-cent.

### The actual cost is operational complexity

To make SES inbound work:
1. Set MX record on `teamsync.example.com` to SES inbound MX (`inbound-smtp.us-east-1.amazonaws.com`).
2. **Problem:** this is the SAME domain MX as the SES sending identity — but team-sync inherits its DNS from `example.com` whose apex MX is already Microsoft 365. Adding MX on the subdomain is fine (subdomain MX doesn't conflict with apex MX), but it adds an operator gotcha.
3. Write Lambda to handle the receive action — auto-reply OR drop OR forward.
4. Test edge cases: bounces from auto-reply itself (loop risk), recipients quoting noreply@ in legitimate forwards, etc.

### Recommendation (research): SKIP for v2.0

Default for v2.0: NO MX on `teamsync.example.com`. Replies bounce at the receiving SMTP layer with the standard "no such mailbox" 550 — same UX users see when they try to email any other "noreply" sender. No DNS change, no Lambda, no edge cases. This matches CONTEXT D-10 default.

### Operator-perceptible UX

When a user replies to a digest email:
- They get an email bounce from their own mail server, typically titled "Mail delivery failed" with a body containing the SMTP 550 response.
- The bounce email lands in their inbox within seconds.
- It's clear the address doesn't accept replies.

This is the standard expectation for noreply@ senders. v2.X polish item if user feedback says it's confusing.

---

## Finding 4 — SES Production Access Request Justification Template

### AWS support ticket form fields

The request is submitted via AWS Console → SES → Account dashboard → "Request production access". Fields:

| Field | Recommended value |
|---|---|
| Mail type | Transactional |
| Website URL | https://teamsync.example.com |
| Use case description | (see template below) |
| Additional contacts | (leave blank) |
| Preferred language | English |
| Compliance with AWS Service Terms + AUP | Yes |
| Process to handle bounces and complaints | (see template below) |

### Use case description (copy-paste ready)

```
team-sync is an internal team productivity tool used by a small engineering
team (~10 active accounts) at 23 Street, LLC. It sends a single category of
transactional email: a daily morning digest summarizing the previous day's
project activity, delivered to active team members at approximately 9:00 AM
Eastern.

Email recipients are exclusively team members who have signed in to
team-sync with their organization GitHub account; the recipient list is
derived from the application's MongoDB Account collection (no external
list imports, no purchased lists, no marketing emails).

Expected sending volume:
- ~10 messages per day (1 digest per active team member)
- ~300 messages per month
- ~3650 messages per year
- Peak: 30 messages per day (if all team members are active)

We are well below the sandbox 200/day limit but require production access
to remove the per-recipient verification requirement (every recipient is
an authenticated team-sync user; we cannot pre-verify each one in SES sandbox).

We will use a single verified domain identity: teamsync.example.com
(DKIM enabled). The "From" address will always be noreply@teamsync.example.com.
```

### Bounce/complaint handling description (copy-paste ready)

```
team-sync subscribes to SES bounce and complaint notifications via SNS.
An AWS Lambda subscriber writes each event to a MongoDB EmailEvent
collection for audit.

Auto-suppression rules (encoded in the Lambda):
- 3 hard bounces (bounceType=Permanent) for the same recipient within 30
  days → set account.email_suppressed = true in our database; future
  digest sends to that account skip the email send entirely (in-app
  notification continues unaffected).
- 1 complaint (any complaintFeedbackType) for any recipient → immediate
  suppression; zero-tolerance policy to protect domain sender reputation.

Suppression status is exposed to team admins via an internal admin
Settings panel; admins can manually clear suppression (audit-logged)
after confirming the underlying delivery issue is resolved.

Transient bounces (mailbox-full, server-down) are recorded but do NOT
trigger suppression; we rely on SES native retry behavior for these.
```

### Expected approval timeline

- 24-48 hours typical (AWS support SLA for SES production access).
- AWS may ask follow-up questions if the use case is unclear; respond promptly.
- During the wait window, Phase 14 work proceeds in parallel; the gate is the HOST-05 cutover (Phase 15 owns), not Phase 14 itself.

### Runbook step

**Phase 14 Plan 14-07 (final wave) operator step (autonomous: false):**
1. Sign in to AWS Console with `<aws-profile>` profile.
2. Navigate to SES → Account dashboard.
3. Verify the page shows "Your account is in the sandbox" before proceeding.
4. Click "Request production access".
5. Fill the form using the template above.
6. Submit; copy the ticket ID into `.planning/notifications/2026-05-XX-ses-production-access-filed.md`.
7. Wait for approval email; once received, verify SES dashboard shows "Your account has been moved out of the sandbox" — recorded in 14-VERIFICATION.md evidence.

---

## Finding 5 — GoDaddy DNS UI Workflow for SES TXT + DKIM CNAME

### Records SES requires (after starting domain verification in console)

After clicking "Create identity" → "Domain" → `teamsync.example.com` in SES, the SES console displays:

1. **One TXT record** for domain ownership:
   - Name: `_amazonses.teamsync.example.com`
   - Type: TXT
   - Value: `"<verification-token-uuid>"`  (60-char token; SES generates)

2. **Three CNAME records** for DKIM signing (Easy DKIM mode):
   - `<selector1>._domainkey.teamsync.example.com` → `<selector1>.dkim.amazonses.com`
   - `<selector2>._domainkey.teamsync.example.com` → `<selector2>.dkim.amazonses.com`
   - `<selector3>._domainkey.teamsync.example.com` → `<selector3>.dkim.amazonses.com`

   (Selectors are SES-generated unique strings; SES rotates them periodically. Provider rotates without operator action once Easy DKIM is enabled.)

### GoDaddy UI step-by-step (current as of 2026-05)

1. Sign in to GoDaddy account (the one that owns `example.com`).
2. Go to "My Products" → find `example.com` → click "DNS" (right of the domain).
3. Click "Add" button → DNS record dialog opens.
4. **For the TXT record:**
   - Type: TXT
   - Name: `_amazonses.teamsync`
     *(GoDaddy appends `.example.com` automatically; do NOT include the apex in the Name field — common gotcha)*
   - Value: paste the token WITHOUT the surrounding quotes (GoDaddy adds quotes on save)
   - TTL: 600 seconds (default; SES verification typically completes within 10-15 min after DNS propagation)
   - Click Save.
5. **For each of the 3 CNAME records:**
   - Type: CNAME
   - Name: `<selector>._domainkey.teamsync` (one per selector)
   - Value (Points to): `<selector>.dkim.amazonses.com`
   - TTL: 600 seconds
   - Click Save.
6. After saving all 4 records, wait 10-15 min for DNS propagation.
7. SES console will automatically detect verification and switch the identity status to "Verified" and DKIM to "Successful".

### Verification

After 15 min, run:
```bash
dig +short TXT _amazonses.teamsync.example.com
dig +short CNAME <selector1>._domainkey.teamsync.example.com
```
Should return the token and CNAME target respectively.

### Common gotchas (recorded for runbook)

- **Don't include the apex domain in GoDaddy's Name field** — GoDaddy auto-appends it. Including it (e.g., `_amazonses.teamsync.example.com`) creates a `_amazonses.teamsync.example.com.example.com` record.
- **Don't paste the quotes around the TXT value** — GoDaddy adds them.
- **DKIM selector strings are SES-rotated** — the values displayed in console at one moment may differ from values displayed weeks later; once added, leave them alone. SES will rotate behind the scenes via re-publishing to the CNAME targets.

---

## Finding 6 — Lambda → MongoDB Atlas Connection (No VPC for v2.0)

### Path 1 (chosen): Atlas allowlist `0.0.0.0/0`

Per CONTEXT C-02 + HANDOFF.json `risk_flags_carrying_forward`, the Atlas allowlist for v2.0 is `0.0.0.0/0` (intentional security trade-off, locked in pre-flight). Lambda can connect from any AWS IP; no VPC config needed.

### Lambda connection pattern

```typescript
// In Lambda handler module top-level (NOT inside handler function)
import mongoose from 'mongoose';

let connectionPromise: Promise<typeof mongoose> | null = null;

function getConnection() {
  if (!connectionPromise) {
    connectionPromise = mongoose.connect(process.env.MONGODB_URI!, {
      serverSelectionTimeoutMS: 5000,
      maxPoolSize: 1,  // Lambda is single-threaded per execution
    });
  }
  return connectionPromise;
}

export async function handler(event: SNSEvent) {
  await getConnection();
  // ... handler body ...
}
```

### Reuse across warm-start invocations

AWS Lambda reuses the execution context across invocations within the same container (warm starts). `connectionPromise` persists across invocations because it's a module-level constant. New container = new connection (acceptable; happens on scale-up or after idle timeout, infrequent for low-volume bounce/complaint events).

### Atlas user

Lambda uses the SAME `teamsync-api` DB user as App Runner (HANDOFF.json `mongodb_atlas.db_user_username`). The `MONGODB_URI` secret in Secrets Manager contains the connection string with embedded credentials. Lambda gets read via the same Secrets Manager pattern as App Runner — its execution role is granted `secretsmanager:GetSecretValue` on `teamsync/mongodb-uri` ARN.

### Atlas user permission scope

`teamsync-api` user has `readWrite` on database `<atlas-cluster>` (per NET-04 + Phase 13 Plan 02). Lambda can:
- Insert EmailEvent docs (write) — needed.
- Update Account.email_suppressed (write) — needed.
- Read Account by email (read) — needed for suppression check.

All covered by `readWrite` scope; no Atlas user change.

### Lambda-specific runtime config

- Memory: 256 MB (sufficient for mongoose connection + SNS payload parsing + Atlas write).
- Timeout: 30 s (allows for cold start including mongoose connect — typically 2-3 s).
- Reserved concurrency: 5 (caps blast radius if SES floods events).
- Environment: `MONGODB_URI` injected via Secrets Manager grant on Lambda execution role.

### IAM for the Lambda execution role

```typescript
const lambdaRole = new iam.Role(this, 'EmailEventsLambdaRole', {
  roleName: 'TeamSync-EmailEventsLambdaRole',
  assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
  managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole')],
});

// Grant Secrets Manager read for MONGODB_URI
lambdaRole.addToPolicy(new iam.PolicyStatement({
  effect: iam.Effect.ALLOW,
  actions: ['secretsmanager:GetSecretValue'],
  resources: [props.config.secrets.mongodbUriArn],
}));
```

---

## Finding 7 — `Account.email_suppressed` Migration: No-op (Mongoose default + missing-field-is-falsy)

### Approach: append schema field with default

```typescript
// In AccountSchema:
email_suppressed: { type: Boolean, default: false },
```

When Mongoose reads a document that PREDATES this field:
- Mongoose hydrates the doc; `email_suppressed` is `undefined` on the in-memory document instance UNLESS the document is explicitly saved (which triggers default application).
- The digest.ts skip check `if (account.email_suppressed === true)` returns false for undefined → email sends normally.
- Once the document is saved (e.g., on next user activity that updates the account), the field is persisted with `false`.

### Alternative considered: explicit one-shot migration script

`db.accounts.updateMany({ email_suppressed: { $exists: false } }, { $set: { email_suppressed: false } })` would set the field on all existing docs. Pros: makes the field "real" in Mongo immediately. Cons: requires running the script as part of deploy; if missed, behavior is identical to no-op.

### Decision: No migration script

The `=== true` guard in digest.ts treats `undefined` as falsy (acceptable behavior — un-suppressed by default). No migration needed; Mongoose's default kicks in on next save per-document. This is the cheapest path with zero downside in practice.

Plan-phase plans should NOT include a migration task; instead, the `Account.ts` model edit comment explains the no-op decision.

### Sparse index?

No. Phase 14 admin panel queries by `recipient` on `EmailEvent`, not by `email_suppressed` on `Account`. No index on `Account.email_suppressed` is needed.

---

## Finding 8 — Zod Schema vs JSON.parse for `teamsync/github-app` Whole-Blob Parsing

### Comparison

| Approach | Pros | Cons |
|---|---|---|
| `JSON.parse(raw)` + manual field checks | No dep; minimal bundle | Easy to drift between TS type and runtime check; missing fields surface as `undefined` at consumer site, not at parse site |
| `Zod schema` with `.safeParse()` | Single source of truth (schema doubles as TS type via `z.infer`); validation errors at parse site; `.passthrough()` permits forward-compat extra fields | Adds dep (~10 KB minified); slight runtime overhead |

### Decision: Zod

**Rationale:**
- D-06 explicitly anticipates schema evolution (`"the shape will definitely change soon"`). Zod's `.passthrough()` mode lets the parser tolerate extra fields (e.g., a future `webhook_secret`) without code change — the additional fields just aren't typed/consumed by current callers.
- Validation errors at parse time (boot-time) are fail-fast per D-06; the App Runner instance restarts and `/api/health` fails until the secret is fixed. Zod's `.safeParse(parsed).error.format()` gives a clean error tree for log diagnosis.
- Bundle size doesn't matter (server-side; not client-bundled).
- Zod is likely already in the dep tree via Next.js or a downstream library; verify in Plan 14-01.

### Test cases (Plan 14-04 `app-secret.test.ts`)

```typescript
describe('parseGitHubAppSecret', () => {
  it('parses a valid 5-field JSON blob', () => { /* … */ });
  it('exits(1) when env var is undefined', () => { /* … */ });
  it('exits(1) when JSON is malformed', () => { /* … */ });
  it('exits(1) when app_id is missing', () => { /* … */ });
  it('exits(1) when private_key_pem lacks the BEGIN marker', () => { /* … */ });
  it('parses successfully when extra forward-compat fields are present', () => {
    // adds webhook_secret: "abc" — should not throw, but webhook_secret won't be typed
  });
});
```

Test mocking process.exit: `vi.spyOn(process, 'exit').mockImplementation((code) => { throw new Error(`exit ${code}`); })` so tests can assert exit was called.

---

## Finding 9 — Validation Architecture (Nyquist Dimension 8)

Per workflow Section 5.5, Nyquist requires RESEARCH to include a Validation Architecture section. Phase 14's plans will derive their `<validation>` blocks from this.

### Validation Architecture

**8 dimensions:**

1. **Spec coverage**: All 6 REQ-IDs (MAIL-01..03, SEC-01..03) and all 20 D-decisions covered by at least one plan's `must_haves`.

2. **Source-of-truth verifiability**: Acceptance criteria are CLI commands, file-existence checks, or behavior assertions. No subjective language.

3. **Cross-cutting integration**: Phase 13 stacks must be deployed before Phase 14 CDK changes. Phase 10 must have shipped AuditLog model before Phase 14 extends its enum. Runbook step in Plan 14-07 validates this prereq.

4. **Failure-mode coverage**: Plans include tests for: missing env var, malformed JSON, SES sandbox rejection, SES throttling, Mongo connection failure in Lambda, suppressed account, template parse error.

5. **Observable behavior**: Every state change emits a log line (digest skip, suppression set, suppression cleared, anthropic fallback). CloudWatch metric filters in Phase 15 OBS will consume these.

6. **Idempotency**: Lambda is invoked once per SES event; SNS at-least-once delivery means Lambda may see duplicates. Plan 14-06 includes idempotency via `ses_message_id + event_type` unique index OR upsert pattern.

7. **Reversibility**: Manual un-suppress via admin panel restores a suppressed account. No destructive operations in v2.0 (no DELETE of EmailEvent docs except via TTL).

8. **Auditability**: AuditLog action enum extended with 3 new actions (`email_suppressed_added`, `email_suppression_removed`, `anthropic_unavailable_fallback`). Each emission writes both a DB row and a `console.log(JSON.stringify({tag:'audit',...}))` line for CloudWatch ingestion (per Phase 10 D-11 dual-write pattern).

### Sampling strategy (for plan-checker Nyquist gate)

- **High-frequency sample**: digest job (runs nightly; every account sees one event). Coverage: ≥1 EmailEvent.send per account per digest day.
- **Low-frequency sample**: complaint / bounce events (real-world rare; tested via integration test that fires synthetic SNS payload).
- **Boundary**: SES production access toggle moment — the FIRST send after sandbox-exit must succeed. Plan 14-07 includes a manual smoke-test step.

---

## Finding 10 — SES Configuration Set Setup (CDK)

### Decision: Single `TeamSync-DefaultConfigurationSet` per D-19

```typescript
// In foundation-stack.ts (or new email-events-stack.ts — researcher recommends fold into foundation)
import * as ses from 'aws-cdk-lib/aws-ses';

const configSet = new ses.ConfigurationSet(this, 'EmailConfigSet', {
  configurationSetName: 'TeamSync-DefaultConfigurationSet',
  reputationMetrics: true,         // emits CloudWatch metrics
  sendingEnabled: true,
});

const eventsTopic = new sns.Topic(this, 'EmailEventsTopic', {
  topicName: 'TeamSync-EmailEvents',
});

// SES event destination — send bounce/complaint/delivery events to SNS
new ses.CfnConfigurationSetEventDestination(this, 'EmailEventsDestination', {
  configurationSetName: configSet.configurationSetName,
  eventDestination: {
    enabled: true,
    matchingEventTypes: ['send', 'delivery', 'bounce', 'complaint'],
    snsDestination: {
      topicArn: eventsTopic.topicArn,
    },
    name: 'SnsEventDestination',
  },
});
```

### SES Domain Identity in CDK

```typescript
const sesIdentity = new ses.EmailIdentity(this, 'SesDomainIdentity', {
  identity: ses.Identity.domain('teamsync.example.com'),
  configurationSet: configSet,
});

// Output the DKIM tokens so operator can copy into GoDaddy
new cdk.CfnOutput(this, 'SesDkimToken1', { value: sesIdentity.dkimDnsTokenName1, description: 'Add as CNAME in GoDaddy' });
new cdk.CfnOutput(this, 'SesDkimValue1', { value: sesIdentity.dkimDnsTokenValue1 });
// Same for tokens 2 and 3
new cdk.CfnOutput(this, 'SesVerificationToken', { value: sesIdentity.emailIdentityName, description: 'TXT record value will appear in SES console' });
```

Note: CFN-managed verification token is exposed via `cdkutil`; for TXT verification SES emits the token only via its own console UI, not via CFN attribute. The operator-runbook copies from the SES console, not from CFN outputs. CFN-managed DKIM tokens ARE exposed (see above).

### Fold into foundation-stack vs new email-events-stack

**Decision: Extend foundation-stack.ts.** Rationale:
- The SES domain identity + configuration set + SNS topic + Lambda all live in the "rare-change infrastructure" layer per Phase 13's foundation/app split philosophy.
- New stack = new CFN root = extra cross-stack-refs to manage.
- foundation stack already has SNS topics for billing (cost-info / cost-warn); adding one more is minor scope.

The Lambda function code lives at `infra/lambda/email-events-processor/index.ts` (or `code/src/lambda/email-events-processor/index.ts` if researcher prefers app-co-located code). Researcher recommendation: `infra/lambda/` because the Lambda is infrastructure-tied (one Lambda per stack); easier to bundle with NodejsFunction CDK construct that defaults to `infra/lambda/<name>/index.ts`.

---

## RESEARCH COMPLETE

**Key decisions locked by research:**

1. **Template engine: Handlebars 4.7.x** (D-02 deferral resolved)
2. **SES SDK: `@aws-sdk/client-ses` `SendEmailCommand`** with `ConfigurationSetName` parameter wiring (D-19)
3. **SES inbound rule: SKIP for v2.0** (D-10 default confirmed; v2.X polish trigger)
4. **SES production access: justification text + bounce/complaint handling text drafted** (D-11 operator script ready for Plan 14-07)
5. **GoDaddy DNS workflow: 4 records (1 TXT + 3 CNAME); gotchas documented** (D-09 operator runbook ready)
6. **Lambda → Atlas: no VPC, reuse 0.0.0.0/0 allowlist, mongoose with maxPoolSize=1** (D-12 + C-02 path 1)
7. **Account.email_suppressed: no migration script, Mongoose default handles new docs, undefined-is-falsy handles old docs** (D-15)
8. **Whole-blob parsing: Zod with `.passthrough()` for forward-compat** (D-06)
9. **CDK fold: SES + SNS + Lambda go into foundation-stack.ts (extension), not a new stack** (Phase 13 foundation extension)
10. **Validation Architecture: 8 dimensions documented for Nyquist gate**

No blockers. Plans can proceed.
