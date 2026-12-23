[Showcase](../README.md) › [Cloud platform](README.md) › **How it's built**

[Overview](README.md) · [Code](code/) · **How it's built** · [Planning: the agentic workflow's phase docs](PLANNING.md)

# Cloud platform: how it's built

## How the app is put together

`infra/bin/infra.ts` is the CDK app. It reads one context value, `env` (`mgmt`, `staging` or
`production`; staging by default), loads that environment's settings from
`infra/lib/config/environments.ts`, and builds the matching stacks:

| Environment | Account | Stacks |
|---|---|---|
| `mgmt` | The AWS Organization's management account | Org, Logging, IAM |
| `staging` | Staging workload | VPC, Security, Database, Monitoring, EKS, Pipeline |
| `production` | Production workload | The same six, plus the marketing website |

- **One settings file.** Every size, name and id per environment lives in `environments.ts`, so
  the stacks hold no environment-specific values. Each size carries a note on its cost and its
  next upgrade (Tier 1a for MVP development, Tier 2 for a beta, Tier 3 for launch). The run-cost
  model behind those notes (not in this copy) priced five scale tiers with per-user unit economics;
  the code configures Tier 1a and names Tiers 2 and 3.
- **Stacks pass resources, not names.** The database stack receives the VPC and the KMS key as
  objects; the CDK turns them into CloudFormation exports and imports.
- **Tags.** Every resource is tagged with the project, the environment and `ManagedBy: CDK`. A
  `skipTags` context flag turns tagging off for `cdk import` runs, because CloudFormation rejects
  tag changes inside an import.
- **Compliance anchors.** Comments tie controls to the frameworks they answer: NYDFS Part 500,
  the CIS Controls, NIST CSF, the CSA Cloud Controls Matrix and PCI DSS.

## The management account

**Org stack** (`org-stack.ts`): AWS Organizations
- A **Tools OU** for internal tools, set up to hold the account of
  [TeamSync](../teamsync/README.md), the team visibility dashboard.
- Three **service control policies** on the staging and production accounts: deny any region
  but us-east-1, deny creating IAM users (people sign in through IAM Identity Center only), and
  deny the root user everything except billing.
- **Audit, then enforce, one at a time.** Each policy has its own mode in the settings. In audit
  mode its effect is `Allow` (a no-op); in enforce mode, `Deny`. All three started in audit and
  were flipped one by one, each in its own change.
- **One way to flip them.** Each flip was made through one SSO permission set,
  `StandardSCPEnforcer`, assigned for one change and revoked after. Every policy also exempts that
  permission set's sessions in the workload accounts, so a policy can't lock out the account work
  done under it. (Service control policies never apply to the management account, where the
  policies themselves are changed.)

**Logging stack** (`logging-stack.ts`): CloudTrail, S3, KMS and SNS
- An **organization trail** across every account and region: management events (read and
  write), global service events and log file validation.
- The **log bucket** uses S3 Object Lock in compliance mode for 2,555 days (7 years), so no one,
  including the root user, can delete or change a log in that time. Versioning is on, public
  access is blocked, TLS is required, and logs move to Glacier Deep Archive after 91 days. MFA
  Delete is applied with the AWS CLI after the deploy, since CloudFormation can't set it.
- A **customer-managed KMS key**, rotated yearly, encrypts the bucket and the SNS topic. Its
  policy names exactly four principals: CloudTrail (only for this account), the cross-account
  audit role, the account root and the CDK deploy role.
- **Deploy order.** KMS rejects a key policy that names a role that doesn't exist yet, so the
  audit role's statement is added only once its ARN is set in the settings. The first deploy ran
  without it, and the logging stack was redeployed after the IAM stack created the role.

**IAM stack** (`iam-stack.ts`): IAM, IAM Identity Center and AWS Config
- **Key-policy check.** While building, the stack reads the logging key's policy and stops the
  synth if it doesn't have exactly the four expected named statements. A unit test also checks
  the count, but someone could edit the test; this check runs on every synth, diff and deploy. A
  `skipKeyPolicyCheck` flag exists for the one bootstrap deploy.
- **Cross-account audit role:** read-only (`ReadOnlyAccess` and `SecurityAudit`), assumable from
  the management account only with MFA, for 1-hour sessions, and allowed to decrypt and read the
  trail.
- **MFA-required policy:** a reusable managed policy that denies everything except setting up MFA
  until the session has MFA.
