import { Module } from '@nestjs/common';
import { MeteringService } from './metering.service';
import { UsageCallRepository } from './usage-call.repository';

/**
 * Metering module (Plan 07, Req 11 / D-14). Exports the shadow-meter service so the
 * cost/usage-producing paths can inject it:
 *   - UnderwriteModule (Plan 06) — calls increment() once per underwrite (isUnderwrite: true).
 *   - ReportsModule    (Plan 05) — calls increment() once per report fetch.
 *
 * The shadow meter is in-memory (single-instance demo); a periodic flush to a meter table is the
 * documented production upgrade (flagged in metering.service.ts, not built).
 *
 * UsageCallRepository (F-13) is the DB-backed per-call store: MeteringService persists every call
 * (with its cost breakdown) to it fire-and-forget, and SubscriberController reads it for both
 * GET /subscriber/usage (the summary) and GET /subscriber/usage/history (the list), so the two
 * agree and survive restarts. Exported so the subscriber surface can inject it directly.
 */
@Module({
  providers: [MeteringService, UsageCallRepository],
  exports: [MeteringService, UsageCallRepository],
})
export class MeteringModule {}
