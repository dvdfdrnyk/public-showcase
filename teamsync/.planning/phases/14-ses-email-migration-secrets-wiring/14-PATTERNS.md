# Phase 14: SES Email Migration + Secrets Wiring — Pattern Map

**Mapped:** 2026-05-21
**Status:** Pattern mapping complete
**Phase:** 14 — SES Email Migration + Secrets Wiring

---

## Pattern-Mapping Premise

Phase 14 lives at the intersection of two file trees:

1. **`code/src/lib/`** — TypeScript application code. There ARE strong in-repo analogs here (`notifications.ts`, `recordManualActivity.ts`, `db.ts`). Phase 14's `sendEmail()` centralized gate follows the same shape.

2. **`infra/`** — CDK TypeScript. Phase 13 plans 13-01..13-05 are the immediate analogs (they create `infra/lib/stacks/foundation-stack.ts` + `app-stack.ts` that Phase 14 EXTENDS). Phase 13's plans are committed to disk but not yet executed; Phase 14 plans MUST compose with them.

Cross-phase note: AuditLog model is created in Phase 10's plans (not yet shipped). Phase 14 plans **extend the AuditLog action enum** with 3 new actions: `email_suppressed_added`, `email_suppression_removed`, `anthropic_unavailable_fallback`. Phase 14 plans assume Phase 10 has shipped before Phase 14 executes — if execution order interleaves, Plan 14-01 includes a defensive check (creates the model if missing).

---

## Files to Create/Modify in Phase 14

Derived from `14-CONTEXT.md` D-01..D-20 + cross-phase carry-forward.

