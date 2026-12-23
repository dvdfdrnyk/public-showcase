# Phase 6: Risk Engine & Credit Modeling — Context

**Gathered:** 2026-03-24
**Updated:** 2026-05-15 (Tier 3 founder-pre-team-ratification walkthrough added)
**Status:** Ready for planning (D-01..D-22 = post-MVP architectural reference; Tier 3 draft = MVP-locked decisions, awaiting formal team ratification)

<domain>
## Phase Boundary

Build the system that continuously measures each user's debt-to-portfolio ratio, classifies them into a risk bucket, recalculates on portfolio changes and balance changes, and produces a credit limit recommendation from LTV data. This is the core IP of The Standard — the algorithm that replaces FICO.

**What this phase delivers:**
- LTV (Loan-to-Value) / debt-to-portfolio ratio calculation engine
- Risk bucket classification: Low / Medium / High / Critical (≥85% = liquidation threshold)
- Tiered monitoring architecture: daily (Low) → 4-hour (Medium) → real-time streaming (High)
- Bucket transition logic with EventBridge event emission
- Customer notification triggers at each threshold crossing
- Credit limit recommendation calculation (output to Phase 2 / v2 credit origination)
- IBKR TWS real-time market data integration for High-risk accounts
- Liquidation preparation data pipeline (positions snapshot, ACATS validation)

**What this phase does NOT deliver:**
- Anti-position placement (part of Liquidation Engine — v2)
- ACATS transfer execution (Liquidation Engine — v2)
- Issuing-bank credit origination (v2 — requires an issuing-bank partner + funding)
- The UI for risk status display (Phase 8 connects the app to real data)

**Dependencies:** Phase 4 (Plaid holdings data) must be complete. Phase 5 (IBKR EC2 TWS Gateway) must be provisioned (Phase 6 uses it for real-time market data).

</domain>

<decisions>
## Implementation Decisions

### Core Formula

```
Debt-to-Portfolio Ratio = (Outstanding Debt Balance) / (Total Portfolio Value) × 100

Where:
  Outstanding Debt = Sum of all credit extended (internal debt ledger)
                     → v1 demo: seeded demo value or $0 (no real issuing-bank credit yet)
                     → v2 live: real outstanding balance from the issuing bank's ledger
  Total Portfolio Value = SUM(portfolio_holdings.institution_value) WHERE user_id = :userId
                          + SUM(accounts.balance.current) for cash positions
```

- **D-01:** In v1 demo mode, outstanding debt is seeded from the demo account setup (configurable). In v1 for real accounts, debt is $0 (no live card exists yet). The risk engine is built for v2 production from day one — demo mode is just a seed value.
- **D-02:** Portfolio value uses `institution_value` from the most recent Plaid sync as the base. For Medium and High risk tiers, real-time price updates from IBKR TWS adjust this dynamically (see §Tiered Monitoring).

### Risk Buckets

Per `phase_1_tech_flow.md` §5.3 and `phase_1_risk_model_data_inputs.md` §3.3:

| Bucket | Debt Ratio | Monitoring Frequency | Primary Data Source |
|--------|-----------|---------------------|---------------------|
| **Low Risk** | < 50% | Daily | Plaid `/investments/holdings/get` |
| **Medium Risk** | 50%–70% | Every 4 hours | Plaid + IBKR TWS `reqMktData()` |
| **High Risk** | 70%–85% | Real-time streaming | IBKR TWS streaming exclusively |
| **Liquidation** | ≥ 85% | Immediate — all endpoints | Full pipeline triggered |

- **D-03:** Bucket boundaries are hard business rules. They are NOT configurable by users. They are stored as application-level constants, not database configuration.

**Alert thresholds (early warning system):**

| Threshold | Action |
|-----------|--------|
| 45% | Warning notification ("approaching medium risk") |
| 50% | Enter Medium Risk — increase monitoring, notify customer |
| 65% | Urgent notification ("approaching high risk"), offer options (reduce balance, add collateral) |
| 70% | Enter High Risk — intensive monitoring, prepare liquidation data |
| 82% | Final warning — "24-hour grace period" notification |
| 85% | **Liquidation trigger** — freeze credit line, begin anti-position + ACATS flow |

### Tiered Monitoring Architecture

**Low Risk (< 50%) — Daily:**

- **D-04:** NestJS `@Cron('0 6 * * *')` decorator inside `RiskModule` running in EKS, triggers at 6 AM UTC daily. **MVP choice** — no separate infrastructure. EventBridge Scheduler → Lambda (per-tier) and Fargate (dedicated task) are documented upgrade paths for when user volume or calculation complexity warrants isolated compute.
- **D-04-Flow:** Pull `portfolio_holdings` from Aurora (already refreshed by Phase 4 daily sync) → calculate ratio → update `user_risk_profiles.current_bucket` → emit `RiskBucketCalculated` event to EventBridge (for audit log).
- **D-04-Cost:** Minimal — runs once per day, reads from Aurora (no external API calls for Low Risk users).

**Medium Risk (50%–70%) — Every 4 Hours:**

