# Phase 4: Plaid Integration & Portfolio Linking — Context

**Gathered:** 2026-03-24
**Updated:** 2026-03-24
**Status:** Ready for planning

<domain>
## Phase Boundary

Implement Plaid Link so users can connect their brokerage accounts, and build the portfolio data pipeline that retrieves, normalizes, and stores holdings across all linked accounts. This is the first moment the platform can read a user's real portfolio — the foundational proof-of-concept that The Standard's collateral model works.

**What this phase delivers:**
- Users can link one or more brokerage accounts via Plaid Link (OAuth flow)
- Backend retrieves and stores holdings: ticker, quantity, value, cost basis for every position
- Portfolio data refreshes automatically (scheduled) and on-demand
- Unified multi-account portfolio view (aggregated across all linked brokerages)
- Plaid webhook handling for item status changes (connection drops, re-auth required)
- Data pipeline to feed the Risk Engine (Phase 6)

**What this phase does NOT deliver:**
- Risk calculation — that is Phase 6
- IBKR account creation — that is Phase 5 (runs in parallel)
- ACATS/Investments Move — that is a Phase 5+ concern (triggered at liquidation, not at linking)
- Any UI — the mobile app connects in Phase 8
- User notifications — Phase 4 stores failure state; Phase 5 sends notifications

**Dependency:** Requires Phase 3 (Cognito auth + user profile) to be complete — every Plaid item is tied to a `userId`.

</domain>

<decisions>
## Implementation Decisions

### Plaid Products Required

- **D-01:** Two Plaid products are required for this phase: `investments` (holdings data) and at link-time initialization also include `investments_move` for ACATS pre-authorization. Including `investments_move` at initial link avoids having to re-link the user later for liquidation.
- **D-01-Rationale:** Per `phase_1_plaid_integration.md`, Investments Move requires separate product access approval (3–10 business days). Bundling both products in the initial Plaid Link call means ACATS authorization data (`/investments/auth/get` — account numbers, DTC numbers) is captured upfront, removing a step from the liquidation flow (Phase 5+).

**Plaid Link configuration:**
```javascript
{
  products: ['investments', 'investments_move'],
  country_codes: ['US'],
  account_filters: {
    investment: { account_subtypes: ['brokerage', '401k', 'ira', 'roth', '529', 'other'] }
  }
}
```

### Supported Brokerages

- **D-02:** Plaid supports all target brokerages: Fidelity, Schwab, Vanguard, TD Ameritrade, E*TRADE, Robinhood. No custom integration needed for any of these — they are all Plaid-supported institutions.
- **D-02-Note:** Fidelity, Schwab, and TD Ameritrade use OAuth flows (user redirected to brokerage site to authorize). E*TRADE, Vanguard, Robinhood use credential-based flows. Plaid Link handles both automatically.

### Token Storage

- **D-03:** Plaid `access_token` stored in AWS Secrets Manager per user, NOT in Aurora. Key pattern: `23-street/{env}/plaid/access_token/{userId}/{itemId}`.
- **D-03-Rationale:** Access tokens are OAuth credentials — they belong in Secrets Manager with rotation support, not in a DB column. Aurora stores the `item_id`, institution metadata, and connection status. Secrets Manager stores the actual token.
- **D-04:** `item_id` and metadata (institution_id, institution_name, status, linked_at) stored in Aurora in a `plaid_items` table. Each user can have multiple items (multiple linked brokerages).

**`plaid_items` table:**
```
plaid_items:
  id                    UUID PK
  user_id               UUID FK → users.id
  item_id               VARCHAR (Plaid item ID)
  institution_id        VARCHAR
  institution_name      VARCHAR
  status                ENUM: active | error | pending_expiration | revoked
  linked_at             TIMESTAMP
  last_refreshed_at     TIMESTAMP
  last_refresh_error    VARCHAR (nullable — last scheduled refresh failure message, distinct from Plaid error_code)
  error_code            VARCHAR (nullable — Plaid connection error e.g. ITEM_LOGIN_REQUIRED)
```

### Holdings Storage

