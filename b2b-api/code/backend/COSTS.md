# COSTS.md — Pricing Source-of-Truth Index

> **Every cost constant lives in [`src/metering/pricing.config.ts`](src/metering/pricing.config.ts).**
> This file is the find-and-edit index: each row maps a price to its `pricing.config.ts:<line>` so a
> future session can change a value (e.g. `$2 → $1`) in **one line** and locate it instantly.
>
> ⚠️ All values are **illustrative placeholders**. Pricing, tier contents and what to charge were left
> to be set at launch, which didn't happen. The `MeteringService` computes a **simulated** cost
> from these constants for the shadow meter — **no real billing/charge occurs** (Req 11).
>
> **Editing rule:** when you change `pricing.config.ts`, update the matching `Line` cell below so the
> refs stay accurate (the line numbers below are 1-based into `pricing.config.ts`).

## Pricing constants

| Constant | Line | Default (USD) | Description |
|----------|------|---------------|-------------|
| `PRICING.perRequestUsd` | `pricing.config.ts:16` | `0.001` | Flat cost attributed to every API request (any endpoint). |
| `PRICING.perUnderwriteComputeUsd` | `pricing.config.ts:18` | `0.02` | Compute cost attributed to a full underwrite (engine run). |
| `PRICING.marketDataPerCallUsd` | `pricing.config.ts:20` | `0.005` | Cost per outbound market-data provider call made servicing a request. |
| `PRICING.subscriptionMonthlyUsd.base` | `pricing.config.ts:23` | `0` | Would-be monthly subscription — base tier. |
| `PRICING.subscriptionMonthlyUsd.standard` | `pricing.config.ts:24` | `99` | Would-be monthly subscription — standard tier. |
| `PRICING.subscriptionMonthlyUsd.full` | `pricing.config.ts:25` | `499` | Would-be monthly subscription — full tier. |
| `PRICING.overagePerRequestUsd.base` | `pricing.config.ts:29` | `0.05` | Would-be per-request overage once base tier's included quota is exceeded. |
| `PRICING.overagePerRequestUsd.standard` | `pricing.config.ts:30` | `0.03` | Would-be per-request overage — standard tier. |
| `PRICING.overagePerRequestUsd.full` | `pricing.config.ts:31` | `0.01` | Would-be per-request overage — full tier. |
| `PRICING.outputTierPremiumUsd.base` | `pricing.config.ts:35` | `0` | Per-tier output premium (richer-report surcharge) — base tier. |
| `PRICING.outputTierPremiumUsd.standard` | `pricing.config.ts:36` | `0.01` | Per-tier output premium — standard tier. |
| `PRICING.outputTierPremiumUsd.full` | `pricing.config.ts:37` | `0.05` | Per-tier output premium — full tier. |

## Cost dimensions

The shadow meter (`src/metering/metering.service.ts`) accrues a simulated cost across **all** of
these dimensions per request:

- **per-request** — `perRequestUsd` (always)
- **per-underwrite compute** — `perUnderwriteComputeUsd` (when `isUnderwrite`)
- **market-data** — `marketDataPerCallUsd × marketDataCalls`
- **would-be overage** — `overagePerRequestUsd[tier]` (when `isOverage`)
- **per-tier output premium** — `outputTierPremiumUsd[tier]` (always)

The **would-be subscription** dimension (`subscriptionMonthlyUsd[tier]`) is a per-account monthly
figure (not a per-request accrual); the dashboard cost view (Plan 13) surfaces it alongside the
metered per-request totals, which it sums from the persisted per-call rows (`usage_calls`, via
`UsageCallRepository.summarizeForAccount()`), the same rows its usage list shows.

## No real billing

There is **no** Stripe/payment SDK, and **no** `charge` / `invoice` / `createPaymentIntent` call
anywhere in the metering subsystem. Cost is a computed number only (Req 11 / T-09-29).
