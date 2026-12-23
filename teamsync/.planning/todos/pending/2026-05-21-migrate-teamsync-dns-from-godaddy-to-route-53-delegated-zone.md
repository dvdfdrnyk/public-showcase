---
created: 2026-05-21T00:00:00.000Z
updated: 2026-05-21
title: Migrate teamsync.example.com DNS from GoDaddy to Route 53 delegated zone
area: infra-aws
priority: medium
status: triggered — fires when AWS approves pending CloudFront distribution request
files: []
trigger: AWS support approval of the pending CloudFront distribution quota request on the Standard Card AWS org
---

## Why deferred

User decided 2026-05-21 during v2.0 pre-flight to keep `teamsync.example.com` DNS at GoDaddy temporarily because AWS support has not yet approved the first CloudFront distribution request for the Standard Card org. Until that approval lands, DNS edits go through GoDaddy's web UI directly (CNAME at GoDaddy → App Runner endpoint).

Staged-migration pattern per "staged migrations" — simple-now solution + triggered-todo for the heavier migration. No infrastructure built for hypothetical future state; cutover happens when the trigger condition is met.

## Trigger condition

AWS confirms CloudFront distribution access on the Standard Card AWS account (the support ticket / service-quota increase / approval currently in flight). Once that lands, this todo becomes actionable. Until then, do not start the migration.

## Migration steps (when trigger fires)

**SCOPE NOTE — this is a SUBDOMAIN delegation, not a full-zone migration.** Apex `example.com` and all its existing records (M365 MX + supporting SPF/DKIM/DMARC + marketing site CNAME/A records) stay at GoDaddy. Only `teamsync.example.com` and its records move to Route 53. Email host: **Microsoft 365 / Exchange Online** (verified 2026-05-20 — apex MX: `example-com.mail.protection.outlook.com.` Priority 0).

1. Create Route 53 hosted zone for **`teamsync.example.com`** (subdomain only, NOT `example.com`) in the new team-sync AWS account (`--profile <aws-profile>`)
2. Capture the 4× NS records that Route 53 assigns to the new hosted zone
3. In GoDaddy DNS for `example.com`, add 4 NS records with name `teamsync` (not `@`) delegating the `teamsync` subdomain to the Route 53 nameservers. **DO NOT touch the apex MX, SPF, DKIM, DMARC, or marketing-site records** — they're on the apex, not the subdomain
4. Wait for DNS propagation (typically 5-30 min; can take longer; verify with `dig teamsync.example.com NS`)
5. Add CNAME records in Route 53 for App Runner endpoint, ACM validation, etc — all under the `teamsync.example.com` zone
6. Verify M365 email still works post-cutover (send + receive test) — should be unaffected since only the subdomain moved, but verify defense-in-depth
7. Update infra config (e.g., `infra/lib/config/environments.ts`) with `hostedZoneId` for CDK record management
8. Test ACM certificate renewal via Route 53 DNS validation (auto-validation should work)
9. Wire up CloudFront distribution (the actual reason the cutover became unblocked) — point it at App Runner origin
10. Mark this todo as complete in `.planning/todos/`

## Critical preservation list (from 2026-05-20 GoDaddy DNS audit)

These records at the GoDaddy-managed apex MUST NOT be touched during the subdomain delegation:

- **MX** `@` → `example-com.mail.protection.outlook.com.` (Priority 0) — M365 email routing
- **(Expected) SPF (TXT)** `@` → `v=spf1 include:spf.protection.outlook.com -all` or similar — M365 sender policy
- **(Expected) DKIM (CNAME)** `selector1._domainkey` + `selector2._domainkey` → `*.onmicrosoft.com` targets — M365 message signing
- **(Expected) DMARC (TXT)** `_dmarc` → reject/quarantine policy
- **(Expected) M365 verification (TXT)** `@` → `MS=msXXXXXXXX` — org ownership proof
- **(Expected) Autodiscover (CNAME)** `autodiscover` → `autodiscover.outlook.com.` — Outlook client config
- **Apex A/CNAME for marketing site** — current example.com landing page

When this TODO becomes actionable, FIRST run a full audit of all records at the GoDaddy apex (export to CSV or screenshot) BEFORE making any delegation changes. That snapshot becomes the rollback baseline.

## Related artifacts

- Decision locked 2026-05-21 during v2.0 pre-flight session; captured in STATE.md top-of-stack frontmatter block
- v2 scoping context: `.planning/research/V2-SCOPING-REGISTRY.md` (esp. PC-02 section + Resume Protocol L1624+)
- PC-02 (AWS hosting migration) is the immediate consumer of this DNS post-cutover
- TS-10 pre-flight item only verifies GoDaddy DNS edit access; the actual records get added during PC-02 deploy

## Cross-references

- Standard Card AWS org houses the CloudFront request being waited on
- Pending memories: none yet — add one when this triggered TODO completes (likely "CloudFront approval landed YYYY-MM-DD; team-sync DNS now in Route 53")