- **D-05:** Portfolio holdings stored in Aurora `portfolio_holdings` table. Refreshed on each data sync — replace-all strategy (delete existing holdings for the item, insert fresh batch) to avoid stale data drift. The entire delete + insert operation is wrapped in `prisma.$transaction()` — if the insert fails, the delete rolls back and the user retains their last-known-good holdings.
- **D-05-Timestamp:** `updated_at` on `portfolio_holdings` rows serves as the refresh timestamp. On transaction rollback, old rows retain their original `updated_at`, making them detectable by the stale holdings alarm (>25h threshold).
- **D-06:** Securities metadata stored in a separate `securities` table (normalized). Holdings reference securities by `security_id`.

**`portfolio_holdings` table:**
```
portfolio_holdings:
  id                UUID PK
  user_id           UUID FK
  plaid_item_id     VARCHAR FK → plaid_items.item_id
  plaid_account_id  VARCHAR
  security_id       VARCHAR FK → securities.security_id
  quantity          DECIMAL(18,8)
  institution_value DECIMAL(18,2)
  institution_price DECIMAL(18,4)
  cost_basis        DECIMAL(18,2) (nullable)
  vested_quantity   DECIMAL(18,8) (nullable)
  iso_currency_code VARCHAR(3)
  price_as_of       DATE
  updated_at        TIMESTAMP  ← serves as refresh timestamp for staleness detection

securities:
  security_id       VARCHAR PK (Plaid security_id)
  ticker_symbol     VARCHAR (nullable — mutual funds may not have one)
  cusip             VARCHAR(9) (nullable)
  isin              VARCHAR(12) (nullable)
  name              VARCHAR
  type              ENUM: equity | etf | mutual_fund | fixed_income | derivative | cash | cryptocurrency | other
  is_cash_equivalent BOOLEAN
  close_price       DECIMAL(18,4)
  close_price_as_of DATE
```

### Multi-Account Aggregation

- **D-07:** Aggregated portfolio value = `SUM(institution_value)` across all `portfolio_holdings` where `user_id = :userId AND plaid_items.status = 'active'`. Cash balances from `/accounts/balance/get` are additive.
- **D-08:** Duplicate securities across multiple brokerages (same `ticker_symbol` at Fidelity AND Schwab) are tracked separately in `portfolio_holdings` by `plaid_account_id` — NOT collapsed into one row. The Risk Engine aggregates them at query time. This preserves the ACATS routing information (which account holds which quantity).

### Data Refresh Strategy

Per the rate limits documented in `phase_1_risk_model_data_inputs.md` (Appendix A):
- `/investments/holdings/get` — 15 req/min per item
- `/investments/refresh` — **2 req/day per item** (use sparingly — this triggers re-fetch from the brokerage)

- **D-09:** Scheduled refresh: EventBridge Scheduler → Lambda (see D-20 for MVP rationale). Fires daily at 6:00 AM UTC. For each active `plaid_item`, calls `/investments/holdings/get`. This covers Low Risk bucket users (daily frequency).
- **D-10:** On-demand refresh: User can trigger a manual refresh from the app via `POST /portfolio/refresh`. Backend calls `/investments/refresh` (burns one of the 2 daily quota) then `/investments/holdings/get`. Rate-limited to 1 per user per 4 hours (see D-23).
- **D-11:** Medium/High Risk bucket users (Phase 6 concern): The Risk Engine will trigger more frequent Plaid calls as users escalate. Phase 4 only implements the data pipeline; refresh frequency scheduling is Phase 6's responsibility.

### Webhook Handling

- **D-12:** Plaid webhooks arrive via `POST /webhooks/plaid` — a NestJS controller in the same EKS service as the API (see D-21). SQS is NOT used for the webhook receiver itself; the endpoint is synchronous. SQS + Lambda handles internal queuing of heavy processing triggered by webhooks if needed.
- **D-13:** Webhook types to handle in this phase:
  - `ITEM_LOGIN_REQUIRED` → update `plaid_items.status = 'error'`, set `error_code`, store in `plaid_items.last_refresh_error` — Phase 5 notification reads this state
  - `PENDING_EXPIRATION` → update `plaid_items.status = 'pending_expiration'`, store state for Phase 5 notification
  - `INVESTMENTS_DEFAULT_UPDATE` → trigger holdings refresh job for that item
  - `ERROR` → log to CloudWatch, update `plaid_items.error_code` and status

