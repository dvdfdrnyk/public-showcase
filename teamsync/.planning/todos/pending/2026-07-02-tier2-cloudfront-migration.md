---
title: "Tier 2 cutover — CloudFront (h2/h3) in front of App Runner for teamsync.example.com"
created: 2026-07-02
target_milestone: "v2.x perf"
priority: medium
source: "2026-07-02 perf triage session — live DevTools measurement of App Runner transport behavior (HTTP/1.1 + connection: close on every dynamic response)"
trigger: |
  Either of:
  - Page-to-page latency is STILL unsatisfying after the perf/page-load-diet branch lands.
    That branch attacks the same symptom from the app side (less prefetch/payload); measure
    again AFTER it ships before adding infrastructure. Do not run both changes blind.
  - Team growth / more concurrent tabs per user (connection-pool contention scales with
    prefetch volume, so the symptom worsens on its own).
related:
  - infra/lib/stacks/app-stack.ts (CloudFront distribution, gated `config.deployTier >= 2` — CODE ALREADY IN REPO)
  - infra/lib/stacks/foundation-stack.ts (ACM cert reused as the CloudFront viewer cert)
  - infra/lib/config/environments.ts (deployTier / CDK_TEAMSYNC_DEPLOY_TIER)
  - .planning/HOSTING-TIERS.md (tier ladder; this todo implements ONLY the CloudFront slice of Tier 2)
  - .planning/todos/done/2026-05-25-tier1-cutover-teamsync-app-com.md (how Tier 1 got live; superseded runbook)
---

# Tier 2 cutover — CloudFront in front of App Runner

## Why (measured live 2026-07-02)

Every **dynamic** request through App Runner's envoy front-end — document, RSC payload,
`/api/*` — is served as **HTTP/1.1 with `connection: close`**: no multiplexing, no
connection reuse, a fresh TCP+TLS handshake per request. Next 16's link prefetching floods
the browser's 6-connections-per-host pool, so real navigations queue behind prefetch
traffic. Observed: **1540 ms client time for a payload envoy served in 6 ms**. Server
compute is fast (6–15 ms at envoy) — this is **purely a transport problem**.

CloudFront in front gives viewers **h2/h3 with connection reuse** (one multiplexed
connection instead of a contended pool) and keeps pooled, reused connections to the
origin. Instance sizing stays 0.25 vCPU; nothing about compute changes.

## Auth-caching safety (honors the 2026-07-01 decision)

Tier 1 was originally chosen over CloudFront partly due to stale-cache/auth-caching risk.
The implemented design makes cached auth responses **impossible**:

- **Default behavior = managed `CachingDisabled`** — the edge never stores any dynamic or
  authenticated response. All viewer headers/cookies/query strings are forwarded
  (managed `AllViewerExceptHostHeader`), all HTTP methods allowed.
- The **only** cached behavior is `/_next/static/*` (managed `CachingOptimized`) —
  content-hashed, immutable, unauthenticated build assets.
- Deliberately **NOT** cached: `/sw.js`, `/manifest.webmanifest`, everything else.
  Do not add cached behaviors without revisiting the 2026-07-01 decision.

## What is already done in code (nothing to write at trigger time)

- `AppStack` creates the distribution when `CDK_TEAMSYNC_DEPLOY_TIER >= 2`:
  origin = the service's own `serviceUrl` attribute (never the hardcoded `<apprunner-id>`
  hostname), HTTPS-only origin, 60s origin read timeout, aliases
  `[teamsync.example.com]` on the FoundationStack ACM cert (us-east-1, as CloudFront
  requires), HTTP/2 + HTTP/3, PriceClass_100, **no WAF** (cost ≈ $0; CloudFront's
  perpetual free tier covers 1 TB + 10M requests/mo).
- **Host header is NOT forwarded to the origin** (critical): App Runner routes by Host,
  and after step 5 below the custom-domain association is gone — origin requests must
  arrive as the raw `*.awsapprunner.com` host, which is exactly what
  `AllViewerExceptHostHeader` + CloudFront's origin-host rewrite produce.
