import { Module } from '@nestjs/common';
import { WorkerController } from './worker.controller';
import { WorkerService } from './worker.service';

/**
 * WorkerModule — the local-dev worker-health + control surface (GET /worker/health, POST
 * /worker/restart, POST /worker/auto-restart). Registered in the AppModule graph ONLY outside
 * production AND when a dev/demo flag is set (app.module conditional), so these ops routes never
 * exist in a live build; the controller's requireDev() gate is the runtime fallback.
 *
 * File-based protocol (WorkerService) — no Prisma/SQLAlchemy model, so NO schema-drift test impact.
 */
@Module({
  controllers: [WorkerController],
  providers: [WorkerService],
})
export class WorkerModule {}