| File | Role | Closest Analog | Pattern Action |
|---|---|---|---|
| `code/src/lib/email/index.ts` | Public `sendEmail()` gate | `code/src/lib/notifications.ts` (`createNotification`) | **Reuse centralized-gate shape.** Single async function; named-input object; await connectDB() if DB read needed (template look-up). |
| `code/src/lib/email/transport.ts` | Provider abstraction (factory) | `code/src/lib/db.ts` (singleton mongoose connection w/ env-var check) | **Reuse env-var-driven branch + singleton.** Read `process.env.EMAIL_PROVIDER`; return cached transport instance per process. |
| `code/src/lib/email/transports/ses-transport.ts` | SES SDK impl | No in-repo analog — first AWS-SDK v3 client in repo | Greenfield against `@aws-sdk/client-ses` `SendEmailCommand`. Match `connectDB()` lazy-init pattern. |
| `code/src/lib/email/transports/smtp-transport.ts` | nodemailer impl | `code/src/jobs/digest.ts` lines 34-44 (current inline nodemailer use) | **Lift inline code into module.** Existing transporter shape moves verbatim. |
| `code/src/lib/email/templates/digest.hbs` | Text template | `code/src/jobs/digest.ts` `buildEmailText()` (lines 8-22) | **Lift inline string-builder into Handlebars template.** `{{date}} / {{#each threads}}` interpolation. |
| `code/src/lib/email/templates/digest.html.hbs` | HTML template | None in repo | Greenfield. Table-based layout for cross-client compat per CONTEXT D-04. |
| `code/src/lib/email/templates/_partials/header.hbs`, `_partials/footer.hbs` | Shared partials | None | Greenfield. Registered in template loader at boot. |
| `code/src/lib/github/app-secret.ts` | JSON-blob parser + validator | `code/src/lib/encryption.ts` (env-var-reading; throws on missing) — TBD shape, Phase 10 creates | **Reuse env-var validation + fail-fast pattern.** Zod schema; on parse failure, log + process.exit(1) so App Runner restarts. |
| `code/src/models/EmailEvent.ts` | Mongoose model for SES events | `code/src/models/Notification.ts` (schema + TTL index + multi-field indexes) | **Reuse Mongoose pattern verbatim.** TTL on `expires_at`, secondary indexes on `recipient + timestamp` and `event_type + timestamp`. |
| `code/src/models/Account.ts` (modify) | Add `email_suppressed: boolean` field | Existing schema | **Append field.** `email_suppressed: { type: Boolean, default: false }`. No migration needed — missing field reads as `undefined` which is falsy. |
| `code/src/models/AuditLog.ts` (modify) | Extend action enum | Phase 10 creates it | **Append enum entries** to the action union + the mongoose enum array: `email_suppressed_added`, `email_suppression_removed`, `anthropic_unavailable_fallback`. |
| `code/src/jobs/digest.ts` (modify) | Replace nodemailer call w/ `sendEmail()` | Self | **Strip inline transporter; replace `sendMail()` with `sendEmail({template:'digest', vars, to})`.** Add `account.email_suppressed` skip check. Move `buildEmailText` into digest.hbs. |
| `code/src/jobs/digest.test.ts` (modify) | Migrate mocks | Self | **Replace `vi.mock('nodemailer')` with `vi.mock('@/lib/email')` mocking `sendEmail`.** Less brittle; tests assertions against template+vars+to. |
| `code/src/app/api/admin/email-events/route.ts` | Admin GET endpoint | `code/src/app/api/notifications/route.ts` (withAuth + Mongoose query + JSON response) | **Reuse `withAuth` HOF + lean query + JSON response shape.** Add host-only role check. |
| `code/src/app/api/admin/email-events/[id]/unsuppress/route.ts` | Admin POST to clear suppression | `code/src/app/api/notifications/[id]/read/route.ts` (POST patch w/ withAuth + dynamic-route param) | **Reuse withAuth + param extraction + Account.updateOne pattern.** Add AuditLog write (`email_suppression_removed`). |
| `code/src/components/admin/EmailFailuresPanel.tsx` | Admin Settings tab | None in repo (no existing admin/) | Greenfield React. Match team-sync component conventions (named export, useEffect data-fetch, simple list rendering). |
| `code/src/lib/email/lambda-handler.ts` OR `infra/lambda/email-events-processor/index.ts` | SES→SNS→Lambda handler | None | Greenfield. AWS Lambda Node.js handler shape; reads SNS event; writes EmailEvent doc; updates Account.email_suppressed. |
| `code/.env.example` (modify) | Document new envs | Self | **Append EMAIL_PROVIDER + GITHUB_OAUTH_ENC_KEY + GITHUB_APP_SECRET sections.** Keep SMTP_* for local-dev section. |
| `infra/lib/config/environments.ts` (modify) | Add email-related config | Phase 13 Plan 01 creates this | **Append SES config block** (region, configurationSetName, fromAddress, sesDomainIdentity). |
| `infra/lib/stacks/foundation-stack.ts` (modify) | Add 4th secret + extend IAM | Phase 13 Plan 02 creates this | **EXTEND**: append `githubOauthEncSecret` (CDK-managed Secret reference); replace broad `teamsync/*` grant with explicit per-ARN policies for the 4 secrets; add SES domain identity + DKIM records as CFN outputs; add SES configuration set; add SNS topic `TeamSync-EmailEvents`; add Lambda + subscription. |
| `infra/lib/stacks/app-stack.ts` (modify) | Add runtimeEnvironmentSecrets | Phase 13 Plan 04 creates this | **EXTEND**: add `runtimeEnvironmentSecrets` block on App Runner service binding all 4 secrets. |

---

## Pattern 1 — Centralized lib-gate (`sendEmail()`)

### Analog: `code/src/lib/notifications.ts` (lines 1-81)

```typescript
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Notification, { NotificationDocument } from '@/models/Notification';
import Account from '@/models/Account';

interface CreateNotificationInput {
  recipientId: mongoose.Types.ObjectId;
  type: NotificationType;
  projectId?: mongoose.Types.ObjectId | null;
  // ... more fields
  title: string;
  body?: string | null;
  actionUrl?: string | null;
}

export async function createNotification(
  input: CreateNotificationInput,
): Promise<NotificationDocument | null> {
  await connectDB();

  // Guard 1: …
  // Guard 2: …
  // Guard 3: …

  const notification = await Notification.create({ … });
  await Account.updateOne({ _id: recipientId }, { $inc: { unread_count: 1 } });
  return notification;
}
```

