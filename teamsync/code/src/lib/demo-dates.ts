import { connectDB } from '@/lib/db';
import { codeDatabaseName, demoConnection } from '@/lib/demo-db';
import { LAST_USE_INTERVAL_MS } from '@/lib/demo-codes';
import DemoCode, { type DemoCodeDocument } from '@/models/DemoCode';

/**
 * R2-2, return visits: when a visitor comes back to a code's copy after about
 * 12 hours away, every date in the copy moves forward by the time away. It
 * runs at sign-in (app/api/auth/code) and on any request whose code was last
 * used 12+ hours ago (lib/auth.ts), so a session that is still valid gets it
 * too.
 */

/** The collections of a code's copy. */
export const COPY_COLLECTIONS = [
  'accounts',
  'projects',
  'updates',
  'activitylogs',
  'notifications',
  'moduleinstalls',
  'repo_changes',
];

/** A visit after this long away moves the copy's dates forward (R2-2: "about 12 hours"). */
export const RETURN_VISIT_MS = 12 * 60 * 60_000;

const DAY_MS = 24 * 60 * 60_000;
const DAY_STRING = /^\d{4}-\d{2}-\d{2}$/;
/** Day strings: activity and thread days, and a task's due date. */
const DAY_KEYS = new Set(['date', 'due_date']);

function utcDayNumber(d: Date): number {
  return Math.floor(d.getTime() / DAY_MS);
}

function shiftDayString(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return day;
  return new Date(d.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Moves every date in a document forward: each Date by `ms`, and each day
 * string (`date: 'YYYY-MM-DD'`, on threads and activity rows) by `days`.
 */
export function shiftDocumentDates(value: unknown, ms: number, days: number, key = ''): unknown {
  if (value instanceof Date) return new Date(value.getTime() + ms);
  if (DAY_KEYS.has(key) && typeof value === 'string' && DAY_STRING.test(value)) return shiftDayString(value, days);
  if (Array.isArray(value)) return value.map((v) => shiftDocumentDates(v, ms, days, key));
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = shiftDocumentDates(v, ms, days, k);
    return out;
  }
  return value;
}

/**
 * R2-2, return visits: on a visit after about 12 hours away, every date in
 * the code's copy moves forward by the time away, so "yesterday" stays
 * yesterday and the digest and sparklines look current. The visitor's changes
 * stay. Dates move by the exact gap and day strings by the calendar days that
 * passed, so nothing lands in the future. Returns the milliseconds moved (0
 * when no move was due, or another request is doing it).
 */
export async function shiftCopyForReturnVisit(codeId: string, now: Date = new Date()): Promise<number> {
  await connectDB();
  const record = await DemoCode.findOne({ code_id: codeId }, { last_used_at: 1, copy_state: 1 }).lean<
    Pick<DemoCodeDocument, 'last_used_at' | 'copy_state'>
  >();
  if (!record || record.copy_state !== 'ready' || !record.last_used_at) return 0;
  const lastUse = record.last_used_at;
  const away = now.getTime() - lastUse.getTime();
  // Last use is recorded at most once a minute, so the latest change may be
  // up to a minute after it; moving by a minute less keeps it in the past.
  const gap = away - LAST_USE_INTERVAL_MS;
  if (away < RETURN_VISIT_MS || gap <= 0) return 0;

  // One sign-in moves the dates: the one that moves last use from this value.
  const claimed = await DemoCode.findOneAndUpdate(
    { code_id: codeId, last_used_at: lastUse },
    {
      $set: { last_used_at: now, dates_shifted_at: now },
      $inc: { dates_offset_ms: gap, dates_offset_days: utcDayNumber(now) - utcDayNumber(lastUse) },
    },
    { returnDocument: 'after' },
  ).lean();
  if (!claimed) return 0;

  const days = utcDayNumber(now) - utcDayNumber(lastUse);
  const db = demoConnection().getClient().db(codeDatabaseName(codeId));
  for (const name of COPY_COLLECTIONS) {
    const collection = db.collection(name);
    const docs = await collection.find({}).toArray();
    if (docs.length === 0) continue;
    await collection.bulkWrite(
      docs.map((doc) => ({
        replaceOne: { filter: { _id: doc._id }, replacement: shiftDocumentDates(doc, gap, days) as typeof doc },
      })),
      { ordered: false },
    );
  }
  return gap;
}
