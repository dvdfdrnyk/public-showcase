# Phase 2: Monorepo & Infrastructure Scaffold - Research

**Researched:** 2026-03-26
**Domain:** Turborepo monorepo, NestJS backend, Prisma ORM, AWS CDK infrastructure, CI/CD with ArgoCD
**Confidence:** HIGH

## Summary

This phase scaffolds the entire production backend foundation: a Turborepo monorepo with a NestJS API, Prisma connected to Aurora PostgreSQL, structured Pino logging to CloudWatch, and a CI/CD pipeline deploying to EKS via ArgoCD. The scope is large but well-defined -- every technology choice is locked in CONTEXT.md, so there are no architecture decisions to make, only implementation to execute.

The stack is mature and well-documented. Turborepo 2.x handles workspace orchestration with pnpm. NestJS 11.x provides the modular backend framework. Prisma 7.x manages the database layer. AWS CDK 2.x provisions all infrastructure as TypeScript. The critical complexity is in the AWS infrastructure -- provisioning EKS, Aurora, ElastiCache, VPC with 3-AZ subnets, and wiring CI/CD through CodePipeline to ArgoCD. This is where most implementation risk lies.

**Primary recommendation:** Split the phase into three waves: (1) local monorepo scaffold with NestJS + Prisma working locally, (2) AWS CDK infrastructure stacks for VPC/EKS/Aurora/Redis, (3) CI/CD pipeline with CodePipeline + ArgoCD wiring staging auto-deploy.

<user_constraints>

## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01:** Turborepo is the confirmed monorepo tool. Phase 2 scope = NestJS backend only (frontends absorbed later).
- **D-01b:** Workspace structure: `apps/api/` (NestJS), `packages/shared/`, `packages/eslint-config/`, `packages/tsconfig/`
- **D-02:** NestJS with TypeScript, modular structure. Phase 2 modules: `AppModule`, `HealthModule` only.
- **D-03:** Prisma ORM connecting to Aurora PostgreSQL (Serverless v2 staging, provisioned prod).
- **D-04:** Aurora Serverless v2 for staging, Aurora Provisioned (db.r5.large, Multi-AZ) for production.
- **D-05:** Minimal schema -- only `User` table and migrations history in Phase 2.
- **D-06:** Pino for structured logging to CloudWatch. No secrets/PII in logs. Correlation IDs on every request.
- **D-07:** GitHub -> AWS CodePipeline -> CodeBuild -> ECR -> ArgoCD -> EKS. SAM for Lambda functions (future).
- **D-08:** Two environments: staging (auto-deploy on push to main) and production (manual ArgoCD sync approval).
- **D-09:** Build steps: lint -> type-check -> unit tests -> build -> push to ECR -> update K8s manifests -> ArgoCD sync.
- **D-10:** AWS CDK (TypeScript) for all IaC. No Terraform.
- **D-11:** `infra/` directory at monorepo root. Separate CDK stacks for staging and production.
- **D-12:** CDK code must extend cleanly to 7-account Organization post-raise.
- **D-13:** 2-account AWS setup: Development (dev/staging) + Production (PCI).
- **D-14:** AWS Secrets Manager for all credentials. No .env files committed. Local dev uses `.env.local`.
- **D-15:** Secret naming: `23-street/{env}/{service}/{key}`

### Claude's Discretion

None explicitly stated -- all implementation details are locked.

### Deferred Ideas (OUT OF SCOPE)

- Cognito auth module -- Phase 3 (stub only)
- Plaid webhook Lambda -- Phase 4
- IBKR TWS EC2 Gateway -- Phase 5
- Kinesis + EventBridge rules -- Phase 6
- SQS dead-letter queues -- Phase 4+
- Amazon Inspector vulnerability scanning -- Phase 2+ but not blocking for demo
- Full 7-account AWS Organization -- Post-seed raise
- PCI-DSS QSA engagement -- Post-funding (v2)
  </user_constraints>

<phase_requirements>

## Phase Requirements