### Pattern Extract

1. **Single named-input parameter** (`CreateNotificationInput` interface) — keeps call sites readable.
2. **`await connectDB()` at function top** — lazy-connect pattern. Idempotent; safe to call before every operation.
3. **Guards inline** — fail-soft (return null) for skip-cases; throws only for true errors.
4. **All callers MUST flow through this function** — anti-pattern to bypass.

### Apply to team-sync `sendEmail()`

```typescript
// code/src/lib/email/index.ts
interface SendEmailInput {
  template: string;        // e.g., 'digest'
  vars: Record<string, unknown>;
  to: string;              // recipient email
  from?: string;           // override; default from env
}

export async function sendEmail(input: SendEmailInput): Promise<{ messageId: string } | null> {
  // No DB connect needed for send itself; template loader may pre-cache from disk
  const { template, vars, to, from } = input;

  // Guard 1: validate template exists (loaded at boot via template loader)
  const compiled = getTemplate(template);  // throws if missing
  if (!compiled) {
    console.error(`[email] Template not found: ${template}`);
    return null;
  }

  // Guard 2: render
  const text = compiled.text(vars);
  const html = compiled.html(vars);

  // Guard 3: dispatch via transport (provider abstracted)
  const transport = getTransport();  // singleton; reads EMAIL_PROVIDER env
  return await transport.send({ to, from: from ?? process.env.EMAIL_FROM!, subject: deriveSubject(template, vars), text, html });
}
```

- Public API mocks easily (`vi.mock('@/lib/email')` with `sendEmail: vi.fn()`).
- Direct nodemailer / SES SDK imports anywhere in repo are anti-pattern.

---

## Pattern 2 — Mongoose Model with TTL + Multi-Field Indexes

### Analog: `code/src/models/Notification.ts` (lines 60-71)

```typescript
NotificationSchema.index({ recipient_id: 1, created_at: -1 });
NotificationSchema.index({ recipient_id: 1, read: 1 });
NotificationSchema.index({ recipient_id: 1, type: 1 });
NotificationSchema.index({ thread_id: 1 });
NotificationSchema.index({ created_at: 1 }, { expireAfterSeconds: 7776000 });  // 90d TTL
NotificationSchema.index(
  { dismissed_at: 1 },
  { expireAfterSeconds: 86400, partialFilterExpression: { dismissed: true, dismissed_at: { $exists: true } } },
);
```

### Pattern Extract

1. **Compound indexes ordered by query pattern** — leading field is the equality match, trailing is the sort/range key.
2. **TTL via `expireAfterSeconds`** — Mongo auto-deletes old docs; no cron needed.
3. **Schema-level `enum: [...]` array** with the same union as the TS type — Mongoose enforces at write time.
4. **`mongoose.models.Foo ?? mongoose.model<FooDocument>('Foo', FooSchema)`** — HMR/Next.js hot-reload safety.

### Apply to `EmailEvent`

