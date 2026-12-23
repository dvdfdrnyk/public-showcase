import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import type { Model } from 'mongoose';
import { ACCESS_CODE_ALPHABET, drawAccessCode, normalizeAccessCode } from '@/lib/access-code';
import { registerProcessMap } from '@/lib/process-maps';
import { SignJWT } from 'jose';
import { connectDB } from '@/lib/db';
import { decryptString, encryptString } from '@/lib/encryption';
import DemoCode, { type DemoCodeDocument } from '@/models/DemoCode';

/**
 * Access codes to the demo (spec step 2).
 *
 * A code is `XXXX-XXXX` from a 32-letter alphabet with no 0/O or 1/I: 32^8,
 * about 10^12 codes. Codes never appear in URLs or logs. The demo copy keeps
 * only an HMAC of each code (DEMO_CODE_HASH_KEY) and looks codes up by it;
 * the real copy also holds DEMO_CODE_ENCRYPTION_KEY, to show a code again.
 * Both keys are 64 hex characters (32 bytes), read when used.
 */

export { ACCESS_CODE_ALPHABET, normalizeAccessCode };

function keyFrom(name: 'DEMO_CODE_HASH_KEY' | 'DEMO_CODE_ENCRYPTION_KEY'): Buffer {
  const hex = process.env[name];
  if (!hex || !/^[0-9a-fA-F]{64}$/.test(hex)) throw new Error(`${name} must be set to 64 hex characters (32 bytes)`);
  return Buffer.from(hex, 'hex');
}

/** A fresh random code, `XXXX-XXXX`. */
export function generateAccessCode(): string {
  return drawAccessCode((n) => randomBytes(n));
}

/** The lookup hash of a canonical code. */
export function codeLookupHash(code: string): string {
  return createHmac('sha256', keyFrom('DEMO_CODE_HASH_KEY')).update(`code:${code}`).digest('hex');
}

/** A keyed hash of a client address, so the sign-in limits never store an address (lib/address-key.ts). */
export { addressKey } from '@/lib/address-key';

export function encryptAccessCode(code: string): string {
  return encryptString(code, keyFrom('DEMO_CODE_ENCRYPTION_KEY'));
}

export function decryptAccessCode(wire: string): string {
  return decryptString(wire, keyFrom('DEMO_CODE_ENCRYPTION_KEY'));
}

/** A fresh internal id: 16 characters of lowercase base32 (fits demo-db's code id rule). */
export function newCodeId(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  const bytes = randomBytes(16);
  let out = '';
  for (const b of bytes) out += alphabet[b % 32];
  return out;
}

/**
 * How many codes may be active at once (DEMO_SLOT_CAP, default 65). Each
 * active code's copy is a database of 7 collections, and a free Atlas cluster
 * holds 500 collections: about 69 codes, less demo_control and demo_base.
 */
export function demoSlotCap(): number {
  const n = Number(process.env.DEMO_SLOT_CAP);
  return Number.isInteger(n) && n > 0 ? n : 65;
}

/** Every slot is taken: no new active code until one is suspended. */
export class DemoSlotsFullError extends Error {
  constructor() {
    super('Every demo slot is in use');
    this.name = 'DemoSlotsFullError';
  }
}

/** The code is already another code's (its lookup hash is taken). */
export class DemoCodeTakenError extends Error {
  constructor() {
    super('That access code is already in use');
    this.name = 'DemoCodeTakenError';
  }
}

/**
 * Stores a new active code labelled `label` in `codes`, the DemoCode model of
 * the copy calling (lib/demo-admin.ts's own in the real copy). `code` is the
 * one shown to the host; without it a fresh one is drawn. Refuses when every
 * slot is taken, and (DemoCodeTakenError) when a given code is already in
 * use; a drawn code that collides is drawn again.
 */
export async function insertDemoCode(
  codes: Model<DemoCodeDocument>,
  label: string,
  code?: string,
): Promise<{ code: string; codeId: string }> {
  if ((await codes.countDocuments({ status: 'active' })) >= demoSlotCap()) throw new DemoSlotsFullError();
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = code ?? generateAccessCode();
    const codeId = newCodeId();
    try {
      await codes.create({
        code_id: codeId,
        lookup_hash: codeLookupHash(candidate),
        code_enc: encryptAccessCode(candidate),
        label,
      });
      return { code: candidate, codeId };
    } catch (err) {
      // A duplicate key: the same code (or internal id) drawn twice.
      if ((err as { code?: number }).code !== 11000) throw err;
      if (code !== undefined && (await codes.exists({ lookup_hash: codeLookupHash(code) }))) throw new DemoCodeTakenError();
    }
  }
  throw new Error('Could not draw an unused access code');
}

/**
 * Creates an active code labelled `label` in the demo copy's demo_control:
 * for tests and the local demo start (`pnpm demo`). The real copy creates
 * codes through lib/demo-admin.ts. Needs both keys. Returns the code (to
 * show once) and its internal id.
 */
export async function createDemoCode(label: string): Promise<{ code: string; codeId: string }> {
  await connectDB();
  return insertDemoCode(DemoCode, label);
}

/**
 * The active code record for what a visitor typed, or null. The hash is
 * compared in constant time once the record is found.
 */