- **D-05:** `@Cron('0 */4 * * *')` in `RiskModule` (same EKS service). Subscribes to IBKR TWS `reqMktData()` for the user's security positions to get real-time price adjustments at recalculation time (not continuous streaming — polling at the cron interval).
- **D-05-Flow:** Trigger Plaid `/investments/refresh` (burns daily quota — use sparingly) → retrieve updated holdings → fetch live prices from IBKR TWS for positions → recalculate ratio with live prices → update bucket. **(MVP: Plaid /investments/refresh per-recalculation omitted; uses Aurora-cached quantities + IBKR live prices. Full D-05-Flow with Plaid refresh is a post-MVP upgrade.)**
- **D-05-Customer notification:** Send email notification when entering Medium Risk (SMTP via NotificationModule — see D-19). In-app alert showing current ratio and recommended action.

**High Risk (70%–85%) — Real-Time Streaming:**

- **D-06:** IBKR TWS persistent socket connection with real-time market data subscriptions. The EC2 TWS Gateway (provisioned in Phase 5) is used here for the first time at full capacity.
- **D-06-Flow:**
  1. Subscribe to `reqMktData()` for all positions in the user's portfolio
  2. Subscribe to `reqAccountSummary()` for net liquidation value
  3. Subscribe to `reqRealTimeBars()` for 5-second intraday bars (volatility detection)
  4. On each price update: recalculate ratio → check against thresholds
  5. If ratio crosses 82%: trigger final warning event
  6. If ratio crosses 85%: emit `LiquidationTriggered` event to EventBridge
- **D-07:** High Risk monitoring uses a **direct persistent WebSocket** from `IbkrTwsService` (NestJS, running in EKS) to the EC2 TWS Gateway. **Kinesis is deferred to v2** — it becomes relevant when user volume makes a direct socket connection a bottleneck. The Kinesis pattern (TWS Gateway publishes to Kinesis; Risk Service consumes from Kinesis) is documented as the production-scale upgrade but is not built in Phase 6.
- **D-08:** IBKR TWS rate limits (from `phase_1_risk_model_data_inputs.md` Appendix B):
  - Max 50 simultaneous market data subscriptions (100 with data bundle)
  - Max 100 concurrent real-time bar subscriptions
  - Account summary auto-refreshes every 3 minutes
  - If more than 50 High Risk users simultaneously: prioritize by proximity to 85% threshold

**Liquidation Trigger (≥ 85%):**

- **D-09:** Liquidation trigger emits `LiquidationTriggered` event to EventBridge. Phase 6 ends here — the Liquidation Engine (v2) consumes this event and handles anti-positions + ACATS. Phase 6 only needs to:
  1. Freeze credit line (set `users.credit_frozen = true`)
  2. Capture final portfolio snapshot (positions + values at moment of trigger)
  3. Emit event with snapshot for Liquidation Engine to consume
  4. Notify customer of liquidation initiation

### Bucket Transition Logic

- **D-10:** On every recalculation:
  1. Calculate new ratio
  2. Compare to `user_risk_profiles.current_bucket`
  3. If bucket CHANGED:
     - Update `current_bucket` in Aurora
     - Update monitoring frequency (schedule adjustment)
     - Emit `RiskBucketChanged` event to EventBridge (consumed by Notification Service)
     - If escalating to High Risk: begin liquidation preparation (snapshot positions, validate ACATS auth)
     - If escalating to Liquidation: emit `LiquidationTriggered`
  4. If bucket unchanged: only update `last_calculated_at` and ratio value

**`user_risk_profiles` table:**
```
user_risk_profiles:
  id                     UUID PK
  user_id                UUID FK → users.id (unique)
  current_bucket         ENUM: low | medium | high | liquidation
  debt_to_portfolio_ratio DECIMAL(6,4)  ← stored as 0.xxxx (e.g. 0.4523 = 45.23%)
  total_portfolio_value  DECIMAL(18,2)
  outstanding_debt       DECIMAL(18,2)
  credit_limit_recommendation DECIMAL(18,2) (nullable — set when Phase 2 handoff data is ready)
  last_calculated_at     TIMESTAMP
  bucket_changed_at      TIMESTAMP
  monitoring_frequency   ENUM: daily | four_hourly | realtime
  liquidation_triggered  BOOLEAN DEFAULT false
  liquidation_triggered_at TIMESTAMP (nullable)
  credit_frozen          BOOLEAN DEFAULT false
```

### Credit Limit Recommendation

- **D-11:** The credit limit recommendation is the Phase 1 → Phase 2 handoff value. Formula:
```
Credit Limit = Total Portfolio Value × LTV Factor × Liquidity Discount

Where:
  LTV Factor = 0.25 (max 25% of portfolio as credit — conservative for MVP)
  Liquidity Discount = weighted average of position liquidity scores
    equity/etf: 1.0 (fully liquid)
    mutual_fund: 0.85 (T+1 settlement lag)
    fixed_income: 0.80
    cryptocurrency: 0.70
    illiquid/restricted: 0.0 (unvested shares excluded entirely)
```

- **D-11-Note:** LTV Factor (25%) is a conservative starting point. Post-funding, this becomes a configurable parameter per the issuing bank's credit origination requirements. Do not hard-code as a magic number — store in config table.
- **D-12:** Credit limit is stored in `user_risk_profiles.credit_limit_recommendation` and included in the `RiskBucketCalculated` EventBridge event payload for Phase 2 consumption.

### Data Sources by Risk Tier

