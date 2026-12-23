import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { getLeaseStatus, getInstanceId } from '@/jobs/lease';
import AuditLog from '@/models/AuditLog';
import { connectDB } from '@/lib/db';

/**
 * Phase 15 Plan 15-04 T04-5 — host-only admin GET endpoint backing the Cron
 * Status Settings tab (D-08).
 *
 * Response shape:
 * {
 *   instanceId: string,
 *   leaseHolder: string | null,
 *   leaseExpiresAt: string | null,           // ISO
 *   crons: [
 *     {
 *       name: 'auto-detect' | 'morning-digest' | 'reset-today',
 *       scheduledCron: string,                // e.g., '23:00' or '09:00'
 *       lastFired: { at, success, error_message? } | null,
 *       recentHistory: Array<{ at, success, dry_run, manually_triggered }>  // last 7
 *     },
 *     ...
 *   ]
 * }
 *
 * Data source: AuditLog rows with `action ∈ {cron_fired_*}` plus
 * `cron_manually_triggered` filtered by `cron_name`. Limit 7 per cron.
 */

type CronName = 'auto-detect' | 'morning-digest' | 'reset-today';

const CRON_ACTION_MAP: Record<
  CronName,
  'cron_fired_auto_detect' | 'cron_fired_morning_digest' | 'cron_fired_reset_today'
> = {
  'auto-detect': 'cron_fired_auto_detect',
  'morning-digest': 'cron_fired_morning_digest',
  'reset-today': 'cron_fired_reset_today',
};

async function getCronHistory(cronName: CronName) {
  const firingAction = CRON_ACTION_MAP[cronName];
  const entries = await AuditLog.find({
    $or: [
      { action: firingAction },
      { action: 'cron_manually_triggered', cron_name: cronName },
    ],
  })
    .sort({ timestamp: -1 })
    .limit(7)
    .lean<
      Array<{
        timestamp: Date;
        action: string;
        success: boolean;
        dry_run?: boolean;
        error_message?: string;
      }>
    >();

  const recentHistory = entries.map((e) => ({
    at: e.timestamp.toISOString(),
    success: e.success,
    dry_run: e.dry_run ?? false,
    manually_triggered: e.action === 'cron_manually_triggered',
  }));

  const lastFired = entries[0]
    ? {
        at: entries[0].timestamp.toISOString(),
        success: entries[0].success,
        error_message: entries[0].error_message,
      }
    : null;

  return { lastFired, recentHistory };
}

export const GET = withAuth(async (_req, _ctx, user) => {
  if (user.role !== 'host') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  await connectDB();

  const [leaseStatus, autoDetectHist, digestHist, resetHist] = await Promise.all([
    getLeaseStatus(),
    getCronHistory('auto-detect'),
    getCronHistory('morning-digest'),
    getCronHistory('reset-today'),
  ]);

  const autoDetectTime = process.env.CRON_AUTO_DETECT_TIME ?? '23:00';
  const digestTime = process.env.CRON_DIGEST_TIME ?? '09:00';

  return NextResponse.json({
    instanceId: getInstanceId(),
    leaseHolder: leaseStatus?.holder_id ?? null,
    leaseExpiresAt: leaseStatus?.expires_at?.toISOString() ?? null,
    crons: [
      {
        name: 'auto-detect',
        scheduledCron: autoDetectTime,
        lastFired: autoDetectHist.lastFired,
        recentHistory: autoDetectHist.recentHistory,
      },
      {
        name: 'morning-digest',
        scheduledCron: digestTime,
        lastFired: digestHist.lastFired,
        recentHistory: digestHist.recentHistory,
      },
      {
        name: 'reset-today',
        scheduledCron: '00:00',
        lastFired: resetHist.lastFired,
        recentHistory: resetHist.recentHistory,
      },
    ],
  });
});
