# TeamSync Hosting Tiers

> Single source of truth for **what's deployed at each scale** and **how to graduate** from one tier to the next.
>
> Current tier: **Tier 1 — Small Team** (teamsync.example.com live since 2026-07-01; custom domain is CLI-associated, NOT CloudFormation — see `.planning/todos/done/2026-05-25-tier1-cutover-teamsync-app-com.md`)

---

## Tier matrix at a glance

| Capability | Tier 0 — Bug Testing | Tier 1 — Small Team | Tier 2 — Production | Tier 3 — Scale |
|---|---|---|---|---|
| Target user count | 5 | 20 | 50-100 | 1000+ |
| App Runner instance | 0.25 vCPU / 0.5 GB | 0.25 vCPU / 0.5 GB | 0.5 vCPU / 1 GB | 1 vCPU / 2 GB |
| App Runner scaling | min=max=1 | min=max=1 | min=2, max=4 | min=4, max=20 |
| MongoDB Atlas | M0 (free) | M2 ($9/mo) | M10 ($57/mo) | M20+ ($200+/mo) |
| Domain | `xxx.us-east-1.awsapprunner.com` | `teamsync.example.com` | `teamsync.example.com` | `teamsync.example.com` |
| ACM cert | ❌ skipped | ✅ enabled | ✅ enabled | ✅ enabled |
| Custom domain assoc | ❌ skipped | ✅ enabled | ✅ enabled | ✅ enabled |
| GitHub Actions OIDC deploy | ❌ skipped (manual `cdk deploy`) | ✅ enabled (tag-push) | ✅ enabled | ✅ enabled |
| Email digests (SES) | ⚠️ infra exists, sends fail-soft (no DKIM) | ✅ sandbox-mode verified recipients | ✅ production access approved | ✅ production access approved |
| CloudFront CDN | ❌ | ❌ | ✅ static asset caching | ✅ edge caching + WAF |
| WAF | ❌ | ❌ | ✅ basic rules | ✅ advanced + bot management |
| Multi-region | ❌ | ❌ | ❌ | ✅ active-passive |
| Billing alarms | ✅ 11 tiers (free) | ✅ 11 tiers | ✅ 11 tiers + dashboards | ✅ 11 tiers + on-call paging |
| Phase 15 observability | ✅ scheduler alarm + 4 metric filters | ✅ same | ✅ + CloudWatch dashboards | ✅ + dedicated SRE rotation |
| **Estimated cost** | **$15-25/mo** | **$30-50/mo** | **$300-500/mo** | **$1500+/mo** |

---

## Tier 0 — Internal Bug Testing (5 users)

**Goal:** get TeamSync in front of 5 team members for bug testing with **zero DNS work, zero external approval gates, fastest possible time-to-deploy**.

### What's deployed

**FoundationStack:**
- ECR repo (`teamsync-app`) — stores the container image
- IAM roles: `TeamSync-AppRunnerInstanceRole`, `TeamSync-AppRunnerAccessRole`, `TeamSync-EmailEventsLambdaRole`
- Atlas database user (`teamsync-app` user, `readWrite` on `<atlas-cluster>`)
- SNS topics: `TeamSync-CostInfo`, `TeamSync-CostWarn` (with email sub on cost-warn)
- 11 billing alarms (8-tier total + 3 per-service) → SNS routing
- SES domain identity + configuration set + event destination → SNS topic
- EmailEventsProcessor Lambda (handles bounce/complaint events)

**AppStack:**
- App Runner Service @ **0.25 vCPU / 0.5 GB / min=max=1**
- AutoScalingConfiguration (single always-on instance)
- Health check against `/api/health`
- 4 CloudWatch metric filters (1 critical + 3 forensic)
- 1 critical scheduler-absent alarm (25hr threshold)
- SNS topic `TeamSync-SchedulerAlerts` (with email sub)

### What's NOT deployed (skipped vs full production CDK)

| Resource | Reason for skipping at Tier 0 |
|---|---|
| ACM certificate | Only needed for custom domain; raw `awsapprunner.com` URL has AWS-provided cert |
| `CustomDomainAssociation` | Raw URL only; no GoDaddy CNAME work needed |
| OIDC provider + `GHActionsDeployRole` | Manual `cdk deploy` for Tier 0; auto-deploy via tag-push deferred until Tier 1 |
| SES domain DKIM CNAMEs (operator-side step) | SES sends fail-soft per Phase 14 D-20; team uses in-app notifications + digest-to-git commits instead of email |
| SES production access | Sandbox-mode is fine when sends are off — no need to file the ticket until Tier 1 |

### User-facing URL

`https://<random-id>.us-east-1.awsapprunner.com` (assigned by App Runner at first deploy)

This is shareable directly with the team. AWS auto-provisions a valid TLS cert for `*.awsapprunner.com` — no browser warnings.

### Cost shape (~$15-25/mo)

