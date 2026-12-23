import mongoose, { Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';
import { TEXT } from '@/lib/limits';
import { clipTo } from './validators';

/**
 * Phase 21 SR-12: additive, OPTIONAL machine-call fidelity fields.
 *
 * `account_id` is widened to optional (was `required: true`) as part of this
 * same additive widening: the human/cookie path (auth.ts's fire-and-forget
 * write) is unchanged and continues to set `account_id` on every row. The
 * machine path (lib/machine-audit.ts `logMachineCall`) attributes a row via
 * `on_behalf_of` (the owner Account id) + `acting_credential_id` instead —
 * there is no single "account_id" a machine call belongs to in the same sense
 * a human cookie session does. Existing (pre-Phase-21) rows are unaffected:
 * they already have `account_id` populated and simply read back
 * `auth_method: undefined`, which every machine-vs-cookie query treats as
 * `'cookie'` (absent === legacy/human).
 */
export interface RequestLogDocument {
  account_id?: mongoose.Types.ObjectId;
  route: string;
  method: string;
  timestamp: Date;
  duration_ms: number;
  /** Absent on every pre-Phase-21 row — a query treats absent as 'cookie'. */
  auth_method?: 'cookie' | 'machine';
  /** The MachineCredential `_id` that made this call (machine rows only). */
  acting_credential_id?: string;
  /** The owner Account this machine call acted on behalf of (SR-04/SR-12). */
  on_behalf_of?: mongoose.Types.ObjectId;
  /** First hop of `x-forwarded-for` — App Runner sits behind an ALB, so a
   * socket address would record the load balancer, not the caller. */
  source_ip?: string;
  outcome?: string;
}

const RequestLogSchema = new Schema<RequestLogDocument>({
  account_id: { type: Schema.Types.ObjectId, ref: 'Account', required: false },
  // A request's log row is never refused over a long value: the route (a
  // client-chosen path) and the client address (the raw first hop of
  // X-Forwarded-For, lib/machine-audit.ts) are cut to their limits as they are
  // set, so `maxlength` holds for every stored row.
  route: { type: String, required: true, set: clipTo(TEXT.logRoute), maxlength: TEXT.logRoute },
  method: { type: String, required: true },
  timestamp: { type: Date, required: true },
  duration_ms: { type: Number, required: true },
  auth_method: { type: String, enum: ['cookie', 'machine'], required: false },
  acting_credential_id: { type: String, required: false },
  on_behalf_of: { type: Schema.Types.ObjectId, ref: 'Account', required: false },
  source_ip: { type: String, required: false, set: clipTo(TEXT.ipAddress), maxlength: TEXT.ipAddress },
  outcome: { type: String, required: false },
});

RequestLogSchema.index({ timestamp: 1 }, { expireAfterSeconds: 7776000 }); // 90 days
// SR-12: machine-vs-cookie calls must be distinguishable by query.
RequestLogSchema.index({ auth_method: 1 });

const RequestLog = scopedModel(
  mongoose.models.RequestLog ??
    mongoose.model<RequestLogDocument>('RequestLog', RequestLogSchema),
);

export default RequestLog;