**Webhook endpoint:** `POST /webhooks/plaid` (NestJS controller, excluded from global JWT guard, protected by `PlaidWebhookGuard`)

### ACATS Pre-Authorization Data

- **D-14:** At link time, immediately call `/investments/auth/get` and store ACATS identifiers. This is the "pre-authorization" step that sets up liquidation capability.
- **D-14-Data stored:**
  - Delivering account number (`numbers.brokerage[].account`)
  - DTC participant number (`numbers.brokerage[].dtc_numbers[0]`)
  - Account holder name (from `owners[].names[0]`)

**`plaid_acats_auth` table:**
```
plaid_acats_auth:
  id                  UUID PK
  user_id             UUID FK
  plaid_item_id       VARCHAR FK → plaid_items.item_id
  plaid_account_id    VARCHAR
  account_number      VARCHAR (encrypted at rest via KMS)
  dtc_number          VARCHAR
  account_holder_name VARCHAR
  collected_at        TIMESTAMP
```

### Plaid Environments

Per `phase_1_plaid_integration.md` §2.2:
- **D-15:** Development uses Plaid Sandbox (fake data, free). Staging uses Plaid Development (real data, free, limited institutions). Production uses Plaid Production (all institutions, per-API pricing).
- **D-15-Note:** Plaid Development environment requires 100-item limit. Enough for all pre-launch testing.

### API Layer