- Tier 0 / Tier 1 synth output verified **bit-identical** to pre-change HEAD
  (2026-07-02; only `*.metadata.json` trace line numbers moved — not deployed material).
- **`APP_URL` / `NEXT_PUBLIC_APP_URL` need NO change**: the `deployTier >= 1` branch
  already sets both to `https://teamsync.example.com`, and tier 2 keeps that branch.
  GitHub OAuth callbacks are unchanged too.

## Known, accepted trade-off — SSE

`/api/auth/events` (SSE) rides the default uncached behavior. CloudFront's origin
response timeout (60s, the max without a quota bump) periodically drops the stream; the
browser `EventSource` auto-reconnects. Expected behavior post-cutover: the stream
reconnects roughly once a minute. Acceptable; do not chase it as a bug.

## Current live state (pre-migration, 2026-07-02)

- GoDaddy: `CNAME teamsync` → `<apprunner-id>.us-east-1.awsapprunner.com` (raw App Runner domain)
  plus **2 App Runner domain-ownership validation CNAMEs**.
- App Runner custom-domain association for `teamsync.example.com` is **ACTIVE**
  (CLI-managed — NOT CloudFormation; never reintroduce a CFN custom-domain resource).
- Service ARN: `arn:aws:apprunner:us-east-1:<aws-account-id>:service/TeamSync-app/<apprunner-service-id>`
- Deploys: tag-push GH Actions only builds/pushes the image (no CDK) — CI cannot
  accidentally change the tier.

---

## Step-by-step runbook (manual acts only)

### Step 1 — Deploy at tier 2 (~10 min)

```bash
cd infra
# Sanity synth first:
CDK_TEAMSYNC_DEPLOY_TIER=2 npx cdk synth --quiet

# Foundation FIRST — the cert cross-stack reference adds one auto-generated
# CfnOutput/export to TeamSync-foundation (outputs-only; zero resource changes).
# TeamSync-app's tier-2 template imports it, so foundation must go first.
CDK_TEAMSYNC_DEPLOY_TIER=2 npx cdk deploy TeamSync-foundation \
  --profile <aws-profile> --require-approval never

CDK_TEAMSYNC_DEPLOY_TIER=2 npx cdk deploy TeamSync-app \
  --profile <aws-profile> --require-approval never
```

Distribution creation takes ~5-10 min to fully propagate. Grab the two new outputs:

```bash
aws cloudformation describe-stacks --stack-name TeamSync-app \
  --profile <aws-profile> --region us-east-1 \
  --query 'Stacks[0].Outputs[?starts_with(OutputKey, `CloudFront`)]' --output table
# CloudFrontDistributionDomainName = dXXXXXXXXXXXXX.cloudfront.net  ← the GoDaddy CNAME target
```

**⚠️ From this point on, every MANUAL `cdk deploy` of TeamSync-app must run with
`CDK_TEAMSYNC_DEPLOY_TIER=2`** — a tier-1 deploy would DELETE the distribution.
Set it permanently in the deploy shell profile.

### Step 2 — Verify the distribution BEFORE touching DNS (~10 min)

Directly against `https://<dXXXX>.cloudfront.net`:

- [ ] `curl.exe -sSI https://<dXXXX>.cloudfront.net/api/health` → 200 (proves origin
      routing works with the raw awsapprunner.com Host, i.e. the Host header is NOT
      being forwarded)
- [ ] `/login` renders in a browser; DevTools Network → Protocol column shows `h2` or `h3`
- [ ] `/_next/static/*` asset: second request shows `x-cache: Hit from cloudfront`
- [ ] Dynamic responses show `x-cache: Miss from cloudfront` on EVERY request (never Hit)

Full OAuth login + SSE can't complete on the cloudfront.net domain (the app redirects to
`APP_URL` = teamsync.example.com, which still points at App Runner pre-flip — expected,
not a bug). For a full pre-flip end-to-end check, use the alias without DNS:

