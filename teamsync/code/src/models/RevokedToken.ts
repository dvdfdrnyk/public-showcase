import mongoose, { Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';

export interface RevokedTokenDocument {
  jti: string;
  expires_at: Date;
}

const RevokedTokenSchema = new Schema<RevokedTokenDocument>({
  jti: { type: String, required: true, unique: true },
  expires_at: { type: Date, required: true },
});

RevokedTokenSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

const RevokedToken = scopedModel(
  mongoose.models.RevokedToken ??
    mongoose.model<RevokedTokenDocument>('RevokedToken', RevokedTokenSchema),
);

export default RevokedToken;
