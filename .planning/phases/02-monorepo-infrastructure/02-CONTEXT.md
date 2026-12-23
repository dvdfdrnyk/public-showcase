# Phase 2: Monorepo & Infrastructure Scaffold — Context

**Gathered:** 2026-03-24
**Status:** Ready for planning

<domain>
## Phase Boundary

Stand up the full production backend skeleton: a Turborepo monorepo with a NestJS API, Prisma connected to Aurora PostgreSQL, structured logging, CI/CD pipeline, and separated staging/production environments on AWS. When this phase is done, a developer can clone the repo, run the backend locally, and push to staging with one command. No business logic is implemented in this phase — only the foundation that every subsequent phase builds on.

**This phase is the skeleton. Every other backend phase is flesh on these bones.**

Three purposes this scaffold must support without modification:

1. **v1 demo stack** — Phases 3–8 all build directly on top of this. No rewrites.
2. **Investor due diligence** — The infrastructure must reflect production-grade decisions even at pre-seed stage. Sophisticated fintech investors will ask about compliance posture.
3. **PCI-DSS readiness** — Phase 2 (post-funding) requires PCI-DSS Level 1. Architecture decisions made here either enable or block that path. Design for it now.

</domain>

<decisions>
## Implementation Decisions

### Monorepo Tool

- **D-01:** Turborepo is the confirmed monorepo tool. It gives shared TypeScript packages, coordinated builds, and workspace-level task caching without the complexity of Nx or Lerna.
- **D-01-Rationale:** The frontend (standard-website, sterling-portfolio) is React; the backend is NestJS. Both share TypeScript types for API contracts. Turborepo handles this naturally via `packages/shared` workspace. No alternative is in consideration — Turborepo was selected in the roadmap.

- **D-01b:** Phase 2 monorepo scope = **NestJS backend only**. The existing frontends (standard-website, sterling-portfolio) remain as independent projects during Phase 2. They are absorbed into the monorepo in a later phase once the backend foundation is stable. Rationale: migrating active frontend code mid-Phase-1 development risks disruption; cleaner to establish the backend skeleton first.

**Monorepo workspace structure (Phase 2):**

```
23-street/
  apps/
    api/              ← NestJS backend (Phase 2)
    web/              ← standard-website — added in later phase
    app/              ← sterling-portfolio — added in later phase
  packages/
    shared/           ← Shared TypeScript types, DTOs, constants (Phase 2)
    eslint-config/    ← Shared ESLint config (Phase 2)
    tsconfig/         ← Shared TypeScript configs (Phase 2)
  turbo.json
  package.json
```

### Backend Framework

- **D-02:** NestJS with TypeScript is the confirmed backend framework. Modular structure — one NestJS module per domain (users, portfolio, risk, etc.). This is locked in the roadmap.
- **D-02-Rationale:** NestJS's module system maps directly to the domain-driven design required (User, Portfolio, Risk, Credit, Card, Notification, Ledger services per the AWS architecture doc). Its dependency injection and decorator patterns make it easier to enforce consistent patterns across a team.
- **D-02-Module-list (Phase 2 scaffold only):** `AppModule`, `HealthModule`. Domain modules (User, Portfolio, Risk, etc.) are stubbed but not implemented — those land in their respective phases.

### Database & ORM

- **D-03:** Prisma ORM connecting to Amazon Aurora PostgreSQL (Serverless v2 in dev/staging, provisioned in prod). Prisma is confirmed.
- **D-03-Rationale:** Prisma's migration system (`prisma migrate`) provides an auditable, version-controlled migration history — a hard requirement for compliance. Schema is defined in `prisma/schema.prisma`. Aurora PostgreSQL Serverless v2 scales to zero in staging (cost savings) and handles the relational workload for user profiles, portfolio holdings, and transaction history.
- **D-04:** Aurora Serverless v2 for staging, Aurora Provisioned (`db.r5.large`, Multi-AZ) for production. Follows the AWS architecture doc cost profile.
- **D-05:** Database schema in Phase 2 is minimal — only a `User` table and a `migrations` history. Subsequent phases add their own Prisma models via additive migrations.

### Logging

- **D-06:** Pino for structured logging, shipping to CloudWatch Logs. This is confirmed in the requirements (FOUND-05).
- **D-06-Rules:** No secrets in logs. No PII (email, name, SSN, account numbers) in logs. Log correlation IDs on every request for distributed tracing. Log levels: `error`, `warn`, `info`, `debug` — production uses `info` by default.

### CI/CD Pipeline

- **D-07:** GitHub → AWS CodePipeline → CodeBuild → ECR → **ArgoCD → EKS** (for NestJS containers) + SAM (for Lambda functions).
- **D-07-GitOps:** ArgoCD is the deployment mechanism for EKS. Git is the source of truth for cluster state. CodePipeline builds and pushes to ECR; ArgoCD syncs the cluster from the Git manifest. This gives: automatic sync, easy rollbacks (revert a commit), full audit trail, and a dashboard for visualizing deployment state.
- **D-07-Rationale:** AWS-first strategy uses CodePipeline for build/CI; ArgoCD handles the CD to Kubernetes. Keeps infrastructure in AWS billing while gaining GitOps benefits.
- **D-08:** Two environments: `staging` and `production`. Staging syncs automatically on push to `main`. Production requires a manual ArgoCD sync approval.
- **D-09:** Build steps: lint → type-check → unit tests → build → push to ECR → update K8s manifests in Git → ArgoCD detects change → deploy.

### AWS Infrastructure Scope for This Phase

This phase provisions the foundational AWS infrastructure. Later phases add services on top without reprovisioning the base.

**Phase 2 provisions:**
| AWS Service | Configuration | Notes |
|-------------|---------------|-------|
| EKS Cluster | 1 cluster, 3× m5.large nodes | Kubernetes for NestJS microservices |
| Aurora PostgreSQL | Serverless v2 (staging), r5.large Multi-AZ (prod) | Primary DB |
| ElastiCache Redis | cache.r5.large | Caching layer for risk values, sessions |
| VPC | 10.0.0.0/16, 3-AZ subnet design | Per aws_hosting_architecture.md |
| API Gateway | REST API | External entry point |
| ALB | Application Load Balancer | EKS ingress |
| Secrets Manager | DB credentials, env secrets | Rotation enabled |
| KMS | 1 CMK for encryption at rest | PCI-DSS Req 3 |
| CloudWatch | Logs + Metrics | Pino → CloudWatch |
| ECR | Container registry | Built images stored here |
| CodePipeline + CodeBuild | CI/CD | staging auto-deploy, prod gated |
| IAM roles | EKS node roles, service accounts | Least-privilege |
| WAF | OWASP ruleset | On API Gateway |

**Phase 2 does NOT provision (deferred to later phases):**

- EC2 for IBKR TWS Gateway — Phase 5
- Kinesis Data Streams — Phase 6 (real-time market data)
- SQS queues for webhooks — Phase 4+
- EventBridge rules — Phase 6+
- Lambda functions — Phase 4+ (Plaid webhooks)

### Infrastructure as Code

- **D-10:** **AWS CDK** (TypeScript) for all infrastructure as code. Terraform is not used. CDK is chosen because: TypeScript-native (consistent with the entire 23-street stack), AWS-first alignment, no HCL syntax overhead, generates CloudFormation under the hood for full AWS integration.
- **D-11:** `infra/` directory at monorepo root (CDK app). Separate CDK stacks/environments for `staging` and `production`. State is CloudFormation-managed (no separate state backend needed unlike Terraform).
- **D-11-Note:** CDK constructs are written in TypeScript and can import `packages/shared` types directly — this is a practical advantage over Terraform for a single-language team.
- **D-12:** Post-seed raise upgrade path — full 7-account Organization can be provisioned with CDK Organizations constructs. The CDK code written in Phase 2 extends cleanly to the 7-account structure without rewriting.

### Multi-Account AWS Strategy

Per `aws_hosting_architecture.md`:

- **D-13:** **2-account setup** for Phase 2: `Development` account (dev/staging) + `Production (PCI)` account (prod). This is locked.
- **D-13-Future:** Full 7-account Organization (Management, Security, Shared Services, Development, Staging, Production PCI, Logging) is the post-seed raise upgrade. Note it in the codebase as `TODO: expand to full Organization per aws_hosting_architecture.md §Multi-Account Strategy` so it's discoverable but not blocking now.
- **D-13-Rationale:** Minimal setup now avoids overhead at pre-seed stage. The 2-account split still isolates production cardholder data from development — the core PCI-DSS requirement.

### Secrets & Credentials

