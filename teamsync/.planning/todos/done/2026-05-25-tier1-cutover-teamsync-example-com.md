---
created: 2026-05-25T22:30:00.000Z
updated: 2026-07-02
title: Tier 1 cutover — flip Tier 0 raw-URL deploy to teamsync.example.com custom domain
area: infra-aws
priority: medium
status: DONE — cutover completed 2026-07-01; teamsync.example.com live on Tier 1
resolution_commit: 049ad86
target_milestone: v2.0.1 (or whenever the operator decides to graduate from Tier 0 bug-testing to internal-beta)
files:
  - infra/lib/config/environments.ts
  - infra/lib/stacks/foundation-stack.ts
  - infra/lib/stacks/app-stack.ts
trigger: |
  Any of:
  - Team grows beyond ~5 users and the awsapprunner.com URL becomes a friction point
  - Need email digests delivered to non-verified recipients (SES production access landed)
  - Want tag-push auto-deploy via GitHub Actions (currently manual cdk deploy)
  - Just decided you want the pretty URL
references:
  - .planning/HOSTING-TIERS.md (Tier 0 vs Tier 1 graduation criteria)
  - infra/RUNBOOK.md (Phase 13 + 15 operator runbook; covers same ground at lower level)
  - .planning/HANDOFF.json (current Tier 0 live state + identifiers)
---

## ✅ RESOLUTION (2026-07-01) — cutover COMPLETE; runbook below is partially superseded

`https://teamsync.example.com` has been **live on Tier 1 since 2026-07-01**. Tag-push
auto-deploy is enabled. Archived to `done/` on 2026-07-02.

**One important deviation from the runbook as written:** Steps 1 and 3 assume a
CloudFormation-managed `AWS::AppRunner::CustomDomainAssociation` resource. That CFN type
**does not exist** — CloudFormation rejects the template with "Unrecognized resource
types" (fixed in commit `049ad86`, which removed the invalid `cdk.CfnResource` escape
hatch). App Runner custom domains are a **control-plane/API-only** operation. What
actually happened:

- The Tier-1 CDK deploy shipped the ACM cert + OIDC provider + GH Actions deploy role
  (all real CFN resources) and flipped `APP_URL` / `NEXT_PUBLIC_APP_URL` to
  `https://teamsync.example.com`.
- The custom domain was associated **out-of-band via CLI** (one-time):
  `aws apprunner associate-custom-domain --service-arn <arn> --domain-name teamsync.example.com`
  — which returned the 2 domain-ownership validation CNAMEs + the DnsTarget for GoDaddy.
- The FoundationStack ACM cert is NOT consumed by App Runner (it manages its own domain
  cert). The cert is retained: it becomes the CloudFront viewer cert at Tier 2.
- **Never reintroduce a CFN custom-domain resource** (see
  the "apprunner custom domain not cfn" memory note).

Step 1's synth-verification snippet is also stale for the same reason: at Tier 1 there is
no `CustomDomainAssociation` in the template — expected output is ACM cert `true`,
GH Actions role `true`, CustomDomainAssociation **`false`**.

Next graduation: **Tier 2 (CloudFront transport fix)** — CDK code is in the repo, gated
on `CDK_TEAMSYNC_DEPLOY_TIER=2`; runbook at
`.planning/todos/pending/2026-07-02-tier2-cloudfront-migration.md`.

---

## Why this is a todo, not a workflow

Tier 0 is the current production state. The team can use TeamSync at `https://<apprunner-id>.us-east-1.awsapprunner.com` indefinitely — there's no functional gap. Tier 1 graduation is purely about (a) a prettier URL, (b) tag-push auto-deploy, (c) SES production-access prerequisites. Each is a discrete win; none are blockers.

This todo captures the **exact sequence** so when the operator decides to flip, no rediscovery is needed.

## Current Tier 0 live state (2026-05-25)

- **Live URL**: `https://<apprunner-id>.us-east-1.awsapprunner.com`
- **App Runner Service ARN**: `arn:aws:apprunner:us-east-1:<aws-account-id>:service/TeamSync-app/<apprunner-service-id>`
- **Stacks deployed**: `TeamSync-foundation` (30 resources) + `TeamSync-app` (11 resources)
- **What's NOT deployed yet (Tier 0 strip)**:
  - ACM cert for `teamsync.example.com`
  - `CustomDomainAssociation` resource
  - GitHub OIDC provider + `TeamSync-GHActionsDeployRole`