Per `phase_1_risk_model_data_inputs.md` §2 and §3:

| Data | Low Risk Source | Medium Risk Source | High Risk Source |
|------|-----------------|-------------------|-----------------|
| Portfolio value | Aurora (Plaid daily sync) | Plaid refresh + IBKR prices | IBKR TWS `reqAccountSummary()` |
| Position prices | Plaid `institution_price` (stale OK) | IBKR TWS `reqMktData()` | IBKR TWS real-time streaming |
| Cash balance | Aurora (Plaid daily) | Plaid `/accounts/balance/get` | IBKR `TotalCashValue` tag |
| Debt balance | Internal ledger (Aurora) | Internal ledger | Internal ledger (every hour) |
| Volatility | Not needed | Not needed | IBKR `reqRealTimeBars()` 5-sec bars |

### IBKR TWS Integration (Phase 6 First Use)

- **D-13:** `IbkrTwsService` (NestJS service) manages the persistent socket connection to the EC2 TWS Gateway. Connection is initialized on application startup. Reconnection logic handles drops automatically.
- **D-14:** TWS API methods used in Phase 6:
  - `reqMktData(tickerId, contract, genericTickList, snapshot, regulatorySnapshot, mktDataOptions)` — subscribe to real-time bid/ask/last for a security
  - `reqAccountSummary(reqId, group, tags)` — portfolio-level net liquidation value
  - `reqRealTimeBars(tickerId, contract, barSize, whatToShow, useRTH, realTimeBarsOptions)` — 5-second bars for volatility
  - `reqPositions()` — all positions across all sub-accounts (used for ACATS completion detection)
  - `cancelMktData(tickerId)` — clean up subscriptions when user exits High Risk
- **D-15:** IBKR TWS pacing must be respected. Implement a rate limiter in `IbkrTwsService`:
  - Historical data: max 6 requests per 2 seconds, max 60 per 10 minutes
  - Market data subscriptions: cap at 50 (prioritized by proximity to liquidation threshold)
  - When cap is reached: queue new subscriptions, drop subscriptions for users furthest from threshold

### EventBridge Event Catalog (Phase 6 Emits)

| Event | When | Payload |
|-------|------|---------|
| `RiskBucketCalculated` | After every recalculation | userId, ratio, bucket, portfolioValue, creditLimitRec, timestamp |
| `RiskBucketChanged` | When bucket transitions | userId, previousBucket, newBucket, ratio, timestamp |
| `LiquidationTriggered` | When ratio ≥ 85% | userId, ratio, portfolioSnapshot, positionsList, ibkrAccountId, acatsAuthData |
| `PortfolioValueUpdated` | When Phase 4 refreshes data | userId, newValue, previousValue, delta |

### Caching Layer

- **D-16:** ElastiCache (Redis) stores the most recent risk calculation per user. Key: `risk:{userId}`, TTL aligned to bucket frequency:
  - Low: 24 hours
  - Medium: 4 hours
  - High: 10 seconds (near real-time)
- **D-16-Purpose:** API calls to `GET /portfolio/risk-profile` return cached value instantly rather than re-querying Aurora. The background job updates the cache; the API reads from it.

### Phase 1 → Phase 2 Handoff Data

Per `phase_1_tech_flow.md` §8:

| Data | Description | v2 Usage |
|------|-------------|----------|
| `credit_limit_recommendation` | LTV-derived credit limit | Issuing-bank credit origination input |
| `total_portfolio_value` | Sum of all linked holdings | Credit limit validation |
| `current_bucket` | Risk tier at time of application | Credit decision gate |
| `portfolio_composition` | Asset types and concentrations | LTV adjustment factors |
| `ibkr_account_id` | Custodial account reference | Liquidation target |

- **D-17:** These values are available in `user_risk_profiles` + `ibkr_accounts` tables. Phase 2 (v2) reads them from the database. No separate handoff mechanism needed — same Aurora cluster.

### API Layer

- **D-18:** NestJS `RiskModule` exposes:

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/risk/profile` | Current risk bucket, ratio, credit limit rec (from cache) |
| POST | `/risk/recalculate` | Force immediate recalculation (internal/admin) |
| GET | `/risk/history` | Risk ratio history for user (trend chart data) |

### Notification Service

- **D-19:** A `NotificationModule` in NestJS handles all risk threshold notifications. Three-tier upgrade path:
  - **MVP:** Nodemailer with a configurable SMTP connection (e.g. Mailtrap in dev/staging). Email only — no push. Zero new vendor dependencies.
  - **Production:** Migrate SMTP target to AWS SES (swap transport config only). Add SNS → APNs/FCM for mobile push when Phase 8 (live app) is deployed.
  - **Final:** Upgrade email transport to SendGrid (or comparable); upgrade push to Firebase FCM. Triggered when volume or deliverability requires it.
- **D-19-Interface:** `NotificationModule` exposes a single `notify(userId, event: NotificationEvent)` method. The caller doesn't know the transport. Swapping SMTP → SES → SendGrid is a config change, not a code change.
- **D-19-Phase 6 scope:** MVP tier only (Nodemailer SMTP). SES and FCM are not provisioned in Phase 6.

### Risk History Storage

- **D-20:** `user_risk_profile_snapshots` table in Aurora. A row is appended on every recalculation. `GET /risk/history` queries this table and returns the ratio trend.

```
user_risk_profile_snapshots:
  id                     UUID PK
  user_id                UUID FK → users.id
  debt_to_portfolio_ratio DECIMAL(6,4)
  total_portfolio_value  DECIMAL(18,2)
  outstanding_debt       DECIMAL(18,2)
  bucket                 ENUM: low | medium | high | liquidation
  calculated_at          TIMESTAMP
  triggered_by           ENUM: scheduled | on_demand | portfolio_refresh | balance_change