- **D-14:** AWS Secrets Manager for all API keys and DB credentials. No `.env` files committed to git. Local dev uses `.env.local` (gitignored) populated from Secrets Manager via CLI script.
- **D-15:** Secret naming convention: `23-street/{env}/{service}/{key}` e.g. `23-street/staging/database/password`, `23-street/prod/plaid/client_id`.

</decisions>

<canonical_refs>

## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Architecture

- `1. Claude Context/1. Full Project Scope/aws_hosting_architecture.md` — Full AWS service mapping, VPC design, subnet CIDR blocks, CI/CD pipeline diagram, multi-account strategy, cost estimates
- `1. Claude Context/1. Full Project Scope/full_tech_stack.md` — All 10 services and their roles (Phase 1 stack is Plaid + IBKR; Phase 2 stack adds the issuing bank, the card processor, etc.)

### Tech Decisions

- `.planning/ROADMAP.md` §Phase 2 — Goal, success criteria, dependency notes
- `.planning/REQUIREMENTS.md` — FOUND-01 through FOUND-07 are the acceptance criteria

### Adjacent Phases

- `02-CONTEXT.md` (this file) — Informs Phase 3 (auth), Phase 4 (Plaid), Phase 5 (IBKR) — all depend on this scaffold
- Phase 3 context will add Cognito; do not build auth in this phase

</canonical_refs>

<service_map>

## AWS Service Roles (Phase 2 Scope)

```
Internet
  → Route 53 (DNS)
  → CloudFront (CDN for frontend static assets)
  → WAF (OWASP protection)
  → API Gateway (REST entry point for NestJS)
  → ALB (EKS ingress)
  → VPC (10.0.0.0/16)
      Public Subnets: ALB, NAT Gateways
      Private App Subnets: EKS nodes
      Private Data Subnets: Aurora, ElastiCache
  → EKS (NestJS services as pods)
  → Aurora PostgreSQL (primary DB via Prisma)
  → ElastiCache Redis (caching)
  → Secrets Manager (credentials)
  → KMS (encryption)
  → CloudWatch (logs + metrics)
  → ECR (container images)
  → CodePipeline + CodeBuild (CI/CD)
```

</service_map>

<specifics>
## Specific Implementation Notes

- Health check endpoint: `GET /health` returning `{ status: 'ok', version: string, timestamp: string }` — required by EKS liveness/readiness probes
- NestJS app listens on port 3000 internally; ALB routes `:443` → `:3000`
- Prisma migration history lives in `apps/api/prisma/migrations/` — committed to git, never manually edited
- CloudWatch log group: `/23-street/{env}/api` — Pino ships JSON logs, CloudWatch Logs Insights queries them
- The monorepo root `turbo.json` defines the task pipeline: `build` depends on `^build`, `dev` runs all apps concurrently
- Shared `packages/shared` exports TypeScript interfaces for API request/response shapes — Phase 4+ consumes these

</specifics>

<deferred>
## Deferred to Later Phases

- **Cognito auth module** — Phase 3. Phase 2 only confirms the module structure exists as a stub.
- **Plaid webhook Lambda** — Phase 4
- **IBKR TWS EC2 Gateway** — Phase 5
- **Kinesis + EventBridge rules** — Phase 6
- **SQS dead-letter queues** — Phase 4+
- **Amazon Inspector vulnerability scanning** — Phase 2+ but not blocking for demo
- **Full 7-account AWS Organization** — Post-seed raise
- **PCI-DSS QSA engagement** — Post-funding (v2 milestone)

</deferred>

---

_Phase: 02-monorepo-infrastructure_
_Original context gathered: 2026-03-24_

---

# IAM Architecture Extension

**Gathered:** 2026-05-06
**Status:** Ready for planning
**Append rationale:** The original 02-CONTEXT.md captured the monorepo + infra scaffold scope (D-01..D-15), all 4 plans of which executed and have SUMMARY files. The IAM architecture work was deferred from those plans as scaffolding (`temp-dev-admin` IAM user + CloudShell-as-root CDK bootstrap). This section captures the formal scoping of that residual work as a single Phase 02 IAM close-out plan.

**Naming convention (this section only):** All references use **titles, not names** — `CEO`, `the developer`, `IT owner`. The CEO is the risk-acceptance approver; the developer is the deploy-capable role. No personal names appear in this document.

<domain-iam>
## Phase Boundary (IAM Extension)

Replace the temp scaffolding with proper IAM such that:
1. The developer can run `cdk deploy` from a local machine using SSO-assumed credentials (no IAM users, no CloudShell root).
2. CodePipeline can deploy when wired in a future phase (forward-trigger compatible — no rewrite needed).
3. The design extends cleanly to the post-seed-raise 7-account expansion per `aws_hosting_architecture.md §Multi-Account Strategy` without architectural change.
4. Compensating controls cover the AdministratorAccess execution policy risk acceptance until PCI-DSS scope determination (Standard Card launch) tightens permissions.

**In scope for this extension:** Identity Center setup, CDK bootstrap with --trust, root MFA on all 3 accounts, organization-wide CloudTrail with 90d hot + 7y archived retention, AWS Organizations SCPs (audit-mode then enforce), `iam-stack.ts` for code-managed cross-account/audit/policy artifacts, AWS Config IAM drift rule, account inventory authoring, `access_control.md` and `incident_response.md` stub authoring, deletion of `temp-dev-admin` after verification.

**Out of scope (deferred to triggered triggers — see `<deferred-iam>`):** Custom-scoped CloudFormation execution policy, Developer/Billing/Audit permission sets, IdC-permission-sets-in-CDK, AccessAnalyzer org-level, Config aggregation org-dashboard, IAM permission boundaries, CDK Aspects for policy validation, CloudTrail data/insights events, CloudWatch Logs integration with alarms, Athena/Security Lake query layer, cross-region log archive replication, full §Access Review Cadence section, AWS Control Tower migration, dedicated Log Archive account.

</domain-iam>

<decisions-iam>
## IAM Implementation Decisions

### CDK Deploy Role Pattern (Q1)

- **D-16:** Standard CDK Bootstrap `--trust=<mgmt-account-id>` pattern for MVP. Auto-generated `cdk-hnb659fds-*` roles in each workload account; CloudFormation execution policy = AWS-managed `AdministratorAccess`. The developer SSO-assumes admin in mgmt → CDK chains into workload's deploy role.
- **D-16-Risk-Acceptance:** Effective blast radius if deploy role compromised = full admin in that workload account. Risk acceptance under NY SHIELD §899-bb(2)(c) reasonableness scaling (current team size; internal business data only; no customer PI yet). **CEO sign-off required before Phase 02 close-out.**
- **D-16-Compensating-Controls:** (a) MFA-required SSO in mgmt (D-17), (b) CloudTrail enabled in each workload account (D-22), (c) bootstrap roles registered in `account_inventory.md` (D-25).
- **D-16-Pre-Bootstrap-Gate:** Before running `cdk bootstrap` against any workload account, verify SSO MFA Always-on for the named mgmt-side admin permission set. Document verification in commit message. If MFA not in place: bootstrap mgmt only first, hold workload bootstrap until SSO MFA verified.
- **D-16-Trust-Scope-Now:** Initial `--trust=<mgmt-account-id>` is acceptable for MVP. Tighten to specific permission-set role ARN at trigger (see `<deferred-iam>`).
- **D-16-Bootstrap-Command:**
  ```
  cdk bootstrap --trust=<mgmt-account-id> \
    --cloudformation-execution-policies=arn:aws:iam::aws:policy/AdministratorAccess \
    aws://<workload-account-id>/<region>
  ```

### SSO Permission Set: StandardInfraDeploy (Q2)

- **D-17:** Single named permission set `StandardInfraDeploy` in Identity Center. Single permission-set scale at MVP — defer Developer / Billing / Audit splits until named triggers fire.
- **D-17-Parameters:**
  | Parameter | Value | Rationale |
  |---|---|---|
  | Name | `StandardInfraDeploy` | Named, not AWS-managed — auditability |
  | Permissions | `AdministratorAccess` AWS-managed policy attached | Same risk acceptance as D-16 |
  | MFA | Always-on | Locks D-16 pre-bootstrap gate at IdC layer |
  | MFA method | TOTP or hardware key only — no SMS | Per `access_control.md §MFA Requirements`; SMS rejected for SIM-swap |
  | Session duration | 4 hours | NIST PR.AA-03; balance 1hr churn vs 12hr blast radius |
  | Assignment | Direct user assignment to the developer | Group abstraction is overhead with one user |
  | Tags | `Owner=Developer`, `Purpose=InfraDeploy`, `RiskTier=High` | Closes part of CIS 5.1 / NIST ID.AM-01 HIGH gap |