- **CloudTrail service role,** named, so drift on it shows up.
- **Three IAM policies that mirror the service control policies,** as a second layer while the
  SCPs were in audit mode.
- **The `StandardSCPEnforcer` permission set:** a 1-hour session that may only manage organization
  policies (attach, detach, update, and enable or disable a policy type), plus the read access the
  console needs. It has no standing
  assignments: each flip assigns it, makes the change and revokes it. It was created in the
  console first and brought under CDK management with `cdk import`, which kept its id so the
  exemption pattern never broke.
- **AWS Config rule** `iam-policy-no-statements-with-admin-access`, which flags any IAM policy that
  grants full admin access.

## The staging and production accounts

**VPC stack** (`vpc-stack.ts`): EC2 networking
- A /16 VPC over three availability zones with three /24 subnet tiers: public (load balancers and
  the NAT gateway), private-app (EKS nodes, outbound through NAT) and private-data (the database
  and Redis, with no internet route at all).
- One NAT gateway at Tier 1a (two at launch, for multi-zone outbound).
- VPC flow logs for all traffic to CloudWatch Logs.
- The default security group has its rules removed, so anything launched without its own
  security group can't send or receive traffic.

**Security stack** (`security-stack.ts`): KMS
- One customer-managed key per environment for data at rest, with yearly rotation. Production
  keeps the key if the stack is deleted; staging removes it.

**Database stack** (`database-stack.ts`): Aurora, ElastiCache and Secrets Manager
- **Credentials** are generated by Secrets Manager (32 characters) under
  `standard/<env>/database/credentials`, encrypted with the environment's key. No password
  appears in code or templates.
- **Aurora PostgreSQL 16.4**, Serverless v2 from 0.5 to 2 capacity units at Tier 1a, in the
  private-data subnets with storage encrypted by the environment's key. Connections must use TLS
  (`rds.force_ssl`), and the PostgreSQL log goes to CloudWatch Logs. In production the cluster
  has deletion protection and is kept if the stack is deleted. The launch setting switches to
  provisioned `db.r5.large` instances with a reader in a second zone.
- **Redis** (ElastiCache) in the same subnets, as a replication group so it can be encrypted at
  rest with the environment's key as well as in transit, behind an AUTH token that Secrets
  Manager generates (`standard/<env>/redis/auth-token`).
- **Security groups** let in only PostgreSQL (5432) and Redis (6379) traffic from the private-app
  subnets, where the EKS nodes run, and allow no outbound traffic.

**Monitoring stack** (`monitoring-stack.ts`): CloudWatch Logs and WAF
- The API's log group, `/standard/<env>/api`, kept for a year in production and a week in
  staging.
- A regional **WAF web ACL** with three AWS managed rule groups (common OWASP rules, known bad
  inputs and SQL injection) and a rate limit of 100 requests per 5 minutes per IP, each with its
  own CloudWatch metric. The API's ingress attaches it to the load balancer.

**EKS stack** (`eks-stack.ts`): EKS, ECR and IAM
- An **ECR repository** for the API image, scanning every image on push and keeping the last 10.
- An **EKS 1.31 cluster** with a private API endpoint only, control-plane logging (API, audit,
  authenticator and scheduler), and Kubernetes secrets envelope-encrypted with the environment's
  KMS key.
- **The VPC CNI as a managed add-on** with its network policy agent turned on, so the namespace's
  NetworkPolicies are enforced.
- **One managed node group** in the private-app subnets (one `t3.medium` at Tier 1a, up to two;
  three `m5.large`, up to six, at launch).
- **IRSA:** a Kubernetes service account, `23-street-api`, bound to an IAM role, so the API's pods
  get their own AWS permissions (here, read access to their ECR repository) without node-wide
  credentials. The nodes pull images with the node group's own read-only ECR access.
- **Namespace first.** The stack creates the `23-street` namespace before the service account. The
  first staging deploy rolled back because the service account was applied before its namespace
  existed; the fix adds the namespace and an explicit dependency.

**Pipeline stack** (`pipeline-stack.ts`, written, never deployed): CodePipeline, CodeBuild and CodeStar Connections
- **Checks before anything deploys.** The stack throws at synth if the GitHub owner, repository
  or connection id is missing, or if production has no approval email, so a half-filled config
  never reaches CloudFormation.
- **Source:** the GitHub repository through a CodeStar connection.
- **Build:** a privileged CodeBuild project runs lint, type-check and unit tests across the
  monorepo, builds the API's Docker image and pushes it to ECR tagged with the commit SHA and
  `latest`.