```

- **D-20-Upgrade:** DynamoDB time-series table is the documented upgrade path when write throughput from a large user base makes Aurora the bottleneck. Not built in Phase 6.
- **D-20-Retention:** No automated purge in Phase 6. Post-MVP: add a retention policy (e.g. keep 90 days of snapshots).

### Demo Risk Tier — Configurable Override

- **D-21:** Demo accounts support a **risk tier override** for investor demos. The `users` table (or a `demo_config` seed table) includes a `demo_risk_tier` field: `low | medium | high`. The `RiskService` checks `account_type = 'demo'` and returns pre-seeded profile data matching the selected tier rather than running the calculation.
- **D-21-Seed values per tier:**
  | Tier | Portfolio Value | Outstanding Debt | Ratio |
  |------|----------------|-----------------|-------|
  | Low | $500,000 | $50,000 | 10% |
  | Medium | $250,000 | $155,000 | 62% |
  | High | $250,000 | $190,000 | 76% |
- **D-21-Switching:** A presenter (or admin API `PATCH /demo/risk-tier`) can switch the demo account's tier before a demo session. No re-seeding or redeploy required.
- **D-21-Note:** Demo risk profile snapshots are also seeded (fake history) so `GET /risk/history` returns a believable trend chart rather than a single data point.

### LTV Config Table

- **D-22:** A `risk_config` table in Aurora stores all tunable risk engine parameters. Seeded via Prisma migration. Loaded at `RiskService` startup and held in memory (refreshed on service restart). Never re-queried on every calculation.

```
risk_config:
  id          UUID PK
  key         VARCHAR UNIQUE  -- e.g. 'ltv_factor', 'liquidity_discount_equity'
  value       DECIMAL(10,6)
  description TEXT
  updated_at  TIMESTAMP