- App Runner provisioned (0.25 vCPU always-on): ~$11.50/mo
- App Runner active (light traffic): ~$2-5/mo
- ECR storage: ~$0.10/mo
- CloudWatch logs + metrics: ~$1-3/mo
- Lambda invocations (SES events — zero traffic in Tier 0): $0
- SNS notifications: $0 (free tier covers <1000/mo)
- Atlas M0: $0 (free tier)

### Deploy procedure

1. `cd infra && CDK_TEAMSYNC_DEPLOY_TIER=0 npx cdk synth` — verify clean
2. `npx cdk deploy TeamSync-foundation --profile <aws-profile> --require-approval never`
3. Build Docker image: `cd code && docker build -t teamsync:latest .`
4. Push to ECR: `aws ecr get-login-password | docker login ...; docker tag ...; docker push ...`
5. `npx cdk deploy TeamSync-app --profile <aws-profile> --require-approval never`
6. Get URL: `aws cloudformation describe-stacks --stack-name TeamSync-app --query 'Stacks[0].Outputs[?OutputKey==\`AppRunnerServiceUrl\`].OutputValue' --output text`
7. Add the URL to the GitHub App callback URLs (github.com → teamsync-app → Callback URL → add `<url>/api/auth/github/callback`)
8. Set `NEXT_PUBLIC_APP_URL=<url>` in App Runner runtime env vars; redeploy
9. Smoke test: `curl <url>/api/health`; open in browser; sign in

### When to graduate to Tier 1

Any of these:
- Team grows beyond ~5 users
- Team complains about the ugly `awsapprunner.com` URL
- You need email digests actually working (someone wants morning digests in their inbox)
- You want tag-push auto-deploy via GitHub Actions

---

## Tier 1 — Small Team / Internal Beta (~20 users)

**Goal:** custom domain, email digests working, automated tag-push deploys. Still internal — not publicly marketed.

### What changes from Tier 0

**Re-enable in CDK** (`CDK_TEAMSYNC_DEPLOY_TIER=1`):
- ACM certificate for `teamsync.example.com`
- `CustomDomainAssociation` in AppStack
- OIDC provider + `TeamSync-GHActionsDeployRole`

**Operator-side DNS work** (~30 min):
1. Deploy FoundationStack → wait for ACM cert pending → paste validation CNAME into GoDaddy DNS → wait for cert to issue (~5-30 min)
2. Deploy AppStack → describe CustomDomainAssociation to get target CNAME → paste into GoDaddy as `teamsync.example.com → <App Runner-assigned subdomain>` (TTL 600)
3. SES domain verification: paste the 3 DKIM CNAMEs + 1 TXT verification record into GoDaddy
4. File AWS SES production-access ticket (24-48hr wait)

**App-side env changes** (1 commit + redeploy):
- `NEXT_PUBLIC_APP_URL=https://teamsync.example.com`
- Update GitHub App callbacks: add `https://teamsync.example.com/api/auth/github/callback`; keep the `awsapprunner.com` one for fallback/testing

**Atlas upgrade** (optional at 20 users):
- M0 → M2 ($9/mo): 2 GB storage, 100 connections, snapshot backups, better burst CPU
- Migrate via Atlas console (zero-downtime upsize)

**GitHub Actions deploy enable** (in repo settings):
- The `.github/workflows/deploy.yml` is already wired; just push a `v2.0.1` (or later) tag and it runs

### What survives

