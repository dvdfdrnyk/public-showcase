import mongoose, { Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';
import { connectDB } from '@/lib/db';
import MachineCredential from '@/models/MachineCredential';
import { recordAudit } from '@/lib/audit';
import { SYSTEM_ACTOR_ID } from '@/models/AuditLog';

/**
 * Per-credential Mongo fixed-window rate limiter + volume-anomaly signal +
 * `last_used_at` maintenance (SR-13).
 *
 * No rate-limit library exists in this repo, and none is added here (7-day
 * supply-chain cooldown; `@octokit/plugin-throttling` is GitHub-*client*
 * throttling, not an inbound limiter). RESEARCH.md Pattern 7 recommends a
 * least-dep MongoDB fixed-window counter given App Runner's single-instance
 * (`min=max=1`) topology: an in-memory counter would also work under that
 * topology, but loses all state on every deploy/restart and cannot back
 * durable anomaly signalling. This module uses only the resident `mongoose`
 * dependency — no new package import.
 *
 * CONFIRMED (operator: David, 2026-07-24, sign-off review): the rate-limit
 * substrate is this Mongo fixed-window counter (RESEARCH.md A3). The v1 defaults
 * below are ACCEPTED as-is — 60 req/credential/min, anomaly at 500/window
 * (env-overridable without a redeploy). The v1 anomaly channel is an AuditLog
 * record (durable + queryable) PLUS this structured console.log (CloudWatch); an
 * active push (SES / Discord) is DEFERRED.
 *
 * Plan 21-09 wires the durable leg: `overRateLimit` calls the SAME centralized
 * `recordAudit()` every other audit emitter in this codebase uses (never a bare
 * `AuditLog.create()` — this module is not the sole writer, `lib/audit.ts` is),
 * writing one `machine_rate_anomaly_detected` row per anomaly flip, attributed
 * to the credential's owner Account when the caller supplies one (falls back to
 * the reserved system-actor sentinel otherwise — see `@/models/AuditLog`). The
 * existing structured console.log below is UNCHANGED and still fires alongside
 * it, per the confirmed AuditLog+CloudWatch dual channel.
 */

interface MachineRateWindowDocument {
  credential_id: string;
  window_start: Date;
  count: number;
  anomaly_signalled: boolean;
}

const MachineRateWindowSchema = new Schema<MachineRateWindowDocument>({
  credential_id: { type: String, required: true },
  window_start: { type: Date, required: true },
  count: { type: Number, required: true, default: 0 },
  anomaly_signalled: { type: Boolean, required: true, default: false },
});

MachineRateWindowSchema.index({ credential_id: 1, window_start: 1 }, { unique: true });
// Windows self-delete well after any realistic configured window size closes,
// so this collection never grows unbounded (same TTL idiom as
// RevokedToken.ts's expires_at index). This TTL is a fixed constant
// independent of the configurable window/limit/anomaly thresholds below,
// which are read at call time, not at module load.
const WINDOW_TTL_SECONDS = 86_400; // 1 day — generous relative to any expected window size
MachineRateWindowSchema.index({ window_start: 1 }, { expireAfterSeconds: WINDOW_TTL_SECONDS });

// HMR-safe registration guard (mandatory idiom in this repo — prevents
// OverwriteModelError under Turbopack dev HMR, the dev-server-wedge class
// CLAUDE.md flags).
const MachineRateWindow = scopedModel(
  mongoose.models.MachineRateWindow ??
    mongoose.model<MachineRateWindowDocument>('MachineRateWindow', MachineRateWindowSchema),
);

const DEFAULT_WINDOW_MS = 60_000; // 1 minute
const DEFAULT_MAX_PER_WINDOW = 60; // requests per credential per window
const DEFAULT_ANOMALY_THRESHOLD = 500; // count that constitutes a volume spike

function readPositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

// Read at call time (env-with-default), never at module load, so a changed
// env value takes effect on the next call without a process restart.
function getWindowMs(): number {
  return readPositiveIntEnv('MACHINE_RATE_LIMIT_WINDOW_MS', DEFAULT_WINDOW_MS);
}
function getMaxPerWindow(): number {
  return readPositiveIntEnv('MACHINE_RATE_LIMIT_MAX', DEFAULT_MAX_PER_WINDOW);
}
function getAnomalyThreshold(): number {
  return readPositiveIntEnv('MACHINE_RATE_LIMIT_ANOMALY_THRESHOLD', DEFAULT_ANOMALY_THRESHOLD);
}

/**
 * Returns `true` once the current fixed window's request count for this
 * credential exceeds the configured per-window max (`withAuth`'s machine
 * branch, plan 21-07, maps `true` to a 429 response). Uses an atomic `$inc`
 * (via `findOneAndUpdate` + `upsert`) — never a read-then-write race.
 *
 * Also raises a volume-anomaly signal (once per window, via an atomic
 * conditional flip of `anomaly_signalled`) when the count crosses the
 * configured anomaly threshold within the window — emitted on BOTH channels
 * confirmed for v1 (03-Sign-Off-Review.md Appendix): the structured
 * `console.log` below (CloudWatch) AND a durable `machine_rate_anomaly_detected`
 * `AuditLog` row (plan 21-09).
 *
 * `ownerAccountId` is optional so existing call sites (and the plan 21-04
 * test suite) that only ever passed `credentialId` keep compiling and
 * behaving identically — when omitted, the AuditLog row is attributed to the
 * reserved `SYSTEM_ACTOR_ID` sentinel rather than a named human, since
 * `AuditLog.account_id` is a required field with no "unknown" value of its
 * own. `withAuth`'s machine branch always has the resolved owner Account in
 * scope at its call site and passes it.
 */
export async function overRateLimit(
  credentialId: string,
  ownerAccountId?: string | mongoose.Types.ObjectId,
): Promise<boolean> {
  await connectDB();

  const windowMs = getWindowMs();
  const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);

  const updated = await MachineRateWindow.findOneAndUpdate(
    { credential_id: credentialId, window_start: windowStart },
    { $inc: { count: 1 } },
    { upsert: true, returnDocument: 'after' },
  ).lean<MachineRateWindowDocument>();

  const count = updated?.count ?? 1;
  const anomalyThreshold = getAnomalyThreshold();

  if (count >= anomalyThreshold) {
    // Atomic conditional flip: only the request that wins the flip from
    // false->true emits the signal, so a spike raises the anomaly exactly
    // once per window even under concurrent requests hitting this path.
    const flipped = await MachineRateWindow.updateOne(
      { credential_id: credentialId, window_start: windowStart, anomaly_signalled: false },
      { $set: { anomaly_signalled: true } },
    );
    if (flipped.modifiedCount > 0) {
      // CloudWatch leg — UNCHANGED (kept alongside the AuditLog write below,
      // per the confirmed dual anomaly channel).
      console.log(
        JSON.stringify({
          tag: 'machine-rate-limit',
          anomaly: true,
          credential_id: credentialId,
          window_start: windowStart.toISOString(),
          count,
          anomaly_threshold: anomalyThreshold,
        }),
      );
      // Durable/queryable leg (plan 21-09) — via the SAME centralized
      // recordAudit() every other emitter in this codebase uses. Never
      // throws (recordAudit's own dual-write escape hatch), and the atomic
      // conditional flip above already guarantees this branch runs at most
      // once per (credential, window) even under concurrent requests.
      await recordAudit({
        account_id: ownerAccountId ?? SYSTEM_ACTOR_ID,
        action: 'machine_rate_anomaly_detected',
        success: false,
        error_message:
          `Machine credential ${credentialId} exceeded the volume-anomaly threshold: ` +
          `${count} requests >= ${anomalyThreshold} within the window starting ${windowStart.toISOString()}.`,
      });
    }
  }

  const maxPerWindow = getMaxPerWindow();
  return count > maxPerWindow;
}

/** Advances `last_used_at` on the MachineCredential to now. */
export async function bumpLastUsed(credentialId: string): Promise<void> {
  await connectDB();
  await MachineCredential.updateOne(
    { _id: credentialId },
    { $set: { last_used_at: new Date() } },
  );
}