- **Approval:** production adds a manual approval stage that emails the approvers through a
  KMS-encrypted SNS topic; staging runs on every push.

**Website stack** (`website-stack.ts`, production only): CloudFront, S3, Route 53, ACM and
CloudFront Functions. It moved the [marketing website](../marketing-website/README.md) from its
previous web host to AWS, and served the company's site until the site was replaced:
- **Private bucket, served through CloudFront** with origin access control. Versioned, with old
  versions expiring after 90 days for cheap rollbacks.
- **Certificate** for the apex and `www`, validated through DNS in the same hosted zone.
- **Caching.** A custom cache policy with a zero default TTL, so the origin's headers decide, and
  a CloudFront Function that sets the browser's `Cache-Control` per file type: hashed JS, CSS and fonts cached for a year,
  images for 30 days, HTML revalidated on every visit.
- **Redirect.** A second CloudFront Function sends `www` to the apex with a 301, keeping the path
  and query string, before any request reaches S3.
- **Security headers:** HSTS for two years with preload, `nosniff`, `SAMEORIGIN` framing and a
  strict referrer policy. HTTP/2 and HTTP/3, TLS 1.2 or newer.
- **Single-page app routing:** S3's 403 and 404 answers become `index.html` with a 200.
- **Upload with the deploy.** A bucket deployment uploads the site's build, removes stale files
  and invalidates `index.html` on every deploy.
- **Email DNS carried over.** The hosted zone recreates the company's Microsoft 365 records (MX,
  SPF, verification, DMARC, Autodiscover, the Teams federation SRV record) with two fixes: SPF now
  names Microsoft's servers instead of the old host's, and DKIM records were added for the first
  time.
- **Cutover outputs:** the CloudFront hostname to test the site before switching nameservers, and
  the four nameservers to paste at the registrar.

## The Kubernetes manifests (`k8s/`)

A Kustomize base and two overlays for the card API on EKS:

| File | What it sets |
|---|---|
| `base/namespace.yaml` | The `23-street` namespace |
| `base/configmap.yaml` | `NODE_ENV`, `PORT` (3000), the app version and the log level |
| `base/deployment.yaml` | Two replicas under the `23-street-api` service account (the IRSA account from the EKS stack); runs as a non-root user with a read-only root filesystem, no privilege escalation, every Linux capability dropped and the default seccomp profile; liveness and readiness probes on `/health`; `DATABASE_URL` from a Kubernetes secret; CPU and memory requests and limits |
| `base/service.yaml` | A cluster-internal service, port 80 to the container's 3000 |
| `base/ingress.yaml` | An internet-facing Application Load Balancer (through the AWS Load Balancer Controller) with IP targets and a `/health` health check; HTTPS only, with port 80 redirecting to 443 and TLS 1.2 or newer |
| `base/networkpolicy.yaml` | Deny all traffic in the namespace by default; the API pods accept traffic on 3000 only from inside the VPC, where the load balancer's IP targets come from, and may reach only DNS, Aurora, Redis and HTTPS outside the VPC (never the node's metadata endpoint) |
| `base/kustomization.yaml` | Puts it all in the namespace and labels it as managed by Argo CD |
| `overlays/staging/` | 1 replica, `NODE_ENV=staging`, debug logging, the staging image, and the staging certificate and WAF on the load balancer |
| `overlays/production/` | 3 replicas, more memory (512 MiB requested, 1 GiB limit), the production image, certificate and WAF |

The image names and the certificate and WAF ARNs carry placeholders (`ACCOUNT_ID`,
`STAGING_ACCOUNT_ID`, `PROD_ACCOUNT_ID`, `CERTIFICATE_ID`, `WEB_ACL_ID`).

## Not finished when the work stopped

The code shows where the platform was heading when development paused:
- **Nothing ran in production.** The pipeline stacks were never deployed, the Kubernetes manifests
  were never applied (the card API was never deployed to the clusters), and the deployed workload
  stacks were torn down in May 2026.
- **Delivery to the cluster.** The pipeline would build and push images but has no deploy stage. The
  plan was for the build to write the new image tag into the overlay and for Argo CD to roll it
  out; that step is a `TODO` in the build spec, and nothing here installs Argo CD.
- **Load balancer.** The ingress needs the AWS Load Balancer Controller, which the EKS stack
  doesn't install yet, and the overlays carry placeholder certificate and WAF ARNs.