```bash
# Resolve a CloudFront edge IP, then pin the real hostname to it:
nslookup <dXXXX>.cloudfront.net
curl.exe -sSI --resolve teamsync.example.com:443:<edge-ip> https://teamsync.example.com/api/health
# (or add the same mapping to C:\Windows\System32\drivers\etc\hosts and do a full
#  browser login + SSE session, then REMOVE the hosts entry)
```

### Step 3 — GoDaddy: flip the CNAME (~5 min)

DNS Management for `example.com` → edit the existing CNAME:

- **Host**: `teamsync` (GoDaddy appends `.example.com`)
- **Points to**: `<dXXXX>.cloudfront.net`  (was `<apprunner-id>.us-east-1.awsapprunner.com`)
- **TTL**: 600 (keep it low until confident)

Leave the 2 App Runner domain-ownership validation CNAMEs alone for now (step 5).

### Step 4 — Wait TTL + verify live (~15 min)

- [ ] `dig +short CNAME teamsync.example.com` → `<dXXXX>.cloudfront.net`
- [ ] DevTools → Network → Protocol column: document, RSC payloads, and `/api/*` all show
      `h2` (or `h3`) — **this is the whole point of the migration**
- [ ] GitHub OAuth login completes on `https://teamsync.example.com` (cookie domain unchanged)
- [ ] SSE: `/api/auth/events` connects; expect a drop + automatic EventSource reconnect
      roughly every 60s (accepted trade-off, see above)
- [ ] Repeat `/_next/static/*` request → `x-cache: Hit from cloudfront`; dynamic/API
      responses → always `Miss from cloudfront`
- [ ] Page-to-page navigation: re-measure the nav that showed 1540 ms client time on
      2026-07-02 — should collapse toward server time (tens of ms + RTT)

### Step 5 — Cleanup: drop the App Runner custom domain (ONLY when confident)

Optional and deferrable — the association costs nothing and is the fast-rollback path.
Once the CloudFront path has soaked long enough:

```bash
aws apprunner disassociate-custom-domain \
  --service-arn arn:aws:apprunner:us-east-1:<aws-account-id>:service/TeamSync-app/<apprunner-service-id> \
  --domain-name teamsync.example.com \
  --profile <aws-profile> --region us-east-1
```

Then delete the **2 domain-ownership validation CNAMEs** at GoDaddy (they only served
the association). After this step the custom hostname exists only at CloudFront; the
origin answers solely on its raw `*.awsapprunner.com` host — which is what CloudFront
sends by design.

### Step 6 — Rollback (any time before step 5: ~TTL minutes)

Flip the GoDaddy CNAME back: `teamsync` → `<apprunner-id>.us-east-1.awsapprunner.com`.
The App Runner association (if step 5 was skipped — recommended during soak) is still
ACTIVE, so traffic simply resumes the Tier-1 path. The idle CloudFront distribution can
stay deployed (no meaningful cost) or be removed with a tier-1 `cdk deploy TeamSync-app`.

If step 5 WAS already done, rollback additionally requires re-associating
(`aws apprunner associate-custom-domain` + re-adding the 2 validation CNAMEs + waiting
for ACTIVE, ~15-30 min) — which is exactly why step 5 waits until confident.

---

## Explicitly NOT in this migration

- No DNS migration — GoDaddy stays authoritative; no Route53 zone.
- No App Runner resize / autoscaling change (HOSTING-TIERS "full" Tier 2 — 0.5 vCPU,
  min=2, WAF, Atlas M10 — is a separate, later decision; this is the transport slice only).
- No WAF (budget: $50/mo anchor; revisit at Tier 3 / external exposure).
- No `APP_URL` / `NEXT_PUBLIC_APP_URL` / GitHub App callback changes.

## Acceptance for closure

- Tier-2 deploy done; DevTools shows h2/h3 on dynamic requests via teamsync.example.com.
- Login + SSE verified live; static assets cache-Hit; dynamic responses never cached.
- GoDaddy CNAME points at the distribution; step-5 cleanup done (or consciously deferred
  with a date to revisit).
- This todo file is moved to `.planning/todos/done/`.

## Tags

`infra` `cloudfront` `apprunner` `perf` `transport` `tier-2` `v2.x`
