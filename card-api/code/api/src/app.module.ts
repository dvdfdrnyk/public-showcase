import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { LoggerModule } from 'nestjs-pino';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { PortfolioModule } from './portfolio/portfolio.module';
import { RiskEngineModule } from './risk-engine/risk-engine.module';
import { RiskBusModule } from './risk-engine/risk-bus.module';
import { MonitorRestModule } from './risk-engine/monitor-rest/monitor-rest.module';
import { LiveSimModule } from './risk-engine/live-sim/live-sim.module';
import { MarketDataModule } from './market-data/market-data.module';
import { CorrelationIdMiddleware } from './common/middleware/correlation-id.middleware';
import { resolveCorrelationId } from './common/correlation-id';
import { LOG_REDACT_CENSOR, LOG_REDACT_PATHS } from './common/logging';
import { buildValidationPipe } from './common/validation';
import { DevModule } from './dev/dev.module';
import { AuthModule } from './auth/auth.module';
import { BearerAuthGuard } from './auth/auth.guard';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // Precedence: first match wins. .env.local overrides .env so machine-specific
      // values (Plaid sandbox creds, encryption keys) don't bleed into shared .env.
      envFilePath: [
        '.env.local',
        '../../.env.local',
        '.env',
        '../../.env',
      ],
    }),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
        redact: { paths: LOG_REDACT_PATHS, censor: LOG_REDACT_CENSOR },
        // A caller-supplied x-correlation-id is kept only if it is a short,
        // safe id (common/correlation-id.ts); otherwise a fresh UUID.
        genReqId: (req: any) => resolveCorrelationId(req.headers['x-correlation-id']),
        transport:
          process.env.NODE_ENV !== 'production' ? { target: 'pino-pretty' } : undefined,
      },
    }),
    ScheduleModule.forRoot(),
    PrismaModule,
    AuthModule,
    HealthModule,
    MarketDataModule,
    RiskEngineModule,
    RiskBusModule,
    MonitorRestModule,
    PortfolioModule,
    LiveSimModule, // Chart Stage 2: cardholder-scoped /portfolio/sim-* (registers in every env)
    ...(process.env.NODE_ENV === 'production' ? [] : [DevModule]),
  ],
  providers: [
    // Req 11: every route is authed by default. Exemptions are opt-in via
    // @Public(): the health probe, the Plaid-signature-verified webhook and the
    // local-only dev routes (dev/dev-route.guard.ts).
    { provide: APP_GUARD, useClass: BearerAuthGuard },
    // DTO bodies are validated before any handler runs (common/validation.ts).
    { provide: APP_PIPE, useFactory: buildValidationPipe },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*');
  }
}