```

- **D-22-Seed values:**
  | Key | Value | Description |
  |-----|-------|-------------|
  | `ltv_factor` | 0.25 | Max 25% of portfolio as credit limit |
  | `liquidity_discount_equity` | 1.0 | Stocks, ETFs: fully liquid |
  | `liquidity_discount_mutual_fund` | 0.85 | T+1 settlement lag |
  | `liquidity_discount_fixed_income` | 0.80 | |
  | `liquidity_discount_crypto` | 0.70 | |
  | `liquidity_discount_illiquid` | 0.0 | Unvested/restricted shares excluded |
- **D-22-Note:** Changing these values post-funding (e.g. the issuing bank requires different LTV parameters) is a single SQL update + service restart, not a code change.

</decisions>

<tier_3_decisions>
## Tier 3 Decisions — Team-Ratified

**Status:** LOCKED — team-ratified 2026-05-15. All six T3-XX answers below are the team's decisions.
**Captured:** 2026-05-15 via `/gsd:discuss-phase 6` walkthrough; ratified same day.
**Source chart:** `.planning/phases/06-risk-engine-credit-modeling/06-TIER-3-DESIGN-DECISIONS-FOR-REVIEW.md` (rows #1–#6).

**Structure-locked, content-provisional pattern:** T3-03 (reason-codes enum) and T3-04 (retention constant) follow the "structure-lock, content-provisional" pattern — the implementation shape is team-ratified; the specific values live as config constants amendable without code surgery when compliance documentation arrives. T3-01 (cron cadence) and T3-02 (Yahoo→IBKR cutover, market-data persistence DB) carry future-review notes contingent on the bucket classifier (post-MVP) and Phase 5 Gateway timing. T3-05's 7-day grace window and T3-06's lenient interpretation are both fully content-locked under team ratification.

**Relationship to D-01..D-22 above:** The original D-01..D-22 decisions captured the *pre-rescoping* Phase 6 design (collateralized credit + bucket-tier monitoring + IBKR streaming + liquidation pipeline). Per the 2026-05-01 business-model revision (`.planning/PROJECT.md` [Business model 2026-05-01]), MVP Phase 6 scope narrows to APR-tier-assignment + standard unsecured-credit risk pricing emitted as a LendAPI custom attribute (`REQUIREMENTS.md` APR-01). Bucket-tier monitoring, IBKR streaming, and the liquidation pipeline are **post-MVP**. The T3-XX decisions below are **the MVP-locked answers**; D-01..D-22 remain valid as the **post-MVP architectural reference** for when the collateralized-credit product ships.

### T3-01 — Refresh cadence (chart decision #1)

**Design lock:** Refresh cadence is **bucket-driven**, not single-global. Riskier portfolios refresh more frequently; less risky ones less. Bucket bands + per-bucket cadences are **downstream of payment-network and bank compliance requirements** (Visa scheme rules, issuing-bank policies, state lender licensing) — those constrain what cadence is acceptable. Aligns with existing D-03..D-06 (Low daily / Medium 4h / High real-time) which remain valid as the post-MVP reference.

**MVP interim:** Because the bucket classifier itself is post-MVP, MVP runs the engine on every successful `refreshHoldings()` event + a nightly cron @ 6 AM UTC (treat-everyone-as-low-risk). Forward-compatible with the eventual "Low Risk = daily" bucket: when buckets ship, the cron stays for the Low tier; Medium and High tiers add their own schedules.

**Active-items predicate:** Cron operates on `plaidItem.status IN (active, login_required)` so it continues serving last-good assessments during the 7-day grace window (cross-link T3-05).

**Future review:** Bucket bands + per-bucket cadences + cron schedule per tier — when the bucket classifier is built, revisit per Visa/issuing-bank/state-lender constraints (see canonical refs research stub).

### T3-02 — Latency budget + market-data lanes (chart decision #2)

**Hot-path pattern:** Read-through from the `RiskAssessment` table on LendAPI Decision Engine pulls. No live engine recompute synchronously. Target SLA P95 < 100ms for the read-through path. Recompute happens on Plaid refresh + nightly cron (per T3-01); LendAPI reads the last persisted row.

**Data-flow lanes (locked design):**
- **Plaid** = portfolio/holdings discovery only. Provides what symbols cardholder owns + quantities + account metadata. **Does NOT provide live market data.**
- **IBKR TWS** = live market data (post-MVP production source). Provides price/bid/ask/volatility for symbols Plaid surfaced.
- **Yahoo Finance** = throwaway MVP placeholder for market data. Hard cutover the moment Phase 5 (IBKR Gateway) is operational. **No coexistence period.**
- **Market-data persistence DB** = scheduled IBKR pulls populate a table; reads (engine recompute + end-user views) pull from the table, **not live IBKR per call**. Two cache layers: `RiskAssessment` (engine output) ← `market-data-DB` (price cache) ← IBKR TWS (source).

**Future review:** Bucket-specific staleness thresholds (Low: 24h, Medium: 4h, High: forces synchronous recompute) — locked into design intent but deferred until buckets ship.

**MVP interim:** Yahoo per-symbol cache 5-min TTL; homogeneous staleness across all cardholders (treat-everyone-as-low-risk; mirrors T3-01 interim).

### T3-03 — ECOA-aligned reason-code taxonomy (chart decision #3)

**Structure lock:** Engine → ECOA mapping lives in a **single source-of-truth file** at `apps/api/src/risk-engine/reason-codes.ts`. 23-street reason codes as one enum; ECOA-9 codes as another; explicit `Map` between them. **No reason codes thrown as string literals elsewhere in code.** Easily greppable; single-file edit when content changes.

**Approval-vs-adverse classification (provisional):**
- `unconnected_30pct` and `apr_tier_12` → approval-with-terms (NOT adverse action)
- `plaid_link_required` (new code from T3-05) → approval-with-terms
- `engine_fallback_placeholder`, `holding_excluded_no_ticker`, etc. → adverse-action-with-reason (mapped to "value of collateral / insufficient documentation" category in the ECOA-9 set)

**LMS coupling:** 23-street emits reason codes; the chosen LMS (LendAPI Embarc or Peach Finance, vendor TBD per `REQUIREMENTS.md` LENDAPI-02) owns FCRA/ECOA-compliant notice generation. 23-street's enum must align with whatever taxonomy the LMS expects.

**Content provisional — awaits compliance documentation.** Current mapping is best-guess per chart recommendation. Final mapping awaits legal/compliance review. When docs land, content updates are single-file edits per the structure-lock guarantee.

### T3-04 — Retention (chart decision #4)

**MVP default: indefinite retention** of `RiskAssessment` rows. Retention policy is a config constant (single source of truth, easily amended).

**Rationale:** GLBA Safeguards Rule (16 CFR 314.4(c)(6)) allows indefinite retention for legitimate business purpose; CCPA/CDPA/CPA/CPRA exceptions cover risk-decision data; FCRA §623 furnishing dispute defense *requires* long retention; Reg B §1002.12 mandates 25-month minimum for adverse-action records (floor, not ceiling); industry norm for lenders is 7+ years. The chart's original 90-day cap was minimization-biased and overconservative relative to actual legal/business norms.

**User-account-closure path:** Existing cascade-delete behavior stays (already shipped Phase 5.1 Tier 1). Preserves CCPA right-to-delete compliance per individual user request. **No scheduled purge job in MVP.**

**Future intent — anonymization (post-MVP):** Scrub userId/personal identifiers from `RiskAssessment` rows for aggregate stats / analytics / model retraining use cases. Specifics (which fields to scrub, re-identification risk for holdings shape, aggregation policy) deferred until stats use cases are concrete enough to define "anonymize" precisely.

**Content provisional — awaits compliance documentation** (same docs pending as T3-03). When docs land, the retention config constant can be amended without code surgery.

### T3-05 — Degraded-Plaid behavior (chart decision #5)

**Part A — Engine behavior on `plaidItem.status ∈ {login_required, error}`:**
Serve last-good `RiskAssessment` for **7 days** from the event. Cardholder receives a re-auth banner from day 1; APR holds at last-good value during the grace window. After 7 days, engine degrades to `unconnected_30pct` with new reason code `plaid_link_required` (approval-with-terms classification per T3-03). **7-day window is a config constant** (same structure-lock pattern as T3-03/T3-04).

**Part B — Controller-coalesce at the webhook seam:**
When `webhook_code=ERROR` arrives with nested `error.error_code=ITEM_LOGIN_REQUIRED`, the `PlaidWebhookController` writes `status=login_required` (NOT `status=error`). Resolves Sandbox-vs-Production webhook-shape divergence (Sandbox nests; Production emits top-level `webhook_code=ITEM_LOGIN_REQUIRED`); downstream consumers check **exactly one** field. Originating webhook payload is logged regardless of which shape arrives.

**Cross-links:**
- T3-01: Cron's active-items predicate includes `status=login_required` so last-good is served during the grace window.
- T3-03: `plaid_link_required` reason code added to the source-of-truth enum.

**Future review alternatives noted (audit-trail only, not MVP):** Alternative grace-window lengths (3d / 14d); accept dual webhook shapes downstream as an alternative to controller-coalesce.

### T3-06 — Foreign-listed equities, eligibility-filter (chart decision #6)

**Team-ratified 2026-05-15:** **Any ticker on a US exchange is valid.** ADR-subtype and foreign-issuer-country are NOT bases for exclusion when the security trades on a US exchange.

**Implementation: lenient 1b + 2b.**

- **Lenient 1b** (gate #1, ADR-subtype): **Relocate gate #1 below gate #3** in `apps/api/src/eligibility/strategy-classifier.ts:236-270`. Gate #3 catches explicit foreign MIC first; gate #1 then operates only on surviving ADRs (MIC is null OR in `US_MIC_SET`), so gate #1 becomes effectively a no-op for those — ADR passes. **Null-MIC ADRs pass** (Plaid-Sandbox-friendly; reflects the team's "any US-exchange" intent).
- **2b** (gate #3, foreign-primary-MIC): Ratify existing null-tolerant gate behavior. Null MIC = US-presumed. Explicit foreign MIC = drop. **No code change for 2b**; spec amendment only.

**Bundle when team formally ratifies (single atomic commit):**
1. Classifier relocate (~5 lines at `strategy-classifier.ts:236-244`)
2. **F12** fixture (TSM, `subtype: 'depositary receipt'`, MIC=XNYS, USD) → asserts `equity_long`
3. **F13** fixture (TSM, `subtype: 'depositary receipt'`, MIC=null, USD) → asserts `equity_long` — locks the null-MIC ADR pass-through case
4. Spec amendment to `.planning/research/COLLATERAL-ELIGIBILITY.md` Section A: "drop all ADRs" → "drop ADRs whose MIC is explicitly non-US."

**⚠ Failure-mode audit trail — lenient interpretation accepts a known risk.**
Lenient-1b + 2b + F13 fails OPEN on ambiguous Plaid metadata: a holding with `subtype: 'depositary receipt'` + `MIC: null` is treated as US-presumed and passes the eligibility filter. **The trade-off was deliberate:** team confirmed on 2026-05-15 that "any US-exchange ticker is valid," and Plaid Sandbox routinely returns null MIC for legitimately US-listed ADRs — so a stricter interpretation (drop null-MIC ADRs) would unfairly exclude correct holdings.

**Known residual risk:** if Plaid surfaces a non-US-exchange-listed ADR with null MIC (e.g., a foreign primary listing whose metadata didn't include the exchange code), it slips through into the engine and contributes to the credit-limit recommendation.

**Detection:** per-holding eligibility-reason logging (deferred follow-up #5 in `.planning/research/BETA6-FIXTURE-SWEEP-FINDINGS.md` §7) — once shipped, null-MIC pass-throughs are auditable per cardholder.

**Remediation if mis-admission is observed in production:**
- Flip to strict-1b (`&& MIC not in US_MIC_SET`), drop F13, accept the Sandbox-data-quality hit on legitimately US-listed null-MIC ADRs; OR
- Escalate to sub-option 2c (OpenFIGI active lookup) for affirmative US-exchange confirmation on ambiguous MICs.

**Decision lineage preserved:**
1. 2026-05-14 Beta-6 fixture-harness sweep surfaces Uranium preset partial-fail (`7ed38fa`)
2. 2026-05-14 decision #6 promoted from candidate to landed in chart (`59073d7`)
3. 2026-05-14 F11 (CCJ NYSE-listed common stock) shipped — decision-agnostic regression baseline (`fd872bc`)
4. 2026-05-14 chart row #6 revised with two-axis framing (`99022f0`)
5. 2026-05-14 F12 deferred via path γ (`c05687d`) pending team vote
6. 2026-05-15 team informally pre-confirms "any US-exchange ticker valid" direction; founder walkthrough locks lenient-1b + adds F13 to bundle (`bb0187a`)
7. **2026-05-15 team formally ratifies all six T3-XX decisions as drafted; bundle ships in companion commit (this CONTEXT.md update)**
8. *(Future, conditional on production-observed mis-admission)* Remediation per above

**Edge case acknowledged at ratification:** A US cardholder may hold an ADR where Plaid surfaces the foreign primary MIC (e.g., TSM with MIC=XTSE) rather than the US secondary (XNYS). Under lenient-1b that holding drops via gate #3. Accepted v1 trade — alternative is OpenFIGI active lookup (sub-option 2c), deferred to post-MVP.

</tier_3_decisions>

<api_reference>
## Key IBKR TWS Methods Used (Phase 6)

Per `phase_1_risk_model_data_inputs.md` §3.3 and Appendix B:

| Method | Data Provided | Risk Use |
|--------|--------------|----------|
| `reqAccountSummary()` | `NetLiquidation`, `TotalCashValue`, `GrossPositionValue`, `MaintMarginReq`, `ExcessLiquidity` | Real-time portfolio valuation |
| `reqPositions()` | Multi-account positions with average cost | Position aggregation for all custodial accounts |
| `reqMktData()` | Real-time bid/ask/last, volume, option greeks | Current security valuation |
| `reqHistoricalData()` | OHLC bars | Volatility calculation (VaR modeling) |
| `reqRealTimeBars()` | 5-second intraday bars | Rapid devaluation detection for High Risk |
| `reqContractDetails()` | Contract specifications | Map Plaid ticker_symbol to IBKR contract (required for anti-position prep) |

**IBKR Account Summary Tags used:**
`NetLiquidation`, `TotalCashValue`, `GrossPositionValue`, `MaintMarginReq`, `ExcessLiquidity`, `BuyingPower`

**IBKR Market Data Tick IDs used:**
`1` (bid), `2` (ask), `4` (last), `8` (volume), `21` (avg volume), `236` (shortable shares — pre-stage for liquidation engine)

</api_reference>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Risk Model Docs
- `1. Claude Context/2. Phase 1 Scope/phase_1_risk_model_data_inputs.md` — Complete API-to-field mapping for all risk model inputs; rate limits; error handling; data refresh strategy (Appendix D)
- `1. Claude Context/2. Phase 1 Scope/phase_1_tech_flow.md` §5 (Risk Monitoring Flow), §6 (Liquidation Flow), §8 (Phase 1→2 Handoff) — Full workflow including alert triggers, bucket monitoring by tier, liquidation sequence

### Architecture
- `1. Claude Context/1. Full Project Scope/aws_hosting_architecture.md` — EventBridge event flow diagram, Kinesis for real-time streaming, ElastiCache usage, EC2 TWS Gateway spec
- `.planning/phases/02-monorepo-infrastructure/02-CONTEXT.md` — Kinesis, EventBridge, ElastiCache provisioned here; Phase 6 uses them
- `.planning/phases/04-plaid-portfolio-linking/04-CONTEXT.md` — Data model for `portfolio_holdings` and `securities` tables consumed by the risk engine
- `.planning/phases/05-ibkr-custodial-accounts/05-CONTEXT.md` — EC2 TWS Gateway provisioned here; Phase 6 uses it for real-time data

### Requirements
- `.planning/REQUIREMENTS.md` — RISK-01..04, APR-01, REVENUE-01..03, BUREAU-01, LENDAPI-01..05 are the acceptance criteria for this phase (post-2026-05-01 rescoping; RISK-01..04 are now interpreted as APR-tier-assignment + recommendation-shape per the scope note at line 58)

### Tier 3 Draft (added 2026-05-15)
- `.planning/phases/06-risk-engine-credit-modeling/06-TIER-3-DESIGN-DECISIONS-FOR-REVIEW.md` — Team-review chart with the six Tier 3 decisions. Source of the founder draft answers in `<tier_3_draft_walkthrough>` above.
- `.planning/research/BETA6-FIXTURE-SWEEP-FINDINGS.md` §3, §7 — Two-axis framing for decision #6 (foreign-listed equities); deferred follow-up #5 (per-holding eligibility-reason logging) is the detection hook for T3-06's failure-mode audit trail.
- `.planning/phases/06-risk-engine-credit-modeling/REFRESH-CADENCE-PRIMER.md`, `LATENCY-BUDGET-PRIMER.md`, `REASON-CODE-TAXONOMY-PRIMER.md`, `RETENTION-POLICY-PRIMER.md`, `DEGRADED-PLAID-PRIMER.md` — Per-decision deep dives backing T3-01..T3-05.
- `apps/api/src/eligibility/strategy-classifier.ts:236-270` (gate logic) + `:26` (`US_MIC_SET`) — Code seam for T3-06's lenient-1b classifier relocate.
- `.planning/research/COLLATERAL-ELIGIBILITY.md` Section A — Spec wording to amend in the T3-06 bundle.

### Research-Needed Stubs (added 2026-05-15)
- **Compliance refresh-cadence requirements** — Visa scheme rules, issuing-bank policies, state lender licensing constraints on how frequently the risk engine may refresh customer portfolios. Surfaces during bucket-classifier post-MVP implementation. Owner: legal review + the issuing bank.
- **Compliance taxonomy + LMS reason-code expectations** — Final ECOA/Reg B adverse-action reason-code mapping per legal/compliance review; reason-code taxonomy expected by the chosen LMS (Embarc vs Peach) for notice generation. Drives the content of `apps/api/src/risk-engine/reason-codes.ts`. Owner: legal review + LendAPI integration questions (Track A).
- **Market-data persistence schema + IBKR pull cadence** — Table shape (latest-per-symbol vs time-series), IBKR refresh schedule, fallback behavior on IBKR connectivity loss. Drives the post-MVP IBKR cutover from Yahoo. Owner: Phase 5 (IBKR Gateway) integration handoff.

</canonical_refs>

<deferred>
## Deferred to Later Phases / v2

- **Anti-position creation** — Liquidation Engine (v2). Phase 6 prepares the data (positions snapshot, contract mappings) but does NOT place orders. `LiquidationTriggered` event includes everything the Liquidation Engine needs.
- **ACATS transfer execution** — Liquidation Engine (v2)
- **Issuing-bank credit origination** — v2. Phase 6 produces `credit_limit_recommendation`; the issuing bank consumes it post-funding.
- **Mutual fund and fixed income liquidation edge cases** — Documented in `phase_1_tech_flow.md` §6.3 (Anti-Position Logic): mutual funds not shortable (manual handling), fixed income uses treasury futures. These are Liquidation Engine (v2) concerns.
- **VaR modeling** — `reqHistoricalData()` is documented as a risk input. Historical volatility / Value-at-Risk modeling is deferred to v2 when credit risk modeling gets more sophisticated. Phase 6 uses current-value ratio only.
- **Fractional shares, tax lot selection, international securities** — All documented as TBD in `phase_1_tech_flow.md` Appendix C. Out of scope for v1.
- **TWS subscription management beyond 50 users** — Queueing and prioritization logic documented in D-15 above. For v1 demo with limited users, not an issue. Build the framework; stress test post-funding.
- **Kinesis for real-time market data** — Deferred to v2 (D-07). When user volume makes a direct NestJS↔TWS WebSocket a bottleneck, the upgrade path is: TWS Gateway publishes to Kinesis Data Streams; Risk Service consumes from Kinesis.
- **SES email transport** — NotificationModule launches with Nodemailer SMTP (D-19). SES replaces the SMTP transport when preparing for production launch. Config change only.
- **Mobile push notifications (APNs/FCM)** — Deferred to Phase 8 / production tier. SNS → APNs/FCM added when the mobile app is live.
- **SendGrid / premium email provider** — Final-tier upgrade (D-19). Triggered by volume or deliverability requirements post-launch.
- **Risk history retention policy** — Automated purge (e.g. 90-day rolling window) deferred post-MVP (D-20).
- **Lambda / Fargate calc service** — NestJS @Cron in EKS for MVP (D-04). Lambda-per-tier and Fargate are documented upgrade paths when calculation volume warrants isolated compute.
- **DynamoDB time-series for risk history** — Post-MVP upgrade when Aurora write throughput becomes the bottleneck (D-20).
- **Plaid /investments/refresh per Medium Risk recalculation** — D-05-Flow originally specified calling Plaid refresh on each 4-hour batch. MVP omits this to avoid burning the daily quota per user. Uses Aurora-cached holding quantities + IBKR live prices instead. Full D-05-Flow with Plaid refresh is a post-MVP upgrade.

### Tier 3 Deferred (added 2026-05-15)

- **Bucket classifier** (T3-01) — Post-MVP. MVP runs on every `refreshHoldings()` + nightly cron with no bucket gating. When bucket classifier ships, cadence becomes bucket-driven per existing D-03..D-06.
- **Bucket-specific staleness thresholds** (T3-02) — Post-MVP. MVP serves homogeneous staleness (Yahoo 5-min TTL across all cardholders).
- **Yahoo Finance → IBKR cutover** (T3-02) — Hard cutover when Phase 5 (IBKR Gateway) is operational. No coexistence period. Yahoo is throwaway placeholder.
- **Market-data persistence DB** (T3-02) — Post-MVP. Scheduled IBKR pulls populate the table; reads go through cache. MVP reads live Yahoo with in-memory 5-min cache.
- **Anonymization of `RiskAssessment` data for stats/analytics** (T3-04) — Post-MVP. Scrub userId/personal identifiers from rows once stats use cases are concrete enough to define "anonymize" precisely. Re-identification-risk analysis for holdings-shape needed.
- **OpenFIGI active lookup (sub-option 2c for T3-06)** — Post-MVP. Affirmative US-exchange confirmation for ambiguous MICs. MVP accepts lenient-1b's known residual risk per T3-06 failure-mode audit trail.
- **Country-by-country curated ADR-sponsor allowlist (sub-option 1c for T3-06)** — Post-MVP. MVP uses MIC-based gate logic; curated lists revisited when real cardholder portfolio data is available.

</deferred>

---

*Phase: 06-risk-engine-credit-modeling*
*Context gathered: 2026-03-24*
*Context updated: 2026-03-30 — added D-19 (notifications), D-20 (risk history), D-21 (demo tier), D-22 (LTV config); updated D-04/D-05 (NestJS @Cron), D-07 (Kinesis deferred); added D-05-Flow MVP note (Plaid refresh omitted in Medium Risk batch); added Plaid refresh deferral to deferred section*
*Context updated: 2026-05-15 — `<tier_3_decisions>` section (T3-01..T3-06) team-ratified as drafted; status flipped from DRAFT to LOCKED. T3-03 + T3-04 retain content-provisional posture pending compliance docs (structure-lock guarantee preserved). T3-06 bundle (classifier relocate + F12 + F13 + spec amendment) ships in companion commit.*
