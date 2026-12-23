import mongoose, { Document, Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';

/**
 * EmailEvent — per D-13 schema. SES sends bounce/complaint/delivery/send events via SNS
 * to the TeamSync-EmailEventsProcessor Lambda (Plan 14-06), which writes one doc per
 * (event_type, recipient) pair here.
 *
 * Three indexes (per CONTEXT D-13):
 *   - { recipient: 1, timestamp: -1 }  — admin panel queries by recipient
 *   - { event_type: 1, timestamp: -1 } — admin panel filters by event_type
 *   - { expires_at: 1 }                — TTL; Mongo expires at the doc's expires_at value
 *
 * D-14 thresholds:
 *   - 3 hard bounces in 30d → suppress
 *   - 1 complaint → suppress immediately
 *   - Transient bounces do NOT count toward suppression
 *
 * D-13: 90-day TTL via per-doc expires_at field with `expireAfterSeconds: 0`.
 */
export interface EmailEventDocument extends Document {
  event_type: 'send' | 'delivery' | 'bounce' | 'complaint';
  recipient: string;
  timestamp: Date;
  template_name?: string;
  ses_message_id?: string;
  bounce_type?: 'Permanent' | 'Transient' | 'Undetermined';
  bounce_subtype?: string;
  complaint_feedback_type?: 'abuse' | 'fraud' | 'virus' | 'other';
  diagnostic_code?: string;
  expires_at: Date;
}

const EmailEventSchema = new Schema<EmailEventDocument>({
  event_type: { type: String, enum: ['send', 'delivery', 'bounce', 'complaint'], required: true },
  recipient: { type: String, required: true },
  timestamp: { type: Date, required: true, default: () => new Date() },
  template_name: { type: String, required: false },
  ses_message_id: { type: String, required: false },
  bounce_type: { type: String, enum: ['Permanent', 'Transient', 'Undetermined'], required: false },
  bounce_subtype: { type: String, required: false },
  complaint_feedback_type: { type: String, enum: ['abuse', 'fraud', 'virus', 'other'], required: false },
  diagnostic_code: { type: String, required: false },
  expires_at: { type: Date, required: true },
});

EmailEventSchema.index({ recipient: 1, timestamp: -1 });
EmailEventSchema.index({ event_type: 1, timestamp: -1 });
EmailEventSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

const EmailEvent = scopedModel(
  mongoose.models.EmailEvent ?? mongoose.model<EmailEventDocument>('EmailEvent', EmailEventSchema),
);

export default EmailEvent;
