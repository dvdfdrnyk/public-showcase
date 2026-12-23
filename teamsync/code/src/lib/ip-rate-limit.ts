import { registerProcessMap } from '@/lib/process-maps';
import mongoose, { Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';
import { connectDB } from '@/lib/db';
import { isDemoMode } from '@/lib/demo';
import { anyForm, pathForms } from '@/lib/path-normalize';

/**
 * Per-IP rate limits (server.ts calls lib/request-guard.ts, which calls this
 * before Next.js sees the request). Where they apply (ipLimitApplies):
 *   - Demo mode: every request. Every visitor is an anonymous script, and a
 *     demo session buys no extra allowance. Counted in process memory only,
 *     so nothing is stored per visitor (the demo is one process).
 *   - The team app: the GitHub sign-in start and callback, the requests that
 *     carry no session, and the machine side: the token exchange
 *     (POST /api/machine/token), the machine API (/api/machine/**) and any
 *     request that carries a Bearer credential, each of which costs a
 *     credential lookup before anything is known about the caller.
 *     Everything a signed-in member does is limited per account
 *     (lib/rate-limit.ts, lib/quota.ts); counting it per IP would put a whole
 *     team behind one office address, or behind a load balancer without
 *     TRUST_PROXY, into one bucket.
 *
 * Two layers, both fixed windows:
 *   - MongoDB (collection `ip_rate_windows`): one atomic upsert per window per
 *     request, shared by every instance and kept across restarts. Each row
 *     carries its own expiry, and a TTL index removes it soon after its window
 *     ends, so the counters can't grow the database.
 *   - Process memory: the same counts kept locally. An address already over a
 *     limit is refused from memory without touching the database, and if the
 *     database is unreachable the local count still applies.
 */

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export type IpLimitClass = 'codeSignIn' | 'signIn' | 'machineToken' | 'machine' | 'api' | 'page';

export interface IpWindow {
  limit: number;
  windowMs: number;
}

/** The limits, per client address. */
export const IP_LIMITS: Record<IpLimitClass, readonly IpWindow[]> = {
  // POST /api/auth/code (sign-in with an access code). The route also limits
  // failed attempts on its own, more tightly (lib/demo-signin-limit.ts).
  codeSignIn: [
    { limit: 10, windowMs: MINUTE },
    { limit: 100, windowMs: DAY },
  ],
  // GitHub sign-in start and callback, logout (and, in the demo copy, the
  // machine token exchange, which answers 404 there).
  signIn: [
    { limit: 20, windowMs: MINUTE },
    { limit: 200, windowMs: DAY },
  ],
  // The team app's machine token exchange (POST /api/machine/token). A healthy
  // client exchanges its refresh credential about once an hour (access tokens
  // live 1 h, lib/machine-token-exchange.ts), plus a restart or two: about 24 a
  // day. One host running clients for several owners shares one address, so
  // this allows a burst of restarts and some 40 owners' hourly exchanges.
  machineToken: [
    { limit: 30, windowMs: MINUTE },
    { limit: 1_000, windowMs: DAY },
  ],
  // The team app's machine API (/api/machine/**) and any request carrying a
  // Bearer credential. One owner's client may make at most 60 calls a minute
  // (lib/machine-rate-limit.ts), so 600 a minute is ten owners at that cap
  // behind one address, and a day's allowance still covers one client polling
  // at its cap around the clock (86,400).
  machine: [
    { limit: 600, windowMs: MINUTE },
    { limit: 100_000, windowMs: DAY },
  ],
  // Every other /api route, reads included.
  api: [
    { limit: 300, windowMs: MINUTE },
    { limit: 20_000, windowMs: DAY },
  ],
  // Pages, page data, server actions and image optimization.
  page: [
    { limit: 300, windowMs: MINUTE },
    { limit: 20_000, windowMs: DAY },
  ],
};

/**
 * Which class wins when a request's path forms fall in more than one: from
 * strictest to loosest. (The machine classes come only from the team app,
 * where `api` and `page` are not counted at all, so they win over those.)
 */
const CLASS_ORDER: readonly IpLimitClass[] = ['codeSignIn', 'signIn', 'machineToken', 'machine', 'api', 'page'];

/**
 * Which limit a request counts against; null for static files, which are not
 * counted. Both the raw and the normalized path are read (lib/path-normalize.ts):
 * the stricter class wins, and a request goes uncounted only if both forms are
 * static files. In the team app a request that carries a Bearer credential
 * (`authorization`, when the caller passes the header) counts as `machine`
 * wherever it goes; the demo copy has no machine API, so there it changes
 * nothing.
 */
export function classifyRequest(
  method: string,
  pathname: string,
  publicFiles: ReadonlySet<string> = new Set(),
  authorization?: string | string[] | null,
  demo: boolean = isDemoMode(),
): IpLimitClass | null {
  const classes = pathForms(pathname).map((form) => classifyForm(method, form, publicFiles, demo));
  if (classes.every((cls) => cls === null)) return null;
  const cls = CLASS_ORDER.find((c) => classes.includes(c)) ?? 'page';
  if (!demo && (cls === 'api' || cls === 'page') && carriesBearer(authorization)) return 'machine';
  return cls;
}

/** Whether an Authorization header names a Bearer credential, as withAuth reads it (lib/auth.ts). */
function carriesBearer(authorization: string | string[] | null | undefined): boolean {
  const values = Array.isArray(authorization) ? authorization : [authorization];
  return values.some((v) => typeof v === 'string' && v.startsWith('Bearer '));
}

function classifyForm(method: string, pathname: string, publicFiles: ReadonlySet<string>, demo: boolean): IpLimitClass | null {
  // (The dev hot-reload socket is an upgrade, which lib/upgrade-guard.ts counts.)
  if (pathname.startsWith('/_next/static/')) return null;
  if (publicFiles.has(pathname)) return null;
  if (pathname === '/api/auth/code' && method.toUpperCase() === 'POST') return 'codeSignIn';
  if (!demo) {
    if (pathname === '/api/machine/token') return 'machineToken';
    if (pathname === '/api/machine' || pathname.startsWith('/api/machine/')) return 'machine';
  }
  if (
    pathname === '/api/auth/github/start' ||
    pathname === '/api/auth/github/callback' ||
    pathname === '/api/auth/logout' ||
    pathname === '/api/machine/token'
  ) {
    return 'signIn';
  }
  if (pathname === '/api' || pathname.startsWith('/api/')) return 'api';
  return 'page';
}

/** Whether the per-IP limit counts this request (see the module comment). */
export function ipLimitApplies(cls: IpLimitClass, pathname: string, demo: boolean = isDemoMode()): boolean {
  if (demo) return true;
  if (cls === 'machineToken' || cls === 'machine') return true;
  return cls === 'signIn' && anyForm(pathname, (p) => p === '/api/auth/github/start' || p === '/api/auth/github/callback');
}

// The client's address (lib/client-address.ts; kept importable from here).
export { clientAddress, normalizeAddress, trustedProxyHops } from '@/lib/client-address';

// ── Storage ──

interface IpRateWindowDocument {
  key: string;
  window_start: Date;
  count: number;
  expires_at: Date;
}

const IpRateWindowSchema = new Schema<IpRateWindowDocument>(
  {
    key: { type: String, required: true },
    window_start: { type: Date, required: true },
    count: { type: Number, required: true, default: 0 },
    expires_at: { type: Date, required: true },
  },
  { collection: 'ip_rate_windows' },
);
IpRateWindowSchema.index({ key: 1, window_start: 1 }, { unique: true });
// Each row is removed shortly after its own window ends.
IpRateWindowSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

export const IpRateWindow = scopedModel(
  mongoose.models.IpRateWindow ?? mongoose.model<IpRateWindowDocument>('IpRateWindow', IpRateWindowSchema),
);

// server.ts loads this module before the database connects, when Mongoose's
// automatic index build can't run, so the indexes (the TTL one above all) are
// built explicitly on first use, and retried if that fails.
let indexesReady: Promise<unknown> | null = null;
function ensureIndexes(): Promise<unknown> {
  indexesReady ??= IpRateWindow.createIndexes().catch((err: unknown) => {
    indexesReady = null;
    throw err;
  });
  return indexesReady;
}

/** Extra time a row is kept after its window ends (the TTL monitor runs about once a minute). */
const ROW_GRACE_MS = 2 * MINUTE;

const MEMORY_MAX_KEYS = 50_000;
const memory = registerProcessMap('ipRateLimit.memory', 'shared', new Map<string, { windowStart: number; count: number }>());

function rememberCount(key: string, windowStart: number, count: number): number {
  const current = memory.get(key);
  const next = current && current.windowStart === windowStart ? Math.max(current.count, count) : count;
  memory.delete(key); // re-insert so the map stays in rough recency order
  memory.set(key, { windowStart, count: next });
  if (memory.size > MEMORY_MAX_KEYS) pruneMemory(Date.now());
  return next;
}

function pruneMemory(now: number): void {
  for (const [key, entry] of memory) {
    const windowMs = Number(key.split(':')[1]);
    if (entry.windowStart + windowMs <= now) memory.delete(key);
  }
  // Still full of live windows: drop the least recently seen half.
  if (memory.size > MEMORY_MAX_KEYS) {
    let drop = memory.size - MEMORY_MAX_KEYS / 2;
    for (const key of memory.keys()) {
      if (drop-- <= 0) break;
      memory.delete(key);
    }
  }
}

/** Test hook: forget the in-process counts (as a fresh instance would). */
export function resetIpLimitMemory(): void {
  memory.clear();
}

export type IpLimitVerdict = { ok: true } | { ok: false; retryAfter: number; limit: number; windowMs: number };

let lastStoreError = 0;

/**
 * Counts one request from `address` against its class and says whether it may
 * go ahead. Over any window's limit: refused, with the seconds until that
 * window ends.
 */
export async function checkIpLimit(
  cls: IpLimitClass,
  address: string,
  now: number = Date.now(),
  // The MongoDB counter; off in demo mode, where nothing is stored per visitor.
  options: { shared?: boolean } = {},
): Promise<IpLimitVerdict> {
  const shared = options.shared ?? !isDemoMode();
  const windows = IP_LIMITS[cls];
  const slots = windows.map((w) => {
    const windowStart = now - (now % w.windowMs);
    return { ...w, windowStart, key: `${cls}:${w.windowMs}:${address}` };
  });

  // 1. Local count: an address already over a limit never reaches the database.
  let refused: IpLimitVerdict | null = null;
  for (const slot of slots) {
    const entry = memory.get(slot.key);
    const count = rememberCount(slot.key, slot.windowStart, (entry?.windowStart === slot.windowStart ? entry.count : 0) + 1);
    if (count > slot.limit && !refused) refused = refusal(slot, now);
  }
  if (refused) return refused;
  if (!shared) return { ok: true };

  // 2. Shared count in MongoDB.
  try {
    await connectDB();
    await ensureIndexes();
    const rows = await Promise.all(
      slots.map((slot) =>
        IpRateWindow.findOneAndUpdate(
          { key: slot.key, window_start: new Date(slot.windowStart) },
          {
            $inc: { count: 1 },
            $setOnInsert: { expires_at: new Date(slot.windowStart + slot.windowMs + ROW_GRACE_MS) },
          },
          { upsert: true, returnDocument: 'after' },
        ).lean<IpRateWindowDocument>(),
      ),
    );
    rows.forEach((row, i) => {
      const slot = slots[i];
      if (!row) return;
      const count = rememberCount(slot.key, slot.windowStart, row.count);
      if (count > slot.limit && !refused) refused = refusal(slot, now);
    });
  } catch (err) {
    // A race on the unique index (two first requests in a new window) or a
    // database outage: the local count above still applies.
    if ((err as { code?: number }).code !== 11000 && now - lastStoreError > MINUTE) {
      lastStoreError = now;
      console.error('[ip-rate-limit] shared counter unavailable, using the local count:', (err as Error).message);
    }
  }
  return refused ?? { ok: true };
}

function refusal(slot: IpWindow & { windowStart: number }, now: number): IpLimitVerdict {
  return {
    ok: false,
    retryAfter: Math.max(1, Math.ceil((slot.windowStart + slot.windowMs - now) / 1000)),
    limit: slot.limit,
    windowMs: slot.windowMs,
  };
}
