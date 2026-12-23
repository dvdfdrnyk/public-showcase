# Phase 6: Risk Engine & Credit Modeling — Research

**Researched:** 2026-03-30
**Domain:** NestJS scheduled monitoring, IBKR TWS WebSocket, Redis caching, EventBridge event emission, Nodemailer notifications, Prisma schema design
**Confidence:** HIGH (core patterns), MEDIUM (IBKR @stoqey/ib reconnect specifics)

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01:** NestJS `RiskModule` with `@Cron()` jobs running in EKS. **No Lambda or Fargate for MVP.** Lambda-per-tier and Fargate are documented upgrade paths only.
- **D-02:** Portfolio value uses `institution_value` from most recent Plaid sync as base. For Medium and High risk tiers, real-time IBKR TWS prices adjust dynamically.
- **D-03:** Bucket boundaries (50/70/85%) are application-level constants. NOT in a database config table. NOT configurable by users.
- **D-04:** Low Risk cron: `@Cron('0 6 * * *')` at 6 AM UTC daily.
- **D-05:** Medium Risk cron: `@Cron('0 */4 * * *')` every 4 hours. IBKR TWS `reqMktData()` called at recalculation time (not continuous streaming).
- **D-06/D-07:** High Risk uses **direct persistent WebSocket** from `IbkrTwsService` (NestJS in EKS) to EC2 TWS Gateway. **Kinesis is deferred to v2.**
- **D-08:** IBKR TWS rate limits: max 50 simultaneous market data subscriptions; prioritize by proximity to 85% threshold when cap reached.
- **D-09:** Liquidation trigger: freeze credit line, capture portfolio snapshot, emit `LiquidationTriggered` to EventBridge. Phase 6 ends here — no anti-position placement.
- **D-10:** Bucket transition logic: compare new ratio to stored bucket → if changed, update Aurora + adjust monitoring + emit `RiskBucketChanged` to EventBridge.
- **D-11:** Credit limit = `portfolioValue × LTV Factor × liquidityDiscount`. LTV Factor = 0.25 from `risk_config` table.
- **D-12:** Credit limit stored in `user_risk_profiles.credit_limit_recommendation`. Included in `RiskBucketCalculated` EventBridge payload.
- **D-13:** `IbkrTwsService` manages persistent socket, initialized on app startup, auto-reconnects on drops.
- **D-14/D-15:** TWS methods: `reqMktData`, `reqAccountSummary`, `reqRealTimeBars`, `reqPositions`, `cancelMktData`. Rate limiter in `IbkrTwsService`.
- **D-16:** ElastiCache Redis cache key `risk:{userId}`, TTL: Low=24h, Medium=4h, High=10s.
- **D-17:** Phase 2 reads risk data directly from Aurora. No separate handoff mechanism.
- **D-18:** API: `GET /risk/profile`, `POST /risk/recalculate`, `GET /risk/history`.
- **D-19:** `NotificationModule` MVP = Nodemailer SMTP only. Single `notify(userId, event)` interface. Upgrade path to SES → SendGrid is config change only.
- **D-20:** `user_risk_profile_snapshots` table; row appended on every recalculation. DynamoDB upgrade path documented but not built.
- **D-21:** Demo accounts: `demo_risk_tier` field routes to pre-seeded data. `PATCH /demo/risk-tier` admin endpoint for tier switching.
- **D-22:** `risk_config` table stores LTV parameters. Loaded at startup, held in memory. Seeded via Prisma migration.

### Claude's Discretion

- NestJS concurrency controls for batch processing (how many users to process in parallel)
- Redis client library choice (ioredis direct vs. cache-manager abstraction)
- Exact deduplication mechanism for 82%/85% threshold crossings (idempotency key, DB flag, or Redis NX)
- Jest testing strategy details for @Cron and IBKR WebSocket mocks
- Plan decomposition boundaries (3–5 plans)

### Deferred Ideas (OUT OF SCOPE)

- Kinesis for real-time market data (v2)
- Anti-position creation (Liquidation Engine, v2)
- ACATS transfer execution (v2)
- VaR modeling / historical volatility (v2)
- SES email transport (post-MVP config change)
- Mobile push notifications / FCM (Phase 8)
- DynamoDB time-series for risk history (post-MVP)
- Lambda/Fargate per-tier compute (post-MVP)
- Risk history retention policy (post-MVP)
- TWS subscription management beyond 50 simultaneous (MVP: build framework, stress-test post-funding)
</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| RISK-01 | System calculates LTV / debt-to-portfolio ratio for each user in real time | D-11 formula confirmed; ioredis TTL=10s for High Risk; RxJS Observable stream from `IBApiNext.getAccountSummary` |
| RISK-02 | System classifies each user into a risk bucket: Low / Medium / High / Critical | Bucket constants, `@Cron` tiered scheduling, `SchedulerRegistry.addCronJob` for dynamic High Risk |
| RISK-03 | Risk bucket recalculated whenever portfolio data is refreshed or outstanding balance changes | Event-driven recalc via `POST /risk/recalculate` + cron; bucket transition state machine |
| RISK-04 | System generates credit limit recommendation from portfolio LTV data | `risk_config` table seed, liquidity discount map, `credit_limit_recommendation` field |
</phase_requirements>

---

## Summary

Phase 6 builds the core IP of The Standard: a NestJS `RiskModule` with three independently scheduled monitoring tiers, a persistent IBKR TWS WebSocket for High Risk real-time streaming, an ElastiCache Redis caching layer, and an EventBridge event emission pipeline. The primary technical challenges are: (1) preventing duplicate cron execution across multiple EKS pods using Redis distributed locking, (2) managing a persistent socket connection to the EC2 TWS Gateway with auto-reconnect and subscription lifecycle, and (3) ensuring threshold crossings at 82% and 85% fire notifications and liquidation triggers exactly once.

The `@stoqey/ib` library in its `IBApiNext` variant provides RxJS Observables for continuous market data streams — the right fit for the High Risk tier. For the cron tier infrastructure, `@nestjs/schedule` with `SchedulerRegistry` provides static (`@Cron`) and dynamic (runtime add/remove) job management. The `@nestjs-modules/mailer` wrapping Nodemailer satisfies the transport-swappable notification requirement out of the box.

**Primary recommendation:** Use `IBApiNext` (preview, but functionally stable for market data) with RxJS subscription management for High Risk, `@nestjs/schedule` with a Redis Redlock distributed lock for the Low/Medium cron tiers, and `@nestjs-modules/mailer` with `forRootAsync` + `useFactory` for the swappable Nodemailer transport.

---

## Implementation Findings

### 1. NestJS @Cron Architecture for Tiered Scheduling

**Library:** `@nestjs/schedule` v6.1.1 (verified via npm registry 2026-03-30)

**Setup — register once in AppModule:**
```typescript
// apps/api/src/app.module.ts
import { ScheduleModule } from '@nestjs/schedule';

@Module({
  imports: [ScheduleModule.forRoot()], // Register ONCE globally — never in RiskModule itself
})
export class AppModule {}
```

**Critical warning:** If `ScheduleModule.forRoot()` is imported in multiple modules, each registration creates its own scheduler instance and causes duplicate execution. Register only once in `AppModule`.

