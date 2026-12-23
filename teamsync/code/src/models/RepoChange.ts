import { Schema, Types } from 'mongoose';
import { demoOnlyModel } from '@/lib/demo-db';

/**
 * The demo copy's changes to its repos' tasks (`repo_changes`, one of a code's
 * 7 collections; spec R2-1). The repos themselves are shared and read-only
 * (`demo_base`, lib/demo-base.ts). A task the visitor creates, edits, closes,
 * comments on, relabels, reassigns or re-dates gets one document here, laid
 * over the snapshot's issue on every read (lib/demo-repos.ts).
 *
 * The front matter (estimate, actual time, due date) is kept as fields rather
 * than inside the body text, so a return visit's date move (R2-2) moves a
 * changed task's due date with the rest of the copy.
 */
export interface RepoChangeComment {
  id: number;
  user: string;
  body: string;
  created_at: Date;
  updated_at: Date;
}

export interface RepoChangeDocument {
  _id: Types.ObjectId;
  /** `owner/name`. */
  repo: string;
  number: number;
  /** A task the visitor made in this copy (no snapshot issue under it). */
  created: boolean;
  fields: {
    title?: string;
    /** The body without its front matter. */
    text?: string;
    frontmatter?: Record<string, unknown>;
    state?: 'open' | 'closed';
    state_reason?: 'completed' | 'not_planned' | 'reopened' | null;
    labels?: string[];
    assignees?: string[];
    closed_at?: Date | null;
  };
  comments: RepoChangeComment[];
  /** The full list of sub-issue numbers, when the copy changed it. */
  sub_issues?: number[] | null;
  created_at: Date;
  updated_at: Date;
}

export const RepoChangeSchema = new Schema<RepoChangeDocument>(
  {
    repo: { type: String, required: true },
    number: { type: Number, required: true },
    created: { type: Boolean, required: true, default: false },
    fields: { type: Schema.Types.Mixed, default: () => ({}) },
    comments: {
      type: [
        {
          _id: false,
          id: { type: Number, required: true },
          user: { type: String, required: true },
          body: { type: String, required: true, maxlength: 65_536 },
          created_at: { type: Date, required: true },
          updated_at: { type: Date, required: true },
        },
      ],
      default: [],
    },
    sub_issues: { type: [Number], default: undefined },
    created_at: { type: Date, required: true, default: () => new Date() },
    updated_at: { type: Date, required: true, default: () => new Date() },
  },
  { collection: 'repo_changes', minimize: false },
);

RepoChangeSchema.index({ repo: 1, number: 1 }, { unique: true });

// Only in a demo copy's database: never compiled on the real copy's live connection (lib/demo-db.ts).
const RepoChange = demoOnlyModel<RepoChangeDocument>('RepoChange', RepoChangeSchema);

export default RepoChange;
