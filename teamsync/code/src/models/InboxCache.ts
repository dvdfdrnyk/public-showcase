import mongoose, { Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';

/**
 * InboxCache — Mongoose model + MongoDB-backed cache for Phase 17 PC-03
 * Issues + Notifications + Search API responses.
 *
 * Mirrors `RepoCache.ts` (Plan 11-02) — same TTL-index pattern, same
 * `expires_at` write-time pre-computation, same `findOneAndUpdate` upsert
 * pattern. The discriminator field is `kind` instead of `repo_owner/path/ref`
 * because Phase 17 cache rows are scoped differently per kind:
 *   - `'issue_list'` / `'issue'` → repo-scoped (`repo_owner` + `repo_name` +
 *     optional `issue_number`).
 *   - `'notifications'` / `'search_result'` → account-scoped (`account_id`).
 *
 * The `cache_key` is a composite human-readable string built by the caller
 * (e.g. `'issue_list:owner/repo:state=open'`, `'notifications:account:64f...'`,
 * `'search_result:account:64f...:assignee=me'`). It is the unique upsert key.
 *
 * **TTL:** A MongoDB TTL index on `expires_at` with `expireAfterSeconds: 0`
 * makes Mongo delete the row exactly when `expires_at` passes. The 5-minute
 * TTL value lives in `code/src/lib/inbox/cache.ts` (Plan 17-02) so it stays
 * configurable from one location — the schema only enforces that
 * `expires_at` is a Date.
 *
 * **If-Modified-Since support:** `last_modified` (RFC1123 string) is
 * persisted for the next `pollNotifications` call so a 304 short-circuit
 * returns cached items without burning rate-limit budget (RESEARCH "Common
 * Operation 3" + 17-RESEARCH LM7 mitigation). `etag` is symmetrically
 * available for `If-None-Match` callers (search API doesn't use it; reserved
 * for future endpoints).
 */

export interface InboxCacheDocument {
  /** Composite human-readable key (e.g. `'issue_list:owner/repo:state=open'`). */
  cache_key: string;
  /** Discriminator — drives the per-kind read/write logic in cache.ts. */
  kind: 'issue_list' | 'issue' | 'notifications' | 'search_result';
  // ── Repo-scoped fields (issue_list / issue) ───────────────────────────
  repo_owner?: string;
  repo_name?: string;
  /** Set only for `kind: 'issue'` rows (single-issue cache). */
  issue_number?: number;
  // ── Account-scoped fields (notifications / search_result) ─────────────
  account_id?: mongoose.Types.ObjectId;
  // ── Payload + conditional-request metadata ────────────────────────────
  /** Raw API response payload (shape varies per `kind`). */
  payload: unknown;
  /** ETag captured from the GitHub response, used for next-request If-None-Match. */
  etag?: string;
  /** RFC1123 date for next-request `If-Modified-Since` (notifications kind). */
  last_modified?: string;
  fetched_at: Date;
  /** `fetched_at + TTL_SECONDS` (cache.ts owns the constant); drives the TTL index. */
  expires_at: Date;
}

/**
 * The longest cache key (lib/limits.ts has no value for it): an issue-list key
 * (lib/inbox/issues.ts) is about 270 characters at its longest today.
 */
const CACHE_KEY_MAX = 512;

const InboxCacheSchema = new Schema<InboxCacheDocument>({
  cache_key: { type: String, required: true, maxlength: CACHE_KEY_MAX },
  kind: {
    type: String,
    enum: ['issue_list', 'issue', 'notifications', 'search_result'],
    required: true,
  },
  repo_owner: { type: String, required: false },
  repo_name: { type: String, required: false },
  issue_number: { type: Number, required: false },
  account_id: { type: Schema.Types.ObjectId, ref: 'Account', required: false },
  payload: { type: Schema.Types.Mixed, required: true },
  etag: { type: String, required: false },
  last_modified: { type: String, required: false },
  fetched_at: { type: Date, required: true },
  expires_at: { type: Date, required: true },
});

// Composite key uniqueness — upsert target on every cache write.
InboxCacheSchema.index({ cache_key: 1 }, { unique: true });
// TTL — MongoDB deletes the row exactly when `expires_at` passes.
InboxCacheSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });
// Bulk lookup by (account, kind) for invalidate-all-for-user flows.
InboxCacheSchema.index({ account_id: 1, kind: 1 });

const InboxCache = scopedModel(
  mongoose.models.InboxCache ??
    mongoose.model<InboxCacheDocument>('InboxCache', InboxCacheSchema),
);

export default InboxCache;