- **Names.** When the AWS resource names moved to the `Standard-*` prefix, the ECR repositories
  became `standard-api-<env>`; the overlays still use the platform's internal name,
  `23-street-api-<env>`.
- **Secrets.** The deployment reads `DATABASE_URL` from a Kubernetes secret that nothing here
  creates yet; the credentials themselves are in Secrets Manager.

## Tech stack and how each piece is used

| Piece | Use |
|---|---|
| AWS CDK v2 (aws-cdk-lib 2.279), TypeScript 5.7 | The infrastructure: 10 stack classes, one settings file, 16 stacks across 3 environments |
| CDK CLI 2.1150, ts-node | `cdk synth` runs the TypeScript app directly and writes the CloudFormation templates |
| `@aws-cdk/lambda-layer-kubectl-v31` | The kubectl layer the EKS construct uses to apply Kubernetes manifests from CloudFormation |
| Jest, ts-jest, `aws-cdk-lib/assertions` | 30 tests that build stacks in memory and assert on their templates |
| Kustomize | The Kubernetes base and the per-environment overlays |
| AWS services | Organizations, IAM, IAM Identity Center, AWS Config, CloudTrail, S3, KMS, SNS, VPC, Aurora PostgreSQL, ElastiCache, Secrets Manager, CloudWatch Logs, WAF, EKS, ECR, CodePipeline, CodeBuild, CodeStar Connections, CloudFront, Route 53, ACM |

## Tests

30 Jest tests in 3 files under `infra/test/`. Each builds stacks in an in-memory CDK app and
checks the synthesized template with the CDK's assertion library.

| File | Stack | What's tested |
|---|---|---|
| `stacks.test.ts` | VPC, Security, Database, Monitoring, EKS | The VPC's CIDR, KMS key rotation, the database secret's name, the API log group, the WAF, the ECR repository and the EKS cluster (7 tests) |
| | Org | Exactly three policies; the enforcer exemption in each; flipping one policy to enforce changes only that policy; audit mode keeps every effect at `Allow` (4 tests) |
| | Logging | The trail's organization, multi-region and validation settings; Object Lock, versioning and public-access block; the key policy with three statements before the audit role exists and four after; the Deep Archive lifecycle (5 tests) |
| | IAM | The exported audit role ARN; the three mirror policies; the MFA condition on the audit role; the Config rule; the permission set's session length and two-statement policy (5 tests) |
| `iam-stack-key-policy.test.ts` | IAM | The key-policy check: a correct key policy has exactly four named statements, and a stripped policy makes the stack throw (2 tests) |
| `security.test.ts` | VPC, Database, EKS, Pipeline | The security model below: the default security group stripped; database and Redis reachable only from the private-app subnets; Aurora TLS and log export; production deletion protection; Redis encryption and its AUTH token; the EKS audit log, secrets encryption and network policy add-on; the encrypted approval topic (7 tests) |

The stacks get placeholder accounts, so the tests need no AWS access. `npm test` runs them; the
start scripts and the GitHub Actions smoke test run them on Windows, macOS and Linux.

## Security model

What the platform protects, how, and what is left open on purpose, as designed: the workload
stacks ran only briefly, and the pipeline and the Kubernetes workload never ran (see "Not finished"
above). Most controls below can be read in `infra/cdk.out/` after the start script runs, and most
of those are locked in by `security.test.ts`; the Kubernetes ones are in `k8s/`, and the
account-level ones (Identity Center MFA, MFA Delete on the log bucket, the CDK bootstrap roles and
one Config rule) were set outside this code.

**Accounts and people**
- Three accounts: management (the organization, its logs and IAM), staging and production.
  Workloads never run in the management account.
- No IAM users. People sign in through IAM Identity Center with MFA; a service control policy
  denies creating IAM users or login profiles in the workload accounts, and another denies the
  root user everything except billing.
- The cross-account audit role is read-only (`ReadOnlyAccess` and `SecurityAudit`), needs MFA and
  lasts an hour. Deploys reach staging and production through the CDK bootstrap roles, which
  trust only the management account.
- Each change to a service control policy was made through the `StandardSCPEnforcer` permission
  set, assigned for one change and revoked after, with a 1-hour session.