## Trigger condition

User explicitly decides to graduate. No automated trigger.

## Total expected work

- **Operator hands-on**: ~30-60 min of clicking through DNS panes + monitoring deploys
- **DNS propagation waits**: 2-3 × 5-15 min waits between paste-into-GoDaddy and resource-validates
- **Total wall-clock**: 1-2 hours

---

## Step-by-step runbook

### Step 0 — Pre-cutover prep (T-24h to T-1h)

- [ ] **Drop GoDaddy CNAME TTL to 5 min** for `teamsync.example.com`. If you ever set up a record for it before, find the existing CNAME and edit; otherwise this step happens implicitly at Step 4. Lower TTL ahead of cutover so any mistake is quick to roll back.
- [ ] **Confirm GitHub App callbacks** still include the production URL. Open https://github.com/organizations/example-org/settings/apps/teamsync-app and confirm `https://teamsync.example.com/api/auth/github/callback` is in the Callback URL list. (It was registered during pre-flight; should still be there. The Tier 0 awsapprunner.com URL we added on 2026-05-25 is also there and can stay — multiple callbacks are fine.)
- [ ] **(Optional, but probably do it now)** File AWS **SES production-access request**. AWS reviews 24-48hr. Without this, digest emails only deliver to verified recipients. Submit via SES console → Account Dashboard → "Request production access." Use case: "Internal team digest emails for a project-management app used by ~5-10 employees of 23 Street, LLC. Volume: <100 emails/day. From: noreply@teamsync.example.com. Bounce/complaint handling implemented via SNS-subscribed Lambda."

### Step 1 — Flip the CDK tier flag (~1 min)

This is the only code change. Set `CDK_TEAMSYNC_DEPLOY_TIER=1` in the deploy shell (or set permanently in your shell profile). The CDK code already branches on this — see `infra/lib/config/environments.ts:34` (the `deployTier` config field) + the `if (config.deployTier >= 1)` branches in both stacks.

Verify the synth includes the right resources before deploying:

```bash
cd infra
CDK_TEAMSYNC_DEPLOY_TIER=1 npx cdk synth --quiet

# Verify: ACM cert + CustomDomainAssociation + OIDC + GHActionsDeployRole all present.
node -e "
const f = require('./cdk.out/TeamSync-foundation.template.json');
const a = require('./cdk.out/TeamSync-app.template.json');
console.log('ACM cert:', !!Object.values(f.Resources).find(r => r.Type === 'AWS::CertificateManager::Certificate'));
console.log('GH Actions role:', !!Object.values(f.Resources).find(r => r.Type === 'AWS::IAM::Role' && r.Properties.RoleName === 'TeamSync-GHActionsDeployRole'));
console.log('CustomDomainAssociation:', !!Object.values(a.Resources).find(r => r.Type === 'AWS::AppRunner::CustomDomainAssociation'));
"
```

Expected output: all three `true`.

### Step 2 — Deploy FoundationStack with the ACM cert (10-30 min including DNS wait)

```bash
CDK_TEAMSYNC_DEPLOY_TIER=1 npx cdk deploy TeamSync-foundation \
  --profile <aws-profile> \
  --require-approval never
```

The deploy will **hang at the ACM cert resource** (state: `CREATE_IN_PROGRESS`) until you paste the validation CNAME into GoDaddy.

**To find the validation CNAME** (in a separate terminal, while the deploy hangs):

```bash
aws acm list-certificates \
  --profile <aws-profile> --region us-east-1 \
  --certificate-statuses PENDING_VALIDATION \
  --query 'CertificateSummaryList[?DomainName==`teamsync.example.com`].CertificateArn' \
  --output text

# Then describe to get the validation record:
aws acm describe-certificate \
  --certificate-arn <ARN from above> \
  --profile <aws-profile> --region us-east-1 \
  --query 'Certificate.DomainValidationOptions[0].ResourceRecord' \
  --output table
```

Output looks like:
```
Name:  _abc123.teamsync.example.com.
Type:  CNAME
Value: _xyz456.acm-validations.aws.
```