**Three schedules in RiskService:**
```typescript
// apps/api/src/risk/risk.service.ts
import { Injectable } from '@nestjs/common';
import { Cron, CronExpression, SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';

@Injectable()
export class RiskService {
  constructor(
    private readonly schedulerRegistry: SchedulerRegistry,
    private readonly redlockService: RedlockService,
  ) {}

  // Low Risk — daily at 06:00 UTC
  @Cron('0 6 * * *', { name: 'risk-low-daily' })
  async runLowRiskBatch(): Promise<void> {
    const acquired = await this.redlockService.tryAcquire('lock:risk-low-daily', 300_000);
    if (!acquired) return; // Another pod won the lock
    try {
      await this.processRiskTierBatch('low');
    } finally {
      await this.redlockService.release('lock:risk-low-daily');
    }
  }

  // Medium Risk — every 4 hours
  @Cron('0 */4 * * *', { name: 'risk-medium-4h' })
  async runMediumRiskBatch(): Promise<void> {
    const acquired = await this.redlockService.tryAcquire('lock:risk-medium-4h', 60_000);
    if (!acquired) return;
    try {
      await this.processRiskTierBatch('medium');
    } finally {
      await this.redlockService.release('lock:risk-medium-4h');
    }
  }
}
```

**Batch processing pattern for a user tier:**
```typescript
private async processRiskTierBatch(bucket: 'low' | 'medium'): Promise<void> {
  const users = await this.prisma.userRiskProfile.findMany({
    where: { currentBucket: bucket },
    select: { userId: true },
  });

  // Process with concurrency cap (p-limit or Promise.all with chunking)
  const CONCURRENCY = 10; // ~10 parallel calculations is safe for Aurora at MVP scale
  for (let i = 0; i < users.length; i += CONCURRENCY) {
    const chunk = users.slice(i, i + CONCURRENCY);
    await Promise.all(chunk.map(u => this.recalculateUser(u.userId, bucket)));
  }
}
```

**Dynamic scheduling for High Risk (add/remove at runtime):**
```typescript
// When a user enters High Risk, start a real-time loop
registerHighRiskUser(userId: string): void {
  const jobName = `risk-high-${userId}`;
  if (this.schedulerRegistry.doesExist('cron', jobName)) return;

  const job = new CronJob('*/10 * * * * *', async () => { // every 10 seconds
    await this.recalculateHighRiskUser(userId);
  });
  this.schedulerRegistry.addCronJob(jobName, job);
  job.start();
}

// When user exits High Risk, stop the loop
deregisterHighRiskUser(userId: string): void {
  const jobName = `risk-high-${userId}`;
  if (!this.schedulerRegistry.doesExist('cron', jobName)) return;
  const job = this.schedulerRegistry.getCronJob(jobName);
  job.stop();
  this.schedulerRegistry.deleteCronJob(jobName);
  this.ibkrTwsService.cancelUserSubscriptions(userId);
}
```

**EKS multi-pod duplicate prevention — Redis Redlock:**

Use `node-redlock` v2.3.0 + `ioredis`. The cron lock prevents duplicate batch execution across N pods. High Risk per-user loops use a different approach: only one pod should own each High Risk user's subscription. Recommendation: store the owning pod identity in Redis (`SET risk:high-owner:{userId} {podId} NX EX 30`) and refresh on each heartbeat.

**Concurrency limits for batch processing:**
- Low Risk: CONCURRENCY=10 (each user reads from Aurora, no external API)
- Medium Risk: CONCURRENCY=5 (each user calls IBKR TWS reqMktData — respect IBKR rate limits)
- High Risk: per-user real-time loop — the 50-subscription cap governs parallelism, not a code concurrency limit

**Confidence:** HIGH — all based on official NestJS schedule docs and verified npm versions.

---

### 2. IBKR TWS WebSocket Connection Management via @stoqey/ib

**Library:** `@stoqey/ib` v1.5.3 (verified via npm registry 2026-03-30)
**RxJS dependency:** RxJS 7.x (bundled/peer)

**Two API surfaces:**
- `IBApi` — legacy EventEmitter-based, all functions available, stable
- `IBApiNext` — RxJS Observable-based, **preview stage**, not all functions available yet. Public signatures of existing functions are stable.

**Recommendation for Phase 6:** Use `IBApiNext` for streaming subscriptions (High Risk monitoring) where RxJS Observables are the natural fit. Use `IBApi` as fallback for any methods not yet in `IBApiNext`. The library wraps a Node.js `net` socket to the EC2 TWS Gateway on port 4001 (live) / 4002 (paper).

**IbkrTwsService — NestJS injectable service:**
```typescript
// apps/api/src/ibkr/ibkr-tws.service.ts
import { Injectable, OnApplicationBootstrap, OnApplicationShutdown, Logger } from '@nestjs/common';
import { IBApiNext, IBApiNextError, ConnectionState } from '@stoqey/ib';
import { Subscription } from 'rxjs';

@Injectable()
export class IbkrTwsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(IbkrTwsService.name);
  private api: IBApiNext;
  private connectionState$ = new Subscription();
  private readonly subscriptions = new Map<string, Subscription>(); // key: `${userId}:${tickerId}`

  onApplicationBootstrap(): void {
    this.api = new IBApiNext({
      port: parseInt(process.env.IBKR_TWS_PORT ?? '4001'),
      host: process.env.IBKR_TWS_HOST ?? '10.0.30.x', // EC2 private IP
      reconnectInterval: 5_000, // ms between reconnect attempts
    });

    this.api.connect();
    this.monitorConnectionState();
  }

  onApplicationShutdown(): void {
    this.connectionState$.unsubscribe();
    this.cancelAllSubscriptions();
    this.api.disconnect();
  }

  private monitorConnectionState(): void {
    // IBApiNext connection monitoring
    this.api.connectionState.subscribe({
      next: (state: ConnectionState) => {
        this.logger.log(`TWS connection state: ${state}`);
        if (state === ConnectionState.Disconnected) {
          this.logger.warn('TWS disconnected — auto-reconnect will trigger');
        }
      },
    });
  }
}
```

**Auto-reconnect behavior:** `@stoqey/ib` supports a `reconnectInterval` option in the constructor. When the socket drops, the library attempts reconnection on the configured interval. **Confidence: MEDIUM** — the `reconnectInterval` config option is documented in the source but not prominently featured in the public docs. Verify by reading `IBApiNext` constructor options during implementation. If `reconnectInterval` is not exposed in `IBApiNext`, implement a manual reconnect by catching disconnection events and calling `this.api.connect()` again.

**Fallback pattern (manual reconnect if needed):**
```typescript
// Add to monitorConnectionState()
if (state === ConnectionState.Disconnected) {
  setTimeout(() => {
    this.logger.log('Attempting TWS reconnect...');
    this.api.connect();
  }, 5_000);
}
```