```typescript
// code/src/models/EmailEvent.ts
import mongoose, { Document, Schema } from 'mongoose';

export interface EmailEventDocument extends Document {
  event_type: 'send' | 'delivery' | 'bounce' | 'complaint';
  recipient: string;
  timestamp: Date;
  template_name?: string;
  ses_message_id?: string;
  bounce_type?: 'Permanent' | 'Transient' | 'Undetermined';
  bounce_subtype?: string;
  complaint_feedback_type?: 'abuse' | 'fraud' | 'virus' | 'other';
  diagnostic_code?: string;
  expires_at: Date;
}

const EmailEventSchema = new Schema<EmailEventDocument>({
  event_type: { type: String, enum: ['send', 'delivery', 'bounce', 'complaint'], required: true },
  recipient: { type: String, required: true },
  timestamp: { type: Date, required: true, default: () => new Date() },
  template_name: { type: String },
  ses_message_id: { type: String },
  bounce_type: { type: String, enum: ['Permanent', 'Transient', 'Undetermined'] },
  bounce_subtype: { type: String },
  complaint_feedback_type: { type: String, enum: ['abuse', 'fraud', 'virus', 'other'] },
  diagnostic_code: { type: String },
  expires_at: { type: Date, required: true },
});

EmailEventSchema.index({ recipient: 1, timestamp: -1 });
EmailEventSchema.index({ event_type: 1, timestamp: -1 });
EmailEventSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });  // TTL — Mongo expires at the doc's expires_at value

const EmailEvent =
  mongoose.models.EmailEvent ?? mongoose.model<EmailEventDocument>('EmailEvent', EmailEventSchema);

export default EmailEvent;
```

---

## Pattern 3 — App Runner Service Extension (Phase 13's `infra/lib/stacks/app-stack.ts`)

### Analog: `13-04-PLAN.md` tasks 04-1..04-5 build the AppStack skeleton

Phase 13 Plan 04 produces:

```typescript
// infra/lib/stacks/app-stack.ts (post Phase 13 deploy)
const service = new apprunner.Service(this, 'TeamSyncService', {
  serviceName: 'TeamSync-app',
  source: apprunner.Source.fromEcrPublic({ … }) /* or fromEcr */,
  instanceRole: props.instanceRole,
  accessRole: props.accessRole,
  autoScalingConfiguration: asConfig,
  healthCheck: { … },
  environmentVariables: {
    NODE_ENV: 'production',
    PORT: '3000',
    HOSTNAME: '0.0.0.0',
  },
  // NO environmentSecrets here yet — Phase 14 adds them
});
```

### Pattern Extract

1. **L2 `apprunner.Service`** construct (`@aws-cdk/aws-apprunner-alpha`) accepts `environmentVariables` (non-secret) and `environmentSecrets` (secret-backed) as separate props.
2. **`environmentSecrets` prop value type:** `{ [envVarName: string]: apprunner.Secret }`. `apprunner.Secret.fromSecretsManager(secret)` returns the right shape.
3. **`environmentSecrets` resolves to App Runner's native `runtimeEnvironmentSecrets`** — secrets fetch happens INSIDE the App Runner control plane; container never sees plaintext until env var is materialized at start.

### Apply to Phase 14 `app-stack.ts` extension

```typescript
import * as apprunner from '@aws-cdk/aws-apprunner-alpha';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';

// In AppStack constructor, AFTER existing environmentVariables block:

const jwtSecret = secretsmanager.Secret.fromSecretCompleteArn(this, 'JwtSecret', props.config.secrets.jwtSecretArn);
const mongoSecret = secretsmanager.Secret.fromSecretCompleteArn(this, 'MongoSecret', props.config.secrets.mongodbUriArn);
const githubOauthEncSecret = secretsmanager.Secret.fromSecretCompleteArn(this, 'GithubOauthEncSecret', props.config.secrets.githubOauthEncKeyArn);
const githubAppSecret = secretsmanager.Secret.fromSecretCompleteArn(this, 'GithubAppSecret', props.config.secrets.githubAppArn);

const service = new apprunner.Service(this, 'TeamSyncService', {
  // … existing props …
  environmentSecrets: {
    JWT_SECRET: apprunner.Secret.fromSecretsManager(jwtSecret),
    MONGODB_URI: apprunner.Secret.fromSecretsManager(mongoSecret),
    GITHUB_OAUTH_ENC_KEY: apprunner.Secret.fromSecretsManager(githubOauthEncSecret),
    GITHUB_APP_SECRET: apprunner.Secret.fromSecretsManager(githubAppSecret),  // WHOLE BLOB
  },
});
```

