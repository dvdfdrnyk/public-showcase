import { connectDB } from '@/lib/db';
import { IpRateWindow } from '@/lib/ip-rate-limit';
import { addressKey } from '@/lib/demo-codes';

/**
 * Limits on code sign-in attempts (spec: about 10^12 codes, attempts limited
 * per client address and overall, generic responses).
 *
 * Only failed attempts count: every attempt is counted before the code is
 * checked, and a good code takes its attempt back off. The counts live in
 * `demo_control.ip_rate_windows` (fixed windows, each row removed by a TTL
 * index soon after its window ends), keyed by a keyed hash of the address,
 * never the address itself. This sits behind server.ts's per-address limit on
 * every request (lib/request-guard.ts), which also covers this route.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ROW_GRACE_MS = 2 * MINUTE;

export const CODE_SIGNIN_LIMITS = {
  perAddress: [
    { limit: 5, windowMs: MINUTE },
    { limit: 30, windowMs: DAY },
  ],
  overall: [
    { limit: 300, windowMs: HOUR },
    { limit: 2_000, windowMs: DAY },
  ],
} as const;

export interface CodeAttempt {
  /** False when this attempt is over a limit: answer "Too many attempts". */
  allowed: boolean;
  /** Call when the code was good: takes the attempt back off the counts. */
  succeeded: () => Promise<void>;
}

/** Counts one code sign-in attempt from `address` (as the front door counted it). */
export async function countCodeAttempt(address: string | undefined, now: number = Date.now()): Promise<CodeAttempt> {
  await connectDB();
  const who = addressKey(address ?? 'unknown');
  const slots = [
    ...CODE_SIGNIN_LIMITS.perAddress.map((w) => ({ ...w, key: `code-signin:address:${who}:${w.windowMs}` })),
    ...CODE_SIGNIN_LIMITS.overall.map((w) => ({ ...w, key: `code-signin:all:${w.windowMs}` })),
  ].map((s) => ({ ...s, windowStart: new Date(now - (now % s.windowMs)) }));

  const rows = await Promise.all(
    slots.map((s) =>
      IpRateWindow.findOneAndUpdate(
        { key: s.key, window_start: s.windowStart },
        { $inc: { count: 1 }, $setOnInsert: { expires_at: new Date(s.windowStart.getTime() + s.windowMs + ROW_GRACE_MS) } },
        { upsert: true, returnDocument: 'after', projection: { count: 1 } },
      ).lean<{ count: number }>(),
    ),
  );
  const allowed = rows.every((row, i) => (row?.count ?? 0) <= slots[i].limit);
  return {
    allowed,
    succeeded: async () => {
      await Promise.all(
        slots.map((s) => IpRateWindow.updateOne({ key: s.key, window_start: s.windowStart }, { $inc: { count: -1 } })),
      );
    },
  };
}