**Subscription management — 50-cap enforcement:**
```typescript
// Track active subscriptions: userId → Set<tickerId>
private readonly userSubscriptions = new Map<string, Set<number>>();
private nextTickerId = 1;
private readonly MAX_SUBSCRIPTIONS = 50;

subscribeMarketData(
  userId: string,
  contract: Contract,
  genericTickList: string,
): number {
  const totalActive = [...this.userSubscriptions.values()]
    .reduce((sum, s) => sum + s.size, 0);

  if (totalActive >= this.MAX_SUBSCRIPTIONS) {
    // Evict the user furthest from 85% threshold
    this.evictLowestPrioritySubscription();
  }

  const tickerId = this.nextTickerId++;
  const sub = this.api.getMarketData(contract, genericTickList, false, false)
    .subscribe({
      next: (data) => this.handleMarketDataUpdate(userId, tickerId, data),
      error: (err: IBApiNextError) => this.logger.error(`Market data error: ${err.error.message}`),
    });

  const key = `${userId}:${tickerId}`;
  this.subscriptions.set(key, sub);

  if (!this.userSubscriptions.has(userId)) {
    this.userSubscriptions.set(userId, new Set());
  }
  this.userSubscriptions.get(userId).add(tickerId);

  return tickerId;
}

cancelUserSubscriptions(userId: string): void {
  const tickerIds = this.userSubscriptions.get(userId) ?? new Set();
  for (const tickerId of tickerIds) {
    const sub = this.subscriptions.get(`${userId}:${tickerId}`);
    sub?.unsubscribe();
    this.subscriptions.delete(`${userId}:${tickerId}`);
  }
  this.userSubscriptions.delete(userId);
}
```

**reqAccountSummary for High Risk portfolio valuation:**
```typescript
subscribeAccountSummary(userId: string, ibkrAccountId: string): void {
  const sub = this.api.getAccountSummary(
    'All',
    'NetLiquidation,TotalCashValue,GrossPositionValue,MaintMarginReq,ExcessLiquidity'
  ).subscribe({
    next: (summary) => {
      // Emit to RiskService for recalculation
      this.eventEmitter.emit('ibkr.accountSummary', { userId, summary });
    },
  });
  this.subscriptions.set(`${userId}:accountSummary`, sub);
}
```

**Production readiness assessment (MEDIUM confidence):**
- `IBApi` (EventEmitter API): stable, all IBKR functions available, widely used
- `IBApiNext` (RxJS API): preview status — "not all functions are available yet" per official docs. For Phase 6 MVP with a small user count, the risk is low. Key functions needed (`getMarketData`, `getAccountSummary`) appear present. Validate each required method is available before building.
- Alternative: Use `IBApi` (EventEmitter) if `IBApiNext` blocking gaps are found. EventEmitter → RxJS bridge can be done with `fromEvent()` from RxJS.

---

### 3. Real-Time Recalculation Loop for High Risk

**Pattern:** Event-driven, not polling. IBKR TWS pushes market data via subscription. On each price update, RiskService recalculates the ratio and checks thresholds. No blocking — the NestJS process remains responsive.

**Flow:**
```
IbkrTwsService.subscribeMarketData() → RxJS Observable
  → next(priceUpdate) → eventEmitter.emit('ibkr.priceUpdate', {userId, price})
  → RiskService.handlePriceUpdate()
    → recalculateRatio(userId)
    → checkThresholds(userId, newRatio)
    → if crossed 82%: sendNotification() — deduplication guard
    → if crossed 85%: triggerLiquidation() — deduplication guard
```

**NestJS EventEmitter2 for internal event routing:**
```typescript
// Install: npm install @nestjs/event-emitter
// RiskService subscribes to IBKR events
import { OnEvent } from '@nestjs/event-emitter';

@Injectable()
export class RiskService {
  @OnEvent('ibkr.accountSummary')
  async handleAccountSummaryUpdate(payload: { userId: string; summary: AccountSummary }): Promise<void> {
    await this.recalculateAndCheck(payload.userId, payload.summary.NetLiquidation);
  }
}
```

**Threshold crossing deduplication (exactly-once guarantee):**

Use Aurora as the deduplication store. The `user_risk_profiles` table has a `liquidation_triggered` boolean. For the 82% warning, add a `warning_82_sent_at` nullable timestamp field. Before sending either notification:

```typescript
async checkThresholds(userId: string, newRatio: number): Promise<void> {
  const profile = await this.prisma.userRiskProfile.findUnique({ where: { userId } });

  // 82% final warning — send once per High Risk entry
  if (newRatio >= 0.82 && newRatio < 0.85 && !profile.warning82SentAt) {
    await this.prisma.userRiskProfile.update({
      where: { userId },
      data: { warning82SentAt: new Date() },
    });
    await this.notificationService.notify(userId, NotificationEvent.APPROACHING_LIQUIDATION);
  }

  // 85% liquidation — idempotent via liquidation_triggered flag
  if (newRatio >= 0.85 && !profile.liquidationTriggered) {
    // Atomic update — prevents race if two updates arrive simultaneously
    const updated = await this.prisma.userRiskProfile.updateMany({
      where: { userId, liquidationTriggered: false }, // WHERE guard prevents duplicate
      data: {
        liquidationTriggered: true,
        liquidationTriggeredAt: new Date(),
        creditFrozen: true,
      },
    });

    if (updated.count > 0) { // Only proceed if this process won the race
      await this.emitLiquidationTriggered(userId);
    }
  }
}
```

**Why `updateMany` with WHERE guard:** Aurora's transaction isolation ensures exactly one process succeeds when `liquidationTriggered = false`. This is the correct primitive for this problem — not a Redis lock (Aurora is the source of truth for this critical business state).

**Reset `warning82SentAt` when bucket drops below High Risk:** When a user exits High Risk, clear `warning82SentAt = null` so the warning fires again if they re-enter.

**Handling market hours:** IBKR TWS streaming is only active when the market is open. For High Risk users during after-hours, the 10-second `@Cron` loop will call `reqAccountSummary` which auto-refreshes every 3 minutes on IBKR's side. The loop can be simplified to check the last-known value rather than expecting fresh data on every tick.

---

### 4. Prisma Schema Additions

**Strategy:** All three new tables added via a single Phase 6 Prisma migration. Relations are to the `users` table via `userId`.

**Recommended `schema.prisma` additions:**

```prisma
// ============================
// Phase 6 — Risk Engine Tables
// ============================

enum RiskBucket {
  low
  medium
  high
  liquidation
}

enum MonitoringFrequency {
  daily
  four_hourly
  realtime
}

enum TriggeredBy {
  scheduled
  on_demand
  portfolio_refresh
  balance_change
}

model UserRiskProfile {
  id                        String               @id @default(uuid())
  userId                    String               @unique
  user                      User                 @relation(fields: [userId], references: [id])
  currentBucket             RiskBucket           @default(low)
  debtToPortfolioRatio      Decimal              @db.Decimal(6, 4)
  totalPortfolioValue       Decimal              @db.Decimal(18, 2)
  outstandingDebt           Decimal              @db.Decimal(18, 2) @default(0)
  creditLimitRecommendation Decimal?             @db.Decimal(18, 2)
  lastCalculatedAt          DateTime             @default(now())
  bucketChangedAt           DateTime?
  monitoringFrequency       MonitoringFrequency  @default(daily)
  liquidationTriggered      Boolean              @default(false)
  liquidationTriggeredAt    DateTime?
  creditFrozen              Boolean              @default(false)
  warning82SentAt           DateTime?            // Deduplication for 82% threshold notification
  createdAt                 DateTime             @default(now())
  updatedAt                 DateTime             @updatedAt

  snapshots                 UserRiskProfileSnapshot[]

  @@map("user_risk_profiles")
}

model UserRiskProfileSnapshot {
  id                   String      @id @default(uuid())
  userId               String
  user                 User        @relation(fields: [userId], references: [id])
  debtToPortfolioRatio Decimal     @db.Decimal(6, 4)
  totalPortfolioValue  Decimal     @db.Decimal(18, 2)
  outstandingDebt      Decimal     @db.Decimal(18, 2)
  bucket               RiskBucket
  calculatedAt         DateTime    @default(now())
  triggeredBy          TriggeredBy @default(scheduled)

  @@index([userId, calculatedAt])   // for GET /risk/history queries
  @@map("user_risk_profile_snapshots")
}

model RiskConfig {
  id          String   @id @default(uuid())
  key         String   @unique
  value       Decimal  @db.Decimal(10, 6)
  description String?
  updatedAt   DateTime @updatedAt

  @@map("risk_config")
}
```

