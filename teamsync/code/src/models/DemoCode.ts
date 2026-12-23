import { Schema, Types } from 'mongoose';
import { demoOnlyModel } from '@/lib/demo-db';
import { TEXT } from '@/lib/limits';

/**
 * An access code to the demo (`demo_control.demo_codes`, spec step 2).
 *
 * The code itself is never stored in the clear:
 *   - `lookup_hash` is an HMAC of the normalized code under DEMO_CODE_HASH_KEY,
 *     the only code secret the demo copy holds; sign-in looks a code up by it.
 *   - `code_enc` is the code encrypted under DEMO_CODE_ENCRYPTION_KEY, which
 *     only the real copy holds, so David can show a code again in Settings.
 *
 * `code_id` is the internal id: it names the code's own database
 * (`demo_code_<code_id>`, lib/demo-db.ts), it is what sessions, usage and the
 * action log carry, and it never changes when the code is swapped.
 *
 * `session_counter` is carried in every session token. Swap and Suspend raise
 * it, which ends every session signed in under the old value.
 */
export type DemoCodeStatus = 'active' | 'suspended';
export type DemoCopyState = 'none' | 'seeding' | 'ready';

export interface DemoCodeDocument {
  _id: Types.ObjectId;
  code_id: string;
  lookup_hash: string;
  code_enc: string;
  label: string;
  status: DemoCodeStatus;
  session_counter: number;
  created_at: Date;
  first_used_at: Date | null;
  last_used_at: Date | null;
  save_count: number;
  /** Size of the code's copy in bytes (its database's data size), measured at sign-in. */
  copy_bytes: number;
  /** Whether the code's copy exists: `seeding` is the first sign-in's lock. */
  copy_state: DemoCopyState;
  seeding_started_at: Date | null;
  seeded_at: Date | null;
  /** When the copy's dates were last moved forward (R2-2, return visits). */
  dates_shifted_at: Date | null;
  /**
   * How far the copy's dates have moved since it was seeded, in ms (the sum
   * of its R2-2 moves). The copy's "now" for the shared repo snapshots is
   * seeded_at + this (lib/demo-github.ts).
   */
  dates_offset_ms: number;
  /** The same moves in calendar days (day strings such as due dates move by these). */
  dates_offset_days: number;
  /** When the code was last suspended (Settings shows it on the Suspended tab). */
  suspended_at: Date | null;
  /**
   * The Settings operation under way on the code (lib/demo-admin.ts): only one
   * at a time, so two hosts can never archive or restore the same copy at once.
   * One older than a few minutes counts as dead.
   */
  admin_op: 'suspending' | 'reactivating' | null;
  admin_op_at: Date | null;
}

export const DemoCodeSchema = new Schema<DemoCodeDocument>(
  {
    code_id: { type: String, required: true },
    lookup_hash: { type: String, required: true },
    code_enc: { type: String, required: true },
    // TEXT.demoLabel, the Settings route's limit. Updates never rewrite a
    // label, so a longer one stored before the limit stays readable.
    label: { type: String, required: true, trim: true, maxlength: TEXT.demoLabel },
    status: { type: String, enum: ['active', 'suspended'], required: true, default: 'active' },
    session_counter: { type: Number, required: true, default: 0 },
    created_at: { type: Date, required: true, default: () => new Date() },
    first_used_at: { type: Date, default: null },
    last_used_at: { type: Date, default: null },
    save_count: { type: Number, required: true, default: 0 },
    copy_bytes: { type: Number, required: true, default: 0 },
    copy_state: { type: String, enum: ['none', 'seeding', 'ready'], required: true, default: 'none' },
    seeding_started_at: { type: Date, default: null },
    seeded_at: { type: Date, default: null },
    dates_shifted_at: { type: Date, default: null },
    dates_offset_ms: { type: Number, required: true, default: 0 },
    dates_offset_days: { type: Number, required: true, default: 0 },
    suspended_at: { type: Date, default: null },
    admin_op: { type: String, enum: ['suspending', 'reactivating', null], default: null },
    admin_op_at: { type: Date, default: null },
  },
  { collection: 'demo_codes' },
);

DemoCodeSchema.index({ code_id: 1 }, { unique: true });
DemoCodeSchema.index({ lookup_hash: 1 }, { unique: true });
DemoCodeSchema.index({ status: 1 });

// Only on the demo cluster: never compiled on the real copy's live connection (lib/demo-db.ts).
const DemoCode = demoOnlyModel<DemoCodeDocument>('DemoCode', DemoCodeSchema);

export default DemoCode;
