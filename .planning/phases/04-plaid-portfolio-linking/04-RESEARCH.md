# Phase 4: Plaid Integration & Portfolio Linking - Research

**Researched:** 2026-03-26
**Domain:** Plaid Investments API, NestJS backend integration, AWS infrastructure (Lambda, EventBridge, Secrets Manager, SQS)
**Confidence:** HIGH

## Summary

Phase 4 builds the portfolio data pipeline that proves The Standard can read a user's real brokerage holdings. It integrates Plaid's Investments product (and pre-authorizes Investments Move for ACATS) into the existing NestJS/Prisma/Aurora stack from Phase 2, with Cognito auth from Phase 3 gating all user-facing endpoints. The phase introduces four new Prisma models (`plaid_items`, `portfolio_holdings`, `securities`, `plaid_acats_auth`), a `PortfolioModule` with seven API endpoints, a Plaid webhook handler with signature verification, a daily scheduled refresh Lambda triggered by EventBridge Scheduler, and rate-limited on-demand refresh via ElastiCache Redis.

The Plaid Node SDK (`plaid` v41.x) is a well-maintained, auto-generated TypeScript client that maps 1:1 to Plaid's REST API. Webhook signature verification requires manual JWT verification using `jose` (the SDK provides `webhookVerificationKeyGet` but not a built-in `verifyWebhook` helper). The holdings refresh uses a transactional delete-and-replace pattern in Prisma to prevent stale data drift while preserving last-known-good holdings on failure. All Plaid access tokens are stored in AWS Secrets Manager (not Aurora), with IAM IRSA scoping read access to `23-street/{env}/plaid/*` paths only.

**Primary recommendation:** Build the PortfolioModule as a standard NestJS module with Prisma for DB access and the official `plaid` SDK for all Plaid API calls. Webhook verification is the highest-complexity piece -- implement it as a custom NestJS guard (`PlaidWebhookGuard`) that handles raw body extraction, JWT decoding, JWK fetching, signature validation, and request body SHA-256 matching.

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01:** Two Plaid products required: `investments` and `investments_move` bundled in initial Plaid Link call
- **D-02:** All target brokerages (Fidelity, Schwab, Vanguard, TD Ameritrade, E*TRADE, Robinhood) are Plaid-supported
- **D-03:** Plaid `access_token` stored in AWS Secrets Manager, NOT Aurora. Key pattern: `23-street/{env}/plaid/access_token/{userId}/{itemId}`
- **D-04:** `plaid_items` table schema as specified (id, user_id, item_id, institution_id, institution_name, status, linked_at, last_refreshed_at, last_refresh_error, error_code)
- **D-05:** Holdings refresh uses delete-all + insert strategy wrapped in `prisma.$transaction()` for rollback safety
- **D-06:** Securities metadata in separate normalized `securities` table
- **D-07:** Aggregated portfolio value = SUM(institution_value) across active items. Cash balances additive from `/accounts/balance/get`
- **D-08:** Duplicate securities tracked separately by `plaid_account_id` (not collapsed)
- **D-09:** Scheduled refresh: EventBridge Scheduler -> Lambda, daily 6:00 AM UTC
- **D-10:** On-demand refresh: `POST /portfolio/refresh`, rate-limited to 1 per user per 4 hours via ElastiCache Redis
- **D-11:** Medium/High Risk frequency scheduling is Phase 6 responsibility
- **D-12:** Webhook endpoint: `POST /webhooks/plaid` in NestJS (not Lambda), excluded from JWT guard, verified by `PlaidWebhookGuard`
- **D-13:** Webhook types: ITEM_LOGIN_REQUIRED, PENDING_EXPIRATION, INVESTMENTS_DEFAULT_UPDATE, ERROR
- **D-14:** ACATS pre-auth data captured at link time via `/investments/auth/get`, stored in `plaid_acats_auth` table
- **D-15:** Plaid environments: Sandbox (dev), Development (staging), Production (prod)
- **D-16:** Seven API endpoints on PortfolioModule as specified
- **D-17:** Phase 6 consumes via PortfolioService methods (getSummary, getHoldings) -- not direct Prisma queries
- **D-18:** No caching in Phase 4 PortfolioService. Direct DB reads. Phase 6 owns caching.
- **D-19:** Phase 4 provisions its own AWS resources (KMS key, Secrets Manager policy, EventBridge rule, Lambda, SQS, DLQ, CloudWatch alarms)
- **D-20:** Lambda for scheduled refresh (not Fargate) -- MVP simplification
- **D-21:** Webhook handler in NestJS EKS service with PlaidWebhookGuard (raw body passthrough required in main.ts)
- **D-22:** SQS DLQ after 3 retries, CloudWatch alarm on DLQ depth > 0
- **D-23:** Rate limiting via NestJS Throttler with ElastiCache Redis store
- **D-24:** Separate IAM roles: NestJS IRSA role (Secrets Manager read), Lambda role (Secrets Manager read + Aurora write + EventBridge receive)
- **D-25:** Phase 4 uses Phase 2 VPC/NAT Gateway. No new network infra.
- **D-26:** CloudWatch alarms: refresh failure rate >5%, Plaid API p95 latency >10s, stale holdings >25h, webhook processing lag p95 >60s
- **D-27:** Transaction safety: prisma.$transaction() wraps delete+insert for holdings refresh
- **D-28:** Scheduled refresh failure: log to CloudWatch, write to plaid_items.last_refresh_error, retry next 6AM UTC
- **D-29:** On-demand refresh failure: HTTP 503 + Retry-After header
- **D-30:** Re-auth flow (Plaid Link Update Mode) is Phase 8. Phase 4 surfaces error state via GET /portfolio/accounts.
- **D-31:** Account removal: hard delete (MVP). Soft delete deferred to post-MVP.
- **D-32:** Test harness: `tools/plaid-test-harness.html` for Plaid Link E2E testing against Sandbox
- **D-33:** Webhook testing: Jest unit tests with mocked verification. Manual E2E via ngrok.
- **D-34:** One spec file per webhook type
- **D-35:** Coverage thresholds: 80% lines, 70% branches
- **D-36:** Plaid Sandbox creds: `.env.test` locally, Secrets Manager in CI
- **D-37:** Required sandbox test scenarios: happy path, token expiry, rate limit, account removal