**Additive migration note:** The `users` table gains a `demoRiskTier` nullable field and `creditFrozen` reference (creditFrozen lives in `UserRiskProfile`, not `users`). The `users` table already has `accountType` from Phase 3.

**Demo config field on users table (additive to Phase 3 migration):**
```prisma
// In the existing User model from Phase 3 — add:
demoRiskTier  String?   // 'low' | 'medium' | 'high' — only set for account_type='demo'
```

**Seed file for `risk_config`:**
```typescript
// apps/api/prisma/seeds/risk-config.seed.ts
const riskConfigs = [
  { key: 'ltv_factor',                        value: 0.25,  description: 'Max 25% of portfolio as credit limit' },
  { key: 'liquidity_discount_equity',         value: 1.0,   description: 'Stocks, ETFs: fully liquid' },
  { key: 'liquidity_discount_mutual_fund',    value: 0.85,  description: 'T+1 settlement lag' },
  { key: 'liquidity_discount_fixed_income',   value: 0.80,  description: 'Bond settlement lag' },
  { key: 'liquidity_discount_crypto',         value: 0.70,  description: 'Crypto volatility discount' },
  { key: 'liquidity_discount_illiquid',       value: 0.0,   description: 'Unvested/restricted — excluded' },
];
```

**Migration strategy:**
1. `prisma migrate dev --name add-risk-engine-tables` generates the migration SQL
2. The migration is additive — no existing Phase 3/4/5 tables are altered except adding `demoRiskTier` to `users`
3. Run seed in the same migration step: `prisma db seed`

---

### 5. ElastiCache Redis Caching Pattern

**Library:** `ioredis` v5.10.1 (verified via npm registry 2026-03-30). Used directly (not via cache-manager) for explicit TTL-per-key control.

**Rationale for direct ioredis over cache-manager:** The three risk tiers need different TTLs (24h / 4h / 10s) on the same key type. `cache-manager` abstractions complicate per-call TTL overrides. Direct ioredis `SET ... EX` is explicit and simple.

**RedisCacheService (Phase 6 extension of existing Redis setup):**

