---
created: 2026-05-26T13:30:00.000Z
updated: 2026-05-26
title: SES email — verify teamsync.example.com domain (DKIM) + decide sandbox-vs-production path
area: infra-aws-ses
priority: medium
status: ready-when-operator-chooses
target_milestone: v2.0.1 (or any time digest email needs to actually deliver)
files:
  - (no code changes — pure AWS console + GoDaddy DNS work)
  - infra/lib/stacks/foundation-stack.ts (already provisions the SES identity + ConfigurationSet)
trigger: |
  Any of:
  - Cutover to teamsync.example.com custom domain (Tier 1 graduation — see [[2026-05-25-tier1-cutover-teamsync-app-com]])
  - Morning-digest cron starts firing in prod and digest emails are expected to deliver
  - Anyone needs SES to actually send a single email from the live deploy
  - Operator wants to test Phase 14 D-18 verification scenarios end-to-end
references:
  - .planning/phases/14-ses-email-migration-secrets-wiring/14-CONTEXT.md
  - .planning/phases/14-ses-email-migration-secrets-wiring/14-FINDINGS.md
  - [[2026-05-25-tier1-cutover-teamsync-app-com]] (Tier 1 cutover — DKIM work overlaps but is separable)
  - .planning/HANDOFF.json deploy_readiness_gates.ses_production_access
---

## Background — current state (verified 2026-05-26)

Phase 14 code is **fully wired and deployed** on the live App Runner image. `EMAIL_PROVIDER=ses` is set in prod; `SendEmailCommand` via `@aws-sdk/client-ses` runs through the `TeamSync-DefaultConfigurationSet` (bounce/complaint events forwarded to `TeamSync-EmailEvents` SNS). The AWS-side configuration is **half-done** — and as a result, **zero emails can send today**:

| Layer | Status | Source of truth |
|---|---|---|
| Code wiring | ✅ | `code/src/lib/email/transports/ses-transport.ts` |
| App Runner env (`EMAIL_PROVIDER=ses`, `EMAIL_FROM=noreply@teamsync.example.com`) | ✅ | `aws apprunner describe-service ...RuntimeEnvironmentVariables` |
| ConfigurationSet + SNS event forwarding | ✅ | `TeamSync-DefaultConfigurationSet` + `arn:aws:sns:us-east-1:<aws-account-id>:TeamSync-EmailEvents` |
| Domain identity registered | ✅ | `teamsync.example.com` exists as DOMAIN identity in SES |
| **Domain DKIM verification** | ❌ `PENDING` | 3 DKIM CNAMEs never published to DNS |
| **Account production access** | ❌ Sandbox (`ProductionAccessEnabled: false`) | Cap 200/day to verified recipient addresses only |

Either of the two ❌ rows alone would block email; both are open.

## Step 1 — Publish DKIM CNAME records to DNS

Add these 3 CNAME records on the zone that resolves `teamsync.example.com` (currently GoDaddy):

| Host (CNAME name) | Value (CNAME target) |
|---|---|
| `lbx5fm7rfniri3y2swkools3zmss22ap._domainkey.teamsync` | `lbx5fm7rfniri3y2swkools3zmss22ap.dkim.amazonses.com` |
| `756b3ys5656jepnuzia3lgouuv6ru5wu._domainkey.teamsync` | `756b3ys5656jepnuzia3lgouuv6ru5wu.dkim.amazonses.com` |
| `akjxxvbewuz767lsxll7oo76nkqcn2qn._domainkey.teamsync` | `akjxxvbewuz767lsxll7oo76nkqcn2qn.dkim.amazonses.com` |

**GoDaddy specifics:**
- The `Host` field probably wants the value WITHOUT the `.example.com` suffix (GoDaddy auto-appends the zone). Confirm in their UI before saving.
- TTL: default (1 hour) is fine — these CNAMEs don't change once published.
- ⚠️ Re-pull these DKIM tokens before publishing if this todo is more than ~30 days old. SES occasionally rotates them and the values above could be stale:
  ```bash
  aws sesv2 get-email-identity --email-identity teamsync.example.com \
    --profile <aws-profile> --region us-east-1 \
    --query "DkimAttributes.Tokens" --output json
  ```

**Verification — after publish:**
```bash
# Should flip from PENDING to SUCCESS within ~10-20min after CNAMEs are live
aws sesv2 get-email-identity --email-identity teamsync.example.com \
  --profile <aws-profile> --region us-east-1 \
  --query "{Verified:VerifiedForSendingStatus,DkimStatus:DkimAttributes.Status,SendingEnabled:SendingEnabled}" \
  --output json
```