### Claude's Discretion

No discretion areas defined -- all decisions are locked.

### Deferred Ideas (OUT OF SCOPE)

- Risk bucket assignment and frequency escalation (Phase 6)
- IBKR contract mapping for anti-positions (Phase 5+)
- ACATS transfer execution (v2 / post-funding)
- In-app Plaid Link UI (Phase 8)
- Plaid Production approval (begin process during Phase 4 dev, but not gating this phase)
- Transaction history (`/investments/transactions/get`) -- deferred, not needed for v1
- User notifications on refresh failure (Phase 5)
- Soft delete with 30-day retention (post-MVP)
- Fargate migration for scheduled refresh (post-MVP)
- Event-driven data contract with Phase 6 (revisit at Phase 6)
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| PORT-01 | User can initiate Plaid Link and connect a brokerage account (Fidelity, Schwab, Vanguard, TD Ameritrade, E*TRADE, Robinhood) | Plaid Link token flow (link/token/create -> public_token -> exchange), D-01 product config, D-02 brokerage support, D-32 test harness |
| PORT-02 | User can link multiple brokerage accounts and see all holdings in a unified view | D-04 plaid_items table (multiple items per user), D-07 aggregation logic, D-08 duplicate security tracking, D-16 GET /portfolio/holdings endpoint |
| PORT-03 | System retrieves portfolio holdings (ticker, quantity, value, cost basis) from all linked accounts via Plaid Investments API | Plaid /investments/holdings/get response structure, D-05 delete+insert refresh pattern, D-06 normalized securities table, D-14 ACATS pre-auth |
| PORT-04 | Portfolio data is refreshed on a schedule and on-demand | D-09 EventBridge -> Lambda daily refresh, D-10 on-demand POST /portfolio/refresh with 4h rate limit, D-13 webhook-triggered refresh on INVESTMENTS_DEFAULT_UPDATE |
</phase_requirements>

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `plaid` | 41.4.0 | Plaid API client (TypeScript, auto-generated from OpenAPI spec) | Official Plaid Node SDK -- only supported client for Node.js |
| `prisma` | 7.5.0 | ORM for Aurora PostgreSQL | Locked in Phase 2 (D-03 of 02-CONTEXT) |
| `@nestjs/throttler` | 6.5.0 | Rate limiting for on-demand refresh | NestJS ecosystem standard; supports custom storage (Redis) |
| `jose` | 6.2.2 | JWT/JWK verification for Plaid webhook signatures | Lightweight, standards-compliant, zero-dependency JOSE library |
| `@aws-sdk/client-secrets-manager` | 3.x (latest) | Read/write Plaid access tokens from Secrets Manager | AWS SDK v3 modular client -- tree-shakeable |
| `@aws-sdk/client-eventbridge` | 3.x (latest) | EventBridge Scheduler for daily refresh trigger | AWS SDK v3 modular client |
| `@nestjs/schedule` | 6.1.1 | Cron/interval scheduling within NestJS (for any in-process timers) | NestJS ecosystem; though primary scheduling is EventBridge -> Lambda |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `@aws-sdk/client-sqs` | 3.x | SQS message publish/consume for async webhook processing | Only if webhook-triggered refresh is routed through SQS |
| `@aws-sdk/client-kms` | 3.x | KMS key management for Plaid secrets encryption | Infrastructure provisioning; app code uses Secrets Manager which handles KMS transparently |
| `ioredis` | 5.x | Redis client for ElastiCache (throttler storage backend) | Phase 2 already provisions ElastiCache; reuse the connection |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `jose` for webhook verification | `jsonwebtoken` + `jwk-to-pem` | jose is more modern, handles JWK natively, zero deps; jsonwebtoken requires jwk-to-pem conversion step |
| Secrets Manager for tokens | Aurora encrypted column | Secrets Manager provides rotation, IAM-scoped access, audit trail -- superior for OAuth credentials per D-03 |
| EventBridge -> Lambda for refresh | Fargate scheduled task | Lambda simpler at MVP scale; Fargate needed only when refresh exceeds 15-min limit (D-20) |

**Installation:**
```bash
npm install plaid jose @nestjs/throttler @nestjs/schedule @aws-sdk/client-secrets-manager @aws-sdk/client-eventbridge @aws-sdk/client-sqs ioredis
```

## Architecture Patterns

### Recommended Module Structure (within Phase 2 monorepo)

```
apps/api/src/
  portfolio/
    portfolio.module.ts          # NestJS module, exports PortfolioService
    portfolio.controller.ts      # 6 user-facing endpoints (link-token, exchange-token, holdings, refresh, accounts, accounts/:itemId)
    portfolio.service.ts         # Core business logic, Plaid SDK calls, Secrets Manager access
    plaid-webhook.controller.ts  # POST /webhooks/plaid (separate controller, no JWT guard)
    plaid-webhook.guard.ts       # PlaidWebhookGuard -- signature verification
    plaid-webhook-investments.handler.ts  # INVESTMENTS_DEFAULT_UPDATE handler
    plaid-webhook-item.handler.ts         # ITEM_LOGIN_REQUIRED, PENDING_EXPIRATION, ERROR handlers
    dto/
      create-link-token.dto.ts
      exchange-token.dto.ts
      portfolio-holdings.dto.ts
      portfolio-summary.dto.ts
    types/
      plaid-webhook-payload.ts   # Typed webhook payloads
  prisma/
    schema.prisma                # Updated with 4 new models

apps/api/src/main.ts             # Must configure raw body passthrough for webhook route

infra/
  stacks/
    phase4-plaid-stack.ts        # CDK stack: KMS key, Secrets Manager policy, EventBridge rule,
                                 #   scheduled refresh Lambda, SQS queue + DLQ, CloudWatch alarms

lambda/
  scheduled-refresh/
    handler.ts                   # EventBridge-triggered Lambda: iterate active plaid_items, refresh holdings

tools/
  plaid-test-harness.html        # Standalone HTML file for Plaid Link testing against Sandbox
```

