// worker.service.ts — the READ + CONTROL side of the file-based worker-health protocol (local-dev ops).
//
// The Python parse-worker (backend/app/worker_state.py) is the SINGLE writer of heartbeat.json; the
// Python supervisor writes supervisor.json and consumes restart.flag / autorestart. This service
// re-implements the SAME file names + formats in TypeScript so the Settings page can read the
// worker's liveness and drive Restart / auto-restart. Keep these in lockstep with worker_state.py.
//
// State directory: SUS_WORKER_STATE_DIR (the launcher sets it so all three processes agree), else
// <tmpdir>/sus-worker — which is what the Python side also defaults to (os.tmpdir() === gettempdir()
// on this platform), so the two agree even without the explicit env.

import { Injectable } from '@nestjs/common';
import { promises as fs } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

// Heartbeat age (seconds) under which the worker counts as "running". The worker beats every ~3s, so
// 20s is generous headroom — and it absorbs the brief gap of a deliberate relaunch so an explicit
// Restart never momentarily reads as a crash.
const RUNNING_MAX_AGE_S = 20;

export type WorkerStatus = 'running' | 'stale' | 'down';

export interface WorkerHealth {
  status: WorkerStatus;
  lastHeartbeatAt: string | null;
  ageSeconds: number | null;
  autoRestart: boolean;
  workerId: string | null;
}

@Injectable()
export class WorkerService {
  private dir(): string {
    return process.env.SUS_WORKER_STATE_DIR || join(tmpdir(), 'sus-worker');
  }

  private async readJson<T>(name: string): Promise<T | null> {
    try {
      return JSON.parse(await fs.readFile(join(this.dir(), name), 'utf8')) as T;
    } catch {
      return null; // missing / unreadable / malformed -> treat as absent
    }
  }

  /** Current worker liveness: running (fresh heartbeat) · stale (old heartbeat) · down (no file). */
  async health(): Promise<WorkerHealth> {
    const hb = await this.readJson<{ ts?: number; workerId?: string }>('heartbeat.json');
    const autoRestart = await this.autoRestartEnabled();
    if (!hb || typeof hb.ts !== 'number') {
      return { status: 'down', lastHeartbeatAt: null, ageSeconds: null, autoRestart, workerId: null };
    }
    const ageSeconds = Math.max(0, Date.now() / 1000 - hb.ts);
    return {
      status: ageSeconds <= RUNNING_MAX_AGE_S ? 'running' : 'stale',
      lastHeartbeatAt: new Date(hb.ts * 1000).toISOString(),
      ageSeconds,
      autoRestart,
      workerId: hb.workerId ?? null,
    };
  }

  /** Touch restart.flag — the supervisor clears it on its next tick and relaunches the worker. */
  async requestRestart(): Promise<void> {
    await fs.mkdir(this.dir(), { recursive: true });
    await fs.writeFile(join(this.dir(), 'restart.flag'), String(Date.now() / 1000), 'utf8');
  }

  /** Write the autorestart file ("on" | "off"). Absent ⇒ on (matches worker_state.autorestart_enabled). */
  async setAutoRestart(enabled: boolean): Promise<boolean> {
    await fs.mkdir(this.dir(), { recursive: true });
    await fs.writeFile(join(this.dir(), 'autorestart'), enabled ? 'on' : 'off', 'utf8');
    return enabled;
  }

  private async autoRestartEnabled(): Promise<boolean> {
    try {
      const v = (await fs.readFile(join(this.dir(), 'autorestart'), 'utf8')).trim().toLowerCase();
      return v !== 'off';
    } catch {
      return true; // default ON (absent file)
    }
  }
}