| ID       | Description                                                                                                       | Research Support                                                                                                                       |
| -------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| FOUND-01 | Monorepo scaffolded with Turborepo -- NestJS backend, shared TypeScript packages, React frontends all in one repo | Turborepo 2.8.x with pnpm workspaces; workspace structure defined in D-01b; `turbo.json` pipeline config                               |
| FOUND-02 | Backend uses NestJS with modular service structure (one module per domain)                                        | NestJS 11.x with `@nestjs/cli` scaffolding; AppModule + HealthModule in Phase 2; domain modules stubbed                                |
| FOUND-03 | PostgreSQL database provisioned on AWS Aurora and connected via Prisma ORM with auditable migration history       | Prisma 7.x with Aurora PostgreSQL; CDK provisions Aurora Serverless v2 (staging) and provisioned (prod); `prisma migrate deploy` in CI |
| FOUND-05 | Structured logging in place (Pino -> CloudWatch) -- no secrets or PII logged                                      | `nestjs-pino` 4.x + `pino` 10.x; CloudWatch log group `/23-street/{env}/api`; PII redaction via Pino redact paths                          |
| FOUND-06 | CI/CD pipeline configured -- automated linting, type-checking, and deployment on push to main                     | CodePipeline + CodeBuild for CI; ArgoCD for CD to EKS; ECR for container images                                                        |
| FOUND-07 | Staging and production environments separated on AWS                                                              | 2-account strategy (Development + Production PCI); separate CDK stacks per environment; ArgoCD app-per-environment                     |

</phase_requirements>

## Standard Stack

### Core

| Library                  | Version | Purpose                                    | Why Standard                                                                |
| ------------------------ | ------- | ------------------------------------------ | --------------------------------------------------------------------------- |
| turbo                    | 2.8.20  | Monorepo build orchestration               | Vercel-maintained, pnpm workspace-native, task caching, parallel builds     |
| @nestjs/core             | 11.1.17 | Backend framework                          | Module system maps to DDD, DI container, decorator patterns                 |
| @nestjs/cli              | 11.0.16 | NestJS project scaffolding and dev tooling | Official CLI for generating modules, services, controllers                  |
| @nestjs/platform-express | 11.1.17 | HTTP adapter                               | Express underneath, production-proven                                       |
| @nestjs/terminus         | 11.1.1  | Health check endpoints                     | Official health check module with liveness/readiness support                |
| prisma                   | 7.5.0   | Database toolkit (CLI + migration engine)  | Type-safe ORM, auditable migrations, Aurora PostgreSQL support              |
| @prisma/client           | 7.5.0   | Database client (generated)                | Auto-generated types from schema, query builder                             |
| pino                     | 10.3.1  | Structured JSON logger                     | Fastest Node.js logger, JSON-native, CloudWatch compatible                  |
| nestjs-pino              | 4.6.1   | NestJS Pino integration                    | Request-scoped logging with correlation IDs, HTTP auto-logging              |
| pino-http                | 11.0.0  | HTTP request logging                       | Auto-logs requests/responses with Pino                                      |
| aws-cdk-lib              | 2.244.0 | AWS CDK constructs library                 | All AWS service constructs in one package                                   |
| constructs               | 10.6.0  | CDK construct base                         | Required by CDK v2                                                          |
| typescript               | 5.7.x   | Language                                   | Shared across monorepo; use 5.7.x for stability (6.0 too new for ecosystem) |

### Supporting

| Library                   | Version | Purpose                      | When to Use                                                  |
| ------------------------- | ------- | ---------------------------- | ------------------------------------------------------------ |
| pino-pretty               | latest  | Dev-mode log formatting      | Local development only; never in production                  |
| @aws-cdk/aws-eks-v2-alpha | latest  | EKS L2 constructs (improved) | CDK EKS cluster provisioning -- check if graduated to stable |
| eslint                    | 10.1.0  | Linting                      | Shared config in `packages/eslint-config/`                   |
| prettier                  | 3.8.1   | Code formatting              | Consistent formatting across monorepo                        |
| @nestjs/testing           | 11.x    | NestJS test utilities        | Unit and integration testing                                 |
| class-validator           | latest  | DTO validation               | Request validation decorators                                |
| class-transformer         | latest  | DTO transformation           | Request/response serialization                               |
| uuid                      | latest  | Correlation ID generation    | Request tracing                                              |
| helmet                    | latest  | Security headers             | Express security middleware                                  |

### Alternatives Considered

| Instead of | Could Use         | Tradeoff                                                                                                                  |
| ---------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Turborepo  | Nx                | Nx is more featureful but heavier; Turborepo is lighter, sufficient for this scope                                        |
| Prisma     | TypeORM / Drizzle | Prisma has best migration audit trail; TypeORM more mature but less type-safe; Drizzle lighter but less migration tooling |
| Pino       | Winston           | Winston is slower; Pino's JSON-native output is ideal for CloudWatch Logs Insights                                        |
| AWS CDK    | Terraform         | CDK uses TypeScript (consistent with stack), generates CloudFormation, no HCL overhead                                    |

**Installation (apps/api):**

