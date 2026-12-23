import cron from 'node-cron';
import mongoose from 'mongoose';
import { runMorningDigest } from './digest';
import { commitDigestsToGit } from './digest-to-git';
import { runResetToday } from './reset-today-status';
import { acquireLease, releaseLease, getInstanceId } from './lease';
import { recordAudit } from '@/lib/audit';

// Sentinel "system" actor for cron-driven audit entries (mirrors auto-detect.ts line 14).
const SYSTEM_ACTOR_ID = new mongoose.Types.ObjectId('000000000000000000000000');

/** The upload sweep's time: daily at 03:30 (node-cron v4: second minute hour …). */
export const UPLOAD_SWEEP_CRON = '0 30 3 * * *';

/**
 * Convert "HH:MM" to node-cron v4 6-field format "0 MM HH * * *"
 * node-cron v4 fields: second minute hour day month weekday
 */
export function timeToCron(hhmm: string, defaultTime: string): string {
  const validated = /^\d{2}:\d{2}$/.test(hhmm) ? hhmm : defaultTime;
  if (validated !== hhmm) {
    console.warn(`[scheduler] Invalid time format "${hhmm}" — using default "${defaultTime}"`);
  }
  const [hh, mm] = validated.split(':');
  return `0 ${parseInt(mm, 10)} ${parseInt(hh, 10)} * * *`;
}

/**
 * Phase 15 (Plan 15-03): wraps each cron tick with lease-check + AuditLog emission.
 *
 * Lease check happens BEFORE the `[scheduler] Firing ...` log line so non-holder
 * ticks don't increment the CloudWatch metric filter (Plan 15-06). The firing
 * log lines are preserved EXACTLY as v1 emitted them for the metric filter
 * substring match (`[scheduler] Firing `).
 *
 * AuditLog entries emit `cron_fired_*` actions with `dry_run: false` (the
 * cron-driven path is always "real"; manual triggers via /api/admin/cron-fire
 * go through a different path that may set dry_run: true — Plan 15-04).
 */
async function fireWithLeaseAndAudit(
  cronName: string,
  firingLogLine: string,
  auditAction:
    | 'cron_fired_auto_detect'
    | 'cron_fired_morning_digest'
    | 'cron_fired_reset_today'
    | 'cron_fired_upload_sweep',
  runFn: () => Promise<void>,
): Promise<void> {
  const instanceId = getInstanceId();
  // Acquire-or-renew on every tick (not just a read): an instance whose boot
  // acquire lost, e.g. during a deploy overlap, takes the lease over once the
  // old holder's has expired.
  if (!(await acquireLease(instanceId))) {
    console.log(`[scheduler] Skipped ${cronName} — not lease holder`);
    return;
  }
  console.log(firingLogLine);
  try {
    await runFn();
    await recordAudit({
      account_id: SYSTEM_ACTOR_ID,
      action: auditAction,
      dry_run: false,
      success: true,
    });
  } catch (err) {
    console.error(`[scheduler] ${cronName} error:`, err);
    await recordAudit({
      account_id: SYSTEM_ACTOR_ID,
      action: auditAction,
      dry_run: false,
      success: false,
      error_message: err instanceof Error ? err.message : String(err),
    });
  }
}

export function startScheduler(): void {
  const autoDetectTime = process.env.CRON_AUTO_DETECT_TIME ?? '23:00';
  const digestTime = process.env.CRON_DIGEST_TIME ?? '09:00';

  const autoDetectCron = timeToCron(autoDetectTime, '23:00');
  const digestCron = timeToCron(digestTime, '09:00');

  // Best-effort initial lease acquire on scheduler boot. OK to fail (another instance
  // may hold the lease; the 60s heartbeat and every tick try again).
  acquireLease(getInstanceId()).catch((err) =>
    console.error('[scheduler] initial lease acquire error:', err),
  );

  // Graceful shutdown: give the lease up so the next instance takes over at
  // once instead of waiting out the 5-minute expiry.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      void Promise.race([
        releaseLease(getInstanceId()),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ])
        .catch((err) => console.error('[scheduler] lease release error:', err))
        .finally(() => process.exit(0));
    });
  }

  // Every 60s. Acquire-or-renew doubles as the heartbeat: it extends our own lease and
  // picks up a lease another instance let expire.
  setInterval(() => {
    acquireLease(getInstanceId()).catch((err) =>
      console.error('[scheduler] heartbeat error:', err),
    );
  }, 60_000);

  // Auto-detect job — dynamically imported (auto-detect may not exist in all environments)
  cron.schedule(autoDetectCron, async () => {
    await fireWithLeaseAndAudit(
      'auto-detect',
      '[scheduler] Firing auto-detect',
      'cron_fired_auto_detect',
      async () => {
        const { runAutoDetect } = await import('./auto-detect');
        await runAutoDetect();
      },
    );
  });

  // D-21 (Phase 12 Plan 12-05): email digest FIRES FIRST, then git digest commit
  // AFTER. Both are dispatched sequentially within the same cron callback (NOT
  // Promise.all) so the email-then-git ordering is guaranteed.
  //
  // Phase 15 wraps the WHOLE dispatcher in lease+audit so cron_fired_morning_digest
  // is emitted once per scheduled firing. Each step (email + git) still has its
  // own try/catch so a failure in one path does not block the other — preserved
  // from Phase 12-05 T3.
  cron.schedule(digestCron, async () => {
    await fireWithLeaseAndAudit(
      'morning-digest',
      '[scheduler] Firing morning digest',
      'cron_fired_morning_digest',
      async () => {
        // D-21: email FIRST.
        try {
          await runMorningDigest();
        } catch (err) {
          console.error('[scheduler] runMorningDigest failed:', err);
        }
        // D-21: git digest AFTER email; independent try/catch so one doesn't block the other.
        try {
          await commitDigestsToGit();
        } catch (err) {
          console.error('[scheduler] commitDigestsToGit failed:', err);
        }
      },
    );
  });

  cron.schedule('0 0 0 * * *', async () => {
    await fireWithLeaseAndAudit(
      'midnight-reset',
      '[scheduler] Firing midnight reset',
      'cron_fired_reset_today',
      async () => {
        await runResetToday();
      },
    );
  });

  // Daily at 03:30: removes uploads that were never attached, once they are
  // older than KEEP.unattachedUploadMs (jobs/upload-sweep.ts). The scheduler
  // never runs in the demo copy (server.ts), which has no file storage.
  cron.schedule(UPLOAD_SWEEP_CRON, async () => {
    await fireWithLeaseAndAudit(
      'upload-sweep',
      '[scheduler] Firing upload sweep',
      'cron_fired_upload_sweep',
      async () => {
        const { runUploadSweep } = await import('./upload-sweep');
        await runUploadSweep();
      },
    );
  });

  console.log(
    `[scheduler] Jobs registered — auto-detect: ${autoDetectCron}, digest: ${digestCron}, reset: 0 0 0 * * *, upload sweep: ${UPLOAD_SWEEP_CRON}`,
  );
}