**Least privilege**
- The `Allow` statements on `*` resources in the synthesized templates are these:
  - `ecr:GetAuthorizationToken` for the EKS nodes and the pipeline, which AWS defines only on `*`;
  - the CDK's EKS cluster-creation role: EC2 `Describe*` calls, `iam:GetRole`,
    `iam:ListAttachedRolePolicies`, `iam:CreateServiceLinkedRole` and managing the cluster's OIDC
    provider;
  - the CDK log-retention helper's `logs:PutRetentionPolicy` and `logs:DeleteRetentionPolicy`;
  - the `StandardSCPEnforcer` permission set's organization-policy actions (above);
  - the KMS key policies, where `*` means the key itself.

  Every other grant names its resource (the ECR repository, the log bucket, the KMS keys).
- The API's pods get their own AWS access through IRSA, scoped to read access to their ECR
  repository, without node-wide credentials; the network policy also blocks the node's metadata
  endpoint.
- Deny statements on `*` are deliberate: the service control policies and their IAM mirrors.
- The CloudFormation execution role that CDK bootstrap creates keeps `AdministratorAccess`, the
  CDK default. That was a recorded risk acceptance, with an AWS Config rule that flags any other
  policy granting full admin access.

**Network**
- Nothing listens on the internet except the load balancer (HTTPS; port 80 only redirects) and
  CloudFront. No security group in any template allows `0.0.0.0/0` in.
- The database and Redis sit in subnets with no route to the internet, and accept only their own
  port from the private-app subnets. The default security group has no rules.
- The EKS API endpoint is private. In the cluster, every pod in the API's namespace is denied by
  default and the API pod is allowed only what it needs.

**Encryption**
- At rest: Aurora, the database and Redis secrets, Redis, the CloudTrail bucket and its SNS topic
  use customer-managed KMS keys with yearly rotation; Kubernetes secrets are envelope-encrypted
  with the environment's key; the pipeline's artifact bucket and approval topic use KMS; the
  website bucket uses S3-managed keys.
- In transit: every bucket policy denies requests without TLS; Aurora refuses connections without
  TLS; Redis requires TLS and an AUTH token; the load balancer serves HTTPS only (TLS 1.2 or
  newer); CloudFront redirects HTTP to HTTPS with TLS 1.2 or newer and HSTS.

**Secrets**
- The database password and the Redis AUTH token are generated by Secrets Manager and encrypted
  with the environment's key. CloudFormation reads them at deploy time, so no secret appears in
  code, config or a template. The pipeline's environment variables are not secrets (the image
  repository, account and region).
- There are no default credentials anywhere; the only credentials are generated.

**Logging and audit**
- An organization-wide CloudTrail across every account and region, with log file validation,
  kept for 7 years under S3 Object Lock in compliance mode (no one can delete or change a log,
  root included).
- VPC flow logs, the EKS control-plane logs (including the Kubernetes audit log), the Aurora
  PostgreSQL log, the API's log group and the WAF's metrics.

**Kubernetes workload**
- The API's pods are set to run as a non-root user, with a read-only root filesystem, no privilege escalation,
  every capability dropped and the default seccomp profile. No privileged containers and no
  host paths; every container has CPU and memory limits.

**Deliberate choices and known gaps**
- **The CodeBuild project is privileged,** because building a Docker image inside CodeBuild needs
  it. It runs only the repository's own build.
- **Images are pulled by the `latest` tag** until the pipeline's tag-bump step is built (see
  above); pinning by commit SHA was the plan.
- **Not configured yet:** automatic rotation of the database password, WAF request logging,
  CloudFront access logs and the Load Balancer Controller itself. The certificate and WAF ARNs in
  the overlays are placeholders.
- **`npm audit`:** no known vulnerabilities at any level, as of 2026-12-23.
- This copy only synthesizes templates; nothing in it talks to AWS.

## What's in `code/`

| Path | What it is |
|---|---|
| `infra/bin/infra.ts` | The CDK app: picks the environment and wires the stacks together |
| `infra/lib/config/environments.ts` | Every per-environment setting (placeholder ids in this copy) |
| `infra/lib/stacks/` | The 10 stack classes |
| `infra/test/` | The Jest tests |
| `infra/scripts/summary.mjs` | Prints the stacks and resource counts after `npm run synth:all` |
| `infra/cdk.json`, `infra/cdk.context.json` | CDK settings, and the stubbed availability-zone lookups for the placeholder accounts |
| `k8s/` | The Kustomize base and overlays |
| `start.cmd`, `start.sh` | Install, test and synthesize |

---

**Related:** [Card API](../card-api/README.md) (built to host it) · [Marketing website](../marketing-website/README.md) (its website stack)

[Showcase](../README.md) › [Cloud platform](README.md) › **How it's built**