```bash
pnpm add @nestjs/core @nestjs/common @nestjs/platform-express @nestjs/terminus
pnpm add prisma @prisma/client
pnpm add nestjs-pino pino pino-http
pnpm add class-validator class-transformer helmet uuid
pnpm add -D pino-pretty @nestjs/cli @nestjs/testing typescript
```

**Installation (infra/):**

```bash
pnpm add aws-cdk-lib constructs
pnpm add -D aws-cdk typescript
```

**Version verification:** All versions verified via `npm view` on 2026-03-26. TypeScript 6.0.2 exists but is brand new; recommend 5.7.x for ecosystem compatibility until NestJS and Prisma officially support TS 6.

## Architecture Patterns

### Recommended Project Structure

```
23-street/
  apps/
    api/                          # NestJS backend
      src/
        app.module.ts             # Root module
        main.ts                   # Bootstrap with Pino
        health/
          health.module.ts        # Health check module
          health.controller.ts    # GET /health endpoint
        common/
          filters/                # Exception filters
          interceptors/           # Logging, transform interceptors
          middleware/              # Correlation ID middleware
          decorators/             # Custom decorators
      prisma/
        schema.prisma             # Database schema
        migrations/               # Committed migration history
      Dockerfile                  # Multi-stage build
      tsconfig.json               # Extends packages/tsconfig
      package.json
  packages/
    shared/                       # Shared TypeScript types
      src/
        index.ts
        types/                    # API contract types, DTOs
        constants/                # Shared constants
      package.json
      tsconfig.json
    eslint-config/                # Shared ESLint config
      index.js
      package.json
    tsconfig/                     # Shared TypeScript configs
      base.json
      nestjs.json
      react.json                  # For future frontend absorption
      package.json
  infra/                          # AWS CDK app
    bin/
      infra.ts                    # CDK app entry point
    lib/
      stacks/
        vpc-stack.ts              # VPC, subnets, NAT gateways
        eks-stack.ts              # EKS cluster, node groups
        database-stack.ts         # Aurora PostgreSQL, ElastiCache
        security-stack.ts         # KMS, Secrets Manager, IAM
        pipeline-stack.ts         # CodePipeline + CodeBuild
        monitoring-stack.ts       # CloudWatch, WAF
      constructs/                 # Reusable CDK constructs
      config/
        staging.ts                # Staging environment config
        production.ts             # Production environment config
    cdk.json
    tsconfig.json
    package.json
  k8s/                            # Kubernetes manifests (ArgoCD source)
    base/
      namespace.yaml
      deployment.yaml
      service.yaml
      ingress.yaml
      configmap.yaml
    overlays/
      staging/
        kustomization.yaml
      production/
        kustomization.yaml
  turbo.json                      # Task pipeline
  pnpm-workspace.yaml             # Workspace definition
  package.json                    # Root package.json
  .gitignore
  .env.example                    # Template (no secrets)
```

### Pattern 1: Turborepo Task Pipeline

**What:** `turbo.json` defines task dependencies and caching
**When to use:** Always -- this is how Turborepo coordinates builds
**Example:**

```json
{
  "$schema": "https://turbo.build/schema.json",
  "tasks": {
    "build": {
      "dependsOn": ["^build"],
      "outputs": ["dist/**"]
    },
    "dev": {
      "cache": false,
      "persistent": true
    },
    "lint": {
      "dependsOn": ["^build"]
    },
    "typecheck": {
      "dependsOn": ["^build"]
    },
    "test": {
      "dependsOn": ["^build"]
    },
    "db:generate": {
      "cache": false
    },
    "db:migrate": {
      "cache": false
    }
  }
}
```

### Pattern 2: NestJS Health Check Module

**What:** Terminus-based health check for EKS liveness/readiness probes
**When to use:** Required for EKS pod health monitoring
**Example:**

```typescript
// Source: NestJS official docs + CONTEXT.md specification
import { Controller, Get } from "@nestjs/common";
import {
  HealthCheck,
  HealthCheckService,
  PrismaHealthIndicator,
} from "@nestjs/terminus";

@Controller("health")
export class HealthController {
  constructor(
    private health: HealthCheckService,
    private prisma: PrismaHealthIndicator,
  ) {}

  @Get()
  @HealthCheck()
  check() {
    return {
      status: "ok",
      version: process.env.APP_VERSION || "0.0.0",
      timestamp: new Date().toISOString(),
    };
  }
}
```

### Pattern 3: Correlation ID Middleware

**What:** Generates or propagates a request ID for distributed tracing
**When to use:** Every request -- required by D-06
**Example:**