Note: For whole-blob injection of the GitHub App secret, `apprunner.Secret.fromSecretsManager(secret)` (without specifying a JSON field) injects the entire SecretString. Per-key injection would require `apprunner.Secret.fromSecretsManager(secret, 'app_id')` etc. — D-06 mandates whole-blob.

---

## Pattern 4 — Per-ARN IAM Grant Extension (Phase 13's `foundation-stack.ts`)

### Analog: Phase 13 Plan 02 creates `TeamSync-AppRunnerInstanceRole` with `secretsmanager:GetSecretValue` on `arn:aws:secretsmanager:us-east-1:<aws-account-id>:secret:teamsync/*`

Phase 14 D-08 mandates REPLACING the namespace grant with explicit per-ARN grants. Pattern:

```typescript
// In FoundationStack, REPLACE the existing teamsync/* namespace policy with:

const secretArns = [
  props.config.secrets.jwtSecretArn,
  props.config.secrets.mongodbUriArn,
  props.config.secrets.githubAppArn,
  props.config.secrets.githubOauthEncKeyArn,
];

secretArns.forEach((arn, idx) => {
  this.instanceRole.addToPolicy(new iam.PolicyStatement({
    sid: `GetSecret${idx}`,
    effect: iam.Effect.ALLOW,
    actions: ['secretsmanager:GetSecretValue'],
    resources: [arn],
  }));
});
```

The result: 4 explicit allow statements (one per secret ARN) — no wildcards. Phase 13's `teamsync/*` grant gets removed in Phase 14.

---

## Pattern 5 — Fail-Fast Env-Var Parsing (`app-secret.ts`)

### Closest analog: `code/src/lib/db.ts` — reads `process.env.MONGODB_URI`, throws on missing.

Phase 10 plans introduce `code/src/lib/encryption.ts` that reads `process.env.GITHUB_OAUTH_ENC_KEY` and throws on missing. Phase 14 follows the same shape for `app-secret.ts`.

### Pattern Extract

```typescript
// code/src/lib/db.ts (existing v1 pattern, ~line 1-15)
if (!process.env.MONGODB_URI) {
  throw new Error('MONGODB_URI environment variable is not defined');
}
```

### Apply to `code/src/lib/github/app-secret.ts`

```typescript
import { z } from 'zod';  // or manual validation if zod not desired

const GitHubAppSecretSchema = z.object({
  app_id: z.string().min(1),
  installation_id: z.string().min(1),
  client_id: z.string().min(1),
  client_secret: z.string().min(1),
  private_key_pem: z.string().includes('-----BEGIN'),
}).passthrough();  // allow extra fields (forward-compat per D-06)

export type GitHubAppSecret = z.infer<typeof GitHubAppSecretSchema>;

export function parseGitHubAppSecret(raw: string | undefined): GitHubAppSecret {
  if (!raw) {
    console.error('[app-secret] GITHUB_APP_SECRET env var is missing');
    process.exit(1);  // App Runner restarts; health check fails until secret is wired
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    console.error('[app-secret] GITHUB_APP_SECRET is not valid JSON:', err);
    process.exit(1);
  }

  const result = GitHubAppSecretSchema.safeParse(parsed);
  if (!result.success) {
    console.error('[app-secret] GITHUB_APP_SECRET schema validation failed:', result.error.format());
    process.exit(1);
  }

  return result.data;
}

// Memoize: only parse once at boot
let cached: GitHubAppSecret | null = null;
export function getGitHubAppSecret(): GitHubAppSecret {
  if (!cached) cached = parseGitHubAppSecret(process.env.GITHUB_APP_SECRET);
  return cached;
}
```

Tests live in `app-secret.test.ts`: missing env var, malformed JSON, missing required field, extra field (passes — forward-compat), wrong PEM content.

---

## Pattern 6 — withAuth + Host-Only Role Check (Admin Endpoints)

### Closest analog: existing `withAuth` HOF used across `code/src/app/api/**` routes; Phase 6 added the `role: 'host'` check.

The `EmailFailuresPanel` and `unsuppress` endpoints (D-16) need host-only access. Reuse:

