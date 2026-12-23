import mongoose, { Document, Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';
import { TEXT } from '@/lib/limits';

export interface NotificationDocument extends Document {
  recipient_id: mongoose.Types.ObjectId;
  type:
    | 'thread_reply'
    | 'thread_mention'
    | 'auto_thread_created'
    | 'manual_thread_created'
    | 'project_added'
    | 'project_removed'
    | 'digest_ready'
    | 'account_pending';
  read: boolean;
  dismissed: boolean;
  dismissed_at?: Date | null;
  project_id: mongoose.Types.ObjectId | null;
  thread_id: mongoose.Types.ObjectId | null;
  reply_id: mongoose.Types.ObjectId | null;
  actor_id: mongoose.Types.ObjectId | null;
  title: string;
  body: string;
  action_url: string | null;
  created_at: Date;
}

const NotificationSchema = new Schema<NotificationDocument>(
  {
    recipient_id: { type: Schema.Types.ObjectId, ref: 'Account', required: true },
    type: {
      type: String,
      enum: [
        'thread_reply',
        'thread_mention',
        'auto_thread_created',
        'manual_thread_created',
        'project_added',
        'project_removed',
        'digest_ready',
        'account_pending',
      ],
      required: true,
    },
    read: { type: Boolean, default: false },
    dismissed: { type: Boolean, default: false },
    dismissed_at: { type: Date, default: null },
    project_id: { type: Schema.Types.ObjectId, ref: 'Project', default: null },
    thread_id: { type: Schema.Types.ObjectId, ref: 'Update', default: null },
    reply_id: { type: Schema.Types.ObjectId, default: null },
    actor_id: { type: Schema.Types.ObjectId, ref: 'Account', default: null },
    // lib/notifications.ts cuts both to these before writing.
    title: { type: String, required: true, maxlength: TEXT.notificationTitle },
    body: { type: String, default: '', maxlength: TEXT.notificationBody },
    action_url: { type: String, default: null },
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: false },
  },
);

NotificationSchema.index({ recipient_id: 1, created_at: -1 });
NotificationSchema.index({ recipient_id: 1, read: 1 });
NotificationSchema.index({ recipient_id: 1, type: 1 });
NotificationSchema.index({ thread_id: 1 });
NotificationSchema.index({ created_at: 1 }, { expireAfterSeconds: 7776000 });
NotificationSchema.index(
  { dismissed_at: 1 },
  {
    expireAfterSeconds: 86400,  // 24 hours
    partialFilterExpression: { dismissed: true, dismissed_at: { $exists: true } },
  },
);

const Notification = scopedModel(
  mongoose.models.Notification ??
    mongoose.model<NotificationDocument>('Notification', NotificationSchema),
);

export default Notification;