```typescript
import { Injectable, NestMiddleware } from "@nestjs/common";
import { randomUUID } from "crypto";

@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  use(req: any, res: any, next: () => void) {
    const correlationId = req.headers["x-correlation-id"] || randomUUID();
    req.correlationId = correlationId;
    res.setHeader("x-correlation-id", correlationId);
    next();
  }
}
```

### Pattern 4: Pino Logger Configuration with PII Redaction

**What:** Pino configured to redact sensitive fields from logs
**When to use:** Bootstrap in `main.ts`
**Example:**

```typescript
// Source: nestjs-pino docs + D-06 requirements
import { LoggerModule } from "nestjs-pino";

LoggerModule.forRoot({
  pinoHttp: {
    level: process.env.NODE_ENV === "production" ? "info" : "debug",
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        'res.headers["set-cookie"]',
        "*.password",
        "*.email",
        "*.ssn",
        "*.accountNumber",
        "*.creditCardNumber",
      ],
      censor: "[REDACTED]",
    },
    genReqId: (req) => req.headers["x-correlation-id"] || randomUUID(),
    transport:
      process.env.NODE_ENV !== "production"
        ? { target: "pino-pretty" }
        : undefined,
  },
});
```

### Pattern 5: Multi-Stage Dockerfile for NestJS

**What:** Optimized container image for EKS deployment
**When to use:** `apps/api/Dockerfile`
**Example:**

```dockerfile
# Build stage
FROM node:22-alpine AS builder
RUN corepack enable && corepack prepare pnpm@latest --activate
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json turbo.json ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm turbo build --filter=api

# Production stage
FROM node:22-alpine AS runner
RUN corepack enable && corepack prepare pnpm@latest --activate
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/apps/api/dist ./dist
COPY --from=builder /app/apps/api/prisma ./prisma
COPY --from=builder /app/apps/api/package.json ./
COPY --from=builder /app/node_modules ./node_modules
RUN pnpm prisma generate
EXPOSE 3000
CMD ["node", "dist/main.js"]
```

### Pattern 6: CDK Stack Structure with Environment Config

**What:** Separate stacks per concern, parameterized by environment
**When to use:** `infra/` directory structure
**Example:**

```typescript
// infra/bin/infra.ts
import * as cdk from "aws-cdk-lib";
import { VpcStack } from "../lib/stacks/vpc-stack";
import { EksStack } from "../lib/stacks/eks-stack";
import { DatabaseStack } from "../lib/stacks/database-stack";

const app = new cdk.App();
const env = app.node.tryGetContext("env") || "staging";

const envConfig = {
  staging: {
    account: process.env.CDK_STAGING_ACCOUNT,
    region: "us-east-1",
    auroraServerless: true,
    eksNodeCount: 3,
  },
  production: {
    account: process.env.CDK_PROD_ACCOUNT,
    region: "us-east-1",
    auroraServerless: false,
    eksNodeCount: 3,
  },
};

const config = envConfig[env];

const vpcStack = new VpcStack(app, `23-street-${env}-Vpc`, { env: config });
const dbStack = new DatabaseStack(app, `23-street-${env}-Database`, {
  env: config,
  vpc: vpcStack.vpc,
});
const eksStack = new EksStack(app, `23-street-${env}-Eks`, {
  env: config,
  vpc: vpcStack.vpc,
});
```

### Pattern 7: Kustomize Overlays for K8s Manifests

**What:** Base + overlay pattern for staging vs. production Kubernetes configs
**When to use:** `k8s/` directory -- ArgoCD reads these manifests
**Example:**

```yaml
# k8s/base/deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: 23-street-api
  labels:
    app: 23-street-api
spec:
  replicas: 2
  selector:
    matchLabels:
      app: 23-street-api
  template:
    metadata:
      labels:
        app: 23-street-api
    spec:
      containers:
        - name: 23-street-api
          image: ACCOUNT_ID.dkr.ecr.us-east-1.amazonaws.com/23-street-api:latest
          ports:
            - containerPort: 3000
          livenessProbe:
            httpGet:
              path: /health
              port: 3000
            initialDelaySeconds: 15
            periodSeconds: 10
          readinessProbe:
            httpGet:
              path: /health
              port: 3000
            initialDelaySeconds: 5
            periodSeconds: 5
          env:
            - name: NODE_ENV
              valueFrom:
                configMapKeyRef:
                  name: 23-street-api-config
                  key: NODE_ENV
          resources:
            requests:
              memory: "256Mi"
              cpu: "250m"
            limits:
              memory: "512Mi"
              cpu: "500m"
```

