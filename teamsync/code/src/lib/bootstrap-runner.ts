import mongoose from 'mongoose';
import { connectDB } from './db';
import { runBootstrapIfNeeded } from './bootstrap';
import SystemConfig from '@/models/SystemConfig';
import { recordAudit } from './audit';
import { ensureSystemAccount } from './system-account';
import { isDemoMode } from './demo';

/**
 * Phase 15 Plan 15-05 — bootstrap try/catch + SystemConfig persistence (D-13).
 *
 * Wraps `runBootstrapIfNeeded()` with graceful-degradation semantics:
 *   - On EXCEPTION: persists `SystemConfig.bootstrap_failed` doc with the
 *     error message + timestamp; emits AuditLog `bootstrap_failed`; CONTINUES
 *     (does NOT throw). The /api/health endpoint reports 503 with reason
 *     `bootstrap_failed`. Operator recovers via /api/admin/rebootstrap.
 *   - On SUCCESS after a prior failure: clears the `bootstrap_failed` field;
 *     emits AuditLog `bootstrap_recovered`. (No audit if no prior failure —
 *     first-boot success is the silent happy path.)
 *
 * **Critical semantic change from v1:** v1's server.ts called
 * `process.exit(1)` on bootstrap failure. This crashed the App Runner instance,
 * triggering an instance restart loop. Phase 15 changes this to
 * graceful-degradation: server still starts, all requests return 503 from
 * /api/health, operator-visible signal via the bootstrap_failed AuditLog row.
 * App Runner instance restart loop is avoided.
 *
 * The OUTER `.catch()` in server.ts is preserved for genuinely fatal failures
 * (Next.js prepare error, port already in use). Bootstrap failures are
 * handled here and DO NOT propagate to that outer catch.
 */

const SYSTEM_ACTOR_ID = new mongoose.Types.ObjectId('000000000000000000000000');

export async function bootstrapWithFailurePersistence(): Promise<void> {
  // The demo copy has its own seeded accounts (src/demo/seed.ts) and writes
  // nothing at startup: no first-boot bootstrap (which with HOST_EMAIL set
  // would turn every seeded account pending) and no system account.
  if (isDemoMode()) return;
  // Detect prior failure state BEFORE attempting bootstrap.
  let priorFailureExisted = false;
  try {
    await connectDB();
    const cfg = await SystemConfig.findOne({ key: 'bootstrap' }).lean<{
      bootstrap_failed?: { at: Date; error_message: string };
    }>();
    priorFailureExisted = !!cfg?.bootstrap_failed;
  } catch (err) {
    // DB connectivity failure here is non-fatal — /api/health will signal
    // db_connect_failed. Continue without crashing.
    console.error('[server] Could not check prior bootstrap state:', err);
    return;
  }

  try {
    await runBootstrapIfNeeded();

    // v2.1 — ensure the reserved system Account exists so AuditLog rows using
    // SYSTEM_ACTOR_ID .populate('account_id') to a readable {name:'system',
    // status:'suspended'} stub instead of null. Idempotent + fire-and-forget +
    // NEVER blocks boot (failure only logs). Runs AFTER runBootstrapIfNeeded so
    // first-boot's "set every non-host account to pending/member" updateMany
    // cannot clobber the reserved doc (it does not exist until this call).
    // Seed the reserved system Account in PRODUCTION only. connectDB() uses a
    // single MONGODB_URI with no dev/prod split, so a dev server points at the
    // shared Atlas — seeding from dev would surface the account in the LIVE prod
    // roster before the getAllAccounts `role:{$ne:'system'}` exclusion filter is
    // deployed. In prod the seeding and the filter ship together; any environment
    // can be seeded explicitly via `pnpm seed:system`.
    //
    // Genuinely fire-and-forget: do NOT await. A slow/unavailable DB must not
    // delay startup for a best-effort audit-ergonomics upsert (mongoose would
    // otherwise buffer up to 10s). The upsert self-heals on the next boot.
    if (process.env.NODE_ENV === 'production') {
      void ensureSystemAccount()
        .then(({ created }) => {
          if (created) console.log('> Seeded reserved system Account (SYSTEM_ACTOR_ID)');
        })
        .catch((sysErr) => {
          console.error('[server] ensureSystemAccount failed (non-fatal):', sysErr);
        });
    }

    // SUCCESS path: clear any prior bootstrap_failed flag + audit recovery
    // ONLY if a failure existed pre-run (first-boot success is silent).
    if (priorFailureExisted) {
      await SystemConfig.updateOne(
        { key: 'bootstrap' },
        { $unset: { bootstrap_failed: '' } },
      );
      try {
        await recordAudit({
          account_id: SYSTEM_ACTOR_ID,
          action: 'bootstrap_recovered',
          success: true,
        });
      } catch (auditErr) {
        // recordAudit is documented as never-throw, but be defensive.
        console.error('[server] bootstrap_recovered audit failed:', auditErr);
      }
    }
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    console.error('[server] Bootstrap failed:', errorMessage);
    // Persist the failure flag so /api/health can report it.
    try {
      await SystemConfig.updateOne(
        { key: 'bootstrap' },
        { $set: { bootstrap_failed: { at: new Date(), error_message: errorMessage } } },
        { upsert: true },
      );
    } catch (persistErr) {
      console.error('[server] Failed to persist bootstrap_failed flag:', persistErr);
    }
    try {
      await recordAudit({
        account_id: SYSTEM_ACTOR_ID,
        action: 'bootstrap_failed',
        success: false,
        bootstrap_failed_detail: { error_message: errorMessage, at: new Date() },
        error_message: errorMessage,
      });
    } catch (auditErr) {
      console.error('[server] bootstrap_failed audit emission failed:', auditErr);
    }
    // CRITICAL: do NOT re-throw. Server continues starting; /api/health signals
    // 503 bootstrap_failed; operator recovers via /api/admin/rebootstrap.
  }
}