**In GoDaddy:**
1. Log into godaddy.com → DNS Management for `example.com`
2. Add a new CNAME record:
   - **Host/Name**: `_abc123.teamsync` (NOT `_abc123.teamsync.example.com` — GoDaddy auto-appends the zone. Watch this.)
   - **Points to/Value**: `_xyz456.acm-validations.aws.` (keep the trailing dot if GoDaddy preserves it)
   - **TTL**: 600 (or whatever GoDaddy's lowest is)
3. Save.

ACM polls every ~1 min. Within 5-15 min after DNS propagation, the cert issues and CDK resumes. FoundationStack should complete in ~5 more min once cert is `ISSUED`.

**⚠️ GoDaddy gotcha:** If you paste the full `_abc123.teamsync.example.com` as the host name and GoDaddy auto-appends the zone, you'll get `_abc123.teamsync.example.com.example.com` which silently fails ACM validation. If the deploy is hanging more than 30 min, this is the most likely culprit. Verify with:
```bash
dig +short CNAME _abc123.teamsync.example.com
```
Should return `_xyz456.acm-validations.aws.`. If it returns nothing or the wrong target, fix the GoDaddy entry.

### Step 3 — Deploy AppStack with the CustomDomainAssociation (10-30 min)

```bash
CDK_TEAMSYNC_DEPLOY_TIER=1 npx cdk deploy TeamSync-app \
  --profile <aws-profile> \
  --require-approval never
```

This creates the `CustomDomainAssociation` resource. App Runner then emits **its own** validation records (separate from the ACM cert above). Get them:

```bash
aws apprunner describe-custom-domains \
  --service-arn arn:aws:apprunner:us-east-1:<aws-account-id>:service/TeamSync-app/<apprunner-service-id> \
  --profile <aws-profile> --region us-east-1 \
  --query 'CustomDomains[0].CertificateValidationRecords' \
  --output table
```

You'll see **2 CNAMEs** — domain-ownership validation records. Same paste-into-GoDaddy routine as Step 2.

Also get the **DnsTarget** (this is the actual CNAME target for the production traffic):

```bash
aws apprunner describe-custom-domains \
  --service-arn arn:aws:apprunner:us-east-1:<aws-account-id>:service/TeamSync-app/<apprunner-service-id> \
  --profile <aws-profile> --region us-east-1 \
  --query 'CustomDomains[0].DnsTarget' --output text
```

Returns something like `abc123xyz.us-east-1.awsapprunner.com.`. Save this for Step 4.

App Runner polls every ~1 min. Within 5-15 min after the 2 validation CNAMEs resolve, the `CustomDomainAssociation` reports `ACTIVE`. Check via:

```bash
aws apprunner describe-custom-domains \
  --service-arn <arn> --profile <aws-profile> --region us-east-1 \
  --query 'CustomDomains[0].Status' --output text
```

### Step 4 — Add the production CNAME (5-15 min DNS propagation)

This is the one that actually routes user traffic. Once Step 3 reports `ACTIVE`:

**In GoDaddy:**
1. Add (or edit if exists) a CNAME record:
   - **Host/Name**: `teamsync` (GoDaddy will append `.example.com`)
   - **Points to/Value**: `<DnsTarget from Step 3>` (e.g., `abc123xyz.us-east-1.awsapprunner.com.`)
   - **TTL**: 300 (5 min) for fast rollback
2. Save.

Wait 5-15 min for propagation. Verify:

```bash
dig +short CNAME teamsync.example.com
# Expected: abc123xyz.us-east-1.awsapprunner.com.

curl -sSI https://teamsync.example.com/api/health
# Expected: HTTP 200, body {"ok":true}
```

### Step 5 — Optional: paste SES DKIM records (so emails work)

If SES production access is approved (or even just sandbox-with-verified-recipients), you also want DKIM signing so emails don't land in spam.

**📎 See also: [[2026-05-26-ses-email-domain-verification-and-production-access]]** — the SES verification work is fully separable from the URL cutover and can run anytime. That todo captures the current DKIM tokens (verified 2026-05-26: `DkimStatus: PENDING`, never published to DNS), the sandbox-vs-production path decision, and end-to-end verification steps. If you only care about email delivery (not URL cutover), start there instead of here.

CDK already emitted the DKIM tokens as FoundationStack outputs. Retrieve them:

```bash
aws cloudformation describe-stacks \
  --stack-name TeamSync-foundation \
  --profile <aws-profile> --region us-east-1 \
  --query 'Stacks[0].Outputs[?contains(OutputKey, `SesDkim`)]' \
  --output table
```

You'll get 3 pairs (SesDkimToken1/SesDkimValue1, etc.). Each is a CNAME to paste into GoDaddy:

```
Name:  <SesDkimToken1>._domainkey.teamsync.example.com
Type:  CNAME
Value: <SesDkimValue1>.dkim.amazonses.com.
```

Same auto-append gotcha — GoDaddy wants the host as `<SesDkimToken1>._domainkey.teamsync` (it appends `.example.com`).

Three of these. Plus the SES domain verification TXT record (also output by FoundationStack as `SesDomainIdentityName`).

After DNS propagates, SES marks the domain identity as `Verified` (Account Dashboard → Identities → teamsync.example.com → status). Takes 5-30 min.

### Step 6 — End-to-end verification (~10 min)

- [ ] `https://teamsync.example.com/api/health` returns 200 `{"ok":true}`
- [ ] `https://teamsync.example.com/login` returns 200 HTML
- [ ] Sign in via GitHub at `https://teamsync.example.com/login` — OAuth handshake completes (GitHub callback now uses the production URL because `APP_URL` is set to `https://teamsync.example.com` per the CDK Tier 1 branch)
- [ ] Land at `/projects` with your data intact
- [ ] Verify the cookie domain is `teamsync.example.com` (DevTools → Application → Cookies)
- [ ] `https://<apprunner-id>.us-east-1.awsapprunner.com/api/health` still works (App Runner serves both URLs)
- [ ] No 502/503 from any page navigation

### Step 7 — Team comms

- [ ] Update `TEAM-HANDOFF.md` — change all `<apprunner-id>.us-east-1.awsapprunner.com` references to `teamsync.example.com`. Commit.
- [ ] Slack/email the team: "TeamSync moved to https://teamsync.example.com. You'll need to sign in once — your data is intact."
- [ ] (Optional) Update GitHub App callback list to **remove** the awsapprunner.com URL once you're confident the cutover is stable. Most operators keep it for emergency-bypass purposes.

---

## Rollback plan

If anything breaks during Steps 2-4, the rollback is **don't touch the awsapprunner.com URL** — it keeps serving traffic regardless. To revert:

1. Delete the `teamsync.example.com` CNAME in GoDaddy (or repoint to the original target)
2. `CDK_TEAMSYNC_DEPLOY_TIER=0 npx cdk deploy --all --profile <aws-profile>` — strips the custom-domain resources back out
3. Team continues using `https://<apprunner-id>.us-east-1.awsapprunner.com`

Rollback wall-clock: ~10 min (mostly the CDK deploy).

---

## Things that change vs Tier 0

| Thing | Tier 0 (current) | Tier 1 (after this todo) |
|---|---|---|
| Public URL | `xxx.us-east-1.awsapprunner.com` | `teamsync.example.com` |
| `APP_URL` env var | raw URL | `https://teamsync.example.com` |
| `NEXT_PUBLIC_APP_URL` env var | raw URL | `https://teamsync.example.com` |
| `cookie` domain | `awsapprunner.com` | `teamsync.example.com` (users re-sign-in once) |
| ACM cert | none | `teamsync.example.com` |
| `CustomDomainAssociation` | none | created |
| OIDC provider | none | created |
| `TeamSync-GHActionsDeployRole` | none | created |
| Tag-push deploy via GH Actions | not enabled | enabled via `.github/workflows/deploy.yml` once role exists |
| Estimated monthly cost | ~$15-25 | ~$15-25 (no new compute; ACM is free) |

## Things that DO NOT change

- Atlas connection / database (`<atlas-cluster>`)
- All 4 Secrets Manager entries
- IAM instance + access roles
- App Runner service (same container, same scaling)
- 11 billing alarms
- Phase 15 observability (scheduler alarm, 4 metric filters)
- GitHub App configuration (callback list already includes `teamsync.example.com`)
- Existing user data — same Atlas DB, same Accounts, same Projects

## After this completes

Next graduation milestone is **Tier 2 — Production** (per `.planning/HOSTING-TIERS.md`):
- App Runner: 0.5 vCPU / 1 GB / min=2 max=4 (autoscaling)
- Atlas: M10 ($57/mo)
- CloudFront + WAF
- ~$300-500/mo

Tier 2 is triggered by either reaching ~50 users OR an external compliance / SLA requirement. Not actionable until then.
