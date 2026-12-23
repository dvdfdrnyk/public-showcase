import crypto from 'crypto';
import { connectDB } from '@/lib/db';
import SchedulerLease, { type SchedulerLeaseDocument } from '@/models/SchedulerLease';

/**
 * Phase 15 Plan 15-02 — centralized cron-firing lease lib.
 *
 * This module is the SOLE writer to the `SchedulerLease` collection
 * (centralized lib-gate pattern; mirrors `lib/recordManualActivity.ts`
 * and `lib/notifications.ts`). Direct Mongoose calls to `SchedulerLease`
 * from anywhere else are anti-pattern.
 *
 * Concurrency contract (D-04..D-07):
 * - At most ONE App Runner / Docker instance holds the global lease.
 * - 5min TTL; 60s heartbeat.
 * - Atomic acquire-or-renew via `findOneAndUpdate` upsert with `$or` stale-lease
 *   takeover clause. Concurrent acquires from different instances are serialized
 *   by MongoDB's unique index on `lease_key`; loser sees E11000 → returns false.
 * - Permanent canonical concurrency guarantee (D-05) — supersedes Phase 13's
 *   `min=max=1` pin as the SAFETY FLOOR.
 *
 * Instance identifier (D-06):
 * - Generated once per process via `crypto.randomUUID()`. Survives across
 *   cron ticks within a single container's lifetime. On container restart, a
 *   fresh UUID is generated and the lease is re-acquired on the next tick.
 * - Kept on `globalThis`, not in this module. One process loads this module
 *   twice: the scheduler's copy is bundled into dist-server/server.js and the
 *   admin routes' copy into Next's bundle. With an id per copy, the scheduler
 *   held the lease under one id and "Fire now" asked for it under another, so
 *   it lost to its own process and answered 503.
 */

const INSTANCE_KEY = Symbol.for('teamsync.scheduler-instance-id');
const processHolder = globalThis as unknown as { [INSTANCE_KEY]?: string };
const INSTANCE_ID = (processHolder[INSTANCE_KEY] ??= crypto.randomUUID());

const LEASE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const LEASE_KEY = 'global';

/**
 * Returns this container's stable instance identifier (a UUID generated once
 * at module load). Used by scheduler.ts cron-firing gate and the admin Cron
 * Status panel.
 */
export function getInstanceId(): string {
  return INSTANCE_ID;
}

/**
 * Attempt to acquire (or renew) the global cron-firing lease.
 *
 * Atomic acquire-or-renew via `findOneAndUpdate` upsert. The filter's `$or`
 * clause acquires when (a) no lease doc exists OR (b) the existing lease has
 * expired. The unique index on `lease_key` serializes concurrent acquires;
 * the "loser" sees E11000 duplicate-key (treated as "didn't acquire").
 *
 * Returns true if THIS instance is now the holder.
 * Returns false otherwise (another instance holds a non-stale lease, or
 * concurrent acquire lost the race).
 */
export async function acquireLease(instanceId: string = INSTANCE_ID): Promise<boolean> {
  await connectDB();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + LEASE_TTL_MS);

  try {
    const doc = await SchedulerLease.findOneAndUpdate(
      {
        lease_key: LEASE_KEY,
        // Free (expired or never set), or already ours: renew. Without the third
        // clause the holder's own acquire matched nothing, the upsert hit the
        // unique index and it returned false, so the admin "Fire now" always
        // answered 503 on the instance that held the lease.
        $or: [{ expires_at: { $lt: now } }, { expires_at: { $exists: false } }, { holder_id: instanceId }],
      },
      {
        $set: {
          holder_id: instanceId,
          acquired_at: now,
          expires_at: expiresAt,
        },
      },
      { upsert: true, returnDocument: 'after' },
    );
    return doc?.holder_id === instanceId;
  } catch (err: unknown) {
    // E11000 = duplicate-key (another instance acquired concurrently); treat as "didn't acquire".
    if (err instanceof Error && /E11000/.test(err.message)) {
      return false;
    }
    throw err;
  }
}

/**
 * Heartbeat the lease: extend `expires_at` to now+5min, only if THIS instance
 * holds it. Idempotent. Called every 60s by `scheduler.ts`'s setInterval.
 *
 * Returns true if heartbeat succeeded; false if no longer the holder (covers
 * the case where another instance took over during a network partition).
 */
export async function heartbeatLease(instanceId: string = INSTANCE_ID): Promise<boolean> {
  await connectDB();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + LEASE_TTL_MS);

  const doc = await SchedulerLease.findOneAndUpdate(
    { lease_key: LEASE_KEY, holder_id: instanceId },
    { $set: { expires_at: expiresAt } },
    { returnDocument: 'after' },
  );
  return doc?.holder_id === instanceId;
}

/**
 * Release the lease on graceful shutdown. Sets `expires_at = now` so the next
 * instance acquires immediately. No-op if THIS instance isn't the current
 * holder.
 */
export async function releaseLease(instanceId: string = INSTANCE_ID): Promise<void> {
  await connectDB();
  await SchedulerLease.findOneAndUpdate(
    { lease_key: LEASE_KEY, holder_id: instanceId },
    { $set: { expires_at: new Date() } },
  );
}

/**
 * Read-only check: is THIS instance the current lease holder?
 *
 * Called frequently (every cron tick) from `scheduler.ts`. Does NOT mutate
 * state — relies on the existing lease doc's `holder_id` and `expires_at`.
 */
export async function isLeaseHolder(instanceId: string = INSTANCE_ID): Promise<boolean> {
  await connectDB();
  const doc = await SchedulerLease.findOne({ lease_key: LEASE_KEY }).lean<SchedulerLeaseDocument>();
  if (!doc) return false;
  return doc.holder_id === instanceId && doc.expires_at > new Date();
}

/**
 * Diagnostic read: return the full lease doc (or null if no lease exists).
 *
 * Used by `/api/admin/cron-status` (Plan 15-04) and the CronStatusPanel
 * (Plan 15-07) to display current holder + expiry.
 */
export async function getLeaseStatus(): Promise<SchedulerLeaseDocument | null> {
  await connectDB();
  return await SchedulerLease.findOne({ lease_key: LEASE_KEY }).lean<SchedulerLeaseDocument>();
}
