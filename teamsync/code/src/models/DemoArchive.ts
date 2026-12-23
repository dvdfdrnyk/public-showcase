import { Schema, Types } from 'mongoose';

/**
 * An archived copy of the demo (`demo_control.archives`, spec step 4): what
 * Suspend keeps of an access code's copy before it drops the copy's database,
 * and what Reactivate's "Restore archived changes" puts back. One per code;
 * the next Suspend replaces it.
 *
 * `data` is the whole copy: every collection's documents and index specs, as
 * one gzipped BSON document, so every value (dates, ids) comes back exactly.
 * A copy is capped at 5 MB, so an archive stays well under MongoDB's 16 MB
 * document limit.
 *
 * Only the real copy's Settings section reads or writes archives, on its own
 * connection to the demo cluster (lib/demo-admin.ts). There is no model on the
 * default connection: the schema is compiled there and nowhere else.
 */
export interface DemoArchiveCopyState {
  seeded_at: Date | null;
  dates_shifted_at: Date | null;
  dates_offset_ms: number;
  dates_offset_days: number;
  copy_bytes: number;
}

export interface DemoArchiveDocument {
  _id: Types.ObjectId;
  code_id: string;
  archived_at: Date;
  /** The code's saves when it was archived (the Reactivate modal shows them). */
  save_count: number;
  /** The copy's dates and size when archived, put back with it; null when the code had no copy yet. */
  copy: DemoArchiveCopyState | null;
  /** Documents per collection, for a glance without unpacking `data`. */
  counts: Record<string, number>;
  /** gzip of BSON `{ collections: [{ name, docs, indexes }] }`. */
  data: Buffer;
  /** `data`'s size in bytes. */
  bytes: number;
}

export const DemoArchiveSchema = new Schema<DemoArchiveDocument>(
  {
    code_id: { type: String, required: true },
    archived_at: { type: Date, required: true },
    save_count: { type: Number, required: true, default: 0 },
    copy: { type: Schema.Types.Mixed, default: null },
    counts: { type: Schema.Types.Mixed, default: () => ({}) },
    data: { type: Buffer, required: true },
    bytes: { type: Number, required: true },
  },
  { collection: 'archives', versionKey: false, minimize: false },
);

DemoArchiveSchema.index({ code_id: 1 }, { unique: true });
