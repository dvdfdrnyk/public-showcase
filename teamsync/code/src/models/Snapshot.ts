import mongoose, { Document, Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';

export interface SnapshotFile {
  path: string;   // relative path from project root
  mtime: number;  // ms timestamp — fast integer compare
  size: number;   // bytes — secondary change signal
}

export interface SnapshotDocument extends Document {
  project_id: mongoose.Types.ObjectId;
  project_path: string;   // which path entry this snapshot covers (absolute path)
  snapshot_date: string;  // YYYY-MM-DD
  files: SnapshotFile[];
  created_at: Date;
}

const SnapshotSchema = new Schema<SnapshotDocument>(
  {
    project_id: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    project_path: { type: String, required: true },
    snapshot_date: { type: String, required: true },
    files: [
      {
        path: { type: String, required: true },
        mtime: { type: Number, required: true },
        size: { type: Number, required: true },
      },
    ],
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: false },
  },
);

// Compound unique index prevents duplicate snapshots for the same path+date
SnapshotSchema.index(
  { project_id: 1, project_path: 1, snapshot_date: 1 },
  { unique: true },
);

const Snapshot = scopedModel(
  mongoose.models.Snapshot ?? mongoose.model<SnapshotDocument>('Snapshot', SnapshotSchema),
);

export default Snapshot;