- Same App Runner instance size (0.25 vCPU / 0.5 GB is plenty for 20 users; concurrency-wise, Node's event loop handles dozens of concurrent users on this size)
- min=max=1 (cron concurrency safety via Phase 15 SchedulerLease)

### Estimated cost: ~$30-50/mo

Adds Atlas M2 ($9/mo) on top of Tier 0. Otherwise identical.

### When to graduate to Tier 2

Any of these:
- Team grows past ~30 users
- App is being marketed to or used by people outside example-org
- Compliance/audit requirements (SOC 2 kickoff)
- Latency complaints (need CloudFront edge caching for static assets)
- Need >1 always-on instance for redundancy

---

## Tier 2 — Production (50-100 users)

**Goal:** redundant, observable, edge-cached production. Externally usable.

> **2026-07-02 update — the CloudFront slice of Tier 2 is implemented in CDK** (gated on
> `CDK_TEAMSYNC_DEPLOY_TIER=2` in `infra/lib/stacks/app-stack.ts`) and deployable
> **independently of the rest of this section** as a pure transport fix (h2/h3 in front of
> App Runner's HTTP/1.1 `connection: close` envoy; dynamic responses uncached,
> `/_next/static/*` edge-cached, no WAF, instance stays 0.25 vCPU). Migration runbook:
> `.planning/todos/pending/2026-07-02-tier2-cloudfront-migration.md`. The scale-up items
> below (0.5 vCPU, min=2, WAF, M10, dashboards) remain future work.

### What changes from Tier 1

**App Runner config** (CDK changes in `app-stack.ts`):
- Bump to 0.5 vCPU / 1 GB
- min=2, max=4 (autoscaling on request count or CPU)
- **Verify Phase 15 SchedulerLease handles multi-instance** before scaling beyond min=1 — Phase 15 D-05 says the lease guarantees only one instance fires crons, but the first multi-instance deploy is the live verification

**New infrastructure:**
- CloudFront distribution in front of App Runner → caches `/_next/static/*` at edge
- WAF web ACL with AWS Managed Rules (Core + KnownBadInputs + Anonymous IP) attached to CloudFront
- CloudWatch dashboards: request rate, error rate, p50/p99 latency, DB connection pool, scheduler firings
- Optional: Route 53 hosted zone (migrate from GoDaddy per the existing triggered TODO)

**Atlas upgrade:**
- M2 → M10 ($57/mo): 10 GB storage, replica set (3 nodes), point-in-time backups, dedicated CPU, performance advisor

**SES posture:**
- Production access ≠ unlimited; request higher daily-send quota if doing user-onboarding emails at volume
- Consider dedicated IP pool if reputation matters for delivery (an extra $25/mo)

**Operational additions:**
- Incident-response runbook
- Status page (e.g., statuspage.io or self-hosted)
- Pager rotation if uptime-critical

### Estimated cost: ~$300-500/mo

Cost drivers: App Runner (2-4 instances), Atlas M10, CloudFront (data transfer + requests), CloudWatch dashboards/metrics, optional Route 53 ($0.50/hosted zone + queries).

### When to graduate to Tier 3

- 1000+ active users
- Latency targets <100ms p99 from multiple geographies
- Compliance requires multi-region for DR
- Revenue-critical (SLA backed)

---

## Tier 3 — Scale (1000+ users)

**Goal:** multi-region, SLA-backed, dedicated SRE rotation.

### What changes from Tier 2

- **App Runner:** 1 vCPU / 2 GB, min=4, max=20, region us-east-1 primary
- **Multi-region:** active-passive secondary in us-west-2; CloudFront origin failover; Atlas multi-region cluster
- **Atlas:** M20+ ($200+/mo) with sharding if data volume requires
- **WAF advanced:** bot management ($10/mo + per-request), rate limiting, custom rules
- **Observability:** Datadog or equivalent APM, distributed tracing (X-Ray or OpenTelemetry collector)
- **Dedicated SRE:** on-call rotation, defined SLOs, error budgets
- **Cost optimization:** Reserved Capacity for App Runner if usage stable

### Estimated cost: $1500+/mo

---

## Tier-specific CDK config (`CDK_TEAMSYNC_DEPLOY_TIER`)

The deploy tier is controlled by the `CDK_TEAMSYNC_DEPLOY_TIER` environment variable at synth time. Default is `0`.

```
# Tier 0 deploy (default if unset)
npx cdk deploy --all --profile <profile>

# Tier 1 deploy (enable custom domain + OIDC)
CDK_TEAMSYNC_DEPLOY_TIER=1 npx cdk deploy --all --profile <profile>

# Tier 2/3 deploy
CDK_TEAMSYNC_DEPLOY_TIER=2 npx cdk deploy --all --profile <profile>
```

Tier 2 and Tier 3 differ mostly in instance sizing + scaling config; the CDK skeleton is the same.

---

## What's *always* on (every tier)

These resources exist at every tier because they're either free or load-bearing safety mechanisms:

- 11 billing alarms (catches runaway costs)
- Phase 15 scheduler alarm + metric filters (catches cron silence)
- Phase 15 SchedulerLease MongoDB doc (cron concurrency guarantee — required even at min=max=1 for deploy-window safety)
- IAM least-privilege grants per phase (Phase 13/14 D-NEW-13-A + D-NEW-14-B narrow ARN policy)
- ECR `imageScanOnPush=true` (free vuln scanning at every push)
- 4-secret model in Secrets Manager (`teamsync/jwt-secret`, `mongodb-uri`, `github-app`, `github-oauth-enc-key`)

---

## Graduation runbooks (cross-references)

- Tier 0 → Tier 1: DONE 2026-07-01 — see `.planning/todos/done/2026-05-25-tier1-cutover-teamsync-app-com.md` (note the resolution section: custom domain is CLI-associated, not CFN)
- Tier 1 → Tier 2 (CloudFront transport slice): CDK code in repo; runbook at `.planning/todos/pending/2026-07-02-tier2-cloudfront-migration.md`. Full Tier-2 scale-up (sizing/WAF/M10): still TODO when triggered
- Atlas tier upgrades: zero-downtime via Atlas console; no CDK change needed
- Route 53 migration: triggered TODO at `.planning/todos/pending/2026-05-21-migrate-teamsync-dns-from-godaddy-to-route-53-delegated-zone.md`

---

*Last updated: 2026-07-02 — Tier 1 live (2026-07-01); Tier-2 CloudFront transport slice implemented in CDK (deploy-gated, not yet deployed)*
