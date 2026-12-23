import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from '../prisma/prisma.module';
import { RiskEngineModule } from '../risk-engine/risk-engine.module';
import { EligibilityModule } from '../eligibility/eligibility.module';
import { MarketDataModule } from '../market-data/market-data.module';
import { PortfolioController } from './portfolio.controller';
import { PortfolioService } from './portfolio.service';
import { PortfolioChartService } from './chart/portfolio-chart.service';
import { PortfolioRefreshService } from './refresh/portfolio-refresh.service';
import { PlaidSecretsService } from './secrets/plaid-secrets.service';
import { plaidClientProvider, PLAID_CLIENT } from './plaid/plaid-client.provider';
import { PlaidWebhookController } from './webhooks/plaid-webhook.controller';
import { PlaidWebhookGuard } from './webhooks/plaid-webhook.guard';

@Module({
  imports: [
    PrismaModule,
    RiskEngineModule,
    EligibilityModule, // Phase 5.1 D-04 + D-06 + D-10 — gate runs before engine
    MarketDataModule, // Chart Stage 1: historical closes for the value-curve reconstruction
    ThrottlerModule.forRoot([
      { name: 'refresh', limit: 1, ttl: 4 * 60 * 60 * 1000 }, // D-23: 1/user/4h
    ]),
  ],
  controllers: [PortfolioController, PlaidWebhookController],
  providers: [
    plaidClientProvider,
    PortfolioService,
    PortfolioChartService,
    PortfolioRefreshService,
    PlaidSecretsService,
    PlaidWebhookGuard,
  ],
  // PLAID_CLIENT is exported so DevModule's dev-only sandbox seed
  // (POST /dev/seed-plaid-sandbox) can mint a custom-user public token.
  // PlaidSecretsService is exported so the seed-roster route can store the
  // stand-in access tokens for seeded accounts (PLAID_MODE=standin).
  exports: [PortfolioService, PLAID_CLIENT, PlaidSecretsService],
})
export class PortfolioModule {}