### Anti-Patterns to Avoid

- **Prisma in production with `migrate dev`:** Always use `prisma migrate deploy` in CI/CD. `migrate dev` is interactive and creates shadow databases.
- **Single CDK stack for everything:** Split stacks by concern (VPC, EKS, DB, Pipeline). Single stack creates monolithic CloudFormation templates that hit size limits and cause slow deployments.
- **Hardcoded secrets in CDK:** Use `cdk.SecretValue.secretsManager()` references, never plaintext.
- **EKS cluster without IRSA (IAM Roles for Service Accounts):** Pod-level IAM is required for least-privilege access to Aurora, Secrets Manager, etc.
- **Pino with `transport` in production:** Use `pino-http` direct stdout output in production; CloudWatch agent or Fluent Bit collects stdout. Transports add overhead.
- **Connection pooling without limits for Aurora Serverless:** Serverless v2 has connection limits; always set `connection_limit` in Prisma connection string.

## Don't Hand-Roll

| Problem                          | Don't Build              | Use Instead                                  | Why                                                                        |
| -------------------------------- | ------------------------ | -------------------------------------------- | -------------------------------------------------------------------------- |
| Health checks                    | Custom HTTP endpoint     | `@nestjs/terminus`                           | Handles DB health, memory, disk checks; standard liveness/readiness format |
| Request validation               | Manual validation logic  | `class-validator` + `class-transformer`      | Decorator-based, integrates with NestJS pipes                              |
| Correlation IDs                  | Custom UUID tracking     | `nestjs-pino` genReqId + middleware          | Built-in request context propagation                                       |
| EKS cluster provisioning         | kubectl scripts          | AWS CDK `eks.Cluster` or EKS Blueprints      | Manages IAM, OIDC, node groups, add-ons declaratively                      |
| VPC networking                   | Manual subnet math       | AWS CDK `ec2.Vpc` with `subnetConfiguration` | Handles CIDR allocation, route tables, NAT automatically                   |
| Kubernetes manifest management   | Raw YAML per environment | Kustomize overlays                           | Base + patch pattern avoids YAML duplication                               |
| CI/CD pipeline                   | Shell scripts + cron     | CodePipeline + CodeBuild                     | Managed service, audit trail, approval gates                               |
| Secret rotation                  | Custom Lambda            | Secrets Manager auto-rotation                | AWS-managed, compliant, audited                                            |
| Container vulnerability scanning | Custom tooling           | ECR image scanning                           | Built into ECR, flags CVEs on push                                         |

**Key insight:** The AWS CDK ecosystem handles 90% of infrastructure complexity through L2/L3 constructs. The NestJS ecosystem handles 90% of backend boilerplate through modules. The planner should leverage both maximally and avoid custom solutions.

## Common Pitfalls

### Pitfall 1: Aurora Serverless v2 Connection Limits

**What goes wrong:** Prisma opens too many connections and exhausts Aurora Serverless v2 capacity, causing connection refused errors.
**Why it happens:** Aurora Serverless v2 minimum ACU (0.5) supports ~45 connections. Prisma defaults to 10 connections per client instance. Multiple pods multiply this.
**How to avoid:** Set `?connection_limit=5` in the Prisma connection URL for staging. Monitor with CloudWatch `DatabaseConnections` metric. Use `pgbouncer` if connection count grows.
**Warning signs:** Intermittent `P1017: Server has closed the connection` errors in logs.

### Pitfall 2: CDK Bootstrap Required Per Account Per Region

**What goes wrong:** `cdk deploy` fails with "This stack uses assets, so the toolkit stack must be deployed" error.
**Why it happens:** CDK requires a bootstrap stack (`CDKToolkit`) in each account+region combination before deployment.
**How to avoid:** Run `cdk bootstrap aws://ACCOUNT_ID/us-east-1` for both Development and Production accounts before first deploy.
**Warning signs:** First `cdk deploy` attempt fails.

### Pitfall 3: EKS kubectl Access After CDK Provisioning

**What goes wrong:** Developer cannot run `kubectl` against the CDK-provisioned EKS cluster.
**Why it happens:** CDK creates the cluster with the CDK execution role as the sole admin. Developer IAM users/roles are not automatically added to the `aws-auth` ConfigMap.
**How to avoid:** In CDK, explicitly add developer roles to the cluster's `awsAuth` via `cluster.awsAuth.addMastersRole()`.
**Warning signs:** `kubectl get pods` returns `error: You must be logged in to the server (Unauthorized)`.

