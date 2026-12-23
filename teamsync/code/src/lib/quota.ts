import mongoose, { Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';
import { connectDB } from '@/lib/db';

/**
 * Per-account (or per-address) quotas for actions that cost storage, the
 * team's shared GitHub App quota or someone's inbox. A fixed window in
 * MongoDB, so every server instance shares the count; the counter is one
 * atomic upsert, and old windows expire on their own.
 *
 * No Next.js import here: server.ts loads the job scheduler, and with it the
 * email gate, before Next.js is ready. lib/rate-limit.ts adds the 429 response
 * for route handlers.
 */

export interface ActionRateWindowDocument {
  key: string;
  window_start: Date;
  count: number;
}

const ActionRateWindowSchema = new Schema<ActionRateWindowDocument>({
  key: { type: String, required: true },
  window_start: { type: Date, required: true },
  count: { type: Number, required: true, default: 0 },
});
ActionRateWindowSchema.index({ key: 1, window_start: 1 }, { unique: true });
ActionRateWindowSchema.index({ window_start: 1 }, { expireAfterSeconds: 86_400 });

export const ActionRateWindow = scopedModel(
  mongoose.models.ActionRateWindow ??
    mongoose.model<ActionRateWindowDocument>('ActionRateWindow', ActionRateWindowSchema),
);

const DAY_MS = 24 * 60 * 60_000;

export const RATE_LIMITS = {
  upload: { limit: 60, windowMs: 10 * 60_000 },
  githubPreview: { limit: 30, windowMs: 60_000 },
  githubImport: { limit: 10, windowMs: 10 * 60_000 },
  // A host firing a job by hand (the morning digest emails every member).
  cronFire: { limit: 10, windowMs: DAY_MS },
  // Emails to one address per UTC day, whatever sends them (lib/email).
  emailPerRecipient: { limit: 3, windowMs: DAY_MS },
  // Machine token exchanges, keyed by the REFRESH credential: a healthy client
  // exchanges about once an hour (access tokens live 1 h), plus the odd restart.
  machineTokenExchange: { limit: 12, windowMs: 60 * 60_000 },
  // Per account, for routes that each cost GitHub calls or a rebuild. Far
  // above what anyone does by hand; they stop a script, not a person.
  // (githubPreview above also counts a project's migrate-wizard previews.)
  githubLink: { limit: 10, windowMs: 10 * 60_000 },
  wikilinkRebuild: { limit: 5, windowMs: 10 * 60_000 },
  repoForceRefresh: { limit: 10, windowMs: 10 * 60_000 },
  pinToggle: { limit: 60, windowMs: 60_000 },
  moduleInstall: { limit: 10, windowMs: 10 * 60_000 },
  moduleShare: { limit: 5, windowMs: 60 * 60_000 },
  memoryRegistry: { limit: 60, windowMs: 60_000 },
} as const;

export type RateLimitedAction = keyof typeof RATE_LIMITS;

/** Counts one use; returns the count in the current window and when that window started. */
export async function countAction(
  action: RateLimitedAction,
  subject: string,
  now: number = Date.now(),
): Promise<{ count: number; windowStart: number }> {
  const { windowMs } = RATE_LIMITS[action];
  const windowStart = now - (now % windowMs);
  await connectDB();
  const row = await ActionRateWindow.findOneAndUpdate(
    { key: `${action}:${subject}`, window_start: new Date(windowStart) },
    { $inc: { count: 1 } },
    { upsert: true, returnDocument: 'after' },
  ).lean<ActionRateWindowDocument>();
  return { count: row?.count ?? 0, windowStart };
}

/**
 * Counts one use of a quota and says whether it is still within the limit.
 * For checks that must not throw (the email gate): with no database
 * configured there is nothing to count against, and a counter failure lets
 * the action through with a log line rather than blocking it.
 */
export async function consumeQuota(action: RateLimitedAction, subject: string): Promise<boolean> {
  if (!process.env.MONGODB_URI) return true;
  try {
    const { count } = await countAction(action, subject);
    return count <= RATE_LIMITS[action].limit;
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) console.error('[quota]', err);
    return true;
  }
}
