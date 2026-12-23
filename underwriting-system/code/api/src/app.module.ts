import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import { randomUUID } from 'crypto';
import type { IncomingMessage } from 'http';
import { HealthController } from './health/health.controller';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { AuditModule } from './audit/audit.module';
import { DealsModule } from './deals/deals.module';
import { LendersModule } from './lenders/lenders.module';
import { MatchingModule } from './matching/matching.module';
import { ReviewModule } from './review/review.module';
import { TrackingModule } from './tracking/tracking.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { TeamModule } from './team/team.module';
import { MeteringModule } from './metering/metering.module';
import { ParseJobsModule } from './parse-jobs/parse-jobs.module';
import { StreamModule } from './stream/stream.module';
import { DiscrepanciesModule } from './discrepancies/discrepancies.module';
import { ProfileModule } from './profile/profile.module';
import { DevModule } from './dev/dev.module';
import { DemoModule } from './demo/demo.module';
import { WorkerModule } from './worker/worker.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { RolesGuard } from './auth/roles.guard';

/**
 * SUS AppModule — the structural foundation (Wave 0 + Plan 10-04). Reimplemented
 * standalone from b2b-api (D-04). Wires ConfigModule + LoggerModule + Prisma +
 * the auth/audit spine + the health route. Feature modules (deals, lenders,
 * tracking, …) are added by later plans.
 *
 * Two ORDERED global APP_GUARDs (Nest applies them in registration order):
 *   1. JwtAuthGuard — verifies the JWT and attaches req.user (skips @Public()).
 *   2. RolesGuard   — reads @Roles metadata off the now-attached principal.
 * JwtAuthGuard MUST precede RolesGuard so the role is present when RolesGuard runs.
 *
 * DevModule (the NODE_ENV-gated two-org seed + probe surface) is in the graph
 * ONLY outside production so its destructive routes never reach a live build.
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // Precedence: first match wins. Machine-specific .env.local overrides the
      // shared .env so the SUS DB URL (SUS_DATABASE_URL on :5434) does NOT bleed
      // into other local databases (:5432, :5433).
      envFilePath: ['.env.local', '.env'],
    }),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
        // Secret redaction at scaffold time: authorization + PII fields are
        // stripped from logs so no later SUS code can leak a token, password,
        // SSN, or secret.
        redact: {
          paths: [
            'req.headers.authorization',
            'req.headers.cookie',
            'res.headers["set-cookie"]',
            '*.password',
            '*.ssn',
            '*.secret',
          ],
          censor: '[REDACTED]',
        },
        // A caller-supplied correlation id is kept only when it is a short, plain token, so a
        // client cannot write arbitrary text into every log line.
        genReqId: (req: IncomingMessage) => {
          const raw = req.headers['x-correlation-id'];
          const cid = Array.isArray(raw) ? raw[0] : raw;
          return cid && /^[A-Za-z0-9_.:-]{1,64}$/.test(cid) ? cid : randomUUID();
        },
        transport:
          process.env.NODE_ENV !== 'production' ? { target: 'pino-pretty' } : undefined,
      },
    }),
    // @Global PrismaModule — exposes PrismaService (SUS_DATABASE_URL on :5434) to
    // every later feature module. $connect is deferred to onModuleInit so the
    // testing-module smoke compile works without a live DB.
    PrismaModule,
    // @Global AuditModule — the append-only AuditService (req 3).
    AuditModule,
    // AuthModule — email+password JWT auth + the two guards (req 2).
    AuthModule,
    // StreamModule — the SSE emit side of the D-02 push-then-read contract. MUST be
    // registered BEFORE DealsModule: both controllers mount under @Controller('deals'),
    // and Nest registers routes in module-import order. If DealsModule's `@Get(':id')`
    // registered first it would CAPTURE the literal `GET /deals/stream` (id="stream"),
    // whose org-scoped findOwned -> null -> 403 (the deals-stream-403 bug). Registering
    // the literal `stream` route first lets it win — the same "literal before :id"
    // precedence DealsController already relies on for `check-duplicate`.
    StreamModule,
    // DealsModule — deal intake (req 4): CRUD + org-scoped list + the multi-file
    // upload, parse-job enqueue, and the server-side consent hard-gate.
    DealsModule,
    // LendersModule — the lender criteria engine (req 9, 10-10): admin-only,
    // org-scoped lender CRUD + the D-17 structured criteria questionnaire +
    // new-row-per-edit criteria versioning (prior versions retained/retrievable).
    LendersModule,
    // MatchingModule — the matching engine (req 10, 10-11): Stage-1 binary knockouts
    // (plain-English reasons) + Stage-2 deterministic 0-100 weighted-headroom fit score
    // + the duplicate-submission guard (in-window lender locked with an unlock date) +
    // MatchRun/MatchResult persistence pinning the criteria version (dispute reproducibility).
    MatchingModule,
    // ReviewModule — review + simulated send (req 11, 10-13): the org-scoped review queue
    // (oldest-first, assignable), the submission-package assembly (application PDF +
    // statements + the 10-09 summary sheet, with a stable contents hash), the addressed-but-
    // UNSENT email body, and the per-send record (contentsHash + recipients + sentAt) with the
    // consent + dup-guard re-check at send time. Phase 10 TRANSMITS NOTHING (no email dep).
    ReviewModule,
    // TrackingModule — submission tracking + manual responses + offer comparison (req 12,
    // 10-14): the per-deal response timeline (merging 10-13 SendRecord sent events + Offer
    // response events, time-ordered, org-scoped), manual response logging (approved /
    // declined+reason / offer with amount/factor/term/cadence — each an immutable audited
    // Offer row), and the multi-offer comparison with a deterministic best-offer. The spine's
    // final stage (sends -> tracked outcomes); the fifth selling state.
    TrackingModule,
    // AnalyticsModule — the org-scoped analytics dashboard (req 1, 10-18, refinement-wave;
    // feature-list section 10): the headline summary (active deals / needs-review / sent
    // volume / placement rate / status breakdown / activity feed — screen 1), per-lender
    // performance (approval rate / avg response time / offer quality), and operational
    // metrics (intake->first send / parse failure rate / fraud flag rate). Read-only;
    // every aggregate is orgId-scoped IN the WHERE/groupBy (D-19, T-10-74).
    AnalyticsModule,
    // TeamModule — the full team / identity admin (req 2/3, 10-18, refinement-wave;
    // feature-list section 11): invitations + role assignment + deactivation (admin-only,
    // @Roles('admin'), T-10-73; org-scoped, T-10-74; deactivation sets the auth-reject flag,
    // T-10-75; invites stored-not-transmitted, T-10-77) PLUS the settings surface
    // (sending-identity + plan/usage DISPLAY + the retention-policy CONFIGURATION store —
    // the retention/deletion enforcement JOB is Phase 11, T-10-76).
    TeamModule,
    // MeteringModule (@Global) — per-deal parse metering (req 13b/13c, 10-12): records
    // parse latency + a resource proxy (NO dollar model, parsing is local) and surfaces the
    // deal's terminal status, mapping an in_progress job past the 5-min visibility window to a
    // `timed_out` indicator so the FE never shows an indefinite spinner. GET /deals/:id/metering.
    MeteringModule,
    // ParseJobsModule — the DB-backed parse queue enqueue side + the org-scoped
    // GET /parse-jobs/:id status read (D-07; the row IS the queue, no broker).
    ParseJobsModule,
    // DiscrepanciesModule (10.5-05, REQ-4) — the per-deal Discrepancy Review register: the
    // kind-agnostic list + countUnresolved + resolve (approve one-click / disqualify with a
    // required reason), append-only audited, org-scoped. The ONE table holds BOTH §9 consistency
    // (api-written) and §10 statistical (worker-written) rows, so the Review and the send-gate
    // surface both kinds (D-04/D-05/D-06).
    DiscrepanciesModule,
    // ProfileModule (10.5-05, REQ-3) — the §9 identity/consistency cross-reference: the six checks
    // (3-state + similarity %, reusing the 10-17 Dice/EIN matcher) that emit advisory
    // kind='consistency' discrepancies, never auto-disqualify, with the as-of date as an INPUT.
    ProfileModule,
    // DevModule (NODE_ENV-gated two-org seed + probe surface) — registered only
    // outside production so the destructive seed/reset routes never exist in a
    // live build (the controller's requireDev() gate is the runtime fallback).
    ...(process.env.NODE_ENV === 'production' ? [] : [DevModule]),
    // DemoModule (Workstream B — the FE-triggered "rich book" populate/reset surface).
    // Registered ONLY outside production AND when an explicit dev/demo flag is set, so the
    // heavyweight routes never exist in a live build (requireDemo() is the runtime fallback).
    ...(process.env.NODE_ENV !== 'production' &&
    (process.env.SUS_DEV_ENDPOINTS === 'true' ||
      process.env.SUS_DEMO_ENDPOINTS === 'true')
      ? [DemoModule]
      : []),
    // WorkerModule — the local-dev worker-health + control surface (GET /worker/health, POST
    // /worker/restart, POST /worker/auto-restart). Same gate as DemoModule: outside production AND
    // a dev/demo flag set, so the ops routes never exist in a live build (deployed envs manage the
    // worker lifecycle at the platform; the FE watcher fails soft on the resulting 404).
    ...(process.env.NODE_ENV !== 'production' &&
    (process.env.SUS_DEV_ENDPOINTS === 'true' ||
      process.env.SUS_DEMO_ENDPOINTS === 'true')
      ? [WorkerModule]
      : []),
  ],
  controllers: [HealthController],
  providers: [
    // ORDERED global guards. JwtAuthGuard (verify JWT -> attach req.user) MUST
    // precede RolesGuard (read @Roles off the principal). useExisting so they
    // share the AuthModule-provided instances.
    { provide: APP_GUARD, useExisting: JwtAuthGuard },
    { provide: APP_GUARD, useExisting: RolesGuard },
  ],
})
export class AppModule {}