### Pitfall 4: Prisma Binary Targets for Docker/Lambda

**What goes wrong:** Prisma client fails at runtime in Docker with "Query engine binary not found" error.
**Why it happens:** Prisma generates platform-specific query engine binaries. Building on Windows/Mac generates wrong binary for Linux containers.
**How to avoid:** Add `binaryTargets = ["native", "linux-musl-openssl-3.0.x"]` to `schema.prisma` generator block for Alpine-based Docker images.
**Warning signs:** Works locally, crashes in Docker.

### Pitfall 5: Turborepo Cache Invalidation with Prisma Generate

**What goes wrong:** `@prisma/client` types are stale after schema changes, causing type errors.
**Why it happens:** Turborepo caches `prisma generate` output. Schema changes don't automatically invalidate the cache.
**How to avoid:** Make `db:generate` a non-cached task in `turbo.json` (`"cache": false`). Make `build` depend on `db:generate`.
**Warning signs:** Type errors that resolve after clearing the Turborepo cache.

### Pitfall 6: ArgoCD Sync Fails Due to Missing CRDs

**What goes wrong:** ArgoCD Application resource errors on first deployment because prerequisite CRDs are not installed.
**Why it happens:** ArgoCD itself needs to be installed on EKS before it can manage applications. This is a chicken-and-egg problem.
**How to avoid:** Install ArgoCD via CDK EKS add-on or Helm chart as part of the EKS stack provisioning step, before creating ArgoCD Application resources.
**Warning signs:** ArgoCD Application CR stays in "Unknown" status.

### Pitfall 7: pnpm Workspace Hoisting Issues

**What goes wrong:** NestJS app cannot find dependencies that are installed at root level but not declared in `apps/api/package.json`.
**Why it happens:** pnpm strict hoisting means packages are only available if explicitly declared as dependencies.
**How to avoid:** Always add dependencies to the correct `package.json` (`apps/api`, not root). Use `.npmrc` with `shamefully-hoist=false` (default) to catch these issues early.
**Warning signs:** `Cannot find module` errors that only appear in CI or Docker builds.

## Code Examples

### Prisma Schema (Phase 2 Minimal)

```prisma
// Source: D-05 requirement
generator client {
  provider      = "prisma-client-js"
  binaryTargets = ["native", "linux-musl-openssl-3.0.x"]
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model User {
  id        String   @id @default(uuid())
  email     String   @unique
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@map("users")
}
```

### NestJS Bootstrap with Pino

```typescript
// Source: nestjs-pino docs + D-06 requirements
import { NestFactory } from "@nestjs/core";
import { Logger } from "nestjs-pino";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
  await app.listen(3000);
}
bootstrap();
```

### CDK VPC with 3-AZ Subnet Design

```typescript
// Source: aws_hosting_architecture.md VPC design
import * as ec2 from "aws-cdk-lib/aws-ec2";

const vpc = new ec2.Vpc(this, "TwentyThreeStreetVpc", {
  ipAddresses: ec2.IpAddresses.cidr("10.0.0.0/16"),
  maxAzs: 3,
  subnetConfiguration: [
    { subnetType: ec2.SubnetType.PUBLIC, name: "Public", cidrMask: 24 },
    {
      subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS,
      name: "PrivateApp",
      cidrMask: 24,
    },
    {
      subnetType: ec2.SubnetType.PRIVATE_ISOLATED,
      name: "PrivateData",
      cidrMask: 24,
    },
  ],
  natGateways: 2, // HA across 2 AZs (cost optimization vs 3)
});
```

### Secrets Manager Secret Reference in CDK

```typescript
// Source: D-14, D-15 secret naming convention
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";

const dbSecret = new secretsmanager.Secret(this, "DbCredentials", {
  secretName: `23-street/${envName}/database/credentials`,
  generateSecretString: {
    secretStringTemplate: JSON.stringify({ username: "23_street_admin" }),
    generateStringKey: "password",
    excludeCharacters: '/@"\\',
  },
});
```

## State of the Art

| Old Approach                 | Current Approach                            | When Changed     | Impact                                                                    |
| ---------------------------- | ------------------------------------------- | ---------------- | ------------------------------------------------------------------------- |
| EKS managed node groups only | EKS Auto Mode (2025)                        | Late 2025        | Removes need for manual node group management; CDK Blueprints supports it |
| Prisma `prisma1` / Nexus     | Prisma 7.x with native ESM                  | 2025             | Full ESM support, faster cold starts                                      |
| CDK v1 (separate packages)   | CDK v2 (single `aws-cdk-lib`)               | 2022             | All constructs in one package, simpler dependency management              |
| ArgoCD self-managed          | Amazon EKS Capability for Argo CD (managed) | 2025             | AWS-managed ArgoCD eliminates operational overhead                        |
| Terraform for IaC            | AWS CDK (TypeScript)                        | Project decision | TypeScript-native, CloudFormation-backed, type-safe                       |

