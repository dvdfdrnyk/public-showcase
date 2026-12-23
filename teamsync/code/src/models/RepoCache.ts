import mongoose, { Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';
import { TEXT } from '@/lib/limits';
import { presentString } from './validators';

/**
 * RepoCache — Mongoose model + MongoDB-backed cache for GitHub Trees + Contents
 * responses (CONTEXT D-02 + RESEARCH Q4 + READ-04 + READ-05).
 *
 * Discriminator: `kind: 'tree' | 'blob'`.
 *   - Tree rows (folder listings) store `tree_entries[]`; `content_b64` absent.
 *   - Blob rows (file content) store `content_b64`; `tree_entries` absent.
 *   - Blob rows >10 KB raw store `content_b64` as gzip+base64 with `compressed = true`
 *     (RESEARCH Q4 — keeps documents well under MongoDB's 16 MB per-doc limit).
 *
 * TTL: A TTL index on `expires_at` with `expireAfterSeconds: 0` makes MongoDB delete
 * the row exactly when `expires_at` passes. The 5-minute TTL value lives in
 * `code/src/lib/github/cache.ts` (Plan 11-02) so it remains configurable from
 * one location — the schema only enforces that `expires_at` is a Date.
 *
 * Unique compound key `{repo_owner, repo_name, path, ref}` lets the cache write
 * path use a single-trip `findOneAndUpdate({...key}, {$set: {...}}, {upsert: true})`.
 *
 * `etag` is stored for the next request's `If-Modified-Since` / `If-None-Match`
 * conditional fetch — GitHub returns 304 free of rate-limit budget when content
 * is unchanged (READ-05 + D-01).
 */

export interface TreeEntry {
  path: string;
  sha: string;
  type: 'blob' | 'tree';
  size?: number;
}

export interface RepoCacheDocument {
  repo_owner: string;
  repo_name: string;
  /** Empty string '' for tree-listing rows; file path for blob rows. */
  path: string;
  /** Branch / tag / commit sha — cache scope key (per default_branch). */
  ref: string;
  /** Discriminator. `tree` rows carry `tree_entries[]`; `blob` rows carry `content_b64`. */
  kind: 'tree' | 'blob';
  /** Git sha for cache-validation. */
  sha: string;
  /** Base64-encoded file content (blob rows only). Gzip-compressed when `compressed = true`. */
  content_b64?: string;
  /** True when `content_b64` holds gzipped+base64. Only set for blobs >10 KB raw (RESEARCH Q4). */
  compressed?: boolean;
  /** Populated only for `kind: 'tree'` rows. */
  tree_entries?: TreeEntry[];
  /**
   * True iff this `kind:'tree'` row's GitHub Trees API response was truncated
   * (RESEARCH Q6 — happens when a tree exceeds 100 KB tree size OR 100,000
   * entries). Persisted to RepoCache so cache-hit replay surfaces the same
   * `truncated` state to `conventions.detectDeviations`, which emits a
   * `tree_truncated` AuditLog deviation (Plan 11-02 LOW-1). Defaults to
   * `false` for legacy rows that pre-date this field. Absent for blob rows.
   */
  tree_truncated?: boolean;
  /** ETag captured from the GitHub response, used for next-request If-None-Match (READ-05). */
  etag?: string;
  fetched_at: Date;
  /** `fetched_at + 5min` (Plan 11-02 owns the TTL constant); drives the TTL index. */
  expires_at: Date;
}

// `path` and `sha` take presentString rather than `required`: lib/github/client.ts
// maps a missing value to '', which `required` refuses, and the cache's upserts
// run update validators (lib/db.ts).
const TreeEntrySchema = new Schema<TreeEntry>(
  {
    path: { type: String, validate: presentString },
    sha: { type: String, validate: presentString },
    type: { type: String, enum: ['blob', 'tree'], required: true },
    size: { type: Number, required: false },
  },
  { _id: false },
);

const RepoCacheSchema = new Schema<RepoCacheDocument>({
  repo_owner: { type: String, required: true },
  repo_name: { type: String, required: true },
  // '' is the tree row's path (the repository root) and a module listing's sha
  // (lib/modules/content.ts), so these take presentString: `required` refuses ''.
  // The upsert filter always supplies the path.
  path: { type: String, validate: presentString, maxlength: TEXT.repoPath },
  ref: { type: String, required: true },
  kind: { type: String, enum: ['tree', 'blob'], required: true },
  sha: { type: String, validate: presentString },
  content_b64: { type: String, required: false },
  compressed: { type: Boolean, required: false },
  tree_entries: { type: [TreeEntrySchema], required: false },
  // Plan 11-02 LOW-1: persist GitHub Trees API truncation state for cache-hit
  // replay. Default false so legacy rows without this field decode to false.
  tree_truncated: { type: Boolean, required: false, default: false },
  etag: { type: String, required: false },
  fetched_at: { type: Date, required: true },
  expires_at: { type: Date, required: true },
});

// D-02: compound unique index — upsert key on every cache write (single round trip).
RepoCacheSchema.index({ repo_owner: 1, repo_name: 1, path: 1, ref: 1 }, { unique: true });
// D-02: TTL — MongoDB deletes the row exactly when `expires_at` passes.
RepoCacheSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });
// D-02: bulk-purge query for force-refresh (delete all cached rows for a repo by kind).
RepoCacheSchema.index({ repo_owner: 1, repo_name: 1, kind: 1 });

const RepoCache = scopedModel(
  mongoose.models.RepoCache ?? mongoose.model<RepoCacheDocument>('RepoCache', RepoCacheSchema),
);

export default RepoCache;