- **D-17-V1-Verification (2026-05-07):** Identity Center instance enabled in `standard-deployment` (us-east-1) with name `IDENTITY_CENTER_ALIAS`. Identity source = Identity Center directory (built-in). Instance ARN + Identity Store ID captured operationally; not pasted in repo for security hygiene. Delegated administrator empty + Identity-Enhanced Sessions disabled (both forward-trigger material per `<deferred-iam>`).

### SSO Permission Set: StandardSCPEnforcer (V7B — SOC 2 access-governance pre-bake)

- **D-17b:** Second named permission set `StandardSCPEnforcer` in Identity Center, used exclusively for Org-level SCP enforcement events. On-demand lifecycle (assigned per enforcement event, revoked immediately after). Selected per V7B+V7C to pre-bake SOC 2 access-governance narrative — every SCP enforcement attributable to a named IdC user (not root).
- **D-17b-Parameters:**
  | Parameter | Value | Rationale |
  |---|---|---|
  | Name | `StandardSCPEnforcer` | Named, dedicated; surfaces in CloudTrail with clear purpose |
  | Permissions | Custom inline: `organizations:AttachPolicy`, `DetachPolicy`, `UpdatePolicy`, `ListPolicies`, `ListTargetsForPolicy`, `EnablePolicyType`, `DisablePolicyType` | Least-privilege scope; only Org-policy operations |
  | MFA | Always-on | Same locking as StandardInfraDeploy |
  | MFA method | TOTP or hardware key only — no SMS | Per `access_control.md §MFA Requirements` |
  | Session duration | 1 hour | Shortest viable — minimizes blast radius if session hijacked during enforcement |
  | Assignment | On-demand per enforcement event; revoked immediately after | Per V7B lifecycle (assign → use → revoke) |
  | Tags | `Owner=Developer`, `Purpose=SCPEnforcement`, `RiskTier=High`, `LifecycleType=OnDemand` | Tag-driven monitoring per `<sla-brief>` |

- **D-17b-SCP-Exemption-Pattern:** Each SCP defined in `org-stack.ts` MUST include an exemption clause for `StandardSCPEnforcer`'s assumed-role principal. Without exemption, the role would be locked out of its own enforcement target. Pattern in SCP statements:
  ```json
  "Condition": {
    "ArnNotLike": {
      "aws:PrincipalArn": "arn:aws:sts::*:assumed-role/AWSReservedSSO_StandardSCPEnforcer_*/*"
    }
  }
  ```

- **D-17b-Lifecycle (per enforcement event):**
  1. Assign `StandardSCPEnforcer` to the developer (`CreateAccountAssignment` event)
  2. Sign in via SSO using the assigned permission set
  3. Perform SCP enforcement actions (per V7C: one SCP at a time)
  4. Sign out
  5. Revoke the assignment (`DeleteAccountAssignment` event)

- **D-17b-Pattern-Recognition:** The assume → modify → revoke cadence is documented in `<sla-brief>` Tier 1 as the expected pattern for `StandardSCPEnforcer`. Deviation (e.g., assignment without SCP change, or assignment without revocation within 1-hour session window) is alert-worthy.

- **D-17b-Anchors:** SOC 2 CC6.x access governance pre-bake; NYDFS §500.7 access privilege scoping; CIS 5.4 separation of duties. Distinct from V7A "documented root use" path which was rejected in favor of V7B+V7C for compliance pre-bake (per user direction 2026-05-08).

- **D-17b-Permission-Set-Count-Implication:** With D-17 + D-17b at MVP, 23 Street has 2 permission sets in IdC. The "3+ permission sets exist" trigger (which fires the IdC-permission-sets-in-CDK migration per `<deferred-iam>` Q3) is now 1 permission set away. Adding `StandardBillingViewer` later would push past the trigger.

### Break-Glass Posture (Q2 — Path A interim posture per V2 verification 2026-05-07)

- **D-18:** Posture A — root-account break-glass with **Path A interim posture**: phone-TOTP authenticator dual-device for MVP. Hardware MFA stored offline (D-18 strict / canonical Posture A) is deferred per `<deferred-iam>` Q4 forward trigger.

- **D-18-Mechanism (Path A interim):**
  - Each of 3 root user accounts (mgmt + 2 workload) has **TWO** Authenticator-app TOTP devices registered:
    - **Primary:** The developer's personal phone (one Authenticator-app entry per AWS account; 3 entries on personal phone)
    - **Backup:** The developer's second phone (independent TOTP seed per account; 3 entries on second phone)
  - Either device authenticates root login independently
  - No hardware key at MVP; no SMS recovery on any AWS account
  - Root accounts never used routinely; only for: planned MFA enrollment (Plan 02-06), planned break-glass test (quarterly cadence), emergency recovery (rare)

- **D-18-Rationale (Path A):**
  - Phone-TOTP enables immediate MVP unblock without ~3-day hardware procurement delay
  - Dual-device (primary + backup) addresses single-point-of-failure concern surfaced during V2 verification
  - Same factor type as `standard-deployment`'s pre-existing posture from earlier setup (consistent across accounts after V2)
  - SCP enforcement events use `StandardSCPEnforcer` per V7B (not root), so root MFA is genuinely break-glass-only