```typescript
// code/src/app/api/admin/email-events/route.ts
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import EmailEvent from '@/models/EmailEvent';

export const GET = withAuth(async (req, ctx) => {
  if (ctx.account.role !== 'host') {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }

  await connectDB();
  const { searchParams } = new URL(req.url);
  const eventType = searchParams.get('event_type');
  const recipient = searchParams.get('recipient');
  const days = parseInt(searchParams.get('days') ?? '30', 10);

  const query: Record<string, unknown> = {
    timestamp: { $gte: new Date(Date.now() - days * 86_400_000) },
  };
  if (eventType) query.event_type = eventType;
  if (recipient) query.recipient = recipient;

  const events = await EmailEvent.find(query).sort({ timestamp: -1 }).limit(200).lean();
  return Response.json({ events });
});
```

---

## Pattern 7 — Lambda Handler (SES → SNS → MongoDB)

### Analog

No in-repo analog (first Lambda in team-sync). Use AWS Lambda Node.js handler shape, with `mongoose.connect()` outside the handler so the connection is reused across warm-start invocations.

### Pattern

```typescript
// infra/lambda/email-events-processor/index.ts
import mongoose from 'mongoose';
import EmailEvent from './models/EmailEvent';  // bundled at build time
import Account from './models/Account';

let mongoConnected = false;
async function ensureMongo() {
  if (mongoConnected) return;
  await mongoose.connect(process.env.MONGODB_URI!);
  mongoConnected = true;
}

interface SNSEvent {
  Records: Array<{ Sns: { Message: string } }>;
}

export async function handler(event: SNSEvent): Promise<void> {
  await ensureMongo();

  for (const record of event.Records) {
    const sesMessage = JSON.parse(record.Sns.Message);
    const eventType = sesMessage.eventType?.toLowerCase() ?? sesMessage.notificationType?.toLowerCase();
    if (!['bounce', 'complaint', 'delivery', 'send'].includes(eventType)) continue;

    const recipients: string[] = sesMessage.mail?.destination ?? [];
    for (const recipient of recipients) {
      const doc: Record<string, unknown> = {
        event_type: eventType,
        recipient,
        timestamp: new Date(sesMessage.mail?.timestamp ?? Date.now()),
        template_name: sesMessage.mail?.tags?.template?.[0],
        ses_message_id: sesMessage.mail?.messageId,
        expires_at: new Date(Date.now() + 90 * 86_400_000),  // 90d
      };

      if (eventType === 'bounce') {
        doc.bounce_type = sesMessage.bounce?.bounceType;
        doc.bounce_subtype = sesMessage.bounce?.bounceSubType;
        doc.diagnostic_code = sesMessage.bounce?.bouncedRecipients?.[0]?.diagnosticCode;
      } else if (eventType === 'complaint') {
        doc.complaint_feedback_type = sesMessage.complaint?.complaintFeedbackType;
      }

      await EmailEvent.create(doc);

      // Auto-suppression per D-14
      if (eventType === 'complaint') {
        await Account.updateOne({ email: recipient }, { $set: { email_suppressed: true } });
      } else if (eventType === 'bounce' && doc.bounce_type === 'Permanent') {
        const count = await EmailEvent.countDocuments({
          recipient,
          event_type: 'bounce',
          bounce_type: 'Permanent',
          timestamp: { $gte: new Date(Date.now() - 30 * 86_400_000) },
        });
        if (count >= 3) {
          await Account.updateOne({ email: recipient }, { $set: { email_suppressed: true } });
        }
      }
    }
  }
}
```

Lambda model bundling: the Lambda has its own `package.json` + bundled mongoose. NodejsFunction CDK construct (esbuild bundle) handles this.

---

## Cross-Phase Carry-Forward Dependencies Captured

- **Phase 10 D-19 → Phase 14 D-07**: `teamsync/github-oauth-enc-key` is the 4th Secrets Manager entry. Phase 14 stages it (operator runbook in Plan 14-01) BEFORE the CDK deploy that grants IAM on its ARN.

