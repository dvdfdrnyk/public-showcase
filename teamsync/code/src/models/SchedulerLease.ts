import mongoose, { Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';

/**
 * Phase 15 Plan 15-01 Task 01-1 — global cron-firing lease document (D-04).
 *
 * Single-doc collection: at most ONE doc with `lease_key: 'global'` exists at
 * any time. Concurrent acquires from different App Runner / Docker instances
 * are serialized via MongoDB's unique index on `lease_key`. The loser sees
 * E11000 duplicate-key and treats it as "didn't acquire".
 *
 * TTL index on `expires_at` (`expireAfterSeconds: 0`) — stale leases auto-clear
 * even if the holder crashes without releasing. Polling interval on MongoDB
 * side is ~60s, so up to 60s of stale-doc dead time may occur; `acquireLease()`
 * compensates by checking `expires_at < now` in the filter (TTL deletion is the
 * backstop, not the primary stale-lease guard).
 *
 * Collection name `scheduler_lease` is pinned explicitly (singular) to avoid
 * any Mongoose pluralization surprises.
 *
 * Decisions: D-04 (atomic acquire-or-renew), D-05 (permanent canonical
 * concurrency guarantee), D-06 (instance UUID at module load), D-07 (parallel
 * Docker→App Runner cutover safety).
 */
export interface SchedulerLeaseDocument {
  _id: mongoose.Types.ObjectId;
  lease_key: string;
  holder_id: string;
  acquired_at: Date;
  expires_at: Date;
}

const SchedulerLeaseSchema = new Schema<SchedulerLeaseDocument>({
  lease_key: { type: String, required: true, unique: true, default: 'global' },
  holder_id: { type: String, required: true },
  acquired_at: { type: Date, required: true, default: Date.now },
  expires_at: { type: Date, required: true },
});

// TTL index: docs auto-expire when expires_at < now (60s polling on MongoDB side).
SchedulerLeaseSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

/**
 * Before the indexes are built (lib/model-indexes.ts): a database that ran
 * without the unique index may hold two or more rows for one `lease_key`, and
 * the unique index cannot be built until only one is left. Keeps the row that
 * expires last (ties broken by _id, so every instance keeps the same one) and
 * deletes the rest; the holder of a deleted row loses the lease at its next
 * renew and acquires again once the kept row expires. Returns how many it deleted.
 */
SchedulerLeaseSchema.statics.prepareIndexes = async function prepareIndexes(
  this: mongoose.Model<SchedulerLeaseDocument>,
): Promise<number> {
  const rows = await this.find({}, { _id: 1, lease_key: 1 })
    .sort({ expires_at: -1, _id: -1 })
    .lean<Pick<SchedulerLeaseDocument, '_id' | 'lease_key'>[]>();
  const kept = new Set<string>();
  const extra: mongoose.Types.ObjectId[] = [];
  for (const row of rows) {
    if (kept.has(row.lease_key)) extra.push(row._id);
    else kept.add(row.lease_key);
  }
  if (extra.length === 0) return 0;
  const { deletedCount } = await this.deleteMany({ _id: { $in: extra } });
  return deletedCount;
};

// Pin collection name explicitly (avoids Mongoose's pluralization).
const SchedulerLease = scopedModel(
  mongoose.models.SchedulerLease ??
    mongoose.model<SchedulerLeaseDocument>('SchedulerLease', SchedulerLeaseSchema, 'scheduler_lease'),
);

export default SchedulerLease;