- **D-18-Risk-Acceptance:** Phone-TOTP for root deviates from D-18 strict ("hardware MFA stored offline"). Risk acceptance under NY SHIELD §899-bb(2)(c) reasonableness scaling — same compensating-controls model as D-16 risk acceptance. **CEO sign-off required before Phase 02 close-out** (covered jointly with D-16 sign-off in execution checklist step #22 — the final Plan 02-10 step).

- **D-18-Compensating-Controls (Path A):**
  - (a) Dual-device redundancy: phone loss = backup device still authenticates; no single-point-of-failure
  - (b) No SMS recovery path on any AWS account (TOTP-only)
  - (c) Device biometric lock on both phones
  - (d) **Recommended (V2 optional follow-up):** TOTP seeds backed up in 1Password (or equivalent) — phone replacement doesn't require AWS Support recovery flow
  - (e) Authenticator entries clearly labeled per AWS account (e.g., `staging-root-primary-personalphone`, `staging-root-backup-secondphone`) to avoid cross-account code confusion
  - (f) **Recommended (V2 optional follow-up):** Quarterly redundancy test — sign in with backup device on at least one root account per quarter

- **D-18-Forward-Trigger (Path A → strict Posture A):** Migrate to hardware MFA stored offline (sealed envelope / fireproof safe / 1Password Emergency Kit per `access_control.md §1Password`) at **Standard Card launch / PCI-DSS scope determination** OR **Series A close**. Logged in `<deferred-iam>` Q4. Migration cost: 6 YubiKey 5C keys (2 per account for dual-device) + procurement lead time + per-account enrollment.

- **D-18-Scope-Implication:** Root MFA enforcement on all 3 accounts is in-scope for this IAM build (D-21). Per V2 verification 2026-05-07/08, primary MFA is enabled on all 3 root accounts; backup MFA pending the second-phone batch pass (tracked in Phase 02 todo).

### IAM Code Location: Hybrid Model (Q3)

- **D-19:** Hybrid — Identity Center via console + CDK `iam-stack.ts` for cross-account/audit/policy artifacts.
- **D-19-Code-Managed (`infra/lib/stacks/iam-stack.ts`):**
  | Artifact | Anchor |
  |---|---|
  | Cross-account audit/read role (assumable mgmt → workload, read-only) | CSA STA-13, NYDFS §500.6 |
  | MFA-required IAM condition policies (`aws:MultiFactorAuthPresent`) | Reusable across roles, central definition |
  | CloudTrail organization-trail role + bucket policies | CIS 8.2/8.5, NIST DE.CM-03, CSA LOG-01 |
  | Service roles beyond CDK auto-generated (custom Lambda exec, EKS pod IAM) | Application-tier change cadence |
  | IAM permission boundaries (introduced post-launch per trigger) | Zero-Trust direction |
  | SCP-equivalent IAM policies (region restrict, deny iam:* outside CI, deny root) | NYDFS §500.7, CIS 5.4 |

- **D-19-Console-Managed (documented in `access_control.md §Console-Managed IAM`):**
  - `StandardInfraDeploy` permission set (D-17 parameters; daily deploy authority)
  - `StandardSCPEnforcer` permission set (D-17b parameters; on-demand SCP enforcement; per V7B)
  - Account assignments (the developer → StandardInfraDeploy → mgmt + workload accounts; StandardSCPEnforcer assignments are on-demand per enforcement event)
  - IdC instance-level configuration (MFA enforcement = Always-on; MFA method allowlist = TOTP + hardware key; SMS denied)
  - Per-permission-set session durations (set in D-17 / D-17b parameters above, not at instance level)
  - IdC instance metadata (Instance Name `IDENTITY_CENTER_ALIAS`, Identity source = Identity Center directory, Delegated administrator empty, Identity-enhanced sessions disabled — per V1 verification 2026-05-07)
  - Future permission sets added here when triggers fire (StandardBillingViewer / StandardDeveloperAccess / StandardSecurityAudit)

- **D-19-Outside-Scope (do not move into iam-stack.ts):**
  - Bootstrap-created `cdk-hnb659fds-*` roles — managed by `cdk bootstrap`
  - AWS-managed policies (referenced by name, not redefined)
  - Service-linked roles (auto-created by AWS)

### Drift Detection (Q3)

- **D-20:** 4-layer drift detection.
  | Layer | Detection | Cadence | Owner |
  |---|---|---|---|
  | Code-managed IAM (iam-stack.ts) | `cdk diff` before each deploy | Per-deploy | Deployer |
  | Code-managed IAM | AWS Config rule `iam-policy-no-statements-with-admin-access` (free tier) per workload | Continuous | CEO (alert recipient) |
  | Console-managed IdC | Manual review against `access_control.md §Console-Managed IAM` table | Quarterly | IT owner + CEO sign-off |
  | All IAM principals | Quarterly account inventory review | Quarterly | IT owner |

- **D-20-Dangling-Reference-Note:** Layer 3 cites `access_control.md §Access Review Cadence` for cadence/owner home. Full §Access Review Cadence authoring is deferred (see `<deferred-iam>`); D-26 mandates a thin stub now to resolve the reference.

### Org-Level Controls (Q4 — in-scope additions)

- **D-21:** Root MFA enforcement on all 3 accounts (`standard-deployment`, `standard-staging`, `standard-production`). **Per D-18 Path A interim posture (2026-05-07/08):** dual-device Authenticator-app TOTP — the developer's personal phone (primary) + second phone (backup) per account. Hardware MFA stored offline (D-18 strict) deferred to forward trigger per `<deferred-iam>` Q4. Loaded into Phase 02 close-out checklist (not deferred to a separate todo). V2 verification status 2026-05-08: primary MFA enabled on all 3 root accounts; backup MFA pending second-phone batch pass.

- **D-22:** Organization-wide CloudTrail with multi-region capture from mgmt + all workload accounts.
- **D-22-Bucket-Location:**
  - **Recommended:** dedicated Log Archive account.
  - **Acceptable interim (per staged-migrations memory):** mgmt account at MVP with same controls + forward trigger to migrate. Document interim posture in `access_control.md`.
  - **Bucket name:** `23-street-cloudtrail-orgtrail-<account-id>-<region>`
  - **Bucket namespace:** **Account Regional namespace** (per V1-derived sub-decision 2026-05-08 — bucket name uniqueness scoped to AWS account + region rather than legacy global namespace). Defends against bucket-sniping after future migration to dedicated Log Archive account. Only newer-tooling concern: confirm CDK + AWS SDK versions support this attribute (modern CDK does; verify before Plan 02-08).
  - **Bucket policy:** CloudTrail service principal write-only; deny everyone except cross-account audit role from mgmt
  - **KMS CMK:** in log archive account (or mgmt at MVP); `kms:Decrypt` granted only to cross-account audit role
- **D-22-Lifecycle:**
  | Parameter | Value |
  |---|---|
  | Day 0–90 storage | S3 Standard |
  | Day 91+ storage | S3 Glacier Deep Archive |
  | Expiration | 2,555 days (7 years) |
  | KMS CMK rotation | Annual automatic |
  | Object Lock | Compliance mode, 7-year retention |
  | Versioning | Enabled (required for Object Lock) |
  | MFA Delete | Enabled |
  | Block Public Access | Account + bucket level |
  | Log file integrity validation | Enabled on the trail |
- **D-22-Retention-Anchor:** 7 years matches `data_cloud.md §Retention Policy` "Security incident records | 7 years" floor (CloudTrail logs are substrate for incident reconstruction). Aligned with NYDFS §500.6 typical 5+ years and IRS 7-year recommendation for material records.
- **D-22-CloudTrail-Config:**
  | Parameter | Value | Anchor |
  |---|---|---|
  | Trail type | Organization trail | AWS canonical |
  | Multi-region | Enabled | Defense against region-pivot |
  | Management events | Read + Write | Standard baseline |
  | Data events | NOT enabled at MVP — forward trigger | Cost gate; PCI-DSS Req 10.2.1.1 at customer-data scope |
  | Insights events | NOT enabled at MVP — forward trigger | Cost gate |
  | SNS notification | Enabled to named topic | Foundation for alerting |
  | Log file validation | Enabled | NIST RS.AN-06 |
  | CloudWatch Logs integration | Disabled at MVP — forward trigger | Adds ingestion cost |
- **D-22-Compensating-Controls (no-data-events gap at MVP):**
  - AWS Config rules (free tier): S3 public access, encryption-at-rest violations
  - Account-level S3 Block Public Access
  - KMS CMK key policy
  - Quarterly CloudTrail summary review in CISO Agent quarterly cadence (closes part of CIS 8.11)
- **D-22-Cost-Ceiling:** a low monthly cost at MVP volumes. Cost review trigger at a set monthly threshold — indicates either data events were enabled without explicit decision OR account count / activity grew materially.

- **D-23:** AWS Organizations Service Control Policies (SCPs) at Org level.
- **D-23-Policies:**
  - Deny use of regions outside `us-east-1`
  - Deny IAM user creation in workload accounts (force IdC-only access)
  - Deny root user actions except billing
- **D-23-Rollout-Safety:** Deploy SCPs in audit-only / monitor mode first; observation gate per **pick V5B (event-based) → V5A (calendar) → V5C-deferred** (per user direction 2026-05-08):
  - **Stage 1 (active at MVP — V5B event-based):** Audit CloudTrail for `policyEvaluationDetails: { decision: "Deny" }` events across normal operations. Require zero deny-events AND at least one full `iam-stack.ts` deploy occurred during observation window AND ≥3-day calendar window since audit-mode deploy.
  - **Stage 2 (active after first full Phase 02 deployment — V5A calendar layered):** Add a calendar-trigger gate: ≥1 week observation in addition to event-based.
  - **Stage 3 (deferred — V5C checklist-based):** Full human-review checklist of every audit-mode SCP evaluation. Forward trigger: AWS infrastructure growth (workload account count >3 OR first BaaS account) deems full review necessary.
- **D-23-Enforcement-Mechanism:** Audit → enforce transition uses `StandardSCPEnforcer` permission set per V7B (NOT root, NOT IAM user) and is per-SCP staged per V7C. Self-lockout prevented by V7B's permission-set design + SCP exemption clauses (D-17b-SCP-Exemption-Pattern). Procedure detailed in D-28.
- **D-23-Anchors:** NYDFS §500.7, CIS 5.4. Distinct from D-19 IAM-policy-equivalents — SCPs apply at Org boundary and are unbypassable.

### SCP Enforcement Procedure (V7B + V7C — added 2026-05-08)

- **D-28:** SCP enforcement transition from audit-only → enforce uses the V7B+V7C procedure (StandardSCPEnforcer permission set + per-SCP staged rollout).

- **D-28-Per-SCP-Procedure:**
  1. Confirm V5B+V5A observation gate passed for THIS specific SCP (zero deny-events in CloudTrail; ≥3-day calendar window post-Plan-02-09; ≥1 full `iam-stack.ts` deploy occurred during window)
  2. Assign `StandardSCPEnforcer` to the developer (`CreateAccountAssignment` event in CloudTrail)
  3. Sign in via SSO using StandardSCPEnforcer (MFA per D-17b)
  4. **Sanity check:** confirm `StandardSCPEnforcer`'s session principal ARN matches the SCP's exemption clause (D-17b-SCP-Exemption-Pattern) before proceeding
  5. Flip the target SCP from audit to enforce mode (`UpdatePolicy` or `AttachPolicy` with enforce-mode statement)
  6. **Verify enforcement:** from a separate session signed in as `StandardInfraDeploy`, confirm denied actions are now denied; allowed actions still permitted
  7. Sign out of StandardSCPEnforcer session
  8. Revoke the StandardSCPEnforcer assignment (`DeleteAccountAssignment` event)
  9. Document the enforcement event in `incident_response.md §SCP Enforcement Log` (added section per D-27 expansion)
  10. Wait per V5B/V5A observation gate before flipping the next SCP (V7C staged rollout)

- **D-28-Failure-Recovery:** If SCP enforcement causes unexpected lockout despite V7B exemption design:
  1. Sign in as `standard-deployment` mgmt root with MFA (Posture A break-glass per D-18 Path A)
  2. Revert the SCP to audit mode (`UpdatePolicy` with audit-mode statement)
  3. Investigate the lockout (likely cause: exemption clause didn't match assumed-role ARN pattern)
  4. Fix the exemption clause in `org-stack.ts`; redeploy
  5. Repeat D-28-Per-SCP-Procedure once fixed

- **D-28-CloudTrail-Pattern:** The expected event sequence per enforcement is:
  1. `CreateAccountAssignment` (assume StandardSCPEnforcer)
  2. `AssumeRoleWithSAML` or similar (SSO sign-in)
  3. SCP modification events (`UpdatePolicy`, `AttachPolicy`, etc.) within ~5–10 min of assumption
  4. `DeleteAccountAssignment` (revoke) within 1-hour session window
  
  Deviation from this sequence (e.g., assignment without modification, or assignment without revocation) is alert-worthy per `<sla-brief>` Tier 1.

- **D-28-Anchors:** SOC 2 CC8.1 (change management — controlled rollout); SOC 2 CC6.x (access governance — named-user attribution); CIS 5.4; NYDFS §500.7.

- **D-28-Pre-bake-Cost:** ~3–4 hours upfront (StandardSCPEnforcer permission set design + SCP exemption clauses + lifecycle runbook authoring + audit-mode rehearsal). Per-enforcement event ~5–7 min (same as V7A operationally, slightly longer due to assignment/revocation steps).

### Legal Hold (Q4 — CloudTrail bucket)

- **D-24:** Per-object Legal Hold separate from retention period.
- **D-24-When:** Set programmatically on objects relevant to a specific incident (litigation, regulatory inquiry, ongoing investigation); persists indefinitely until removed.
- **D-24-Owner:** IT owner sets; CEO approves.
- **D-24-Documentation:** Hold tracked in `incident_response.md §Incident Register` with bucket ARN + object key prefix + reason + date set + date released.
- **D-24-Removal:** Requires CEO approval + documented rationale + legal counsel sign-off where applicable.
- **D-24-Anchor:** Satisfies `data_cloud.md §Retention Policy` legal-hold clause.

### Account Inventory (Q4)

- **D-25:** New file `.planning/infrastructure/account_inventory.md` is the single source of truth for: 3 accounts + bootstrap-created roles per workload (5×2=10) + console-managed permission sets + iam-stack.ts code-managed roles.
- **D-25-Quarterly-Review:** IT owner. Tied into `access_control.md §Access Review Cadence` (when authored).
- **D-25-Anchor:** CIS 5.1, NIST ID.AM-01 — closes the HIGH gap currently open.

### Documentation Authoring (in-scope deliverables — gap-closing)

- **D-26:** Author `access_control.md` with at minimum:
  - §MFA Requirements (TOTP/hardware-key allowlist; SMS denial; SIM-swap rationale)
  - §1Password Emergency Kit (offline hardware key recovery posture per D-18)
  - §Console-Managed IAM (per-artifact table per Q3 Deliverable 2 schema; populate StandardInfraDeploy entry)
  - §Access Review Cadence — **stub only** to resolve dangling reference from D-20 layer 3 (full authoring deferred per `<deferred-iam>`)
- **D-27:** Author `incident_response.md` with at minimum:
  - §Checklist B (recovery posture matching D-18)
  - §Severity Classification SLAs (referenced in D-22 hot-tier rationale)
  - §Incident Register (legal hold tracking per D-24)

</decisions-iam>

<canonical-refs-iam>
## Canonical References (IAM Extension)

**Downstream agents MUST read these before planning or implementing the IAM extension.**

### Compliance & Internal Policy

- `access_control.md` — **TO BE AUTHORED per D-26.** Anchors D-17, D-18, D-19, D-20, D-26. Sections: §MFA Requirements + §1Password Emergency Kit + §Console-Managed IAM + §Access Review Cadence stub.
- `incident_response.md` — **TO BE AUTHORED per D-27.** Anchors D-18, D-22, D-24, D-27. Sections: §Checklist B + §Severity Classification SLAs + §Incident Register.
- `data_cloud.md` §Retention Policy — Existing internal policy; locked the 7-year retention floor in D-22.
- `.planning/infrastructure/account_inventory.md` — **TO BE AUTHORED per D-25.** Cross-references all roles + permission sets + bootstrap artifacts.

### Existing Codebase Anchors

- `infra/lib/config/environments.ts` — Account IDs, region pinning, pipeline config (already wired)
- `infra/bin/infra.ts` — Stack composition; `iam-stack.ts` will be added here per D-19
- `infra/lib/stacks/security-stack.ts` — Pattern for new `iam-stack.ts` to follow (KMS CMK + outputs)
- `infra/lib/stacks/pipeline-stack.ts` — CodePipeline service role consumer; trust policy update target at "Phase 02 CI/CD activation" trigger

### External Compliance Frameworks (cited as anchors throughout decisions)

- **NY SHIELD** §899-bb(2)(c) — reasonableness scaling rationale for D-16 risk acceptance
- **PCI-DSS** Req 7 (least privilege), Req 10 (audit trails), Req 10.2.1.1 (data events at customer-data scope), Req 10.5.1 (90-day immediately-available)
- **GLBA Safeguards Rule** 16 CFR §314.4(c)(7) — data events trigger
- **NYDFS Cybersecurity** §500.4 (governance), §500.6 (audit trail), §500.7 (access privileges), §500.12 (MFA scope), §500.16 (BCDR)
- **CIS Controls v8** — 3.11 (encryption), 4.1 (config baseline), 5.1 (account inventory), 5.4 (separation), 8.2/8.5/8.9/8.11 (audit logs), 17.x (recovery)
- **NIST CSF 2.0** — ID.AM-01 (asset mgmt), PR.AA-03 (auth), PR.AA-05 (authorization), PR.IP-1 (config baseline), DE.AE-02/03 (event analysis), DE.CM-01/03/09 (continuous monitoring), RC.RP-01 (recovery), RS.AN-06 (integrity preservation)
- **CSA Cloud Controls Matrix** — STA-13 (audit), CEK-04/12 (cryptography), DCS-08 (data sovereignty), IAM-15 (authorization), LOG-01/03/10 (audit/security/protection), SEF-09 (secure repository), CCC-07 (baseline detection)

</canonical-refs-iam>

<execution-checklist-iam>
## Phase 02 IAM Close-Out Checklist (informs PLAN.md)

**Sequence-dependent.** Order matters because (a) CloudTrail role + bucket policy in `iam-stack.ts` depend on the org-trail bucket existing, (b) SCP enforcement must follow audit-mode observation, (c) `temp-dev-admin` deletion must follow SecurityStack canary verification (V4 4B). Updated 2026-05-08 to incorporate V1–V8 picks.

**Plan grouping** (per pick 3A — 6 plans, each batched into atomic step-at-a-time execution per memory feedback):

- **Plan 02-05:** Doc briefs (4 docs in CISO-Agent-ready brief format)
- **Plan 02-06:** Identity Center setup + dual-permission-set + root MFA Path A
- **Plan 02-07:** CDK bootstrap (mgmt fresh + workload additive --trust)
- **Plan 02-08:** Org-level provisioning (`org-stack.ts` SCPs audit-mode + `logging-stack.ts` org-trail bucket)
- **Plan 02-09:** `iam-stack.ts` deploy + AWS Config rule + V6 validations
- **Plan 02-10:** SCP enforcement (V7B+V7C) + canary + cleanup + final application-stack deploy

### 22-step sequence

1. **Plan 02-05:** Author `access_control.md` brief (§MFA Requirements + §1Password Emergency Kit + §Console-Managed IAM stub + §Access Review Cadence stub) per D-26
2. **Plan 02-05:** Author `incident_response.md` brief (§Checklist B + §Severity Classification SLAs incorporating `<sla-brief>` content + §Incident Register + §SCP Enforcement Log) per D-27
3. **Plan 02-05:** Author `data_cloud.md` brief — TO BE AUTHORED per V4 codebase verification (cited in D-22 retention anchor + D-24 legal-hold but doesn't exist; CISO Agent generates from brief)
4. **Plan 02-05:** Initialize `.planning/infrastructure/account_inventory.md` schema per D-25 (population happens in step 18)
5. **Plan 02-06:** Configure Identity Center via console: `StandardInfraDeploy` permission set (D-17 parameters) + `StandardSCPEnforcer` permission set (D-17b parameters; not yet assigned — on-demand only)
6. **Plan 02-06:** Verify SSO MFA on the developer for both permission sets (TOTP dual-device per V3); document verification in commit message (D-16 pre-bootstrap gate)
7. **Plan 02-06:** Provision dual-device Authenticator-app TOTP MFA on root of all 3 accounts per D-18 Path A. Primary phone-TOTP done 2026-05-07/08; **backup phone-TOTP MFA pass is an in-plan execution step** (V2 gate) — Plan 02-06 does not close until each of the 3 roots holds 2 MFA devices (`<account>-root-backup-secondphone`) and the V2 optional polish items (redundancy test, 1Password TOTP backup, app-entry naming) are complete. Per 2026-05-08 decision: V2 backup MFA was relocated from a pre-commit follow-up to this in-execution gate.
8. **Plan 02-08 pre-flight gate:** V5A throwaway-bucket Object Lock validation cycle (Compliance + 1-day). Cycle setup completed 2026-05-08 against `standard-deployment`; **expiry verification + bucket cleanup is an in-plan pre-flight gate** that blocks step 12 (`logging-stack.ts` deploy) — Plan 02-08 cannot deploy the production org-trail bucket until V5A formally closes (try-delete on the test bucket succeeds, then bucket destroyed). Per 2026-05-08 decision: V5A close was relocated from a pre-commit follow-up to this in-execution gate. The Compliance-mode enforcement that V5A validates is the same config Plan 02-08 step 12 applies to the production bucket.
9. **Plan 02-07:** CDK bootstrap mgmt account with `--trust=<mgmt-account-id>` (D-16; mgmt fresh per V4)
10. **Plan 02-07:** CDK bootstrap workload accounts (staging then production; additive `--trust` on existing v31 bootstrap per V4)
11. **Plan 02-08:** Deploy `org-stack.ts` (SCPs in audit mode with StandardSCPEnforcer exemption clauses per D-17b-SCP-Exemption-Pattern; per pick 1A)
12. **Plan 02-08:** Deploy `logging-stack.ts` (CloudTrail org-trail + S3 bucket with Account Regional namespace + Object Lock Compliance 7-yr + KMS CMK; per pick 2A)
13. **Plan 02-09:** **V6A unit test** for KMS key policy (4 required principals) runs at synth time; passes before deploy
14. **Plan 02-09:** Deploy `iam-stack.ts` with D-19 code-managed artifacts
15. **Plan 02-09:** **V6B post-deploy smoke test** — generate CloudTrail event → verify decryptable from cross-account audit role
16. **Plan 02-09:** Enable AWS Config rule `iam-policy-no-statements-with-admin-access` per workload account (D-20 layer 2)
17. **Plan 02-10:** SCP audit-mode observation per D-23-Rollout-Safety (V5B event-based; ≥3 days; ≥1 full `iam-stack.ts` deploy occurred during window; zero deny-events in CloudTrail)
18. **Plan 02-10:** SCP enforcement per D-28 V7B+V7C procedure (one SCP at a time, StandardSCPEnforcer-mediated assume → modify → revoke cycle)
19. **Plan 02-10:** Append §Console-Managed IAM section to `access_control.md` per D-19 (populate StandardInfraDeploy + StandardSCPEnforcer entries; reference IdC instance metadata)
20. **Plan 02-10:** Populate `account_inventory.md` (D-25): 3 accounts + 10 bootstrap roles (5 per workload × 2) + 2 console-managed permission sets + iam-stack code-managed roles + logging-stack roles + org-stack roles
21. **Plan 02-10:** Update `data_cloud.md §Data Inventory` to register CloudTrail log archive as Restricted-tier data asset
22. **Plan 02-10:** SecurityStack canary deploy via SSO-assumed → bootstrap deploy role chain (V4 4B end-to-end verification) → **CEO sign-off** on D-16 risk acceptance + D-18 Path A risk acceptance → Delete `temp-dev-admin` IAM user from `standard-deployment` → Final `cdk deploy` of remaining 5 application stacks (VPC / Database / Monitoring / EKS / Pipeline) per pick 6C → Log all forward triggers on Phase 02 / Standard Card launch readiness checklist → Phase 02 IAM extension complete

### V1–V8 verification status (as of 2026-05-08)

| V | Status | Notes |
|---|---|---|
| V1 | ✓ Complete | IdC enabled in mgmt; instance name `IDENTITY_CENTER_ALIAS`; identifiers captured |
| V2 | ✓ Primary done; backup pending | All 3 root accounts have personal-phone TOTP; second-phone backup deferred to follow-up batch |
| V3 | ✓ Strategy locked | TOTP confirmed; SSO MFA mirrors root dual-phone pattern |
| V4 | ✓ Complete | mgmt unbootstrapped; staging+production at v31 (additive --trust) |
| V5 | ✓ Strategy locked + setup running | V5A: throwaway bucket created 2026-05-08; 24-hour cycle running; tomorrow verify expiry + cleanup |
| V6 | ✓ Strategy locked | V6C: unit test (synth) + post-deploy smoke |
| V7 | ✓ Strategy locked | V7B+V7C: StandardSCPEnforcer + per-SCP staged rollout |
| V8 | ✓ Content captured in `<sla-brief>` | All 8 categories tiered MVP / pre-launch / SOC 2 readiness |

### In-execution verification gates (relocated 2026-05-08 from pre-commit follow-ups)

Per 2026-05-08 decision: neither V2 backup MFA nor V5A cleanup can reshape CONTEXT.md design (both verify well-documented AWS features). They were relocated from pre-commit follow-ups to in-execution gates inside the relevant plan steps. Tracked in Phase 02 todo under "Pre-`cdk deploy` Verification Gates" section.

- **Plan 02-06 close gate (V2):** Backup phone-TOTP MFA pass on all 3 roots; V2 optional polish (redundancy test, 1Password TOTP backup, Authenticator app entry naming)
- **Plan 02-08 step 12 pre-flight gate (V5A):** Verify delete-after-retention succeeds on the test bucket; cleanup; only then deploy production org-trail bucket
- **Plan 02-10 step 22 final-deploy gate:** All V2 + V5A items checked + CEO risk-acceptance sign-offs (D-16 + D-18 Path A) + SecurityStack canary verified before final `cdk deploy` of remaining 5 application stacks

</execution-checklist-iam>

<deferred-iam>
## Deferred to Later (IAM Extension Forward Triggers)

**33 named triggers** (5 Q1 + 6 Q2 + 7 Q3 + 9 Q4 + 6 V1–V8 additions). Each fires at a specific event — no calendar dates, no wishful "post-MVP" deferrals.

### Q1 — CDK deploy role pattern

| Item | Trigger | Why |
|---|---|---|
| Replace AdministratorAccess execution policy with custom-scoped managed policy | Standard Card launch / PCI-DSS scope determination | PCI-DSS Req 7 (least privilege) becomes load-bearing once cardholder data exists |
| Tighten `--trust` from `<mgmt-account-id>` to specific permission-set role ARN | Second deploy-capable human | Limits which mgmt principals can chain |
| Add CodePipeline's role ARN to bootstrap deploy-role trust policy | Phase 02 CI/CD activation | Already on existing pre-deploy blocker list |
| Conditional access on role assumption (device posture, source IP, MFA freshness) | Cloudflare WARP / Entra ID P1 evaluation | Zero-Trust direction; matches NYDFS §500.12 expanded MFA scope |
| Permission boundary on bootstrap roles | Series A close OR developer #2 hire | Prevents role privilege-escalating itself via CDK templates that include IAM resources |

### Q2 — SSO permission set granularity

| Item | Trigger | Why |
|---|---|---|
| Add `StandardDeveloperAccess` permission set (read-most, write-staging-only, no prod) | First developer hire (#2 deploy-capable human) | Boundary defined against real user/role; CIS 5.4 separation |
| Switch to group-based IdC assignment | 2+ humans hold any single permission set | Group abstraction earns its complexity at 2+ users |
| Add `StandardBillingViewer` permission set | Finance person / accountant gains named current need | Scoped per AWS-managed Billing policy; read-only |
| Add `StandardSecurityAudit` permission set (read-only, all accounts) | First external audit / SOC 2 readiness work begins | NYDFS §500.6 audit trail review; SOC 2 CC4.1 |
| Tighten `StandardInfraDeploy` from AdministratorAccess to custom managed policy | Standard Card launch / PCI-DSS scope determination | Same trigger as Q1 #1 — one decision closes both |
| Add `StandardBreakGlass` named permission set with conditional access (RequestedRegion + SourceIp) | Series A close OR Cloudflare WARP / Entra ID P1 close | Replaces root-account break-glass with instrumented emergency role |

### Q3 — IAM-in-CDK vs console

| Item | Trigger | Why |
|---|---|---|
| Migrate Identity Center permission sets to CDK L1 (CfnPermissionSet / CfnAssignment) | SOC 2 Type 2 readiness OR BaaS asks for IAM-as-code OR NYDFS §500.4 governance review OR 3+ permission sets exist | Console-drift cost crosses operational threshold; auditor "all IAM in code" line earns its complexity |
| AWS Config aggregation (org-level Config dashboard) | Series A close OR first developer hire | Detects drift across all accounts centrally; NIST DE.CM-09 |
| AccessAnalyzer org-level activation | Standard Card launch | Detects unintended cross-account access; CSA IAM-15 + NIST PR.AA-05 |
| Migrate `iam-stack.ts` to per-environment stacks with explicit cross-stack references | Workload account count >3 OR first BaaS-related account | Stack-coupling risk grows with account count; matches PCI-DSS Req 6.5.x change isolation |
| Add CDK Aspects for IAM policy validation (deny IAM resources without conditions, require tags) | First developer hire | Catches policy regression at PR time; CIS 4.1 + CSA CCC-07 |
| Designate IdC Delegated Administrator account | Dedicated security/identity account exists (Series A close OR 7-account Org expansion) | Off-loads IdC admin from billing-root; AWS Control Tower canonical pattern. Surfaced 2026-05-07 during V1 IdC enable check — left empty at MVP per this trigger. |
| Enable IdC Identity-Enhanced Sessions | First application-level policy that needs to key on individual IdC user identity (typical: cardholder-data S3 bucket policies post-Standard Card launch) | Enables NIST PR.AA-05 user-attributable authorization at object level. Surfaced 2026-05-07 during V1 IdC enable check — left disabled at MVP per this trigger. |

### Q4 — CloudTrail / scope

| Item | Trigger | Why |
|---|---|---|
| Migrate CloudTrail bucket to dedicated Log Archive account | Account count >3 OR Standard Card launch | AWS Control Tower canonical; CSA SEF-09 secure repository segregation |
| Enable CloudTrail data events for sensitive S3 buckets + Lambda | Standard Card launch (cardholder-data buckets exist) | PCI-DSS Req 10.2.1.1; GLBA Safeguards §314.4(c)(7) |
| Enable CloudTrail Insights events | Production scale (5+ employees with deploy access OR post-launch traffic) | Anomaly detection meaningful at volume |
| Cross-region replication of log archive bucket | Standard Card launch | Resilience floor for PCI-DSS / NYDFS §500.16 BCDR |
| Athena query layer over the org trail | First incident requiring multi-source correlation OR SOC 2 Type 2 readiness | NIST DE.AE-03 B3-eligible; CIS 8.9 centralization |
| CloudWatch Logs integration + alarms (root login, IAM policy changes, MFA disable) | First non-CEO/IDC_USER human with deploy access OR SOC 2 Type 2 readiness | NIST DE.CM-03 + CSA LOG-03 (currently B3-eligible) |
| Migrate to AWS Security Lake for centralized log analytics | Series A close OR BaaS partner ingestion requirement | Bridges SIEM gap (DE.CM-01 / DE.AE-02 B3-eligible rows) |
| Re-evaluate retention beyond 7 years | Standard Card launch + legal counsel review | Some FS frameworks require longer retention |
| Author full §Access Review Cadence section in `access_control.md` (beyond stub) | 2+ humans hold any single permission set OR SOC 2 readiness | Cadence ceremony earns its complexity at 2+ users |

### V1–V8 — additions from 2026-05-07/08 verification

| Item | Trigger | Why |
|---|---|---|
| Migrate root MFA from phone-TOTP (D-18 Path A) to hardware MFA stored offline (D-18 strict) | Standard Card launch / PCI-DSS scope determination OR Series A close | Path A risk acceptance was MVP-pragmatic; hardware MFA stored offline is the strict Posture A canonical posture. Hardware keys + procurement + per-account enrollment cost. Surfaced 2026-05-07 during V2. |
| Add calendar-trigger gate (V5A) to SCP audit-mode observation | After first full Phase 02 deployment confirms V5B event-based gate works | Layered defense — calendar AND event-based gates together. Per user direction 2026-05-08 — V5A activated post-first-deploy. |
| Activate full V5C checklist-based SCP audit review | Workload account count >3 OR first BaaS account added | Full human review of every audit-mode SCP evaluation. Forward trigger when AWS infrastructure growth deems it necessary. |
| Activate Tier 2 of `<sla-brief>` (Categories 5, 6 — Config integrity + IdC/IAM lifecycle) alerting | Standard Card launch readiness | Compensating-control protection (D-16 risk acceptance) + identity-lifecycle monitoring become load-bearing pre-launch |
| Activate Tier 3 of `<sla-brief>` (Categories 7, 8 — Console anomalies + cross-account AssumeRole patterns) alerting | SOC 2 Type 2 readiness OR launch traffic | Anomaly detection meaningful at volume; pre-bake SOC 2 narrative |
| Migrate from Account Regional namespace to dedicated Log Archive account bucket | Account count >3 OR Standard Card launch | Already in <deferred-iam> Q4; refined 2026-05-08 to note that Account Regional namespace at MVP is the bucket-naming bridge to the eventual Log Archive account migration. Account Regional namespace defends the bucket name from sniping during the migration window. |

</deferred-iam>

<sla-brief>
## V8 — Severity Classification SLA Brief (for `incident_response.md` authoring per D-27)

**Tiered activation:** monitoring + alerting on these event categories follows a phased rollout — MVP-now (Tier 1), Standard Card launch readiness (Tier 2), SOC 2 readiness (Tier 3). All categories documented now; alerting infrastructure activates per tier. CISO Agent generates the full §Severity Classification SLAs section from this content per Plan 02-05 brief format.

### Tier 1 — MVP-now (active immediately upon Plan 02-08 + 02-09 deploy)

**Category 1 — CloudTrail integrity (4 events)**
| Event | Severity | Notes |
|---|---|---|
| `StopLogging` on org-trail | P0 immediate | First move an attacker makes; assume compromise |
| `DeleteTrail` on org-trail | P0 immediate | Catastrophic for audit posture |
| `UpdateTrail` outside planned windows | P1 within 1 hour | Could indicate disabled features |
| `PutEventSelectors` outside planned windows | P1 within 1 hour | Trail scope changes |

**Category 2 — Org-trail S3 bucket integrity (5 events)**
| Event | Severity | Notes |
|---|---|---|
| `DeleteBucket` on org-trail bucket | P0 immediate | Object Lock prevents but attempt itself signals compromise |
| `PutBucketVersioning` (suspending) | P0 immediate | Versioning required for Object Lock |
| `PutObjectLockConfiguration` post-Plan-02-08 | P0 immediate | Object Lock is permanent; attempts indicate tampering |
| `PutBucketPolicy` outside planned windows | P1 within 1 hour | Bucket policy can break audit-role access |
| `PutBucketEncryption` outside planned windows | P1 within 1 hour | Encryption changes can silently break trail delivery |

**Category 3 — KMS lifecycle on org-trail CMK (5 events)**
| Event | Severity | Notes |
|---|---|---|
| `DisableKey` on org-trail CMK | P0 immediate | Silently breaks new event encryption |
| `ScheduleKeyDeletion` | P0 immediate | Catastrophic on audit-substrate key |
| `CancelKeyDeletion` | P1 reactive review | Recovery action — investigate what was being recovered |
| `PutKeyPolicy` outside planned windows | P1 within 1 hour | Can revoke decrypt access from cross-account audit role |
| `EnableKeyRotation` / `DisableKeyRotation` outside planned windows | P2 review | D-22 mandates annual rotation enabled |

**Category 4 — Org-management critical (5 events)**
| Event | Severity | Notes |
|---|---|---|
| `LeaveOrganization` | P0 immediate | Bypasses ALL SCPs and Org-trail capture; catastrophic |
| `CloseAccount` | P0 unless planned | Severs trust; rare deliberate decommissioning only |
| `MoveAccount` between OUs | P1 outside planned re-architecting | OU placement determines SCP scope |
| `CreateAccount` | P1 outside planned account additions | New accounts need to be tracked |
| `EnableAWSServiceAccess` / `DisableAWSServiceAccess` | P1 outside planned changes | Trusted access grants Org-wide service permissions |

**Plus root + StandardSCPEnforcer expected events:**
- Root login during Plan 02-06 MFA enrollment (3 events total during phase close-out; expected, NOT alert-worthy)
- Root login during quarterly break-glass test (~4×/year per account; expected)
- Root login during emergency recovery (rare, exceptional; alert-worthy outside documented incident)
- `StandardSCPEnforcer` assume → modify SCP → revoke pattern per D-28 (per SCP enforcement; expected sequence; deviation is alert-worthy per D-17b-Pattern-Recognition)

### Tier 2 — Standard Card launch readiness activation

**Category 5 — AWS Config integrity (3 events)**
| Event | Severity | Notes |
|---|---|---|
| `StopConfigurationRecorder` | P0 immediate | Removes the D-16 compensating control |
| `DeleteConfigRule` (specifically `iam-policy-no-statements-with-admin-access`) | P0 immediate | Same — D-16 risk acceptance commitment |
| `PutEvaluations` non-compliance findings | P1 review per finding | IAM drift signal per D-20 layer 2 |

**Category 6 — IdC + IAM lifecycle (6 events)**
| Event | Severity | Notes |
|---|---|---|
| `CreatePermissionSet` (any in IdC) outside planned creation | P1 within 4 hours | New permission sets = new access surface |
| `DeletePermissionSet` outside planned retirement | P1 within 4 hours | Can orphan account assignments |
| `CreateAccountAssignment` outside planned (StandardSCPEnforcer use is exempt) | P1 within 4 hours | Could grant unintended access |
| `DeleteAccountAssignment` outside planned (StandardSCPEnforcer revocation is exempt) | P1 within 4 hours | Could remove legitimate access |
| `EnableMFADevice` / `DeactivateMFADevice` (root) outside planned | P1 within 1 hour | Root MFA changes are exceptional events |
| `CreateUser` (IAM, not IdC) | P0 immediate | IdC-only model violation post-Plan-02-08 SCP enforcement |

### Tier 3 — SOC 2 readiness activation

**Category 7 — Console login anomalies (4 events)**
| Event | Severity | Notes |
|---|---|---|
| `ConsoleLogin` failures ≥3 in 5min from same source | P1 within 1 hour | Brute-force / credential-stuffing signal |
| `ConsoleLogin` from new geolocation | P2 review | Anomaly indicates compromised credentials or travel |
| `ConsoleLogin` outside business hours | P3 review pattern | Lower-priority pattern tracking |
| `ConsoleLogin` with MFA failure | P1 within 1 hour | Password-known-but-MFA-failed = credential theft signal |

**Category 8 — Cross-account AssumeRole patterns (4 events)**
| Event | Severity | Notes |
|---|---|---|
| `AssumeRole` to `OrganizationAccountAccessRole` (mgmt → workload) outside Switch Role usage | P2 review | Volume + pattern tracking |
| `AssumeRole` to bootstrap deploy role outside `cdk deploy` events | P1 within 4 hours | Deploy role usage outside CDK is anomalous |
| `AssumeRole` failures (denied) volume spikes | P1 pattern alert | Many failures from one source = potential probing |
| `AssumeRoleWithSAML` (IdC) outside expected sources | P1 within 4 hours | SAML assertions outside expected sources are credential-issue signals |

</sla-brief>

<gaps-flagged>
## Gaps Flagged During Discussion (resolution embedded above)

1. **Dangling §Access Review Cadence reference** — D-20 layer 3 cites a section deferred for full authoring. Resolved by D-26 stub mandate.
2. **`access_control.md` and `incident_response.md` non-existence** — both repeatedly cited; resolved as explicit deliverables D-26 + D-27.
3. **`account_inventory.md` location** — resolved to `.planning/infrastructure/account_inventory.md` per D-25.
4. **Naming inconsistency** (a first name vs "The developer") — resolved to titles-only convention; the CEO by title, individual engineer = the developer.
5. **SCP rollout self-lockout risk** — resolved by three layered mechanisms: D-23 audit-only observation period before enforcement (V5B event-based + V5A calendar gates), D-17b SCP exemption clauses for the StandardSCPEnforcer principal, and D-28 V7B+V7C enforcement procedure (assume → modify → revoke lifecycle from a permission set that's exempt from the SCPs being enforced).
6. **CloudTrail retention floor mis-framed** in framing question (5y vs project's actual 7y `data_cloud.md` floor) — resolved to 7y per D-22 retention anchor.
7. **CloudFormation execution policy blast radius** — resolved as explicit risk acceptance with CEO sign-off requirement (D-16) + 3 compensating controls (MFA-required SSO, per-workload CloudTrail, account-inventory registration of bootstrap roles).
8. **Dedicated Log Archive account vs mgmt-account-bucket-at-MVP** — resolved as interim mgmt-bucket acceptable + forward trigger (D-22 + Q4 forward triggers).

### Surfaced during V1–V8 verification (2026-05-07/08)

9. **`data_cloud.md` non-existence** — cited 4× as anchor (D-22 retention floor, D-24 legal-hold, D-22-Compensating-Controls, D-25 quarterly review tie-in) but verified non-existent in repo. Resolved as 4th doc to author per D-26+D-27 expansion (added to Plan 02-05 brief list as separate brief). CISO Agent generates from brief.
10. **`compliance/aicpa_soc2.md` and `compliance/nist.md` non-existence** — cited in Q3 forward-trigger rationale ("SOC 2 Type 2 readiness per COMPLY-V2-13") but no `compliance/` directory exists in repo. Treated as forward-trigger references — not authored at MVP, not blocking. CISO Agent may surface authoring requirement at the SOC 2 readiness trigger.
11. **Permission set naming inconsistency (`23-street*` vs `Standard*`)** — resolved 2026-05-07: AWS account naming uses `standard-` prefix (`standard-deployment`, `standard-staging`, `standard-production`); IdC instance named `IDENTITY_CENTER_ALIAS`; permission sets renamed `Standard*` (StandardInfraDeploy, StandardSCPEnforcer, plus future-trigger StandardDeveloperAccess / StandardBillingViewer / StandardSecurityAudit / StandardBreakGlass). "23-street" remains the project codename in CDK stack names + repo (23-street-staging-Vpc, etc.).
12. **D-18 Path A deviation from D-18-strict** — phone-TOTP at MVP deviates from "hardware MFA stored offline" per V2 Path A pick. Explicit risk acceptance + 6 compensating controls + forward trigger captured in revised D-18.
13. **IdC Identity Center prerequisites surfaced 2026-05-07** — (a) Instance Name ("IDENTITY_CENTER_ALIAS"; minor traceability decision), (b) Delegated administrator (deferred + forward trigger), (c) Identity-enhanced sessions (deferred + forward trigger).
14. **AWS S3 Bucket Namespace decision** — newer AWS feature surfaced during V5A: production org-trail bucket should use Account Regional namespace per D-22-Bucket-Location update (defends bucket name from sniping post-Log-Archive-migration). Throwaway test bucket used Global namespace (default; doesn't matter for 24-hour test).
15. **CDK bootstrap state asymmetry** — V4 confirmed: mgmt unbootstrapped (no CDKToolkit) but workloads at v31 (additive `--trust` safe). Plan 02-07 reflects this asymmetry — fresh bootstrap mgmt + additive workload bootstrap.
16. **Phase 1 mgmt-account artifacts** — V4 surfaced `standard-waitlist` (UPDATE_COMPLETE) + `aws-sam-cli-managed-default` (CREATE_COMPLETE) in mgmt account. Phase 1 waitlist Lambda artifacts; tangential to Phase 02 IAM work. Flagged for awareness; do not touch.
17. **Object Lock + Versioning + delete-marker behavior** — V5A Step 6 surface: "delete" of an object in a Versioning-enabled bucket creates a delete marker, not a permanent deletion. Object Lock prevents version deletion (the actual lock test) but allows delete marker creation. Documented in V5A retry walkthrough; relevant for any future Object Lock testing.

</gaps-flagged>

---

_Phase: 02-monorepo-infrastructure_
_Original context gathered: 2026-03-24_
_IAM extension gathered: 2026-05-06 (discuss-phase) → 2026-05-07/08 (V1–V8 verification additions: Path A interim posture, StandardSCPEnforcer permission set, V7B+V7C SCP enforcement procedure, V8 SLA brief, 6 new forward triggers)_
