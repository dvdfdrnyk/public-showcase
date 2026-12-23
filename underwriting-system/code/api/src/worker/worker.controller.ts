// worker.controller.ts — the local-dev worker-health + control surface the Settings page drives.
//
// Three authenticated endpoints backing the Settings "Worker health" card: read liveness, request a
// restart, and toggle auto-restart. They read/write the file-based protocol (WorkerService), shared
// with the Python worker + supervisor on the same machine.
//
// GATING (mirrors DemoController/DevController exactly):
//   - The module is registered in the AppModule graph ONLY outside production AND when a dev/demo flag
//     is set (app.module conditional); requireDev() is the runtime belt-and-suspenders.
//   - The routes are NOT @Public — the global JwtAuthGuard requires a valid JWT (these are ops
//     controls, not anonymous). In a deployed multi-container env the worker lifecycle is the
//     platform's job, so this surface simply does not exist there (the FE watcher fails soft on 404).

import { BadRequestException, Body, Controller, Get, Post } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { WorkerService, type WorkerHealth } from './worker.service';

@Controller('worker')
export class WorkerController {
  constructor(private readonly worker: WorkerService) {}

  /** GET /worker/health — current liveness + the auto-restart setting + the worker id. */
  @Get('health')
  async health(): Promise<WorkerHealth> {
    this.requireDev();
    return this.worker.health();
  }

  /**
   * POST /worker/restart: touch the restart flag the supervisor consumes (always relaunches).
   * Admin-only: the worker is shared by every org on the machine, so a rep may read its health
   * but not restart it.
   */
  @Post('restart')
  @Roles('admin')
  async restart(): Promise<{ ok: true }> {
    this.requireDev();
    await this.worker.requestRestart();
    return { ok: true };
  }

  /** POST /worker/auto-restart {enabled} — set whether the supervisor recovers a crashed/hung worker. */
  @Post('auto-restart')
  @Roles('admin')
  async autoRestart(@Body() body: { enabled?: boolean }): Promise<{ autoRestart: boolean }> {
    this.requireDev();
    if (typeof body?.enabled !== 'boolean') {
      throw new BadRequestException('body.enabled (boolean) is required');
    }
    const autoRestart = await this.worker.setAutoRestart(body.enabled);
    return { autoRestart };
  }

  /**
   * Runtime gate (belt-and-suspenders to the app.module conditional). These local-dev ops routes are
   * enabled ONLY outside production AND when an explicit dev/demo flag is set, NEVER in production.
   */
  private requireDev(): void {
    const enabled =
      process.env.NODE_ENV === 'test' ||
      process.env.SUS_DEV_ENDPOINTS === 'true' ||
      process.env.SUS_DEMO_ENDPOINTS === 'true';
    if (process.env.NODE_ENV === 'production' || !enabled) {
      throw new BadRequestException(
        'worker endpoints disabled — set SUS_DEV_ENDPOINTS=true (or SUS_DEMO_ENDPOINTS=true) to enable in non-production',
      );
    }
  }
}
