import { connectDB } from '@/lib/db';
import Account from '@/models/Account';

/**
 * Phase 15 Plan 15-03 T03-4: optional `{dryRun}` argument.
 *
 * When `dryRun: true`, the Account.updateMany mutation is skipped; instead we
 * `countDocuments` to give the admin a preview of how many accounts WOULD have
 * been reset. AuditLog is emitted by scheduler.ts / /api/admin/cron-fire — not
 * here (D-09 lane separation).
 */
export async function runResetToday(options?: { dryRun?: boolean }): Promise<void> {
  const dryRun = options?.dryRun ?? false;
  await connectDB();

  if (dryRun) {
    const count = await Account.countDocuments({});
    console.log(`[reset-today] DRY_RUN: would clear working_on_today for ${count} accounts`);
    return;
  }

  const result = await Account.updateMany({}, { $set: { working_on_today: [] } });
  console.log(`[reset-today] Cleared working_on_today for ${result.modifiedCount} accounts`);
}