**Deprecated/outdated:**

- **CDK v1:** End-of-support. Always use `aws-cdk-lib` (v2).
- **EKS Blueprints v1:** Superseded by v2 with EKS Auto Mode support.
- **Prisma `experimentalFeatures`:** Most experimental features graduated in v5+.

## Open Questions

1. **EKS Auto Mode vs. Managed Node Groups**
   - What we know: EKS Auto Mode (late 2025) removes node group management overhead. CDK Blueprints supports it.
   - What's unclear: Whether Auto Mode is mature enough for production fintech workloads. It is very new.
   - Recommendation: Start with managed node groups (3x m5.large per D-07 table). Add TODO comment for Auto Mode evaluation post-launch.

2. **Amazon EKS Capability for Argo CD (managed) vs. Self-Managed ArgoCD**
   - What we know: AWS launched managed ArgoCD as an EKS capability in 2025.
   - What's unclear: Feature parity with self-managed ArgoCD (manual sync approval, app-of-apps pattern).
   - Recommendation: Start with self-managed ArgoCD via Helm chart in CDK. Managed ArgoCD can be evaluated later.

3. **TypeScript 6.0 Compatibility**
   - What we know: TypeScript 6.0.2 is published. NestJS 11 and Prisma 7 were built against TS 5.x.
   - What's unclear: Whether NestJS 11 and Prisma 7 officially support TS 6 yet.
   - Recommendation: Use TypeScript 5.7.x in Phase 2. Upgrade to 6.x when ecosystem catches up.

4. **AWS Account Setup**
   - What we know: D-13 requires 2-account setup (Development + Production PCI).
   - What's unclear: Whether the AWS accounts already exist or need to be created.
   - Recommendation: Planner should include account creation/verification as a prerequisite task.

## Environment Availability

| Dependency  | Required By                 | Available     | Version  | Fallback                                                            |
| ----------- | --------------------------- | ------------- | -------- | ------------------------------------------------------------------- |
| Node.js     | Monorepo, NestJS, CDK       | Yes           | v22.14.0 | --                                                                  |
| npm         | Package management          | Yes           | 10.9.2   | --                                                                  |
| pnpm        | Turborepo workspaces        | Needs install | --       | `npm install -g pnpm`                                               |
| Docker      | Container builds, local dev | Yes           | 29.1.3   | --                                                                  |
| kubectl     | K8s cluster management      | Yes           | v1.34.1  | --                                                                  |
| AWS CLI     | CDK, account management     | No            | --       | `npm install -g aws-cdk` installs CDK but AWS CLI needed separately |
| AWS CDK CLI | Infrastructure deployment   | No            | --       | `npm install -g aws-cdk`                                            |
| ArgoCD CLI  | Deployment management       | No            | --       | Can use ArgoCD web UI; CLI is optional                              |
| turbo       | Monorepo commands           | No (global)   | --       | `npx turbo` or `pnpm dlx turbo` works without global install        |
| NestJS CLI  | Scaffolding                 | No (global)   | --       | `npx @nestjs/cli` works without global install                      |

**Missing dependencies with no fallback:**

- **AWS CLI** -- Required for `cdk bootstrap`, account management, and credential configuration. Must be installed: `winget install -e --id Amazon.AWSCLI`
- **pnpm** -- Required by Turborepo. Must be installed: `corepack enable && corepack prepare pnpm@latest --activate` (Node 22 has corepack built-in)

**Missing dependencies with fallback:**

- **AWS CDK CLI** -- Can install as devDependency in `infra/` package or globally. `npx aws-cdk` also works.
- **turbo**, **NestJS CLI** -- Work via `npx` / `pnpm dlx` without global install.
- **ArgoCD CLI** -- Web UI is sufficient for most operations.

## Validation Architecture

### Test Framework

| Property           | Value                                          |
| ------------------ | ---------------------------------------------- |
| Framework          | Jest (bundled with NestJS)                     |
| Config file        | `apps/api/jest.config.ts` -- created in Wave 0 |
| Quick run command  | `pnpm turbo test --filter=api`                 |
| Full suite command | `pnpm turbo test`                              |

### Phase Requirements to Test Map

