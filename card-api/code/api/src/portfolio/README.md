# Portfolio module — local-mvp

Local-first Plaid integration for 23-street. Validates the link → exchange → holdings refresh → risk-engine pipeline against Plaid Sandbox without any AWS dependency. AWS Secrets Manager / KMS / EventBridge / NAT all become deployment concerns layered in later via class-replacement.

## What's here

```
src/portfolio/
├─ portfolio.module.ts             # module wiring
├─ portfolio.controller.ts         # 7 endpoints per Phase 4 D-16
├─ portfolio.service.ts            # link, exchange, refresh, summary, ACATS auth capture
├─ plaid/plaid-client.provider.ts  # PlaidApi DI provider
├─ secrets/plaid-secrets.service.ts# local AES-GCM file-based access_token store (Secrets Manager stand-in)
├─ crypto/aes-gcm.ts               # encryption helper for access_tokens + ACATS auth column
├─ refresh/portfolio-refresh.service.ts # @nestjs/schedule cron @ 6am UTC (Lambda + EventBridge stand-in)
└─ webhooks/
   ├─ plaid-webhook.guard.ts       # ES256 JWT + body SHA-256 + 5-min replay window
   └─ plaid-webhook.controller.ts  # POST /webhooks/plaid

src/risk-engine/
├─ risk-engine.module.ts
└─ risk-engine.service.ts          # placeholder; emits { aprTier, creditLimit, reasonCodes }
```

## Run it

These steps are from the original monorepo. To run this copy, see the
[card API README](../../../../README.md).

```bash
# 1. start local infra
docker compose up -d                # Postgres + Redis on 5432, 6379

# 2. configure env
cp .env.example .env.local
# fill in: PLAID_CLIENT_ID, PLAID_SANDBOX_SECRET (find at dashboard.plaid.com/team/keys)
# generate secrets:
openssl rand -hex 32  # -> LOCAL_SECRET_ENCRYPTION_KEY
openssl rand -hex 32  # -> ACATS_AUTH_ENCRYPTION_KEY

# 3. apply Prisma migrations
pnpm --filter api exec prisma migrate dev --name add_plaid_models

# 4. start the api
pnpm --filter api dev               # listens on :3000

# 5. (optional) ngrok the webhook for live INVESTMENTS_DEFAULT_UPDATE simulation
ngrok http 3000
# add the public URL to PLAID_WEBHOOK_URL in .env.local, restart api

# 6. open the test harness
# point your browser at apps/api/tools/plaid-test-harness.html
# (use Live Server / file:// or any static server)
```

## Endpoints

| Method | Path | Notes |
|---|---|---|
| POST | `/portfolio/link-token` | mints link_token for browser SDK |
| POST | `/portfolio/exchange-token` | public_token → access_token, ACATS auth capture, initial holdings refresh |
| POST | `/portfolio/refresh` | rate-limited 1/user/4h via ThrottlerModule |
| GET  | `/portfolio/holdings` | flat list with security + item joined |
| GET  | `/portfolio/accounts` | item status surfaced for D-30 re-auth UX |
| GET  | `/portfolio/summary` | risk-engine-shaped output (`{ summary, assessment }`) |
| DEL  | `/portfolio/items/:itemId` | hard delete per D-31 |
| POST | `/webhooks/plaid` | gated by PlaidWebhookGuard (no user JWT) |

All endpoints except `/webhooks/plaid` require an `Authorization: Bearer <token>` header,
resolved to `{ userId, role }` by the global `BearerAuthGuard` (08-03, Req 11). The userId is
read from `req.userId`. Demo tokens come from the `DEMO_BEARER_TOKENS` env JSON (no Cognito —
deferred to the AWS migration, D-24). The old `x-user-id` header shortcut was removed in 08-03.

## Mapping to Phase 4 locked decisions (subset)

| Decision | Implementation |
|---|---|
| D-01: products `investments` + `investments_move` | `PortfolioService.createLinkToken` |
| D-03: access_token in Secrets Manager | `PlaidSecretsService` (local AES-GCM file store) |
| D-04..D-06: Prisma models | `prisma/schema.prisma` |
| D-05 + D-27: transactional refresh | `PortfolioService.refreshHoldings` |
| D-09: 6am UTC scheduled refresh | `PortfolioRefreshService.runDailyRefresh` |
| D-10 + D-23: 1/user/4h on-demand throttle | `@Throttle` on `PortfolioController.refresh` |
| D-12 + D-21: webhook receiver | `PlaidWebhookController` + `PlaidWebhookGuard` |
| D-13: 4 webhook codes | `PlaidWebhookController.handle` switch |
| D-14: ACATS auth at link time | `PortfolioService.captureAcatsAuth` |
| D-16: 7 endpoints | `PortfolioController` |
| D-17: getSummary feeds risk engine | `PortfolioController.summary` |
| D-19: KMS-encrypted account_number column | `aes-gcm.ts` (local stand-in) |
| D-20: Lambda for scheduled refresh | `@nestjs/schedule` (local stand-in) |
| D-31: hard delete on removal | `PortfolioService.removeItem` |

## What gets swapped for AWS later

| Local | AWS |
|---|---|
| `PlaidSecretsService` (file + AES-GCM) | `PlaidSecretsService` AWS variant calling `SecretsManager.GetSecretValue` |
| `aes-gcm.ts` for ACATS column | KMS-CMK encrypt/decrypt via `@aws-sdk/client-kms` |
| `PortfolioRefreshService.@Cron` decorator | EventBridge Scheduler → Lambda handler invoking the same service body |
| `ThrottlerModule` default in-memory store | `@nestjs/throttler-storage-redis` pointing to ElastiCache |
| `ngrok` webhook URL | Public ALB → EKS pod (per `PLAID-AWS-INTEGRATION.md`) |