### Pattern 1: Plaid Link Token Flow

**What:** Three-step server-mediated OAuth flow (create link token -> frontend opens Link -> exchange public token)
**When to use:** Every time a user links a new brokerage account

```typescript
// portfolio.controller.ts
@Post('link-token')
@UseGuards(JwtAuthGuard)
async createLinkToken(@Req() req: AuthenticatedRequest) {
  const userId = req.user.sub;
  const plaidConfig = new Configuration({
    basePath: PlaidEnvironments[this.configService.get('PLAID_ENV')],
    baseOptions: {
      headers: {
        'PLAID-CLIENT-ID': this.configService.get('PLAID_CLIENT_ID'),
        'PLAID-SECRET': this.configService.get('PLAID_SECRET'),
      },
    },
  });
  const client = new PlaidApi(plaidConfig);

  const response = await client.linkTokenCreate({
    user: { client_user_id: userId },
    client_name: '23-street',
    products: [Products.Investments],
    additional_consented_products: [Products.InvestmentsMove],
    country_codes: [CountryCode.Us],
    language: 'en',
    webhook: this.configService.get('PLAID_WEBHOOK_URL'),
    account_filters: {
      investment: {
        account_subtypes: [
          InvestmentAccountSubtype.Brokerage,
          InvestmentAccountSubtype._401k,
          InvestmentAccountSubtype.Ira,
          InvestmentAccountSubtype.Roth,
          InvestmentAccountSubtype._529,
          InvestmentAccountSubtype.Other,
        ],
      },
    },
  });

  return { link_token: response.data.link_token };
}
```

### Pattern 2: Transactional Holdings Refresh (Delete + Insert)

**What:** Atomic replacement of all holdings for a Plaid item, with rollback safety
**When to use:** Every scheduled or on-demand holdings refresh

```typescript
// portfolio.service.ts
async refreshHoldings(userId: string, itemId: string): Promise<void> {
  const accessToken = await this.getAccessToken(userId, itemId);

  const holdingsResponse = await this.plaidClient.investmentsHoldingsGet({
    access_token: accessToken,
  });

  const { holdings, securities, accounts } = holdingsResponse.data;

  // Upsert securities first (shared across items)
  await this.upsertSecurities(securities);

  // Atomic delete + insert for holdings
  await this.prisma.$transaction(async (tx) => {
    await tx.portfolioHolding.deleteMany({
      where: { plaidItemId: itemId },
    });

    await tx.portfolioHolding.createMany({
      data: holdings.map((h) => ({
        userId,
        plaidItemId: itemId,
        plaidAccountId: h.account_id,
        securityId: h.security_id,
        quantity: h.quantity,
        institutionValue: h.institution_value,
        institutionPrice: h.institution_price,
        costBasis: h.cost_basis,
        vestedQuantity: h.vested_quantity,
        isoCurrencyCode: h.iso_currency_code,
        priceAsOf: h.institution_price_as_of ? new Date(h.institution_price_as_of) : null,
        updatedAt: new Date(),
      })),
    });
  });

  // Update plaid_items refresh timestamp
  await this.prisma.plaidItem.update({
    where: { itemId },
    data: { lastRefreshedAt: new Date(), lastRefreshError: null },
  });
}
```

### Pattern 3: Plaid Webhook Signature Verification Guard

**What:** NestJS guard that verifies Plaid webhook JWT signatures per Plaid's verification spec
**When to use:** Applied to the webhook controller endpoint

```typescript
// plaid-webhook.guard.ts
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import * as jose from 'jose';
import { createHash } from 'crypto';

@Injectable()
export class PlaidWebhookGuard implements CanActivate {
  private jwksCache = new Map<string, jose.KeyLike>();

  constructor(private readonly plaidClient: PlaidApi) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const token = request.headers['plaid-verification'];

    if (!token) throw new UnauthorizedException('Missing Plaid-Verification header');

    // 1. Decode JWT header (without verification) to get key_id
    const decoded = jose.decodeProtectedHeader(token);
    if (decoded.alg !== 'ES256') throw new UnauthorizedException('Invalid algorithm');

    const kid = decoded.kid;

    // 2. Fetch JWK from Plaid (with caching)
    let key = this.jwksCache.get(kid);
    if (!key) {
      const keyResponse = await this.plaidClient.webhookVerificationKeyGet({
        key_id: kid,
      });
      const jwk = keyResponse.data.key;
      key = await jose.importJWK(jwk, 'ES256');
      this.jwksCache.set(kid, key);
    }

    // 3. Verify JWT signature
    const { payload } = await jose.jwtVerify(token, key, {
      algorithms: ['ES256'],
      maxTokenAge: '5 minutes', // Prevent replay attacks
    });

    // 4. Verify body SHA-256
    const rawBody = request.rawBody; // Must be configured in main.ts
    const bodyHash = createHash('sha256').update(rawBody).digest('hex');
    if (bodyHash !== payload.request_body_sha256) {
      throw new UnauthorizedException('Body hash mismatch');
    }

    return true;
  }
}
```

### Pattern 4: Raw Body Passthrough for Webhook Verification

**What:** NestJS main.ts configuration to preserve raw request body for signature verification
**When to use:** Required for PlaidWebhookGuard to verify body hash

```typescript
// main.ts (add to existing bootstrap)
const app = await NestFactory.create(AppModule, {
  rawBody: true, // NestJS v10+ supports this natively
});
```