| Req ID   | Behavior                              | Test Type   | Automated Command                                     | File Exists? |
| -------- | ------------------------------------- | ----------- | ----------------------------------------------------- | ------------ |
| FOUND-01 | Turborepo build/dev commands work     | smoke       | `pnpm turbo build && pnpm turbo typecheck`            | No -- Wave 0 |
| FOUND-02 | NestJS starts with modular structure  | integration | `pnpm --filter api test -- --testPathPattern=app.e2e` | No -- Wave 0 |
| FOUND-03 | Prisma connects and migration applies | integration | `pnpm --filter api test -- --testPathPattern=prisma`  | No -- Wave 0 |
| FOUND-05 | Pino logs structured JSON, no PII     | unit        | `pnpm --filter api test -- --testPathPattern=logging` | No -- Wave 0 |
| FOUND-06 | Lint + typecheck pass in CI           | smoke       | `pnpm turbo lint && pnpm turbo typecheck`             | No -- Wave 0 |
| FOUND-07 | CDK synth succeeds for staging + prod | unit        | `cd infra && pnpm cdk synth --context env=staging`    | No -- Wave 0 |

### Sampling Rate

- **Per task commit:** `pnpm turbo build && pnpm turbo typecheck && pnpm turbo test --filter=api`
- **Per wave merge:** `pnpm turbo build && pnpm turbo lint && pnpm turbo typecheck && pnpm turbo test`
- **Phase gate:** Full suite green + `cdk synth` succeeds for both environments

### Wave 0 Gaps

- [ ] `apps/api/test/app.e2e-spec.ts` -- covers FOUND-02 (NestJS starts, health endpoint responds)
- [ ] `apps/api/test/logging.spec.ts` -- covers FOUND-05 (Pino outputs JSON, PII redacted)
- [ ] `apps/api/jest.config.ts` -- Jest configuration for NestJS
- [ ] `infra/test/stacks.test.ts` -- CDK snapshot tests for infrastructure stacks
- [ ] Framework install: Jest is included with `@nestjs/testing`; CDK tests use `aws-cdk-lib/assertions`

## Sources

### Primary (HIGH confidence)

- npm registry -- verified all package versions via `npm view` on 2026-03-26
- `02-CONTEXT.md` -- all architecture decisions locked
- `aws_hosting_architecture.md` -- VPC CIDR blocks, subnet design, service mapping, cost estimates
- [NestJS official docs - Logger](https://docs.nestjs.com/techniques/logger)
- [NestJS official docs - Prisma recipe](https://docs.nestjs.com/recipes/prisma)
- [Prisma NestJS guide](https://www.prisma.io/docs/guides/nestjs)

### Secondary (MEDIUM confidence)

- [AWS EKS Blueprints for CDK](https://aws.amazon.com/blogs/containers/amazon-eks-blueprints-for-cdk-now-supporting-amazon-eks-auto-mode/) -- EKS Auto Mode support
- [AWS ArgoCD GitOps with EKS](https://aws.amazon.com/blogs/containers/continuous-deployment-and-gitops-delivery-with-amazon-eks-blueprints-and-argocd/) -- CI/CD pattern
- [AWS CDK EKS TypeScript sample](https://github.com/aws-samples/amazon-eks-using-cdk-typescript) -- reference implementation
- [nestjs-pino GitHub](https://github.com/iamolegga/nestjs-pino) -- correlation ID, request context logging
- [Prisma Aurora Serverless migration guide](https://dev.to/prisma/prisma-migrate-with-aws-aurora-serverless-53g7) -- connection limits, binary targets

### Tertiary (LOW confidence)

- EKS Auto Mode maturity for fintech -- too new (late 2025) to have production case studies
- Amazon EKS Capability for Argo CD -- feature parity with self-managed unclear
- TypeScript 6.0 ecosystem compatibility -- just released, adoption unclear

## Metadata

**Confidence breakdown:**

- Standard stack: HIGH -- all packages verified via npm registry, versions confirmed current
- Architecture: HIGH -- all decisions locked in CONTEXT.md, AWS architecture doc is comprehensive
- Pitfalls: HIGH -- well-documented patterns from official docs and community experience
- CI/CD: MEDIUM -- ArgoCD + CodePipeline integration pattern is documented but specifics depend on AWS account setup
- CDK infrastructure: MEDIUM -- CDK EKS constructs are stable but the full stack (VPC + EKS + Aurora + Redis + Pipeline) is complex

**Research date:** 2026-03-26
**Valid until:** 2026-04-26 (stable stack, 30-day validity)