- **Phase 13 D-15 → Phase 14 D-08**: `TeamSync-AppRunnerInstanceRole` is created in Phase 13 Plan 02 (foundation-stack.ts) with the `teamsync/*` namespace grant. Phase 14 plans EXTEND this stack by REPLACING the namespace grant with 4 per-ARN grants. No new role; the construct ID stays `AppRunnerInstanceRole` for stable CFN logical resource ID.

- **Phase 13 D-09 SES cost alarm**: Phase 13 Plan 02 pre-configures a per-service SES billing alarm (currently at $0 because SES has not been used). Phase 14 ships SES; the alarm has a target to fire against once monthly cost crosses tiers.

- **AuditLog enum extension**: Phase 10 creates `code/src/models/AuditLog.ts` with the action enum. Phase 14 plans append 3 entries: `email_suppressed_added`, `email_suppression_removed`, `anthropic_unavailable_fallback`. Plan 14-01 owns the enum extension (atomic schema change); subsequent plans that emit these actions reference Plan 14-01 as a `depends_on`.

---

## Files Phase 14 Touches in `code/` (Final List)

**Create:**
- `code/src/lib/email/index.ts`
- `code/src/lib/email/transport.ts`
- `code/src/lib/email/transports/ses-transport.ts`
- `code/src/lib/email/transports/smtp-transport.ts`
- `code/src/lib/email/templates/digest.hbs`
- `code/src/lib/email/templates/digest.html.hbs`
- `code/src/lib/email/templates/_partials/header.hbs`
- `code/src/lib/email/templates/_partials/footer.hbs`
- `code/src/lib/email/templates/loader.ts` (template registration + Handlebars compile/cache)
- `code/src/lib/email/index.test.ts`
- `code/src/lib/email/transport.test.ts`
- `code/src/lib/github/app-secret.ts`
- `code/src/lib/github/app-secret.test.ts`
- `code/src/models/EmailEvent.ts`
- `code/src/models/EmailEvent.test.ts`
- `code/src/app/api/admin/email-events/route.ts`
- `code/src/app/api/admin/email-events/route.test.ts`
- `code/src/app/api/admin/email-events/[id]/unsuppress/route.ts`
- `code/src/app/api/admin/email-events/[id]/unsuppress/route.test.ts`
- `code/src/app/settings/email-failures/page.tsx` OR `code/src/components/admin/EmailFailuresPanel.tsx` (researcher confirms tab placement)
- `infra/lambda/email-events-processor/index.ts`
- `infra/lambda/email-events-processor/package.json`
- `infra/lambda/email-events-processor/index.test.ts`

**Modify:**
- `code/src/jobs/digest.ts`
- `code/src/jobs/digest.test.ts`
- `code/src/models/Account.ts` (add `email_suppressed` field)
- `code/src/models/AuditLog.ts` (extend action enum)
- `code/package.json` (add deps: `@aws-sdk/client-ses`, `handlebars`, `zod` if not present)
- `code/.env.example`
- `infra/package.json` (add Lambda + nodejs-function deps if not in Phase 13)
- `infra/lib/config/environments.ts` (add SES + 4th secret ARN config)
- `infra/lib/stacks/foundation-stack.ts` (4th secret + per-ARN IAM + SES domain + SNS + Lambda)
- `infra/lib/stacks/app-stack.ts` (runtimeEnvironmentSecrets for all 4 secrets)
- `infra/bin/infra.ts` (no change expected; existing 2-stack instantiation stays)

---

## PATTERN MAPPING COMPLETE

Phase 14 has strong in-repo analogs for every TypeScript file (lib-gate, model, route, Lambda-pattern via mongoose). CDK extensions follow Phase 13's existing stack file pattern verbatim. The two greenfield areas are the Handlebars template loader (pattern from upstream Handlebars docs) and the Lambda SNS-event-parsing handler.
