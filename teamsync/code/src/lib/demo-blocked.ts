import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/db';
import {
  DEMO_ACTION_NAMES,
  DEMO_BLOCKED_HEADER,
  DEMO_COPY_FULL_MESSAGE,
  DEMO_DAILY_SAVES_MESSAGE,
  DEMO_LIMIT_HEADER,
  demoBlockedToast,
  type DemoActionKey,
} from '@/lib/demo';
import DemoAction from '@/models/DemoAction';

/**
 * What a code's visitor may not do in the demo copy (spec step 3). Saves run
 * through the real handlers into the code's own copy, except the writes
 * listed here, which answer 403 with the blocked-action toast: editing repo
 * files, the Migrate wizard, Obsidian mode, the wikilink rebuild and GitHub
 * sign-in (the repos are read-only snapshots), writes to the memory library
 * (a read-only sample in the demo), the AI synopsis, uploads, the machine API,
 * and account and admin actions. Email has no write route of its own; its
 * transport is switched off.
 *
 * Tasks (the Inbox and Timeline), importing and linking a curated repo are
 * saves: they run against the demo's repo snapshots and the copy's own task
 * changes (lib/demo-github.ts). The repo tab's refresh, the repo access check
 * and the import preview are sent as POSTs but only read there: they pass
 * without counting as saves (READS_SENT_AS_WRITES).
 *
 * Each code also has a daily save cap and a size cap on its copy.
 */

const RULES: ReadonlyArray<{ path: RegExp; methods?: readonly string[]; action: DemoActionKey }> = [
  { path: /^\/api\/files$/, action: 'uploads' },
  { path: /^\/api\/updates\/[^/]+\/regenerate-synopsis$/, action: 'ai' },
  { path: /^\/api\/admin(\/|$)/, action: 'admin' },
  { path: /^\/api\/machine(\/|$)/, action: 'machine' },
  { path: /^\/api\/auth\/accounts(\/|$)/, action: 'accounts' },
  { path: /^\/api\/accounts\/[^/]+$/, methods: ['DELETE'], action: 'accounts' },
  { path: /^\/api\/projects\/[^/]+\/github\/preview$/, action: 'migrate' },
  { path: /^\/api\/projects\/[^/]+\/repo\/(file\/write|merge)$/, action: 'repoFiles' },
  { path: /^\/api\/projects\/[^/]+\/obsidian-mode$/, action: 'github' },
  { path: /^\/api\/projects\/[^/]+\/wikilinks\/rebuild$/, action: 'github' },
  { path: /^\/api\/auth\/github(\/|$)/, action: 'github' },
  { path: /^\/api\/modules\/(share|seed)(\/|$)/, action: 'github' },
  // The memory library lives on GitHub: the demo serves a read-only sample of
  // it, so any write to it (publishing, syncing) is refused.
  { path: /^\/api\/memory(\/|$)/, action: 'github' },
];

/**
 * Writes by method that only read in the demo copy (their demo branches answer
 * from the snapshots and change nothing): no save toast, no save count, no cap.
 */
const READS_SENT_AS_WRITES: ReadonlyArray<{ path: RegExp; method: string }> = [
  { path: /^\/api\/projects\/[^/]+\/repo\/refresh$/, method: 'POST' },
  { path: /^\/api\/projects\/[^/]+\/github\/check-access$/, method: 'POST' },
  { path: /^\/api\/github\/import\/preview$/, method: 'POST' },
];

/** Whether a write-method request only reads in the demo copy. */
export function demoReadSentAsWrite(method: string, pathname: string): boolean {
  const m = method.toUpperCase();
  return READS_SENT_AS_WRITES.some((r) => r.method === m && r.path.test(pathname));
}

/** The blocked-list entry a write matches, or null when it may save. */
export function demoBlockedActionFor(method: string, pathname: string): DemoActionKey | null {
  const m = method.toUpperCase();
  for (const rule of RULES) {
    if (rule.methods && !rule.methods.includes(m)) continue;
    if (rule.path.test(pathname)) return rule.action;
  }
  return null;
}

/** The 403 for a blocked write: the toast's text, and the action for the client. */
export function demoBlockedResponse(action: DemoActionKey): NextResponse {
  return NextResponse.json(
    { error: demoBlockedToast(DEMO_ACTION_NAMES[action]), demo: true },
    { status: 403, headers: { [DEMO_BLOCKED_HEADER]: action } },
  );
}

/** Saves a code may make in a UTC day. */
export const DEMO_DAILY_SAVE_CAP = 500;
/** The most a code's copy may hold, in bytes (its database's data size). */
export const DEMO_COPY_SIZE_CAP_BYTES = 5 * 1024 * 1024;

/**
 * Whether a write would fill the copy: it is full already, or the write's own
 * declared size (its Content-Length) would carry it past the cap. The size is
 * measured after each save, so without the second check one large save could
 * overshoot the cap by up to the request size limit. Deletes always pass, to
 * make room.
 */
export function demoCopyWouldOverfill(method: string, copyBytes: number, incomingBytes: number = 0): boolean {
  if (method.toUpperCase() === 'DELETE') return false;
  const incoming = Number.isFinite(incomingBytes) && incomingBytes > 0 ? incomingBytes : 0;
  return copyBytes >= DEMO_COPY_SIZE_CAP_BYTES || copyBytes + incoming > DEMO_COPY_SIZE_CAP_BYTES;
}

/**
 * Whether a write would pass a per-code cap: \`daily\` once the code has made
 * its saves for today, \`size\` once its copy is full or this write would fill
 * it past the cap (deletes still pass, to make room).
 */
export async function demoCapReached(
  codeId: string,
  method: string,
  copyBytes: number,
  now: Date = new Date(),
  incomingBytes: number = 0,
): Promise<'daily' | 'size' | null> {
  if (demoCopyWouldOverfill(method, copyBytes, incomingBytes)) return 'size';
  await connectDB();
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const saves = await DemoAction.countDocuments({ code_id: codeId, outcome: 'saved', at: { $gte: dayStart } });
  return saves >= DEMO_DAILY_SAVE_CAP ? 'daily' : null;
}

/** The 429 for a write over a per-code cap. */
export function demoLimitResponse(limit: 'daily' | 'size'): NextResponse {
  return NextResponse.json(
    { error: limit === 'daily' ? DEMO_DAILY_SAVES_MESSAGE : DEMO_COPY_FULL_MESSAGE, demo: true },
    { status: 429, headers: { [DEMO_LIMIT_HEADER]: limit } },
  );
}
