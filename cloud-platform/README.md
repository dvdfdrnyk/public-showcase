[Showcase](../README.md) › **Cloud platform**

Overview · [Code](code/) · [How it's built: the technical deep dive](PROJECT-DETAILS.md) · [Planning: the agentic workflow's phase docs](PLANNING.md)

# Cloud platform

The AWS infrastructure behind the Standard Card, 23 Street's portfolio-backed credit card, written
as code with the AWS CDK in TypeScript. One app defines 16 CloudFormation stacks across three AWS
accounts (15 for the platform, plus the marketing website's stack):

- **Management account:** the AWS Organization's guardrails. Service control policies, an
  organization-wide CloudTrail kept for 7 years under S3 Object Lock, an MFA-gated audit role and
  an AWS Config rule.
- **Staging and production accounts:** the platform built to host the
  [card API](../card-api/README.md). A three-tier VPC, Aurora PostgreSQL and Redis encrypted with a customer-managed KMS key, an
  EKS cluster with its image registry, a WAF, and a CodePipeline that tests the code, builds the
  API image and pushes it to the registry.
- **Production only:** the marketing website on CloudFront, S3, Route 53 and ACM. This stack
  served the company's site until the site was replaced.

Next to it, `k8s/` holds the Kubernetes manifests for the API on EKS: a Kustomize base with
staging and production overlays. They were written but never applied: the card API itself was
never deployed to the clusters.

The management stacks ran in AWS. The staging and production application stacks (all but the
pipeline) were deployed from the original code in May 2026, then torn down two
days later to cut cost while the product was still in development, with every size lowered to a
cheap tier for the next deploy. The cost notes are still in the config. This copy adds the changes
from a security review before publishing (see [What's different in this copy](#whats-different-in-this-copy)).

There's no live link: this is infrastructure code. Nothing needs an AWS account to look at it,
though. The start script runs the tests and synthesizes every stack into CloudFormation templates
on your machine, with no AWS credentials.

## At a glance

![Diagram of the 16 stacks, numbered 1 to 16, across three AWS accounts: the management account's Org, Logging and IAM stacks (1 to 3); the staging account's VPC, Database, Security, Monitoring, EKS and Pipeline stacks (4 to 9); the same six in production (10 to 15) plus the production-only Website stack (16), which served the company site until it was replaced; in each environment VPC and Security feed Database and EKS, and EKS gives Pipeline its ECR repository; neither pipeline was deployed; and the Kubernetes manifests, not a stack, written for the EKS clusters but never applied](docs/architecture.svg)

## Architecture

![Diagram of what each stack creates, for one environment, and the outputs the others read: the management account's Org (Tools OU, 3 service control policies), Logging (organization CloudTrail, an Object Lock S3 bucket kept 7 years, a KMS key, an SNS topic) and IAM (audit role, CloudTrail role, MFA policy, SCP-equivalent policies, an IAM Identity Center permission set, a Config rule), with IAM reading Logging's bucket and key; then each workload account's VPC, Security, Database, EKS (highlighted: built to host the card API), Monitoring and Pipeline stacks, where Database and EKS read the VPC and the KMS key and Pipeline reads EKS's ECR repository; the production-only Website stack; and the Kubernetes manifests, written for EKS but never applied](docs/stack-references.svg)

Drawn from the synthesized templates. Solid arrows are cross-stack references: the stack at the
arrow's head reads the other's outputs (the VPC, the KMS key, the ECR repository, the log bucket).

The workload stacks are created once per environment, named `Standard-staging-*` and
`Standard-production-*`. [How it's built](PROJECT-DETAILS.md), the technical deep dive, covers
each stack and how it uses each AWS service.

## How to demo

1. Run the start script (below). It runs the 30 tests, then synthesizes all three environments
   and prints every stack with its resource count:

   ```
   mgmt (placeholder account 111111111111): 3 stacks
     Standard-mgmt-Org                4 resources  Organizations::Policy x3, Organizations::OrganizationalUnit
     Standard-mgmt-Logging            7 resources  CloudTrail::Trail, KMS::Alias, KMS::Key, S3::Bucket
     ...
   16 stacks synthesized with no AWS credentials.
   ```

2. Open the templates in `code/infra/cdk.out/<environment>/`. Good places to look:

   | Template | What to find |
   |---|---|
   | `mgmt/Standard-mgmt-Org.template.json` | The three service control policies (deny regions outside us-east-1, deny IAM user creation, deny the root user except billing), each with `"Effect": "Deny"` and an `ArnNotLike` exemption for the one permission set allowed to change them |
   | `mgmt/Standard-mgmt-Logging.template.json` | The log bucket's `ObjectLockConfiguration` (COMPLIANCE mode, 2555 days), its lifecycle to Glacier Deep Archive at day 91, and the KMS key policy's four named statements |
   | `mgmt/Standard-mgmt-Iam.template.json` | The audit role's trust policy, which requires MFA, and the 1-hour SSO permission set |
   | `staging/Standard-staging-Database.template.json` | Aurora Serverless v2 scaling (0.5 to 2 capacity units) in the isolated subnets, encrypted with the key imported from the Security stack |
   | `production/Standard-production-Pipeline.template.json` | The pipeline's stages: GitHub source, build and push to ECR, then a manual approval |
   | `production/Standard-Website-Production.template.json` | The two CloudFront Functions (www redirect, per-file-type caching), the security-headers policy and the DNS records |

3. Change something and synthesize again, from `code/infra/`:
   - In `lib/config/environments.ts`, set `denyNonUsEast1: 'audit'` in the `mgmt` block, then run
     `npm run synth:mgmt`. That policy's `Effect` turns to `Allow` (audit mode) and the other two
     stay `Deny`.
   - In the same block, set `crossAccountAuditRoleArn: undefined` and run `npm run synth:mgmt`
     again. The logging stack's key policy drops to three statements, and synthesis stops with
     "Key-policy check failed": the IAM stack refuses to build against a key policy that has
     drifted. Undo both edits afterwards.
4. If you have `kubectl`, render the Kubernetes manifests for an environment, from `code/`:

   ```
   kubectl kustomize k8s/overlays/production
   ```

   Production runs 3 replicas with a 1 GiB memory limit; staging runs 1 replica with debug
   logging.

## Tests

30 Jest tests in 3 files (`code/infra/test/`). They build each stack in memory and assert on its
template:
- **Application stacks:** the VPC's address range, key rotation, the database secret's name, the
  log group, the WAF and the EKS cluster and image registry.
- **Organization:** exactly three policies, the exemption in each, and that each one switches
  between audit and enforce on its own.
- **Logging:** the organization trail's settings, Object Lock retention, the lifecycle rule, and
  the key policy before and after the audit role exists.
- **IAM:** the exported role, the MFA condition, the three policies, the Config rule, the
  permission set, and the key-policy check (it passes on a correct policy and throws on a
  stripped one).
- **Security:** each control in the [Security model](PROJECT-DETAILS.md#security-model), such as
  the data tier reachable only from the app subnets, Redis and Aurora encryption, production
  deletion protection and the EKS audit log.

`npm test` runs them, and so does the start script. The repo's GitHub Actions smoke test runs
them, and the synthesis, on Windows, macOS and Linux on every push.

## Run it

**Requires** [Node.js](https://nodejs.org) 20 or newer. No AWS account, credentials or Docker.

From this project's `code/` folder:

| Your system | Run |
|---|---|
| **Windows** | `.\start.cmd` in PowerShell, `start.cmd` in Command Prompt, or double-click `start.cmd` |
| **macOS / Linux** | `./start.sh` (if you see "permission denied", run `chmod +x start.sh` once, or use `sh start.sh`) |

**What the script does:**
- Both scripts go into `infra/` and run `npm install`, then `npm start`, which runs the tests
  (`npm test`) and synthesizes every environment (`npm run synth:all`). You can also type those
  yourself.
- `npm run synth:mgmt`, `synth:staging` and `synth:production` synthesize one environment each.
- It takes about a minute. The templates land in `code/infra/cdk.out/`, one folder per
  environment.

Tested on Windows, macOS and Linux by the repo's GitHub Actions smoke test.

## What's different in this copy

| Original | This copy |
|---|---|
| 23 Street's real AWS account ids | Placeholders: `111111111111` (management), `222222222222` (staging), `333333333333` (production). The same goes for the organization, root and Identity Center ids, the GitHub connection ids and the approval email. Real values can be passed in with `CDK_MGMT_ACCOUNT`, `CDK_STAGING_ACCOUNT` and `CDK_PROD_ACCOUNT` |
| The company's domain and its Microsoft 365 records | `example.com` and placeholder tenant values. The Microsoft hostnames that every tenant uses are kept |
| `cdk.context.json` cached the real accounts' availability zones | A stubbed `cdk.context.json` with the same zones for the placeholder accounts, so synthesis never calls AWS |
| Synthesized templates committed in `cdk.out/`, and the `cdk import` mapping files | Left out: they held real account and resource ids. The start script regenerates the templates |
| Code comments citing internal planning documents and ticket ids, and a check named after its planning id | Comments reworded to say what the code does; the check is now the "key-policy check" (context flag `skipKeyPolicyCheck`) |
| CDK packages from the monorepo's lockfile (aws-cdk-lib 2.247.0) | Upgraded and pinned to aws-cdk-lib 2.279.0 and CDK CLI 2.1150.0, which clears two high-severity advisories in the older library (neither in code this app uses) |
| The infrastructure as it was deployed | Hardened in a security review before publishing: the database and Redis reachable only from the app subnets, Redis encrypted at rest and in transit with an AUTH token, Aurora requiring TLS and exporting its log, production deletion protection, the default security group stripped, the EKS audit log, secrets encryption and enforced network policies, non-root pods and an HTTPS-only ingress with the WAF attached. The [Security model](PROJECT-DETAILS.md#security-model) lists every control and the deliberate gaps |
| The website stack bundled the site's build from the monorepo | It points at this repo's [marketing website](../marketing-website/README.md) build. The start script skips the upload (`skipWebsiteAssets=true`), so you don't have to build the site first |

---

**Related:** [Card API](../card-api/README.md) (built to host it) · [Marketing website](../marketing-website/README.md) (its website stack)

[Showcase](../README.md) › **Cloud platform**
