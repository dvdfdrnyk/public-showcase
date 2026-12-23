import mongoose, { Document, Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';

export interface ActivityLogDocument extends Document {
  project_id: mongoose.Types.ObjectId;
  date: string;
  total_changes: number;
  lines_added: number;
  lines_removed: number;
  contributors: mongoose.Types.ObjectId[];
  manual_updates_count: number;
  auto_updates_count: number;
  reply_count: number;
  intensity: number;
}

const ActivityLogSchema = new Schema<ActivityLogDocument>(
  {
    project_id: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    date: { type: String, required: true },
    total_changes: { type: Number, default: 0 },
    lines_added: { type: Number, default: 0 },
    lines_removed: { type: Number, default: 0 },
    contributors: [{ type: Schema.Types.ObjectId, ref: 'Account' }],
    manual_updates_count: { type: Number, default: 0 },
    auto_updates_count: { type: Number, default: 0 },
    reply_count: { type: Number, default: 0 },
    intensity: { type: Number, min: 0, max: 4, default: 0 },
  },
  {
    timestamps: false,
  },
);

ActivityLogSchema.index({ project_id: 1, date: -1 });
ActivityLogSchema.index({ date: -1, total_changes: -1 });

const ActivityLog = scopedModel(
  mongoose.models.ActivityLog ??
    mongoose.model<ActivityLogDocument>('ActivityLog', ActivityLogSchema),
);

export default ActivityLog;
