import mongoose, { Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';

/**
 * Phase 15 Plan 15-01 Task 01-3 — typed Mongoose wrapper for the existing v1
 * `system_config` collection (used by `lib/bootstrap.ts` since Phase 9).
 *
 * The schema is permissive (`strict: false`) so the v1 `{key: 'bootstrapped', value: true, createdAt}`
 * doc validates unchanged. Phase 15 (D-13) writes a SEPARATE doc with
 * `key: 'bootstrap'` (singular; distinct from v1's `bootstrapped`) carrying the
 * `bootstrap_failed` sub-document.
 *
 * Key naming convention (locked here):
 * - `{key: 'bootstrapped', value: true}` — v1's first-boot completed flag (UNCHANGED).
 * - `{key: 'bootstrap', bootstrap_failed: {...}}` — Phase 15's failure-state doc.
 *
 * Decisions: D-12 (health-aware reads), D-13 (bootstrap_failed persistence + recovery).
 */

export interface BootstrapFailedDetail {
  at: Date;
  error_message: string;
}

export interface SystemConfigDocument {
  _id: mongoose.Types.ObjectId;
  key: string;
  value?: unknown;
  bootstrap_failed?: BootstrapFailedDetail;
  createdAt?: Date;
  updatedAt?: Date;
}

const SystemConfigSchema = new Schema<SystemConfigDocument>(
  {
    key: { type: String, required: true, unique: true },
    value: { type: Schema.Types.Mixed, required: false },
    bootstrap_failed: {
      at: { type: Date, required: false },
      error_message: { type: String, required: false },
    },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
  },
  {
    collection: 'system_config',
    strict: false, // tolerate v1 doc shape + future extensions
  },
);

const SystemConfig = scopedModel(
  mongoose.models.SystemConfig ??
    mongoose.model<SystemConfigDocument>('SystemConfig', SystemConfigSchema),
);

export default SystemConfig;
