import mongoose, { Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';
import { TEXT } from '@/lib/limits';
import { SCOPE_REGISTRY } from '@/lib/modules/scopes';
import { maxItems } from './validators';

/**
 * ModuleInstall — Phase 18 (PC-04) account-scoped module install + grant store.
 *
 * Mirrors `code/src/models/RepoCache.ts` (schema + index pattern) and reuses
 * the `account_id` ObjectId-ref-to-Account convention from `Project.ts`.
 *
 * **Account-scoped (OD-3):** modules are workspace-global but enabled per
 * account. A `ModuleInstall` row records, for ONE account, that a given
 * `module_id` is installed, at which `version`, with which `granted_scopes`,
 * and whether it is currently `enabled`. The compound unique index on
 * `{ account_id, module_id }` makes the install write a single-trip
 * `findOneAndUpdate({...}, {$set}, {upsert:true})` (mirrors RepoCache /
 * InboxCache) and guarantees one row per (account, module) — cross-account
 * isolation (T-18-05) is enforced by always querying with `account_id`.
 *
 * **Defaults:** `enabled` defaults to `true` (an install reads back enabled
 * unless explicitly toggled off) and `first_party` defaults to `false`
 * (paste-URL / third-party installs are non-first-party by default).
 *
 * `source_url` is null/absent for the first-party curated modules (Guides +
 * Resources) declared in `lib/modules/registry.ts`; it carries the paste-URL
 * repo for third-party installs.
 */

export interface ModuleInstallDocument {
  /** Owning account — the scope key. */
  account_id: mongoose.Types.ObjectId;
  /** Namespaced module slug, e.g. 'org.example.guides'. */
  module_id: string;
  /** Installed manifest version (semver MAJOR.MINOR.PATCH). */
  version: string;
  /** The scopes the account granted at install/consent time. */
  granted_scopes: string[];
  /** Paste-URL repo for third-party installs; absent for first-party curated. */
  source_url?: string;
  /** True for the curated first-party modules (registry.ts); false otherwise. */
  first_party: boolean;
  /** Whether the module is currently enabled for this account. */
  enabled: boolean;
  /** When this install was created / last upserted. */
  installed_at: Date;
}

/** Every scope a module may be granted (lib/modules/scopes.ts). */
const KNOWN_SCOPES = Object.keys(SCOPE_REGISTRY);

const ModuleInstallSchema = new Schema<ModuleInstallDocument>({
  account_id: { type: Schema.Types.ObjectId, ref: 'Account', required: true },
  // Limits (lib/limits.ts): the same as the routes'.
  module_id: { type: String, required: true, maxlength: TEXT.moduleId },
  version: { type: String, required: true, maxlength: TEXT.moduleVersion },
  // Known scopes only, and no more entries than there are scopes.
  granted_scopes: {
    type: [{ type: String, enum: KNOWN_SCOPES }],
    default: [],
    validate: maxItems(KNOWN_SCOPES.length),
  },
  source_url: { type: String, required: false, maxlength: TEXT.moduleSourceUrl },
  first_party: { type: Boolean, default: false },
  enabled: { type: Boolean, default: true },
  installed_at: { type: Date, required: true },
});

// OD-3: one install row per (account, module). Upsert key + cross-account
// isolation guard (T-18-05).
ModuleInstallSchema.index({ account_id: 1, module_id: 1 }, { unique: true });

const ModuleInstall = scopedModel(
  mongoose.models.ModuleInstall ??
    mongoose.model<ModuleInstallDocument>('ModuleInstall', ModuleInstallSchema),
);

export default ModuleInstall;