Expected when done: `{"Verified": true, "DkimStatus": "SUCCESS", "SendingEnabled": true}`.

## Step 2 — Pick recipient strategy

### Path A — Sandbox testing (fast, limited)

Verify each teammate's email address as a verified EMAIL_ADDRESS identity in SES. Each address gets a one-click verification link.

```bash
# Replace with real addresses
for addr in teammate1@... teammate2@... owner@... teammate3@... david@example.com; do
  aws sesv2 create-email-identity --email-identity "$addr" \
    --profile <aws-profile> --region us-east-1
done
```

Each teammate then clicks the verification link in their inbox. After that, sends from `noreply@teamsync.example.com` → those addresses succeed. Anyone else → silent rejection from SES.

- **Cap:** 200 emails/day, 1 msg/sec
- **Good for:** v2.0 closed-team launch, digest emails to the 4-person team
- **Bad for:** anyone outside the verified list (org-invite emails, forgot-password flows, etc.) — won't matter for v2.0 since auth is GitHub OAuth

### Path B — Production access (slow, unlimited)

File the SES production-access request from the SES Console → **Account dashboard** → **Request production access**.

AWS will ask for:
- **Mail type:** Transactional
- **Website URL:** `https://teamsync.example.com` (or current App Runner URL pre-cutover)
- **Use case description:** "Internal team workspace tool. Sends a single daily digest email to verified team members listing their project activity. No marketing, no mailing lists, no external recipients beyond opted-in employees."
- **How do you handle bounces and complaints?:** "ConfigurationSet `TeamSync-DefaultConfigurationSet` forwards BOUNCE + COMPLAINT events to SNS topic `TeamSync-EmailEvents`. Subscribers can suppress affected addresses programmatically. Suppression list also auto-managed by SES."
- **How do you handle unsubscribes?:** "Transactional only — no opt-out flow needed. Future bulk/marketing email will get its own ConfigurationSet."

Typical approval: 24-48h. Once granted, no recipient verification needed; the sandbox limits lift.

### Recommendation

Path A right now + file Path B in parallel — they're not mutually exclusive. Path B converts the sandbox into prod when it lands; no further AWS work needed.

## Step 3 — Verify end-to-end

After Step 1 verified AND Step 2 path chosen:

```bash
# Send a real test from the verified domain to a verified recipient (sandbox)
# OR any address (production)
aws sesv2 send-email \
  --from-email-address "noreply@teamsync.example.com" \
  --destination "ToAddresses=david@example.com" \
  --content 'Simple={Subject={Data="SES test from teamsync"},Body={Text={Data="If you got this, Phase 14 is alive."}}}' \
  --configuration-set-name TeamSync-DefaultConfigurationSet \
  --profile <aws-profile> --region us-east-1
```

Then trigger the actual app's email path:
1. Sign in to live deploy
2. Go to Settings → Cron Status → click "Fire Now" on the morning-digest job (or wait for the next cron firing)
3. Watch CloudWatch Logs for the SES SendEmail success line
4. Check that the test inbox actually receives the message

If end-to-end works, fold the result into Phase 14's missing verification artifact (`14-VERIFICATION.md`) — that closes the long-standing Phase 14 D-18 gap surfaced by Phase 15 OPS-02.

## Rollback path

If anything goes sideways post-DKIM:
- DKIM CNAMEs are non-destructive — leaving them in DNS forever is fine.
- If sandbox/prod transition causes deliverability issues, set `EMAIL_PROVIDER=smtp` on App Runner (env var change, no rebuild) to fall back to the original transport. Code already supports both via the factory in `transport.ts`.
- Rollback to the prior live image (`sha256:e4d30ff8...`) is independently available — see [[2026-05-26-resume-redeploy-rollback-pointer]] (recorded in STATE.md if needed).

## Closing this todo

Mark resolved when:
- [ ] `teamsync.example.com` identity shows `Verified: true, DkimStatus: SUCCESS` in SES
- [ ] At least one test email delivered end-to-end through the live App Runner deploy
- [ ] Decision made on Path A vs Path B (and Path B ticket filed if chosen)
- [ ] `14-VERIFICATION.md` authored capturing the verification evidence (closes Phase 14 D-18)