- **D-16:** NestJS `PortfolioModule` exposes these endpoints (Phase 4 scope):

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/portfolio/link-token` | Create Plaid link_token for frontend |
| POST | `/portfolio/exchange-token` | Exchange public_token for access_token |
| GET | `/portfolio/holdings` | Return aggregated holdings for authenticated user |
| POST | `/portfolio/refresh` | Trigger on-demand portfolio refresh |
| GET | `/portfolio/accounts` | List linked Plaid items/accounts (exposes status + error_code) |
| DELETE | `/portfolio/accounts/:itemId` | Unlink a brokerage account |
| POST | `/webhooks/plaid` | Plaid webhook receiver (unauthenticated, signature-verified) |

### Phase 6 Data Contract

- **D-17:** Phase 6 (RiskModule) consumes portfolio data via `PortfolioModule` service methods — NOT by querying `portfolio_holdings` directly via Prisma. `PortfolioModule` is exported; `RiskModule` injects it.
- **D-17-Methods exposed by PortfolioService:**
  - `getSummary(userId)` → returns `{ totalValue, cashValue, securitiesValue, lastRefreshedAt }` — used for fast LTV calculation
  - `getHoldings(userId)` → returns full `portfolio_holdings` rows with security details — used for detailed risk analysis (position concentration, asset type, etc.)
- **D-18:** Phase 4 is a pure data pipeline — no caching of aggregated summaries in `PortfolioService`. Every call reads directly from Aurora. Phase 6 (RiskModule) owns its own caching strategy to avoid DB overload.
- **D-18-Rationale:** Phase 4 should not own cache invalidation logic. Phase 6 knows its recalculation frequency and can cache accordingly. Clean separation of concerns.
- **D-18-Provisional:** The direct DB query approach may evolve to event-driven (SNS/Kinesis) when Phase 6 is planned, depending on recalculation frequency requirements. Revisit at Phase 6 context gathering.

### AWS Infrastructure Ownership

- **D-19:** Phase 4 provisions all Plaid-specific AWS resources. Phase 2 provisions only base infra (EKS, Aurora, VPC, NAT Gateway, ElastiCache, shared CI/CD pipeline). The governing principle: each phase owns its own AWS resources.
- **D-19-Phase 4 SAM template provisions:**
  - KMS key for Plaid secrets (`23-street/{env}/plaid/*`)
  - Secrets Manager policy for Plaid access tokens
  - EventBridge Scheduler rule (daily 6:00 AM UTC)
  - Scheduled refresh Lambda function
  - SQS queue for internal async processing (if needed by webhook triggers)
  - Dead Letter Queue (DLQ) for SQS
  - CloudWatch alarms (see D-26)

- **D-20:** The daily holdings refresh job is implemented as **EventBridge Scheduler → Lambda** for MVP (not a Fargate task). This is a deliberate simplification for pre-launch scale.
- **D-20-MVP-rationale:** Lambda is simpler to deploy and maintain at low user counts. The 15-minute execution limit is not a concern at MVP scale.
- **D-20-Migration path:** When user count grows to the point where the refresh Lambda risks hitting the 15-minute limit, migrate to a Fargate scheduled task. This is a post-MVP upgrade, explicitly not in Phase 4 scope.

- **D-21:** Plaid webhook endpoint (`POST /webhooks/plaid`) is a NestJS controller in the same EKS service — NOT a separate Lambda. It is excluded from the global JWT guard and protected by `PlaidWebhookGuard` (reads raw request body, verifies `Plaid-Verification` header signature using Plaid's Node SDK helper). Raw body passthrough configured in `main.ts`.
- **D-21-Test requirement:** Extensive tests are required for the webhook handler. Bugs in the webhook handler must not crash the main API. The test suite is the safeguard for API uptime.

- **D-22:** Failed SQS message handling: after 3 retries, messages go to the DLQ. CloudWatch alarm fires when DLQ depth > 0. Messages preserved for manual investigation and replay.

- **D-23:** On-demand refresh rate limiting: NestJS Throttler guard with ElastiCache Redis store (from Phase 2). Key: `user:{userId}:portfolio:refresh`. TTL: 4 hours (matches the 1-per-4-hours limit). No new Redis infra — uses existing ElastiCache cluster.

- **D-24:** IAM roles — separate roles, principle of least privilege:
  - NestJS IRSA role: `secretsmanager:GetSecretValue` scoped to `23-street/{env}/plaid/*` only
  - Scheduled refresh Lambda role: Secrets Manager read + Aurora write (via VPC + security group) + EventBridge receive
  - Both roles are provisioned in Phase 4's SAM/CloudFormation template

- **D-25:** Network topology — Phase 4 uses Phase 2's VPC. EKS pods and Lambda run in private subnets. Outbound calls to Plaid's API route through Phase 2's NAT Gateway. Aurora remains in its isolated private subnet. No new VPC, subnets, or NAT Gateway in Phase 4.

- **D-26:** CloudWatch monitoring additions in Phase 4:
  - **Holdings refresh failure rate:** alarm if >5% of scheduled refresh Lambda invocations fail in a 24-hour window
  - **Plaid API latency:** alarm if p95 of Plaid API call duration > 10 seconds
  - **Stale holdings:** alarm if any active user's `portfolio_holdings.updated_at` is > 25 hours old (daily refresh should complete within 24h)
  - **Webhook processing lag:** alarm if p95 time from webhook receipt to Lambda completion > 60 seconds

### Holdings Refresh Failure Handling

- **D-27:** All delete + insert operations for holdings refresh are wrapped in `prisma.$transaction()`. If insert fails, the delete rolls back. User's existing `portfolio_holdings` rows are preserved with their original `updated_at` timestamps. The stale holdings alarm (D-26) catches stuck refresh states.

- **D-28:** On scheduled refresh failure: log error to CloudWatch, write failure details to `plaid_items.last_refresh_error`, retry automatically on the next scheduled run (next 6:00 AM UTC). Do NOT silently discard — the failure is stored in DB so Phase 5's notification service can surface it to the user.

- **D-29:** On on-demand refresh failure (Plaid rate limit, network error, API unavailable): return HTTP 503 + `Retry-After` header indicating when the user can retry. This allows the mobile app to surface a user-friendly "Try again in X minutes" message.

- **D-30:** User re-authentication flow: when a `plaid_items` row has `status = 'error'` and `error_code = 'ITEM_LOGIN_REQUIRED'`, recovery requires the user to re-link via Plaid Link Update Mode. Phase 8 implements the update mode flow. Phase 4 surfaces the error state via `GET /portfolio/accounts` (returns status + error_code per item). Phase 5 sends the notification prompting the user to re-link.

- **D-31:** Account removal (`DELETE /portfolio/accounts/:itemId`) — MVP: hard delete. Deletes `portfolio_holdings` rows for the item, deletes the `plaid_items` row, revokes the Plaid access token via `/item/remove`, removes the Plaid secret from Secrets Manager.
- **D-31-Post-MVP upgrade:** Soft delete with 30-day retention — marks `plaid_items` as deleted, retains `portfolio_holdings` for audit/support/account recovery. This is explicitly deferred; do not implement in Phase 4.

### Test Harness

- **D-32:** Plaid Link end-to-end test harness: `tools/plaid-test-harness.html` — a minimal standalone HTML file that loads Plaid Link Web SDK, calls `POST /portfolio/link-token` to get a `link_token`, opens Plaid Link, and posts the resulting `public_token` to `POST /portfolio/exchange-token`. Used only against Plaid Sandbox. NOT deployed to production. Committed to the repo for developer use.

- **D-33:** Webhook testing strategy: Jest unit tests cover all handler logic with mocked Plaid signature verification. For manual end-to-end testing, use ngrok to expose localhost and register the tunnel URL in the Plaid Dashboard as the webhook URL for the Sandbox environment.

- **D-34:** Webhook test file structure: one spec file per webhook type.
  - `plaid-webhook-investments.spec.ts` — `INVESTMENTS_DEFAULT_UPDATE` handler
  - `plaid-webhook-item.spec.ts` — `ITEM_LOGIN_REQUIRED`, `PENDING_EXPIRATION`, `ERROR` handlers

- **D-35:** Test coverage thresholds (Phase 4 MVP): **80% lines, 70% branches**. These are starting thresholds — increase them as the project moves from MVP toward production. Coverage tracked and enforced in CI (block merge if below threshold).

- **D-36:** Plaid Sandbox credentials: local dev uses `.env.test` (gitignored, never committed). CI pipeline uses Secrets Manager sandbox path (`23-street/staging/plaid/*`). Credentials are never hardcoded in test files.

- **D-37:** Required Sandbox test scenarios — Phase 4 is not complete until all of the following pass:
  1. **Happy path:** link account → exchange token → fetch holdings → data persisted correctly in `portfolio_holdings` and `securities`
  2. **Token expiry:** simulate `ITEM_LOGIN_REQUIRED` webhook → verify `plaid_items.status = 'error'` and `error_code` set
  3. **Rate limit:** simulate `RATE_LIMIT_EXCEEDED` from Plaid on on-demand refresh → verify HTTP 503 + `Retry-After` header
  4. **Account removal:** call `DELETE /portfolio/accounts/:itemId` → verify hard delete of holdings + Plaid `/item/remove` called
  - As Phase 4 functionality expands (future upgrades), the test suite MUST expand to cover all new functionality. Every system must be robust with comprehensive error handling.

</decisions>

<api_reference>
## Key API Endpoints (Phase 4 Usage)

### Plaid Endpoints Used

| Endpoint | When Called | Rate Limit |
|----------|-------------|------------|
| `POST /link/token/create` | User clicks "Link Account" | No limit |
| `POST /item/public_token/exchange` | After Plaid Link success | No limit |
| `GET /investments/holdings/get` | Each sync | 15/min per item |
| `GET /investments/refresh` | On-demand only | **2/day per item** |
| `GET /accounts/balance/get` | During sync for cash component | 15/min per item |
| `GET /accounts/get` | After link, and for ACATS | 15/min per item |
| `GET /investments/auth/get` | After link (ACATS pre-auth) | Cache; rarely changes |
| `POST /item/remove` | On account deletion | No limit |

### Critical Field Mappings

**From `/investments/holdings/get` response:**
- `holdings[].institution_value` → stored as `portfolio_holdings.institution_value` → Risk Engine denominator input
- `holdings[].quantity` → stored as `portfolio_holdings.quantity` → Anti-position sizing (Phase 5+)
- `securities[].ticker_symbol` → stored as `securities.ticker_symbol` → IBKR order placement mapping
- `securities[].cusip` → stored as `securities.cusip` → ACATS identification
- `securities[].type` → stored as `securities.type` → Liquidity classification in Risk Engine
- `holdings[].cost_basis` → stored as `portfolio_holdings.cost_basis` → Tax tracking

### PortfolioService Interface (consumed by Phase 6)

```typescript
// Exposed by PortfolioModule, injected into RiskModule
interface PortfolioService {
  getSummary(userId: string): Promise<{
    totalValue: number;
    cashValue: number;
    securitiesValue: number;
    lastRefreshedAt: Date;
  }>;
  getHoldings(userId: string): Promise<PortfolioHolding[]>;
}
```

</api_reference>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Plaid Integration Docs
- `1. Claude Context/2. Phase 1 Scope/phase_1_plaid_integration.md` — Full Plaid implementation roadmap: account setup, Plaid Link flow, Investments product, Investments Move product, production approval timeline (7–13 weeks total)
- `1. Claude Context/2. Phase 1 Scope/phase_1_risk_model_data_inputs.md` — Every Plaid API endpoint and field mapped to its risk model use; includes rate limits (Appendix A) and error handling matrix (Appendix C)
- `1. Claude Context/2. Phase 1 Scope/phase_1_tech_flow.md` §3 (Portfolio Linking Flow) and §8 (Phase 1→2 Handoff)

### Architecture
- `1. Claude Context/1. Full Project Scope/aws_hosting_architecture.md` §Phase 1 Workflows — Lambda for Plaid webhooks, SQS, Aurora, Fargate scheduled jobs
- `.planning/phases/02-monorepo-infrastructure/02-CONTEXT.md` — NestJS module structure, Aurora schema patterns, Lambda deployment via SAM, VPC/networking, ElastiCache setup, IAM patterns

### Requirements
- `.planning/REQUIREMENTS.md` — PORT-01, PORT-02, PORT-03, PORT-04 are the acceptance criteria for this phase

</canonical_refs>

<timing_risk>
## Timing Risk: Plaid Access Approval

Per `phase_1_plaid_integration.md` §2.4:
- Plaid Investments product access: **3–10 business day approval**
- Plaid Investments Move product access: **3–10 business days additional** (separate request)
- Full estimated implementation timeline: **7–13 weeks** from account creation to production go-live

**Action required before Phase 4 starts:** Plaid account created, Investments + Investments Move access both requested. This should happen during Phase 1 or 2 at the latest to avoid blocking Phase 4.

</timing_risk>

<deferred>
## Deferred to Later Phases

- **Risk bucket assignment and frequency escalation** — Phase 6. Phase 4 only moves data; Phase 6 acts on it.
- **IBKR contract mapping for anti-positions** — Phase 5+. Phase 4 stores `ticker_symbol` and `cusip` which will be used by the IBKR TWS module later.
- **ACATS transfer execution** — Liquidation Engine (v2 / post-funding). Phase 4 captures the authorization data; the actual transfer trigger is a v2 concern.
- **In-app Plaid Link UI** — Phase 8. Phase 4 builds the backend API; Phase 8 wires the mobile app frontend.
- **Plaid Production approval** — Requires a production review process with Plaid (submit use case, compliance documentation). Begin this during Phase 4 development so production approval is ready when Phase 8 launches.
- **Transaction history** — `/investments/transactions/get` is documented in `phase_1_risk_model_data_inputs.md` but not required for v1 risk model. Deferred — call pattern is identical to holdings if needed later.
- **User notifications on refresh failure** — Phase 5 (notification service). Phase 4 stores failure state in `plaid_items`; Phase 5 reads it and sends the notification.
- **Soft delete with 30-day retention on account removal** — Post-MVP upgrade. Phase 4 implements hard delete. Soft delete deferred for when the product is live.
- **Fargate migration for scheduled refresh** — Post-MVP. Phase 4 uses Lambda for the refresh job. Migration to Fargate task needed when user count pushes the Lambda toward the 15-minute execution limit.
- **Event-driven data contract with Phase 6** — May evolve to SNS/Kinesis if Phase 6 requires it. Revisit at Phase 6 context gathering.

</deferred>

---

*Phase: 04-plaid-portfolio-linking*
*Context gathered: 2026-03-24*
*Context updated: 2026-03-24*