export async function findActiveCode(input: unknown): Promise<{ code: string; record: DemoCodeDocument } | null> {
  const code = normalizeAccessCode(input);
  if (!code) return null;
  const hash = codeLookupHash(code);
  await connectDB();
  const record = await DemoCode.findOne({ lookup_hash: hash }).lean<DemoCodeDocument>();
  if (!record) return null;
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(record.lookup_hash, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  if (record.status !== 'active') return null;
  return { code, record };
}

// ── Sessions ─────────────────────────────────────────────────────────────────

/** How long a demo session lasts, as for a GitHub sign-in. */
export const DEMO_SESSION_SECONDS = 60 * 60 * 24;

/**
 * Signs a demo session for `account` under code `codeId`. The token carries
 * the code's internal id and session counter, never the code, and so no name
 * or email either (a visitor seeded before v2.0.11 is named after the code). Only `status`
 * is read from a token (proxy.ts, the login page); the account itself is
 * loaded on every request.
 */
export async function signDemoSession(
  account: { _id: unknown; role: string; status: string },
  codeId: string,
  sessionCounter: number,
): Promise<string> {
  const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
  return new SignJWT({
    sub: String(account._id),
    role: account.role,
    status: account.status,
    jti: randomUUID(),
    code: codeId,
    sc: sessionCounter,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${DEMO_SESSION_SECONDS}s`)
    .sign(secret);
}

/** What every demo request needs to know about its code. */
export interface DemoCodeState {
  status: string;
  counter: number;
  /** Epoch ms of the code's last recorded use, or null before its first sign-in. */
  lastUsedAt: number | null;
  /** The copy's size in bytes, as last measured. */
  copyBytes: number;
  /**
   * The copy's "now" for the shared repo snapshots: when it was seeded plus
   * how far its dates have moved since, in ms and in calendar days (null
   * before seeding). lib/demo-github.ts moves snapshot dates by these.
   */
  anchor: { seededAt: number; offsetMs: number; offsetDays: number } | null;
}

// Each code's state, cached a few seconds: every request checks it, and a
// Swap or Suspend takes effect within the cache time.
export const DEMO_CODE_STATE_TTL_MS = 5_000;
const STATE_TTL_MS = DEMO_CODE_STATE_TTL_MS;
const stateCache = registerProcessMap('demoCodes.stateCache', 'per-code', new Map<string, { at: number; state: DemoCodeState | null }>());

/** Code `codeId`'s state (cached a few seconds), or null when there is no such code. */
export async function demoCodeState(codeId: string, now: number = Date.now()): Promise<DemoCodeState | null> {
  const hit = stateCache.get(codeId);
  if (hit && now - hit.at <= STATE_TTL_MS) return hit.state;
  await connectDB();
  const record = await DemoCode.findOne(
    { code_id: codeId },
    { status: 1, session_counter: 1, last_used_at: 1, copy_bytes: 1, seeded_at: 1, dates_offset_ms: 1, dates_offset_days: 1 },
  ).lean<
    Pick<
      DemoCodeDocument,
      'status' | 'session_counter' | 'last_used_at' | 'copy_bytes' | 'seeded_at' | 'dates_offset_ms' | 'dates_offset_days'
    >
  >();
  const state = record
    ? {
        status: record.status,
        counter: record.session_counter,
        lastUsedAt: record.last_used_at ? new Date(record.last_used_at).getTime() : null,
        copyBytes: record.copy_bytes ?? 0,
        anchor: record.seeded_at
          ? {
              seededAt: new Date(record.seeded_at).getTime(),
              offsetMs: record.dates_offset_ms ?? 0,
              offsetDays: record.dates_offset_days ?? 0,
            }
          : null,
      }
    : null;
  stateCache.set(codeId, { at: now, state });
  if (stateCache.size > 1_000) stateCache.clear();
  return state;
}

/**
 * Whether a session signed under code `codeId` with counter `sessionCounter`
 * is still good: the code exists, is active, and hasn't been swapped or
 * suspended since (its counter is unchanged).
 */
export async function demoSessionIsLive(codeId: string, sessionCounter: unknown, now: number = Date.now()): Promise<boolean> {
  const state = await demoCodeState(codeId, now);
  return state !== null && state.status === 'active' && state.counter === sessionCounter;
}

/** Forgets the cached state of a code (after it changed in this process). */
export function forgetDemoCodeState(codeId: string): void {
  stateCache.delete(codeId);
}

// Last use is written at most once a minute per code, not on every request.
export const LAST_USE_INTERVAL_MS = 60_000;
const lastTouched = registerProcessMap('demoCodes.lastTouched', 'per-code', new Map<string, number>());

/** Records that code `codeId` was used now (throttled; fire-and-forget). */
export function touchDemoCode(codeId: string, now: number = Date.now()): void {
  const previous = lastTouched.get(codeId) ?? 0;
  if (now - previous < LAST_USE_INTERVAL_MS) return;
  lastTouched.set(codeId, now);
  if (lastTouched.size > 1_000) lastTouched.clear();
  void DemoCode.updateOne({ code_id: codeId }, { $set: { last_used_at: new Date(now) } }).catch(() => undefined);
}
