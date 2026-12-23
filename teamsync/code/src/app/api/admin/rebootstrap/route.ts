import { NextResponse } from 'next/server';
import { publicErrorDetail } from '@/lib/http-errors';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import SystemConfig from '@/models/SystemConfig';
import { runBootstrapIfNeeded } from '@/lib/bootstrap';
import { recordAudit } from '@/lib/audit';

/**
 * Phase 15 Plan 15-04 T04-7 — host-only idempotent bootstrap recovery (D-13).
 *
 * Sequence:
 *   1. Host-only auth gate (withAuth + role === 'host').
 *   2. Read SystemConfig `key: 'bootstrap'` → no `bootstrap_failed` flag means
 *      no-op → 200 with message.
 *   3. Clear the flag via $unset BEFORE re-attempting (so concurrent /api/health
 *      probes don't see stale failure state).
 *   4. Call runBootstrapIfNeeded() → on success emit bootstrap_recovered audit
 *      + 200; on failure re-persist the flag + emit bootstrap_failed audit + 500.
 *
 * Idempotency: repeated calls with no failure state are no-ops. The runtime
 * Mongo updates are atomic + the bootstrap function itself short-circuits if
 * the v1 `bootstrapped: true` flag is present (no destructive re-init).
 */
export const POST = withAuth(async (_req, _ctx, user) => {
  if (user.role !== 'host') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  await connectDB();

  const cfg = await SystemConfig.findOne({ key: 'bootstrap' }).lean<{
    bootstrap_failed?: { at: Date; error_message: string };
  }>();

  if (!cfg?.bootstrap_failed) {
    return NextResponse.json({ ok: true, message: 'no bootstrap failure to recover' });
  }

  // Clear the flag BEFORE retry — concurrent /api/health probes during the
  // retry window will see a clean state. If retry fails, we re-persist below.
  await SystemConfig.updateOne({ key: 'bootstrap' }, { $unset: { bootstrap_failed: '' } });

  try {
    await runBootstrapIfNeeded();
    await recordAudit({
      account_id: user._id,
      action: 'bootstrap_recovered',
      success: true,
    });
    return NextResponse.json({ ok: true, message: 'bootstrap recovery completed' });
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    // Re-persist the failure flag so /api/health continues to report it.
    await SystemConfig.updateOne(
      { key: 'bootstrap' },
      { $set: { bootstrap_failed: { at: new Date(), error_message: errorMessage } } },
      { upsert: true },
    );
    await recordAudit({
      account_id: user._id,
      action: 'bootstrap_failed',
      success: false,
      bootstrap_failed_detail: { error_message: errorMessage, at: new Date() },
      error_message: errorMessage,
    });
    return NextResponse.json(
      // The full message stays in the audit row and server log (lib/http-errors.ts).
      { ok: false, error: 'bootstrap_recovery_failed', detail: publicErrorDetail(err, '/api/admin/rebootstrap') },
      { status: 500 },
    );
  }
});