The existing ElastiCache Redis cluster from Phase 2 is reused. Phase 6 adds risk-specific methods to the Redis service established in Phase 2 (or creates a `RiskCacheService` if the shared module doesn't exist yet — Phase 2 may not have built one since no phase before Phase 6 uses Redis for caching).

```typescript
// apps/api/src/risk/risk-cache.service.ts
import { Injectable, Inject } from '@nestjs/common';
import { Redis } from 'ioredis';

export interface CachedRiskProfile {
  userId: string;
  currentBucket: string;
  debtToPortfolioRatio: number;
  totalPortfolioValue: number;
  creditLimitRecommendation: number | null;
  lastCalculatedAt: string; // ISO string
}

@Injectable()
export class RiskCacheService {
  constructor(@Inject('REDIS_CLIENT') private readonly redis: Redis) {}

  private getKey(userId: string): string {
    return `risk:${userId}`;
  }

  private getTtlSeconds(bucket: string): number {
    switch (bucket) {
      case 'low':        return 86_400;  // 24 hours
      case 'medium':     return 14_400;  // 4 hours
      case 'high':       return 10;      // 10 seconds
      case 'liquidation': return 10;
      default:           return 86_400;
    }
  }

  async setRiskProfile(profile: CachedRiskProfile): Promise<void> {
    const ttl = this.getTtlSeconds(profile.currentBucket);
    await this.redis.set(
      this.getKey(profile.userId),
      JSON.stringify(profile),
      'EX',
      ttl,
    );
  }

  async getRiskProfile(userId: string): Promise<CachedRiskProfile | null> {
    const raw = await this.redis.get(this.getKey(userId));
    return raw ? (JSON.parse(raw) as CachedRiskProfile) : null;
  }

  async invalidateRiskProfile(userId: string): Promise<void> {
    await this.redis.del(this.getKey(userId));
  }
}
```

**Cache invalidation trigger:** On every recalculation, after writing to Aurora, call `setRiskProfile()` with the new data. The TTL auto-expiry handles the scheduled invalidation. Explicit invalidation (`invalidateRiskProfile`) is needed when `POST /risk/recalculate` is called or when a bucket transition happens.

**API reads from cache first:**
```typescript
// GET /risk/profile handler
async getRiskProfile(userId: string): Promise<CachedRiskProfile> {
  const cached = await this.riskCacheService.getRiskProfile(userId);
  if (cached) return cached;

  // Cache miss — read from Aurora and re-cache
  const profile = await this.prisma.userRiskProfile.findUnique({ where: { userId } });
  const dto = this.toDto(profile);
  await this.riskCacheService.setRiskProfile(dto);
  return dto;
}
```

**ElastiCache connection config for ioredis:**
```typescript
new Redis({
  host: process.env.ELASTICACHE_HOST,  // ElastiCache primary endpoint
  port: 6379,
  tls: process.env.NODE_ENV === 'production' ? {} : undefined, // TLS in prod
  reconnectOnError: (err) => err.message.includes('READONLY'), // Auto-failover support
  retryStrategy: (times) => Math.min(times * 100, 3_000),
});
```

---

### 6. EventBridge Event Emission

**Library:** `@aws-sdk/client-eventbridge` v3.1020.0 (verified via npm registry 2026-03-30)

**Injectable EventBridgeService:**
```typescript
// apps/api/src/events/eventbridge.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { EventBridgeClient, PutEventsCommand, PutEventsRequestEntry } from '@aws-sdk/client-eventbridge';

@Injectable()
export class EventBridgeService {
  private readonly logger = new Logger(EventBridgeService.name);
  private readonly client: EventBridgeClient;
  private readonly busName: string;

  constructor() {
    this.client = new EventBridgeClient({ region: process.env.AWS_REGION ?? 'us-east-1' });
    this.busName = process.env.EVENTBRIDGE_BUS_NAME ?? '23-street-events';
  }

  async putEvent(entry: Omit<PutEventsRequestEntry, 'EventBusName'>): Promise<void> {
    const command = new PutEventsCommand({
      Entries: [{ ...entry, EventBusName: this.busName }],
    });

    const response = await this.client.send(command);
    if (response.FailedEntryCount && response.FailedEntryCount > 0) {
      this.logger.error('EventBridge put failed', response.Entries);
      throw new Error('EventBridge event failed to publish');
    }
  }
}
```

**Event schemas for Phase 6:**
```typescript
// RiskBucketCalculated
await this.eventBridgeService.putEvent({
  Source: '23-street.risk',
  DetailType: 'RiskBucketCalculated',
  Detail: JSON.stringify({
    userId,
    ratio: profile.debtToPortfolioRatio,
    bucket: profile.currentBucket,
    portfolioValue: profile.totalPortfolioValue,
    creditLimitRecommendation: profile.creditLimitRecommendation,
    timestamp: new Date().toISOString(),
  }),
});

// RiskBucketChanged
await this.eventBridgeService.putEvent({
  Source: '23-street.risk',
  DetailType: 'RiskBucketChanged',
  Detail: JSON.stringify({
    userId,
    previousBucket,
    newBucket,
    ratio,
    timestamp: new Date().toISOString(),
  }),
});

// LiquidationTriggered
await this.eventBridgeService.putEvent({
  Source: '23-street.risk',
  DetailType: 'LiquidationTriggered',
  Detail: JSON.stringify({
    userId,
    ratio,
    portfolioSnapshot: holdings,  // positions + values at trigger time
    ibkrAccountId: ibkrAccount.ibkrAccountId,
    timestamp: new Date().toISOString(),
  }),
});
```

**IAM requirement:** The EKS pod IRSA role needs `events:PutEvents` on the specific EventBus ARN. Add to Phase 6 CDK/SAM template:
```json
{
  "Effect": "Allow",
  "Action": "events:PutEvents",
  "Resource": "arn:aws:events:us-east-1:{accountId}:event-bus/23-street-events"
}
```

**EventBridge bus provisioning:** The `23-street-events` bus is referenced in Phase 2 CONTEXT.md as deferred to Phase 6. Phase 6 must provision it via CDK. Note: the default event bus is free; a custom bus costs $1/million events.

---

### 7. Notification Service — Nodemailer SMTP

**Library:** `@nestjs-modules/mailer` v2.3.4 wrapping `nodemailer` v8.0.4 (verified via npm registry 2026-03-30)

**Key design requirement (D-19):** The `NotificationModule` must be transport-agnostic at the caller level. Swapping SMTP → SES is a config change, not a code change. `@nestjs-modules/mailer` with `forRootAsync` + `useFactory` achieves this — the `MailerModule` registers the transport once and the `MailerService` is injectable everywhere.

**Module setup:**
```typescript
// apps/api/src/notification/notification.module.ts
import { MailerModule } from '@nestjs-modules/mailer';
import { HandlebarsAdapter } from '@nestjs-modules/mailer/dist/adapters/handlebars.adapter';

@Module({
  imports: [
    MailerModule.forRootAsync({
      useFactory: (configService: ConfigService) => ({
        transport: {
          host: configService.get('SMTP_HOST'),       // Mailtrap in dev/staging
          port: configService.get<number>('SMTP_PORT'),
          auth: {
            user: configService.get('SMTP_USER'),
            pass: configService.get('SMTP_PASS'),
          },
        },
        defaults: {
          from: '"The Standard" <noreply@example.com>',
        },
        template: {
          dir: join(__dirname, 'templates'),
          adapter: new HandlebarsAdapter(),
          options: { strict: true },
        },
      }),
      inject: [ConfigService],
    }),
  ],
  providers: [NotificationService],
  exports: [NotificationService],
})
export class NotificationModule {}
```

**SES upgrade path (config change only):**
```typescript
// Swap transport to SES — no NotificationService code changes
transport: {
  SES: { ses: new SESv2Client({ region: 'us-east-1' }), aws: {} }
}
// Source: https://nodemailer.com/transports/ses/
```

**NotificationService — single entry point:**
```typescript
export enum NotificationEvent {
  ENTERING_MEDIUM_RISK = 'entering_medium_risk',
  APPROACHING_HIGH_RISK = 'approaching_high_risk',
  ENTERING_HIGH_RISK = 'entering_high_risk',
  APPROACHING_LIQUIDATION = 'approaching_liquidation',  // 82%
  LIQUIDATION_TRIGGERED = 'liquidation_triggered',       // 85%
}

@Injectable()
export class NotificationService {
  constructor(private readonly mailerService: MailerService) {}

  async notify(userId: string, event: NotificationEvent): Promise<void> {
    const user = await this.userService.findById(userId);
    const template = this.getTemplate(event);

    await this.mailerService.sendMail({
      to: user.email,
      subject: template.subject,
      template: template.name,       // maps to templates/{name}.hbs
      context: { userName: user.name, ratio: ... },
    });
  }
}
```

**Email templates required (Phase 6 scope):**
- `entering-medium-risk.hbs` — "Your portfolio is approaching medium risk"
- `approaching-high-risk.hbs` — "Urgent: approaching high risk threshold"
- `entering-high-risk.hbs` — "Your account has entered high risk monitoring"
- `approaching-liquidation.hbs` — "Final warning: 24-hour grace period"
- `liquidation-triggered.hbs` — "Important: your credit line has been frozen"

**Dev/staging SMTP:** Mailtrap (free tier) — configure via `23-street/staging/smtp/*` in Secrets Manager.

---

### 8. Demo Mode Seeding

**Implementation approach:** Two-layer demo strategy:

1. **`users.demoRiskTier` field** routes the RiskService to return pre-seeded data instead of running calculations for `account_type = 'demo'` accounts.

2. **Prisma seed file** populates demo `user_risk_profiles` and `user_risk_profile_snapshots` for each tier.

**RiskService demo routing:**
```typescript
async calculateRisk(userId: string): Promise<UserRiskProfile> {
  const user = await this.prisma.user.findUnique({ where: { id: userId } });

  if (user.accountType === 'demo' && user.demoRiskTier) {
    return this.getDemoRiskProfile(userId, user.demoRiskTier);
  }

  return this.runRealCalculation(userId);
}

private async getDemoRiskProfile(userId: string, tier: string): Promise<UserRiskProfile> {
  // Return the pre-seeded profile for this userId + tier combination
  return this.prisma.userRiskProfile.findUnique({ where: { userId } });
}
```

**Demo seed values (from D-21):**
```typescript
// prisma/seeds/demo-risk-profiles.seed.ts
const demoProfiles = [
  {
    userId: DEMO_USER_ID,          // pre-seeded demo user from Phase 3
    currentBucket: 'low',
    debtToPortfolioRatio: 0.1,     // 10%
    totalPortfolioValue: 500_000,
    outstandingDebt: 50_000,
    creditLimitRecommendation: 125_000,  // 500k × 0.25 × 1.0
  },
  // Medium and High profiles seeded as separate scenario records
  // or as a separate demo user per tier
];

// Snapshot history — 30 days of fake data for trend chart
const demoSnapshots = generateDemoSnapshots(DEMO_USER_ID, 'medium', 30);
// generateDemoSnapshots creates plausible ratio history trending toward current bucket
```

**Admin endpoint for tier switching:**
```typescript
// PATCH /demo/risk-tier
// Body: { userId: string, tier: 'low' | 'medium' | 'high' }
// Updates users.demoRiskTier + upserts the matching pre-seeded user_risk_profile
async switchDemoRiskTier(userId: string, tier: string): Promise<void> {
  await this.prisma.$transaction([
    this.prisma.user.update({ where: { id: userId }, data: { demoRiskTier: tier } }),
    this.prisma.userRiskProfile.upsert({
      where: { userId },
      create: getDemoProfileData(userId, tier),
      update: getDemoProfileData(userId, tier),
    }),
  ]);
  await this.riskCacheService.invalidateRiskProfile(userId); // Clear stale cache
}
```

---

### 9. Testing Approach

**Cron job testing — use `@nestjs/testing` + Sinon fake timers:**

The NestJS schedule library internally uses the `cron` package, which uses `Date`. Sinon can fake the clock and advance time to trigger cron expressions.

```typescript
// risk/tests/risk-cron.spec.ts
import * as sinon from 'sinon';

describe('RiskService cron jobs', () => {
  let clock: sinon.SinonFakeTimers;

  beforeEach(() => {
    clock = sinon.useFakeTimers(new Date('2026-01-01T05:59:00Z').getTime());
  });

  afterEach(() => {
    clock.restore();
  });

  it('runLowRiskBatch fires at 06:00 UTC', async () => {
    const spy = jest.spyOn(service, 'runLowRiskBatch');
    clock.tick(60_001); // advance past 06:00 UTC
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
```

**Alternative approach (simpler for unit tests):** Don't test that `@Cron` fires — test the method that the cron calls. Extract all business logic from `runLowRiskBatch()` into `processLowRiskUsers()`, which is directly testable without time mocking. Test the cron wiring with a single e2e test using Sinon.

**IBKR TWS WebSocket mocking:**
```typescript
// Create a mock IbkrTwsService for unit tests
const mockIbkrTwsService = {
  subscribeMarketData: jest.fn().mockReturnValue(1),
  cancelUserSubscriptions: jest.fn(),
  subscribeAccountSummary: jest.fn(),
  getLastKnownPrice: jest.fn().mockResolvedValue(150.00),
};
```

For integration tests, use the IBKR paper trading environment (port 4002) connected to the EC2 TWS Gateway in the paper trading configuration.

**Threshold crossing state machine test:**
```typescript
describe('checkThresholds', () => {
  it('sends 82% warning exactly once even on repeated calls', async () => {
    const profile = { warning82SentAt: null, liquidationTriggered: false };
    jest.spyOn(prisma.userRiskProfile, 'findUnique').mockResolvedValue(profile);
    const updateSpy = jest.spyOn(prisma.userRiskProfile, 'update').mockResolvedValue({...});
    const notifySpy = jest.spyOn(notificationService, 'notify').mockResolvedValue();

    // First call at 82% — should send
    await service.checkThresholds('user-1', 0.82);
    expect(notifySpy).toHaveBeenCalledTimes(1);

    // Second call at 82% — profile now has warning82SentAt set
    profile.warning82SentAt = new Date();
    await service.checkThresholds('user-1', 0.83);
    expect(notifySpy).toHaveBeenCalledTimes(1); // Still 1, not 2
  });

  it('liquidation trigger fires exactly once via updateMany WHERE guard', async () => {
    jest.spyOn(prisma.userRiskProfile, 'updateMany')
      .mockResolvedValueOnce({ count: 1 }) // First call wins
      .mockResolvedValueOnce({ count: 0 }); // Second call loses

    const emitSpy = jest.spyOn(eventBridgeService, 'putEvent').mockResolvedValue();

    await service.checkThresholds('user-1', 0.86);
    await service.checkThresholds('user-1', 0.87); // Simulate race
    expect(emitSpy).toHaveBeenCalledTimes(1); // Only one LiquidationTriggered event
  });
});
```

**Bucket transition state machine coverage:**
```typescript
describe('bucket transitions', () => {
  it.each([
    [0.49, 'low'],
    [0.50, 'medium'],
    [0.70, 'high'],
    [0.85, 'liquidation'],
    [0.84, 'high'],     // just below liquidation
    [0.69, 'medium'],   // just below high
  ])('ratio %d maps to bucket %s', async (ratio, expectedBucket) => {
    expect(service.calculateBucket(ratio)).toBe(expectedBucket);
  });
});
```

**Test coverage targets (per Phase 4/5 precedent):** 80% lines, 70% branches. Enforced in CI.

---

### 10. Environment Availability

The Phase 6 `RiskModule` depends on infrastructure provisioned in earlier phases. All of the following must be available before Phase 6 can execute in staging:

| Dependency | Required By | Available In | Notes |
|------------|------------|-------------|-------|
| Aurora PostgreSQL | All DB writes | Phase 2 | user_risk_profiles, snapshots, risk_config |
| ElastiCache Redis | Risk cache | Phase 2 | `REDIS_CLIENT` provider |
| EC2 TWS Gateway (IB Gateway) | High Risk streaming | Phase 5 | Port 4001/4002, private subnet |
| `@stoqey/ib` IBApiNext | High Risk monitoring | npm install | v1.5.3 |
| `@nestjs/schedule` | Cron jobs | npm install | v6.1.1 |
| `@nestjs-modules/mailer` | Notifications | npm install | v2.3.4 |
| `@aws-sdk/client-eventbridge` | EventBridge events | npm install | v3.1020.0 |
| `ioredis` | Redis caching | npm install | v5.10.1 |
| `node-redlock` | Distributed cron lock | npm install | v2.3.0 |
| EventBridge custom bus | Risk events | Phase 6 CDK | Must be provisioned |
| IBKR paper trading account | Integration tests | Phase 5 | Port 4002 |

**Missing with no fallback:**
- EC2 TWS Gateway (Phase 5 dependency) — High Risk tier cannot be built or tested without this. If Phase 5 EC2 is not yet provisioned, mock the `IbkrTwsService` for unit tests; skip High Risk integration tests until EC2 is up.
- EventBridge custom bus — must be provisioned in Phase 6 CDK before EventBridge emission can be tested end-to-end.

---

### 11. CDK Additions Required (Phase 6 Scope)

Phase 6 must provision (per the "each phase owns its own AWS resources" principle from Phase 2):

```typescript
// infra/lib/phase6-risk-stack.ts additions
// 1. EventBridge custom event bus
const riskEventBus = new EventBus(this, 'TwentyThreeStreetEventBus', {
  eventBusName: '23-street-events',
});

// 2. IAM policy for EKS pod IRSA role — putEvents
riskEventBus.grantPutEventsTo(eksServiceAccount);

// 3. CloudWatch alarm — Risk calculation lag
new Alarm(this, 'RiskCalcLagAlarm', {
  metric: new Metric({ namespace: '23-street/Risk', metricName: 'CalcLag' }),
  threshold: 300, // 5 minutes for High Risk
  evaluationPeriods: 1,
});
```

---

## Recommended Plan Decomposition

Phase 6 should be split into 5 atomic plans. Each plan is independently deployable, testable, and doesn't require the next plan to be in progress.

### Plan 1: Prisma Schema + risk_config Seed + RiskModule Scaffold

**Scope:**
- Prisma migration: `user_risk_profiles`, `user_risk_profile_snapshots`, `risk_config` tables + enums
- `demoRiskTier` field added to `users` table (additive migration)
- `risk_config` seed: 6 LTV/liquidity parameters
- `RiskModule`, `RiskService`, `RiskController` scaffolded (no business logic yet — just structure, DI wiring, health check)
- CDK: EventBridge `23-street-events` bus provisioned + IRSA `putEvents` policy
- **Test gate:** `prisma migrate dev` succeeds; seed runs; `GET /risk/profile` returns 404 (no profile) gracefully

**Why first:** Everything downstream depends on the schema and module structure.

### Plan 2: Credit Limit Calculation + Low Risk Cron + Caching

**Scope:**
- `calculateDebtToPortfolioRatio(userId)` — reads from `portfolio_holdings` via `PortfolioService.getSummary()`
- `calculateCreditLimit(portfolioValue, holdings)` — LTV formula with liquidity discounts from `risk_config`
- `classifyBucket(ratio)` — pure function, bucket constants
- `UserRiskProfile` create/update in Aurora + snapshot append
- Redis cache write via `RiskCacheService` with tier-appropriate TTL
- `@Cron('0 6 * * *')` — Low Risk daily batch with Redlock distributed lock
- `EventBridgeService` — `putEvent()` for `RiskBucketCalculated` and `RiskBucketChanged`
- `GET /risk/profile` reads from cache; `GET /risk/history` queries snapshots
- **Test gate:** Unit tests for calculation, credit limit formula, bucket classification; Redlock lock prevents duplicate execution in test with 2 mock pods; cache TTL verified; EventBridge events mocked

**Why second:** The core formula and storage layer must work before real-time concerns.

### Plan 3: Medium Risk Cron + IBKR Market Data Integration

**Scope:**
- `IbkrTwsService` — `IBApiNext` connection to EC2 TWS Gateway, `OnApplicationBootstrap` / `OnApplicationShutdown`, manual reconnect fallback
- `reqMktData()` via `IBApiNext.getMarketData()` — subscribe at cron time, get snapshot, cancel
- Medium Risk cron `@Cron('0 */4 * * *')` with Redlock
- Price-adjusted portfolio value calculation (Plaid base price + IBKR price delta)
- Bucket transition detection → `RiskBucketChanged` event + notification trigger
- `@nestjs-modules/mailer` `NotificationModule` wired — SMTP transport, 5 email templates
- Notification for entering Medium Risk (50%) and approaching High Risk (65%)
- **Test gate:** Mock `IbkrTwsService` returns test prices; bucket transition from Low→Medium tested; email sent to Mailtrap in staging

**Why third:** Depends on Plan 2 formula. Medium Risk is the "warm-up" for IBKR integration before real-time complexity.

### Plan 4: High Risk Real-Time Streaming + Threshold Deduplication + Liquidation Trigger

**Scope:**
- `IbkrTwsService` extended: `subscribeAccountSummary()`, `reqRealTimeBars()`, 50-subscription cap enforcement with priority eviction
- `SchedulerRegistry.addCronJob()` / `deleteCronJob()` for per-user High Risk 10s loops
- `@nestjs/event-emitter` internal event bus for `ibkr.accountSummary` → `RiskService.handleAccountSummaryUpdate()`
- Threshold deduplication: `warning82SentAt` + `updateMany` WHERE guard for liquidation trigger
- Liquidation trigger: `creditFrozen = true` + portfolio snapshot + `LiquidationTriggered` EventBridge event
- Notifications for 70%, 82%, 85% threshold crossings
- `cancelUserSubscriptions()` when user exits High Risk bucket
- **Test gate:** 82% warning fires exactly once; 85% liquidation trigger fires exactly once under simulated race; subscription cleanup verified; `LiquidationTriggered` event schema validated

**Why fourth:** High Risk streaming depends on the notification and EventBridge infrastructure from Plans 2–3.

### Plan 5: Demo Mode + Admin Endpoints + Seeding + E2E Validation

**Scope:**
- Demo seed data: `user_risk_profiles` + 30 days of `user_risk_profile_snapshots` for Low/Medium/High tiers
- `PATCH /demo/risk-tier` admin endpoint
- `RiskService.calculateRisk()` demo routing via `account_type = 'demo'`
- `POST /risk/recalculate` (force recalculation endpoint for internal/admin)
- CloudWatch alarms for risk calculation lag and TWS connection status
- Full staging smoke test: demo account cycles through Low → Medium → High risk tier switching
- Final coverage check: 80% lines / 70% branches
- **Test gate:** Demo API returns pre-seeded data; tier switch updates cache and profile; all notification templates render; `GET /risk/history` returns 30-day trend

**Why fifth:** Demo mode is a presentation layer on top of real functionality. E2E validation confirms all prior plans integrate correctly.

---

## Risks and Unknowns

### Risk 1: IBApiNext Preview Status (MEDIUM severity)
`IBApiNext` is marked as preview and "not all functions are available yet." The specific functions Phase 6 needs (`getMarketData`, `getAccountSummary`, `getRealTimeBars`) appear to exist, but their exact Observable shape must be verified against the `@stoqey/ib` v1.5.3 source before building Plan 3/4. **Mitigation:** Use `IBApi` (EventEmitter-based, stable) with RxJS `fromEvent()` bridge if `IBApiNext` has gaps. The EventEmitter API is battle-tested and all IBKR functions are available.

### Risk 2: EC2 TWS Gateway Phase 5 Blocker
Phase 5 has an open blocker (BLOCKER 3: EC2 HA decisions pending). Phase 6 Plan 3 and Plan 4 cannot be fully integration-tested until the EC2 TWS Gateway is live. **Mitigation:** Plans 1 and 2 can proceed entirely without EC2. Plans 3–4 can be unit-tested with mock `IbkrTwsService`. Block integration testing on Phase 5 EC2 completion only.

### Risk 3: @nestjs/schedule Multiple-Registration Bug
If any Phase 3–5 module accidentally imports `ScheduleModule.forRoot()`, duplicate cron execution will occur silently. **Mitigation:** Audit all existing module imports for `ScheduleModule`. The fix is to ensure `ScheduleModule.forRoot()` appears only in `AppModule`.

### Risk 4: Redlock TTL vs Cron Execution Time
The Redlock TTL must be longer than the maximum expected batch execution time. If a Low Risk batch takes >5 minutes (TTL set to 300s), the lock expires and a second pod could start a duplicate run. **Mitigation:** Set Low Risk Redlock TTL to 15 minutes (900s), Medium Risk to 5 minutes (300s). Monitor actual batch execution time in CloudWatch and tune accordingly.

### Risk 5: IBKR 50-Subscription Cap Under Load
At MVP scale (< 50 High Risk users), this is not a problem. The priority-based eviction logic in Plan 4 is a framework for future scaling. Build it correctly (closest to 85% stays subscribed) but don't stress-test it until post-funding. **Mitigation:** Add a CloudWatch metric for active subscription count; alarm at 45 subscriptions.

### Risk 6: Aurora Write Throughput for Snapshots
Every recalculation appends a `user_risk_profile_snapshots` row. For High Risk users with 10s loops, this is 6 rows/minute per user. At 50 High Risk users, that's 300 rows/minute — well within Aurora Serverless v2 capacity. At production scale, the DynamoDB upgrade path (documented in D-20) becomes relevant. **Mitigation:** Monitor Aurora write latency in CloudWatch; set alarm at p95 > 50ms.

### Risk 7: `@nestjs-modules/mailer` v2 Breaking Changes
The library is at v2.3.4. The transport adapter API changed between v1 and v2. **Mitigation:** Use the official docs for v2 specifically. The SMTP and SES transports are stable in v2.

---

## Key References

### Libraries (all versions verified via npm 2026-03-30)
- [@stoqey/ib v1.5.3](https://github.com/stoqey/ib) — IBKR TWS Node.js client with `IBApiNext` RxJS API
- [@nestjs/schedule v6.1.1](https://docs.nestjs.com/techniques/task-scheduling) — Official NestJS cron scheduling
- [@nestjs-modules/mailer v2.3.4](https://nest-modules.github.io/mailer/) — NestJS Nodemailer wrapper with `forRootAsync`
- [ioredis v5.10.1](https://github.com/redis/ioredis) — Direct Redis client for ElastiCache
- [@aws-sdk/client-eventbridge v3.1020.0](https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/eventbridge/) — AWS SDK v3 EventBridge client
- [node-redlock v2.3.0](https://github.com/mike-marcacci/node-redlock) — Redis distributed locking for EKS multi-pod cron deduplication
- [nodemailer v8.0.4](https://nodemailer.com/) — Underlying email transport (SMTP, SES)
- [rxjs v7.8.2](https://rxjs.dev/) — Used internally by `IBApiNext` for Observables
- [prisma v7.6.0](https://www.prisma.io/docs) — ORM for Aurora schema migrations

### Project Documents
- `06-CONTEXT.md` — All implementation decisions (D-01 through D-22)
- `phase_1_risk_model_data_inputs.md` §3.3 — Bucket monitoring frequencies; Appendix B — IBKR rate limits
- `phase_1_tech_flow.md` §5 — Risk Monitoring Flow; §6 — Liquidation Flow
- `04-CONTEXT.md` D-17 — `PortfolioService` interface consumed by RiskModule
- `05-CONTEXT.md` D-09/D-10 — EC2 TWS Gateway port config (4001/4002)
- `aws_hosting_architecture.md` — EventBridge event flow; ElastiCache configuration
- `02-CONTEXT.md` D-14/D-15 — Secrets Manager naming convention; D-13 — 2-account AWS setup

### Testing Patterns
- [NestJS schedule e2e tests](https://github.com/nestjs/schedule/blob/master/tests/e2e/cron-jobs.spec.ts) — Official Sinon fake timer patterns
- [NestJS distributed cron locking](https://dev.to/femresirvan/managing-cron-jobs-with-nestjs-solving-multi-instance-issues-and-locking-mechanisms-51co) — Multi-pod Redis lock pattern

---

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Jest (pre-configured in NestJS monorepo from Phase 2) |
| Config file | `apps/api/jest.config.ts` (established in Phase 2) |
| Quick run command | `npx jest --testPathPattern=risk --passWithNoTests` |
| Full suite command | `npx jest --coverage --testPathPattern=risk` |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| RISK-01 | Calculates debt-to-portfolio ratio correctly | unit | `npx jest risk.service.spec.ts -t "calculateDebtToPortfolioRatio"` | ❌ Wave 0 |
| RISK-01 | Credit limit formula uses liquidity discounts | unit | `npx jest risk.service.spec.ts -t "calculateCreditLimit"` | ❌ Wave 0 |
| RISK-02 | Bucket classification boundaries (50/70/85%) | unit | `npx jest risk.service.spec.ts -t "classifyBucket"` | ❌ Wave 0 |
| RISK-02 | Low Risk cron fires and acquires Redlock | unit | `npx jest risk-cron.spec.ts -t "runLowRiskBatch"` | ❌ Wave 0 |
| RISK-02 | High Risk user registered/deregistered from SchedulerRegistry | unit | `npx jest risk-cron.spec.ts -t "registerHighRiskUser"` | ❌ Wave 0 |
| RISK-03 | Bucket transition detected and RiskBucketChanged emitted | unit | `npx jest risk.service.spec.ts -t "bucket transition"` | ❌ Wave 0 |
| RISK-03 | 82% warning fires exactly once (deduplication) | unit | `npx jest risk-thresholds.spec.ts -t "82% warning once"` | ❌ Wave 0 |
| RISK-03 | 85% liquidation trigger fires exactly once (updateMany guard) | unit | `npx jest risk-thresholds.spec.ts -t "liquidation exactly once"` | ❌ Wave 0 |
| RISK-04 | Credit limit stored and emitted in RiskBucketCalculated event | unit | `npx jest risk.service.spec.ts -t "creditLimitRecommendation"` | ❌ Wave 0 |
| RISK-04 | Demo mode returns pre-seeded profile data | unit | `npx jest risk-demo.spec.ts -t "demo account"` | ❌ Wave 0 |
| RISK-01–04 | Full calculation cycle: ratio → bucket → cache → event | integration | `npx jest risk.integration.spec.ts` | ❌ Wave 0 |

### Sampling Rate
- **Per task commit:** `npx jest --testPathPattern=risk --passWithNoTests`
- **Per wave merge:** `npx jest --coverage --testPathPattern=risk`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `apps/api/src/risk/tests/risk.service.spec.ts` — covers RISK-01, RISK-02, RISK-03, RISK-04 unit tests
- [ ] `apps/api/src/risk/tests/risk-cron.spec.ts` — cron wiring tests with Sinon fake timers
- [ ] `apps/api/src/risk/tests/risk-thresholds.spec.ts` — threshold deduplication state machine
- [ ] `apps/api/src/risk/tests/risk-demo.spec.ts` — demo mode routing
- [ ] `apps/api/src/risk/tests/risk.integration.spec.ts` — full cycle integration (requires DB and Redis)
- [ ] `apps/api/src/notification/tests/notification.service.spec.ts` — email template rendering
- [ ] Sinon install (if not already in Phase 2): `npm install --save-dev sinon @types/sinon`

---

## Sources

### Primary (HIGH confidence)
- NestJS official docs — task scheduling, testing patterns
- `@stoqey/ib` GitHub README — IBApiNext Observable API, connection options
- AWS SDK v3 official docs — `@aws-sdk/client-eventbridge` `PutEventsCommand`
- npm registry (2026-03-30) — verified versions for all packages above

### Secondary (MEDIUM confidence)
- [NestJS schedule multiple registration problem](https://jimfilippou.com/articles/2025/nestjs-schedule-module-multiple-registration-problem) — `forRoot()` registration warning
- [Managing distributed cron jobs in NestJS](https://medium.com/geekfarmer/managing-distributed-cron-jobs-in-nestjs-from-basic-to-production-ready-solutions-7caed0cc14cf) — Redlock pattern
- [NestJS ioredis injection pattern](https://medium.com/@akintobiidris/using-redis-client-in-nestjs-3fe80eb91a49) — Factory provider for Redis
- [Nodemailer SES transport](https://nodemailer.com/transports/ses) — SES swap pattern

### Tertiary (LOW confidence — verify during implementation)
- `IBApiNext` auto-reconnect via `reconnectInterval` constructor option — sourced from `@stoqey/ib` source code review; not documented prominently in public docs. **Verify during Plan 3 implementation.**
- `IBApiNext.getRealTimeBars()` availability — the function exists in `IBApi` (EventEmitter) but `IBApiNext` preview may not expose it. **Verify before Plan 4 implementation.**

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — all versions verified against npm registry on 2026-03-30
- Architecture: HIGH — based on locked CONTEXT.md decisions and official NestJS/AWS docs
- IBKR TWS specifics: MEDIUM — `IBApiNext` is preview; reconnect behavior and specific method availability must be validated during implementation
- Pitfalls: HIGH — EKS multi-pod cron duplication is a well-documented problem with a well-documented solution

**Research date:** 2026-03-30
**Valid until:** 2026-04-30 (stable libraries; `@stoqey/ib` moves slowly)
