import { Schema, Types, type Model } from 'mongoose';
import { demoOnlyModel } from '@/lib/demo-db';
import { KEEP } from '@/lib/limits';

/**
 * The demo's action log (`demo_control.demo_actions`, spec decision 7): which
 * action a code took, when, and its outcome. Nothing else: no request bodies,
 * no IP addresses, and the code's internal id rather than the code itself.
 * What a code saved is visible in its own copy.
 *
 * `action` is the method and the route pattern, for example
 * `POST /api/projects/:id/updates`.
 *
 * A row is kept KEEP.demoActionDays days (a TTL index on `at`). The only
 * reader is the per-code daily save cap (lib/demo-blocked.ts), which counts
 * today's rows; a code's lasting save count is DemoCode.save_count.
 */
export type DemoActionOutcome = 'saved' | 'blocked' | 'error';

export interface DemoActionDocument {
  _id: Types.ObjectId;
  code_id: string;
  at: Date;
  action: string;
  outcome: DemoActionOutcome;
}

/** How long a row is kept, in seconds. */
export const DEMO_ACTION_TTL_SECONDS = KEEP.demoActionDays * 24 * 60 * 60;

export const DemoActionSchema = new Schema<DemoActionDocument>(
  {
    code_id: { type: String, required: true },
    at: { type: Date, required: true, default: () => new Date() },
    action: { type: String, required: true, maxlength: 300 },
    outcome: { type: String, enum: ['saved', 'blocked', 'error'], required: true },
  },
  { collection: 'demo_actions', versionKey: false },
);

DemoActionSchema.index({ code_id: 1, at: -1 });
// The TTL. It also serves the newest-first reads the old `{ at: -1 }` index did
// (an index is read in either direction).
DemoActionSchema.index({ at: 1 }, { expireAfterSeconds: DEMO_ACTION_TTL_SECONDS });

/**
 * Runs before the indexes are built on `demo_control` (lib/model-indexes.ts):
 * drops the indexes on `at` alone that would keep the TTL from being built or
 * are no longer declared. That is the old `{ at: -1 }` index of deployments
 * from before the TTL, and an `{ at: 1 }` index built without this TTL (or
 * with another length), which `createIndexes` would refuse to change.
 * Returns the names of the indexes dropped.
 */
DemoActionSchema.statics.prepareIndexes = async function prepareIndexes(
  this: Model<DemoActionDocument>,
): Promise<string[]> {
  let indexes: Array<{ name?: string; key?: Record<string, unknown>; expireAfterSeconds?: unknown }>;
  try {
    indexes = await this.collection.indexes();
  } catch (err) {
    // No collection yet: createIndexes makes it, with the TTL.
    if ((err as { code?: number }).code === 26) return [];
    throw err;
  }
  const dropped: string[] = [];
  for (const index of indexes) {
    const keys = Object.keys(index.key ?? {});
    if (keys.length !== 1 || keys[0] !== 'at' || !index.name) continue;
    const isOurTtl = index.key?.at === 1 && index.expireAfterSeconds === DEMO_ACTION_TTL_SECONDS;
    if (isOurTtl) continue;
    try {
      await this.collection.dropIndex(index.name);
      dropped.push(index.name);
    } catch (err) {
      // Another instance dropped it first.
      if ((err as { code?: number }).code !== 27) throw err;
    }
  }
  return dropped;
};

// Only on the demo cluster: never compiled on the real copy's live connection (lib/demo-db.ts).
const DemoAction = demoOnlyModel<DemoActionDocument>('DemoAction', DemoActionSchema);

export default DemoAction;
