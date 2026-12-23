// idempotency.module.ts — Stripe-style sync-path idempotency (Plan 10, D-20).
//
// Binds IdempotencyInterceptor as a GLOBAL APP_INTERCEPTOR. The interceptor NO-OPS
// on every route except a sync underwrite POST carrying an `Idempotency-Key` header
// (see idempotency.interceptor.ts) — so underwrite.controller.ts needs NO edit
// (Plan 09 owns that file this wave). This is the no-controller-edit binding the
// plan mandates.
//
//   - ReportsModule — exports ReportsRepository for the BOLA-scoped findOwned the
//     service uses to resolve a stored report per-account (T-09-39).
//   - PrismaModule is @Global (Plan 01) → PrismaService injects without an import.
//   - AuthModule is NOT imported: the interceptor reads the guard-attached principal
//     off the request (the global ApiKeyGuard runs FIRST; APP_GUARD precedes
//     APP_INTERCEPTOR in Nest's pipeline), injecting nothing from AuthModule.

import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { IdempotencyService } from './idempotency.service';
import { IdempotencyInterceptor } from './idempotency.interceptor';
import { ReportsModule } from '../reports/reports.module';

@Module({
  imports: [ReportsModule],
  providers: [
    IdempotencyService,
    // Global, but self-gating: no-ops unless sync-underwrite POST + Idempotency-Key.
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
  ],
  exports: [IdempotencyService],
})
export class IdempotencyModule {}