### Anti-Patterns to Avoid

- **Storing access_token in Aurora:** Violates D-03. Access tokens are OAuth credentials -- they belong in Secrets Manager with IAM-scoped access, not in a DB column queryable by any service with DB access.
- **Collapsing duplicate securities across brokerages:** Violates D-08. Each holding must be tracked separately by `plaid_account_id` to preserve ACATS routing information. Aggregation happens at query time.
- **Caching portfolio summaries in PortfolioService:** Violates D-18. Phase 4 reads directly from Aurora. Phase 6 (Risk Engine) owns its own caching strategy.
- **Using /investments/refresh for scheduled sync:** Burns one of only 2 daily calls per item. The scheduled refresh should call `/investments/holdings/get` directly (which returns the most recent data Plaid has cached). Only the user-initiated on-demand refresh should call `/investments/refresh` first.
- **Non-transactional holdings replacement:** Without `prisma.$transaction()`, a failed insert after delete leaves the user with zero holdings. The transaction ensures atomicity.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Plaid API client | Custom HTTP wrapper | `plaid` npm package (v41.x) | Auto-generated from OpenAPI spec, full TypeScript types, handles auth headers, retries |
| JWT/JWK verification | Manual crypto code | `jose` library | Standards-compliant ES256 verification, JWK import, token age validation -- error-prone to implement manually |
| Rate limiting | Custom Redis TTL logic | `@nestjs/throttler` with Redis storage | Handles concurrency, sliding windows, NestJS decorator integration |
| Secrets Manager access | Raw AWS SDK calls in every method | Centralized `PlaidSecretsService` wrapping SDK | Single abstraction with caching (access tokens don't change frequently), error handling, and testability |
| Webhook payload typing | Manual interface definitions | Extract types from `plaid` SDK's webhook types | SDK ships webhook payload types -- use them directly |
| Prisma migration for 4 new models | Manual SQL | `prisma migrate dev` | Auditable, version-controlled, rollback-capable migration history |

**Key insight:** The `plaid` SDK is comprehensive -- it covers every endpoint, has full TypeScript types for all request/response shapes, and maps 1:1 to Plaid's API docs. There is no reason to make raw HTTP calls.

## Common Pitfalls

### Pitfall 1: Plaid Sandbox vs Production Behavior Differences

**What goes wrong:** Tests pass in Sandbox but fail in Development/Production
**Why it happens:** Sandbox returns synthetic, predictable data. Production institutions return messy real-world data: null ticker_symbols for mutual funds, missing cost_basis, inconsistent date formats, accounts with zero holdings.
**How to avoid:** Code defensively for nullable fields. The `securities.ticker_symbol` field is nullable (mutual funds often lack tickers). `holdings.cost_basis` is nullable (some brokerages don't report it). Always handle nulls.
**Warning signs:** TypeScript `!` non-null assertions on Plaid response fields.

### Pitfall 2: Raw Body Not Available for Webhook Verification

**What goes wrong:** `PlaidWebhookGuard` fails because `request.rawBody` is `undefined`
**Why it happens:** NestJS parses JSON bodies by default, discarding the raw buffer. Webhook signature verification requires SHA-256 of the exact raw bytes.
**How to avoid:** Set `rawBody: true` in `NestFactory.create` options. NestJS v10+ supports this natively. For earlier versions, use a custom middleware to capture the raw body before JSON parsing.
**Warning signs:** Webhook verification always fails with "Body hash mismatch" error.

### Pitfall 3: Secrets Manager Latency on Cold Start

**What goes wrong:** First API call after deployment takes 2-5 seconds due to Secrets Manager cold call
**Why it happens:** Secrets Manager calls go through HTTPS to the AWS API. No local caching by default.
**How to avoid:** Cache access tokens in-memory within the service (they don't change unless rotated). Invalidate cache only on Secrets Manager rotation events or explicit refresh. The Lambda scheduled refresh function should also pre-warm by fetching tokens at initialization, not per-invocation.
**Warning signs:** Intermittent high latency on first holdings call after deployment.

### Pitfall 4: /investments/refresh Rate Limit (2/day per item)

**What goes wrong:** On-demand refresh fails with rate limit error after 2 calls per day per item
**Why it happens:** `/investments/refresh` is aggressively rate-limited by Plaid because it triggers a real-time fetch from the brokerage (expensive for Plaid). `/investments/holdings/get` returns cached data without this limit.
**How to avoid:** Per D-10, on-demand refresh is rate-limited to 1 per user per 4 hours. But multiple items per user each consume their own `/investments/refresh` quota. If a user has 3 items and refreshes on-demand twice, the second call for each item would fail. Track refresh quotas per item, not just per user.
**Warning signs:** HTTP 429 from Plaid on `/investments/refresh` endpoint.

### Pitfall 5: Webhook Delivery Failures and Idempotency

**What goes wrong:** Plaid retries webhook delivery, causing duplicate processing (e.g., double holdings refresh)
**Why it happens:** If the webhook endpoint returns non-2xx or times out, Plaid retries. Without idempotency, the same INVESTMENTS_DEFAULT_UPDATE triggers two refresh cycles.
**How to avoid:** Track processed webhook `webhook_id` values (Plaid includes a unique ID in each webhook payload). Before processing, check if the webhook has already been handled. A simple approach: maintain a `processed_webhooks` set in Redis with a 24-hour TTL.
**Warning signs:** Duplicate CloudWatch log entries for the same webhook event.

### Pitfall 6: Transaction Deadlocks on Concurrent Holdings Refresh

**What goes wrong:** If both the scheduled Lambda and a webhook-triggered refresh run simultaneously for the same item, the `prisma.$transaction()` delete+insert can deadlock.
**Why it happens:** Two transactions try to delete the same rows and insert new ones concurrently.
**How to avoid:** Use an advisory lock or a per-item mutex (Redis `SET NX` with TTL) to ensure only one refresh runs per item at a time. The second caller should skip or wait.
**Warning signs:** Prisma transaction timeout errors in CloudWatch logs.

## Code Examples

### Plaid Client Initialization (NestJS Service)

```typescript
// Source: plaid npm package docs + Phase 4 CONTEXT D-15
import { Configuration, PlaidApi, PlaidEnvironments } from 'plaid';

@Injectable()
export class PlaidClientFactory {
  constructor(private readonly configService: ConfigService) {}

  create(): PlaidApi {
    const config = new Configuration({
      basePath: PlaidEnvironments[this.configService.get<string>('PLAID_ENV')],
      baseOptions: {
        headers: {
          'PLAID-CLIENT-ID': this.configService.get<string>('PLAID_CLIENT_ID'),
          'PLAID-SECRET': this.configService.get<string>('PLAID_SECRET'),
        },
      },
    });
    return new PlaidApi(config);
  }
}
```

### Secrets Manager Access Token Service

```typescript
// Source: AWS SDK v3 docs + Phase 4 CONTEXT D-03
import { SecretsManagerClient, GetSecretValueCommand, PutSecretValueCommand } from '@aws-sdk/client-secrets-manager';

@Injectable()
export class PlaidSecretsService {
  private readonly client: SecretsManagerClient;
  private readonly cache = new Map<string, { token: string; fetchedAt: number }>();
  private readonly CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

  constructor(private readonly configService: ConfigService) {
    this.client = new SecretsManagerClient({
      region: this.configService.get('AWS_REGION'),
    });
  }

  async getAccessToken(userId: string, itemId: string): Promise<string> {
    const key = `23-street/${this.configService.get('ENV')}/plaid/access_token/${userId}/${itemId}`;

    // Check in-memory cache
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.fetchedAt < this.CACHE_TTL_MS) {
      return cached.token;
    }

    const command = new GetSecretValueCommand({ SecretId: key });
    const response = await this.client.send(command);
    const token = response.SecretString;

    this.cache.set(key, { token, fetchedAt: Date.now() });
    return token;
  }

  async storeAccessToken(userId: string, itemId: string, accessToken: string): Promise<void> {
    const key = `23-street/${this.configService.get('ENV')}/plaid/access_token/${userId}/${itemId}`;
    const command = new PutSecretValueCommand({
      SecretId: key,
      SecretString: accessToken,
    });
    await this.client.send(command);
    this.cache.set(key, { token: accessToken, fetchedAt: Date.now() });
  }
}
```

### Account Removal (Hard Delete) Pattern

```typescript
// Source: Phase 4 CONTEXT D-31
async removeAccount(userId: string, itemId: string): Promise<void> {
  // 1. Get access token before deleting the secret
  const accessToken = await this.secretsService.getAccessToken(userId, itemId);

  // 2. Revoke Plaid access token
  await this.plaidClient.itemRemove({ access_token: accessToken });

  // 3. Delete holdings + ACATS auth + plaid_item in transaction
  await this.prisma.$transaction(async (tx) => {
    await tx.portfolioHolding.deleteMany({ where: { plaidItemId: itemId, userId } });
    await tx.plaidAcatsAuth.deleteMany({ where: { plaidItemId: itemId, userId } });
    await tx.plaidItem.delete({ where: { itemId } });
  });

  // 4. Delete secret from Secrets Manager
  await this.secretsService.deleteAccessToken(userId, itemId);
}
```

### Prisma Schema Additions

```prisma
// Source: Phase 4 CONTEXT D-04, D-05, D-06, D-14

enum PlaidItemStatus {
  active
  error
  pending_expiration
  revoked
}

enum SecurityType {
  equity
  etf
  mutual_fund
  fixed_income
  derivative
  cash
  cryptocurrency
  other
}

model PlaidItem {
  id               String          @id @default(uuid()) @db.Uuid
  userId           String          @map("user_id") @db.Uuid
  itemId           String          @unique @map("item_id") @db.VarChar
  institutionId    String          @map("institution_id") @db.VarChar
  institutionName  String          @map("institution_name") @db.VarChar
  status           PlaidItemStatus @default(active)
  linkedAt         DateTime        @default(now()) @map("linked_at")
  lastRefreshedAt  DateTime?       @map("last_refreshed_at")
  lastRefreshError String?         @map("last_refresh_error") @db.VarChar
  errorCode        String?         @map("error_code") @db.VarChar

  user             User            @relation(fields: [userId], references: [id])
  holdings         PortfolioHolding[]
  acatsAuth        PlaidAcatsAuth[]

  @@map("plaid_items")
}

model PortfolioHolding {
  id               String   @id @default(uuid()) @db.Uuid
  userId           String   @map("user_id") @db.Uuid
  plaidItemId      String   @map("plaid_item_id") @db.VarChar
  plaidAccountId   String   @map("plaid_account_id") @db.VarChar
  securityId       String   @map("security_id") @db.VarChar
  quantity         Decimal  @db.Decimal(18, 8)
  institutionValue Decimal  @map("institution_value") @db.Decimal(18, 2)
  institutionPrice Decimal  @map("institution_price") @db.Decimal(18, 4)
  costBasis        Decimal? @map("cost_basis") @db.Decimal(18, 2)
  vestedQuantity   Decimal? @map("vested_quantity") @db.Decimal(18, 8)
  isoCurrencyCode  String   @map("iso_currency_code") @db.VarChar(3)
  priceAsOf        DateTime? @map("price_as_of") @db.Date
  updatedAt        DateTime @updatedAt @map("updated_at")

  plaidItem        PlaidItem @relation(fields: [plaidItemId], references: [itemId])
  security         Security  @relation(fields: [securityId], references: [securityId])
  user             User      @relation(fields: [userId], references: [id])

  @@map("portfolio_holdings")
}

model Security {
  securityId       String       @id @map("security_id") @db.VarChar
  tickerSymbol     String?      @map("ticker_symbol") @db.VarChar
  cusip            String?      @db.VarChar(9)
  isin             String?      @db.VarChar(12)
  name             String       @db.VarChar
  type             SecurityType
  isCashEquivalent Boolean      @default(false) @map("is_cash_equivalent")
  closePrice       Decimal      @map("close_price") @db.Decimal(18, 4)
  closePriceAsOf   DateTime?    @map("close_price_as_of") @db.Date

  holdings         PortfolioHolding[]

  @@map("securities")
}

model PlaidAcatsAuth {
  id                String   @id @default(uuid()) @db.Uuid
  userId            String   @map("user_id") @db.Uuid
  plaidItemId       String   @map("plaid_item_id") @db.VarChar
  plaidAccountId    String   @map("plaid_account_id") @db.VarChar
  accountNumber     String   @map("account_number") @db.VarChar // encrypted at rest via KMS
  dtcNumber         String   @map("dtc_number") @db.VarChar
  accountHolderName String   @map("account_holder_name") @db.VarChar
  collectedAt       DateTime @default(now()) @map("collected_at")

  plaidItem         PlaidItem @relation(fields: [plaidItemId], references: [itemId])
  user              User      @relation(fields: [userId], references: [id])

  @@map("plaid_acats_auth")
}
```

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | Jest (NestJS default) |
| Config file | `apps/api/jest.config.ts` (created in Phase 2 scaffold) |
| Quick run command | `npx jest --testPathPattern=portfolio --bail` |
| Full suite command | `npx jest --coverage --coverageThreshold='{"global":{"lines":80,"branches":70}}'` |

### Phase Requirements to Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| PORT-01 | Link token creation returns valid token | unit | `npx jest portfolio.controller.spec.ts -t "createLinkToken" -x` | Wave 0 |
| PORT-01 | Token exchange stores access_token in Secrets Manager and creates plaid_items row | unit | `npx jest portfolio.service.spec.ts -t "exchangeToken" -x` | Wave 0 |
| PORT-01 | Token exchange also calls /investments/auth/get and stores ACATS auth data | unit | `npx jest portfolio.service.spec.ts -t "acatsPreAuth" -x` | Wave 0 |
| PORT-02 | getHoldings aggregates across multiple plaid_items for a user | unit | `npx jest portfolio.service.spec.ts -t "getHoldings" -x` | Wave 0 |
| PORT-02 | Duplicate securities across brokerages tracked separately | unit | `npx jest portfolio.service.spec.ts -t "duplicateSecurities" -x` | Wave 0 |
| PORT-03 | refreshHoldings fetches from Plaid and performs atomic delete+insert | unit | `npx jest portfolio.service.spec.ts -t "refreshHoldings" -x` | Wave 0 |
| PORT-03 | refreshHoldings rolls back on insert failure (holdings preserved) | unit | `npx jest portfolio.service.spec.ts -t "refreshRollback" -x` | Wave 0 |
| PORT-03 | Securities upserted correctly (new + existing) | unit | `npx jest portfolio.service.spec.ts -t "upsertSecurities" -x` | Wave 0 |
| PORT-04 | On-demand refresh rate-limited to 1 per 4 hours | unit | `npx jest portfolio.controller.spec.ts -t "refreshRateLimit" -x` | Wave 0 |
| PORT-04 | On-demand refresh returns 503 + Retry-After on Plaid rate limit | unit | `npx jest portfolio.service.spec.ts -t "refreshPlaidRateLimit" -x` | Wave 0 |
| PORT-04 | Scheduled Lambda refreshes all active items | unit | `npx jest scheduled-refresh.handler.spec.ts -x` | Wave 0 |
| D-12 | Webhook INVESTMENTS_DEFAULT_UPDATE triggers holdings refresh | unit | `npx jest plaid-webhook-investments.spec.ts -x` | Wave 0 |
| D-12 | Webhook ITEM_LOGIN_REQUIRED updates plaid_items status and error_code | unit | `npx jest plaid-webhook-item.spec.ts -x` | Wave 0 |
| D-12 | Webhook PENDING_EXPIRATION updates plaid_items status | unit | `npx jest plaid-webhook-item.spec.ts -t "pendingExpiration" -x` | Wave 0 |
| D-12 | Webhook ERROR updates plaid_items error_code and status | unit | `npx jest plaid-webhook-item.spec.ts -t "errorWebhook" -x` | Wave 0 |
| D-21 | PlaidWebhookGuard rejects missing Plaid-Verification header | unit | `npx jest plaid-webhook.guard.spec.ts -t "missingHeader" -x` | Wave 0 |
| D-21 | PlaidWebhookGuard rejects invalid algorithm (non-ES256) | unit | `npx jest plaid-webhook.guard.spec.ts -t "invalidAlgorithm" -x` | Wave 0 |
| D-21 | PlaidWebhookGuard rejects body hash mismatch | unit | `npx jest plaid-webhook.guard.spec.ts -t "bodyHashMismatch" -x` | Wave 0 |
| D-21 | PlaidWebhookGuard rejects expired JWT (>5 min old) | unit | `npx jest plaid-webhook.guard.spec.ts -t "expiredJwt" -x` | Wave 0 |
| D-31 | Account removal hard-deletes holdings, ACATS auth, plaid_item, and calls /item/remove | unit | `npx jest portfolio.service.spec.ts -t "removeAccount" -x` | Wave 0 |
| D-37-1 | Integration: link -> exchange -> fetch holdings -> data persisted | integration | `npx jest portfolio.integration.spec.ts -t "happyPath" -x` | Wave 0 |
| D-37-2 | Integration: ITEM_LOGIN_REQUIRED webhook -> status=error | integration | `npx jest portfolio.integration.spec.ts -t "tokenExpiry" -x` | Wave 0 |
| D-37-3 | Integration: On-demand refresh rate limit -> 503 + Retry-After | integration | `npx jest portfolio.integration.spec.ts -t "rateLimitResponse" -x` | Wave 0 |
| D-37-4 | Integration: DELETE account -> hard delete verified | integration | `npx jest portfolio.integration.spec.ts -t "accountRemoval" -x` | Wave 0 |

### Plaid Sandbox vs Mocked Testing Strategy

| Test Category | Plaid Sandbox | Mocked | Rationale |
|---------------|:---:|:---:|-----------|
| Unit tests (service logic, guards, handlers) | | X | Fast, deterministic, no network dependency |
| Integration tests (D-37 scenarios) | X (Sandbox) | | Verifies real Plaid SDK behavior with sandbox credentials |
| Webhook signature verification | | X | Cannot control Plaid's signing key in tests; mock jose verification |
| Scheduled Lambda handler | | X | Mock Plaid API and Prisma; test iteration and error handling logic |
| Holdings refresh atomicity | | X | Mock Prisma $transaction to simulate insert failures |
| Secrets Manager interactions | | X | Mock AWS SDK; integration with real SM tested in staging only |

**Unit tests** use mocked Plaid SDK responses (the `plaid` package exports response types that make this straightforward). **Integration tests** use Plaid Sandbox credentials (`user_good`/`pass_good`) and require `.env.test` with sandbox `client_id` and `secret`.

### Key Failure Modes to Test

| Failure Mode | Test Approach | Expected Behavior |
|-------------|---------------|-------------------|
| **Token expiry (ITEM_LOGIN_REQUIRED)** | Mock webhook delivery with ITEM type | `plaid_items.status` -> `error`, `error_code` -> `ITEM_LOGIN_REQUIRED` |
| **Rate limit on /investments/refresh** | Mock Plaid SDK to throw `PlaidError` with error_code `RATE_LIMIT_EXCEEDED` | Return HTTP 503 with `Retry-After` header to client |
| **Webhook delivery (replay attack)** | Send expired JWT (>5 min `iat`) | Guard rejects with 401 |
| **Webhook delivery (body tampering)** | Send valid JWT but altered body | Guard rejects with 401 (SHA-256 mismatch) |
| **Transaction atomicity (insert failure)** | Mock `createMany` to throw after `deleteMany` succeeds inside transaction | Transaction rolls back; existing holdings preserved with original `updated_at` |
| **Concurrent refresh (same item)** | Simulate two concurrent refresh calls for same itemId | One succeeds, other is blocked by advisory lock / skipped |
| **Secrets Manager unavailable** | Mock SDK to throw `ServiceException` | Graceful error with appropriate logging; no token leak |
| **Plaid API timeout** | Mock SDK to hang for >10s | Request timeout, error logged, `last_refresh_error` updated |
| **Stale holdings detection** | Set `updated_at` to >25 hours ago | CloudWatch alarm fires (tested via infrastructure/monitoring tests) |
| **DLQ accumulation** | Fail SQS message processing 3 times | Message lands in DLQ, CloudWatch alarm fires |

### Coverage Requirements

Per D-35:
- **Lines:** 80% minimum (enforced in CI)
- **Branches:** 70% minimum (enforced in CI)

Jest configuration:
```json
{
  "coverageThreshold": {
    "global": {
      "lines": 80,
      "branches": 70,
      "functions": 75,
      "statements": 80
    }
  },
  "collectCoverageFrom": [
    "src/portfolio/**/*.ts",
    "!src/portfolio/**/*.spec.ts",
    "!src/portfolio/**/*.dto.ts",
    "!src/portfolio/**/types/**"
  ]
}
```

### Sampling Rate

- **Per task commit:** `npx jest --testPathPattern=portfolio --bail`
- **Per wave merge:** `npx jest --coverage` (full suite with coverage check)
- **Phase gate:** Full suite green + coverage thresholds met before `/gsd:verify-work`

### Wave 0 Gaps

- [ ] `apps/api/src/portfolio/portfolio.controller.spec.ts` -- controller endpoint tests
- [ ] `apps/api/src/portfolio/portfolio.service.spec.ts` -- service business logic tests
- [ ] `apps/api/src/portfolio/plaid-webhook.guard.spec.ts` -- webhook guard verification tests
- [ ] `apps/api/src/portfolio/plaid-webhook-investments.spec.ts` -- INVESTMENTS_DEFAULT_UPDATE handler
- [ ] `apps/api/src/portfolio/plaid-webhook-item.spec.ts` -- ITEM/ERROR/PENDING_EXPIRATION handlers
- [ ] `apps/api/src/portfolio/portfolio.integration.spec.ts` -- D-37 integration test scenarios
- [ ] `lambda/scheduled-refresh/handler.spec.ts` -- Lambda handler unit tests
- [ ] Test utilities: Plaid SDK response factories (generate typed mock responses)

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `plaid` SDK v14-v20 (legacy class-based) | `plaid` v26+ (OpenAPI-generated, `PlaidApi` + `Configuration`) | 2023 | Constructor pattern changed entirely; old tutorials show deprecated `plaidClient = new plaid.Client()` |
| `jsonwebtoken` for webhook verification | `jose` for JWK-native verification | 2022+ | `jose` handles JWK import natively without `jwk-to-pem` conversion |
| Express raw body middleware | NestJS `rawBody: true` option | NestJS v10 (2023) | No custom middleware needed for raw body access |
| Prisma `$transaction` interactive (sequential) | Prisma `$transaction` interactive (optimistic) | Prisma 4.7+ | Both modes available; sequential is correct for delete+insert pattern |

**Deprecated/outdated:**
- `new plaid.Client(...)` constructor -- replaced by `new PlaidApi(new Configuration(...))` in v26+
- Plaid `webhook_verification_key/get` endpoint via direct HTTP -- use SDK's `webhookVerificationKeyGet()` method
- `@nestjs/bull` for queue processing -- `@nestjs/bullmq` is the current recommendation if in-process queuing is needed (though Phase 4 uses SQS, not Bull)

## Open Questions

1. **Plaid SDK `investments_move` product initialization**
   - What we know: D-01 says include `investments_move` at link time. The SDK's `Products` enum should include this.
   - What's unclear: Whether `investments_move` is specified in `products` array or `additional_consented_products` array in `linkTokenCreate`. Plaid docs suggest `additional_consented_products` for products that don't require immediate data access.
   - Recommendation: Use `additional_consented_products: [Products.InvestmentsMove]` to avoid triggering Investments Move data fetching at link time (we only need the product authorized for later ACATS use).

2. **Secrets Manager secret creation flow**
   - What we know: D-03 specifies key pattern `23-street/{env}/plaid/access_token/{userId}/{itemId}`
   - What's unclear: Whether to pre-create secrets (via CDK) or create them dynamically on token exchange. Dynamic creation requires `secretsmanager:CreateSecret` permission in addition to `PutSecretValue`.
   - Recommendation: Create secrets dynamically in the token exchange flow. CDK cannot pre-create per-user secrets. IAM policy must include `CreateSecret` scoped to the `23-street/{env}/plaid/*` prefix.

3. **PlaidWebhookGuard JWK cache invalidation**
   - What we know: Plaid rotates signing keys. The guard caches JWKs by `kid`.
   - What's unclear: Plaid's key rotation frequency and whether stale keys in cache could cause verification failures.
   - Recommendation: Set a 24-hour TTL on cached JWKs. On verification failure, evict the cached key and retry once with a fresh fetch.

## Environment Availability

> Phase 4 depends on Phase 2 infrastructure being deployed (EKS, Aurora, ElastiCache, VPC, NAT Gateway).

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | All TypeScript code | Assumed via Phase 2 EKS | 18+ LTS | -- |
| Aurora PostgreSQL | Holdings/securities/plaid_items storage | Assumed via Phase 2 CDK | Serverless v2 | -- |
| ElastiCache Redis | Rate limiting (D-23) | Assumed via Phase 2 CDK | 7.x | -- |
| AWS Secrets Manager | Access token storage | Assumed via Phase 2 | -- | -- |
| Plaid Sandbox API | Development/testing | Requires Plaid account signup | -- | Cannot proceed without |
| NAT Gateway | Outbound Plaid API calls from private subnets | Assumed via Phase 2 VPC | -- | -- |
| EventBridge Scheduler | Daily refresh trigger | Phase 4 CDK provisions | -- | -- |

**Missing dependencies with no fallback:**
- Plaid account creation and Investments product access approval (3-10 business days) -- must be initiated before Phase 4 implementation begins

**Missing dependencies with fallback:**
- None -- all infrastructure dependencies come from Phase 2

## Project Constraints (from CLAUDE.md)

The project-level CLAUDE.md was not found at the repo root. However, the project does have a CLAUDE.md at `1. Claude Context/1. Full Project Scope/CLAUDE.md` which defines agent personas and core principles (accuracy over output, follow existing patterns, provide sources). These are operational instructions for Claude agents, not technical constraints on Phase 4 implementation.

Key project-level constraints extracted from planning docs:
- **Stack locked:** NestJS + Prisma + Turborepo + AWS CDK (TypeScript) -- per Phase 2 CONTEXT
- **IaC tool:** AWS CDK, NOT Terraform -- per Phase 2 D-10
- **Secrets pattern:** `23-street/{env}/{service}/{key}` -- per Phase 2 D-15
- **Logging:** Pino to CloudWatch, no PII/secrets -- per Phase 2 D-06
- **Environments:** 2-account AWS setup (dev/staging + production) -- per Phase 2 D-13
- **Module pattern:** One NestJS module per domain -- per Phase 2 D-02

## Sources

### Primary (HIGH confidence)
- Phase 4 CONTEXT.md (04-CONTEXT.md) -- 37 locked decisions covering every aspect of implementation
- Phase 2 CONTEXT.md (02-CONTEXT.md) -- infrastructure foundation decisions
- `phase_1_plaid_integration.md` -- Plaid Link flow, endpoint details, test credentials, webhook setup
- `phase_1_risk_model_data_inputs.md` -- API endpoint reference, rate limits (Appendix A), error handling matrix (Appendix C)
- `phase_1_tech_flow.md` -- Portfolio Linking Flow (section 3), service architecture
- `aws_hosting_architecture.md` -- VPC design, Lambda/SQS/EventBridge placement, cost estimates
- npm registry: `plaid` v41.4.0, `@nestjs/throttler` v6.5.0, `prisma` v7.5.0, `jose` v6.2.2

### Secondary (MEDIUM confidence)
- [Plaid webhook verification docs](https://plaid.com/docs/api/webhooks/webhook-verification/) -- JWT/JWK verification process (6-step verification protocol)
- [Plaid Node SDK GitHub](https://github.com/plaid/plaid-node) -- SDK architecture, constructor patterns
- [Plaid Investments API docs](https://plaid.com/docs/investments/) -- Response schemas, product capabilities

### Tertiary (LOW confidence)
- Plaid webhook `verifyWebhook` helper availability -- [GitHub issue #371](https://github.com/plaid/plaid-node/issues/371) suggests SDK does not ship a built-in verification helper. Manual JWT verification via `jose` is the documented approach. Needs validation against latest SDK version.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH -- all libraries verified via npm registry, versions confirmed
- Architecture: HIGH -- patterns derived from locked CONTEXT decisions and verified against NestJS/Plaid SDK documentation
- Pitfalls: HIGH -- drawn from documented rate limits, Plaid SDK behavior, and NestJS raw body requirements
- Validation: HIGH -- test map directly derived from CONTEXT decisions D-32 through D-37

**Research date:** 2026-03-26
**Valid until:** 2026-04-26 (Plaid SDK updates frequently but API is stable; NestJS/Prisma patterns stable)
