import mongoose, { Document, Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';
import { COUNT, TEXT } from '@/lib/limits';
import { maxItems, presentString } from './validators';

export interface UpdateDocument extends Document {
  project_id: mongoose.Types.ObjectId;
  date: string;
  source: 'auto' | 'manual';
  author_id: mongoose.Types.ObjectId | null;
  authorship: {
    origin: 'auto' | 'manual';
    modified_by: mongoose.Types.ObjectId | null;
    modified_at: Date | null;
    edit_count: number;
  };
  synopsis: string;
  synopsis_format: 'plaintext' | 'markdown';
  body: string;
  synopsis_history: Array<{
    body: string;
    edited_by: mongoose.Types.ObjectId | null;
    edited_at: Date;
    reason: string | null;
  }>;
  file_changes: Array<{
    path: string;
    action: 'added' | 'modified' | 'deleted';
    lines_changed: number | null;
    contributor_id: mongoose.Types.ObjectId | null;
  }>;
  contributors: mongoose.Types.ObjectId[];
  replies: Array<{
    _id: mongoose.Types.ObjectId;
    author_id: mongoose.Types.ObjectId;
    body: string;
    attachments: Array<{
      file_id: string;
      filename: string;
      mime_type: string;
      size_bytes: number;
      url: string;
    }>;
    created_at: Date;
    edited_at: Date | null;
    edit_count: number;
  }>;
  is_pinned: boolean;
  synopsis_fallback: boolean;
  last_synopsis_attempt_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const UpdateSchema = new Schema<UpdateDocument>(
  {
    project_id: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    date: { type: String, required: true },
    source: { type: String, enum: ['auto', 'manual'], required: true },
    author_id: { type: Schema.Types.ObjectId, ref: 'Account', default: null },
    authorship: {
      origin: { type: String, enum: ['auto', 'manual'], required: true, immutable: true },
      modified_by: { type: Schema.Types.ObjectId, ref: 'Account', default: null },
      modified_at: { type: Date, default: null },
      edit_count: { type: Number, default: 0 },
    },
    // Limits (lib/limits.ts): the same as the routes'. Update validators run on
    // every update (lib/db.ts), so a `$set` of one of these is checked too.
    synopsis: { type: String, default: '', maxlength: TEXT.synopsis },
    synopsis_format: {
      type: String,
      enum: ['plaintext', 'markdown'],
      default: 'plaintext',
    },
    body: { type: String, default: '', maxlength: TEXT.threadBody },
    // The synopsis route keeps the last COUNT.synopsisHistory with `$slice`.
    synopsis_history: {
      type: [
        {
          // An earlier synopsis as it was: '' for a thread that had none, which
          // `required` would refuse (the synopsis route pushes it as is).
          body: { type: String, validate: presentString, maxlength: TEXT.synopsis },
          edited_by: { type: Schema.Types.ObjectId, ref: 'Account', default: null },
          edited_at: { type: Date, required: true },
          reason: { type: String, default: null },
        },
      ],
      validate: maxItems(COUNT.synopsisHistory),
    },
    file_changes: [
      {
        path: { type: String, required: true },
        action: { type: String, enum: ['added', 'modified', 'deleted'], required: true },
        lines_changed: { type: Number, default: null },
        contributor_id: { type: Schema.Types.ObjectId, ref: 'Account', default: null },
      },
    ],
    contributors: [{ type: Schema.Types.ObjectId, ref: 'Account' }],
    // A `$push` is checked per item only: the replies route caps the count in its filter.
    replies: {
      type: [
        {
          _id: {
            type: Schema.Types.ObjectId,
            default: () => new mongoose.Types.ObjectId(),
          },
          author_id: { type: Schema.Types.ObjectId, ref: 'Account', required: true },
          body: { type: String, required: true, maxlength: TEXT.replyBody },
          attachments: {
            type: [
              {
                file_id: { type: String, required: true },
                filename: { type: String, required: true, maxlength: TEXT.uploadFilename },
                mime_type: { type: String, required: true },
                size_bytes: { type: Number, required: true },
                url: { type: String, required: true },
              },
            ],
            validate: maxItems(COUNT.imagesPerReply),
          },
          created_at: { type: Date, default: Date.now },
          edited_at: { type: Date, default: null },
          edit_count: { type: Number, default: 0 },
        },
      ],
      validate: maxItems(COUNT.repliesPerThread),
    },
    is_pinned: { type: Boolean, default: false },
    synopsis_fallback: { type: Boolean, default: false },
    last_synopsis_attempt_at: { type: Date, default: null },
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  },
);

UpdateSchema.index({ project_id: 1, date: -1 });
UpdateSchema.index({ date: -1 });
UpdateSchema.index({ project_id: 1, updated_at: -1 });
UpdateSchema.index({ contributors: 1 });
// Per-file read check (lib/file-access.ts): finds the reply an attachment
// belongs to on every /api/files/:fileId load.
UpdateSchema.index({ 'replies.attachments.file_id': 1 });

const Update = scopedModel(
  mongoose.models.Update ?? mongoose.model<UpdateDocument>('Update', UpdateSchema),
);

export default Update;
