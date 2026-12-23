import mongoose, { Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';

/**
 * WikilinkIndex — Phase 19 (PC-06 WIKI-04), Plan 19-01 Task 3.
 *
 * One document per `{repo_owner, repo_name, ref}` (OPEN-4 single-doc), mirroring
 * RepoCache's single-doc-per-compound-key + Mixed-payload shape. Stores the
 * forward/reverse wikilink graph plus a per-entry blob-sha map enabling the
 * 19-02 incremental rebuild.
 *
 * - `forward`:   source_path → resolved target paths
 * - `reverse`:   target_path → source paths (inversion of `forward`)
 * - `entry_sha`: md path → blob sha (incremental diff vs prior build)
 * - `source_sha`: tree sha at last build; a mismatch with the current tree sha
 *   forces a rebuild on next read (self-refresh — 19-02 owns the compare).
 *
 * DIVERGENCE FROM RepoCache: there is intentionally NO TTL index. The index is
 * sha-validated, not time-expired — it self-refreshes via the `source_sha`
 * compare in 19-02, so a time-based eviction would only cause needless rebuilds.
 */

export interface WikilinkIndexDocument {
  repo_owner: string;
  repo_name: string;
  /** Branch / tag / commit sha — index scope key (per default_branch). */
  ref: string;
  /** Tree sha at last build; mismatch forces a rebuild (19-02). */
  source_sha: string;
  built_at: Date;
  /** source_path → resolved target paths. */
  forward: Record<string, string[]>;
  /** target_path → source paths (derived by inverting `forward`). */
  reverse: Record<string, string[]>;
  /** md path → blob sha, for incremental diff vs the prior build. */
  entry_sha: Record<string, string>;
  /** True when a size-guard truncation occurred (19-02 sets this). */
  oversized?: boolean;
}

const WikilinkIndexSchema = new Schema<WikilinkIndexDocument>({
  repo_owner: { type: String, required: true },
  repo_name: { type: String, required: true },
  ref: { type: String, required: true },
  source_sha: { type: String, required: true },
  built_at: { type: Date, required: true },
  // Mixed payload maps — mirrors RepoCache's mixed-payload style; the graph is
  // built server-side from repo content (no user-supplied raw write path).
  forward: { type: Schema.Types.Mixed, required: true, default: {} },
  reverse: { type: Schema.Types.Mixed, required: true, default: {} },
  entry_sha: { type: Schema.Types.Mixed, required: true, default: {} },
  oversized: { type: Boolean, required: false, default: false },
});

// WIKI-04: compound unique key — single index doc per {repo, ref}; the 19-02
// builder upserts on this key.
WikilinkIndexSchema.index({ repo_owner: 1, repo_name: 1, ref: 1 }, { unique: true });
// NOTE: no TTL index — sha-validated, not time-expired (see header).

const WikilinkIndex = scopedModel(
  mongoose.models.WikilinkIndex ??
    mongoose.model<WikilinkIndexDocument>('WikilinkIndex', WikilinkIndexSchema),
);

export default WikilinkIndex;
