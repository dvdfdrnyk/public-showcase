import { gunzipSync, gzipSync } from 'zlib';
import mongoose, { type Connection, type Model } from 'mongoose';
import { isDemoMode } from '@/lib/demo';
import { normalizeAccessCode } from '@/lib/access-code';
import { TEXT, hasForbiddenCharacters } from '@/lib/limits';
import { codeDatabaseName, DEMO_CONTROL_DB, DemoDatabaseError, isCodeId } from '@/lib/demo-db';
import {
  codeLookupHash,
  decryptAccessCode,
  DEMO_CODE_STATE_TTL_MS,
  DemoCodeTakenError,
  demoSlotCap,
  DemoSlotsFullError,
  encryptAccessCode,
  insertDemoCode,
} from '@/lib/demo-codes';
import { DemoCodeSchema, type DemoCodeDocument } from '@/models/DemoCode';
import { DemoArchiveSchema, type DemoArchiveCopyState, type DemoArchiveDocument } from '@/models/DemoArchive';

/**
 * Settings → Demo access, in the real copy (spec step 4, flow A).
 *
 * The real copy reaches the demo cluster only through the connection made
 * here, from DEMO_MONGODB_URI. Its default connection is the live database,
 * and nothing here touches it: the codes and archives are compiled on this
 * connection alone (DemoCode and the other demo models are never compiled on
 * the live one: lib/demo-db.ts, demoOnlyModel). The demo copy has neither
 * this module's connection nor DEMO_CODE_ENCRYPTION_KEY: everything here
 * refuses to run in demo mode.
 *
 * - New code: a labelled code, shown to the host to copy.
 * - Swap: the same copy behind a new code. The old code's sessions end, and
 *   a visitor still named after the old code (seeded before v2.0.11) takes the
 *   new one, until the next sign-in names it "Demo Visitor" (E2).
 * - Suspend: the code stops and its sessions end; its copy is archived into
 *   `demo_control.archives`, then its database is dropped, freeing the slot.
 * - Reactivate: "Restore archived changes" or "Start fresh" (the demo copy
 *   seeds a fresh copy at the next sign-in), and "Keep {code}" or a new code.
 */

const KEY = /^[0-9a-fA-F]{64}$/;
const OP_STALE_MS = 5 * 60_000;
/** How long Suspend waits for a copy still being seeded by a sign-in. */
const SEED_WAIT_MS = 30_000;
/** A copy archive must fit one document (16 MB), with room to spare. */
const ARCHIVE_MAX_BYTES = 15 * 1024 * 1024;

/** Demo access isn't set up in this copy (no DEMO_MONGODB_URI or keys, or the demo copy). */
export class DemoAdminUnavailableError extends Error {
  constructor(message = 'Demo access is not configured on this server') {
    super(message);
    this.name = 'DemoAdminUnavailableError';
  }
}

export type DemoAccessFailure = 'not_found' | 'busy' | 'no_archive' | 'invalid_code' | 'invalid_label' | 'too_large';

/** A Settings action that can't be done (the routes map `reason` to a status). */
export class DemoAccessError extends Error {
  constructor(readonly reason: DemoAccessFailure) {
    super(`demo access: ${reason}`);
    this.name = 'DemoAccessError';
  }
}

/** Whether this copy can manage demo access: the real copy, with the demo cluster's address and both code keys. */
export function demoAdminConfigured(): boolean {
  return (
    !isDemoMode() &&
    Boolean(process.env.DEMO_MONGODB_URI) &&
    KEY.test(process.env.DEMO_CODE_HASH_KEY ?? '') &&
    KEY.test(process.env.DEMO_CODE_ENCRYPTION_KEY ?? '')
  );
}

/** The hosts a MongoDB URI names, lower-cased. */
function hostsOf(uri: string): string[] {
  const match = /^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)/i.exec(uri);
  return match ? match[1].toLowerCase().split(',') : [];
}

// ── The demo cluster connection ──────────────────────────────────────────────

const HOLDER = Symbol.for('teamsync.demo-admin');

interface AdminDb {
  conn: Connection;
  ready: Promise<Connection>;
  indexes?: Promise<unknown>;
}

function adminDb(): AdminDb {
  if (isDemoMode()) throw new DemoDatabaseError('demo access is managed from the real copy only');
  if (!demoAdminConfigured()) throw new DemoAdminUnavailableError();
  const uri = process.env.DEMO_MONGODB_URI!;
  const live = process.env.MONGODB_URI ?? '';
  if (uri === live) throw new DemoAdminUnavailableError('DEMO_MONGODB_URI must not be the live database');
  // In production the demo cluster is its own (spec, Databases); refuse a
  // misconfigured address that points at the live cluster.
  if (process.env.NODE_ENV === 'production' && hostsOf(uri).some((h) => hostsOf(live).includes(h))) {
    throw new DemoAdminUnavailableError('DEMO_MONGODB_URI must not be on the live cluster');
  }

  const holder = globalThis as unknown as { [HOLDER]?: AdminDb };
  const existing = holder[HOLDER];
  if (existing) return existing;
  const conn = mongoose.createConnection(uri, {
    bufferCommands: false,
    autoCreate: false,
    autoIndex: false,
    serverSelectionTimeoutMS: 10_000,
    socketTimeoutMS: 45_000,
    maxPoolSize: 5,
  });
  const entry: AdminDb = { conn, ready: conn.asPromise() };
  holder[HOLDER] = entry;
  const forget = () => {
    if (holder[HOLDER] === entry) delete holder[HOLDER];
  };
  entry.ready.catch(() => {
    forget();
    conn.close().catch(() => undefined);
  });
  conn.once('close', forget);
  return entry;
}

interface Control {
  codes: Model<DemoCodeDocument>;
  archives: Model<DemoArchiveDocument>;
  conn: Connection;
}

/** The codes and archives in `demo_control`, on the demo cluster connection. */
async function control(): Promise<Control> {
  const db = adminDb();
  await db.ready;
  const conn = db.conn.useDb(DEMO_CONTROL_DB, { useCache: true });
  const codes = (conn.models.DemoCode ?? conn.model('DemoCode', DemoCodeSchema)) as Model<DemoCodeDocument>;
  const archives = (conn.models.DemoArchive ?? conn.model('DemoArchive', DemoArchiveSchema)) as Model<DemoArchiveDocument>;
  if (!db.indexes) {
    db.indexes = Promise.all([codes.createIndexes(), archives.createIndexes()]);
    db.indexes.catch(() => {
      db.indexes = undefined;
    });
  }
  await db.indexes;
  return { codes, archives, conn: db.conn };
}

/** An access code's own database, on the demo cluster connection. */
function copyDb(conn: Connection, codeId: string) {
  return conn.getClient().db(codeDatabaseName(codeId));
}

/** Closes the demo cluster connection (tests). */
export async function closeDemoAdmin(): Promise<void> {
  const holder = globalThis as unknown as { [HOLDER]?: AdminDb };
  const entry = holder[HOLDER];
  delete holder[HOLDER];
  await entry?.conn.close().catch(() => undefined);
}

// ── Reading ──────────────────────────────────────────────────────────────────

export interface DemoAccessCode {
  codeId: string;
  /** The code itself, decrypted for display (null if it can't be). */
  code: string | null;
  label: string;
  status: 'active' | 'suspended';
  createdAt: string;
  lastUsedAt: string | null;
  saveCount: number;
  suspendedAt: string | null;
  /** The archive a suspended code keeps, for Reactivate. */
  archive: { saves: number; archivedAt: string } | null;
}

export interface DemoAccessOverview {
  /** The most recent use of any code (the summary line's "Last demo use"). */
  lastUse: string | null;
  active: number;
  suspended: number;
  cap: number;
  free: number;
  codes: DemoAccessCode[];
}

const iso = (d: Date | null | undefined): string | null => (d ? new Date(d).toISOString() : null);

function displayCode(wire: string): string | null {
  try {
    return decryptAccessCode(wire);
  } catch {
    return null;
  }
}

/** Every code, newest first, with the summary line's numbers. */
export async function demoAccessOverview(): Promise<DemoAccessOverview> {
  const { codes, archives } = await control();
  const [records, archived] = await Promise.all([
    codes.find({}).sort({ created_at: -1 }).lean<DemoCodeDocument[]>(),
    archives.find({}, { code_id: 1, archived_at: 1, save_count: 1 }).lean<Pick<DemoArchiveDocument, 'code_id' | 'archived_at' | 'save_count'>[]>(),
  ]);
  const archiveOf = new Map(archived.map((a) => [a.code_id, a]));
  const active = records.filter((r) => r.status === 'active').length;
  const lastUse = records.reduce<Date | null>((latest, r) => {
    const at = r.last_used_at ? new Date(r.last_used_at) : null;
    return at && (!latest || at > latest) ? at : latest;
  }, null);
  const cap = demoSlotCap();
  return {
    lastUse: iso(lastUse),
    active,
    suspended: records.length - active,
    cap,
    free: Math.max(0, cap - active),
    codes: records.map((r) => {
      const archive = archiveOf.get(r.code_id);
      return {
        codeId: r.code_id,
        code: displayCode(r.code_enc),
        label: r.label,
        status: r.status,
        createdAt: iso(r.created_at)!,
        lastUsedAt: iso(r.last_used_at),
        saveCount: r.save_count ?? 0,
        suspendedAt: iso(r.suspended_at),
        archive: r.status === 'suspended' && archive ? { saves: archive.save_count, archivedAt: iso(archive.archived_at)! } : null,
      };
    }),
  };
}

// ── New code and Swap ────────────────────────────────────────────────────────

/**
 * Who a code is for: one line of at most TEXT.demoLabel characters, with no
 * control, direction or zero-width characters (they hide or reorder what the
 * host reads in Settings).
 */
function cleanLabel(label: unknown): string {
  // Checked before trimming: String#trim would quietly drop a BOM or a line
  // separator at either end, which must be refused instead.
  if (typeof label !== 'string' || hasForbiddenCharacters(label)) throw new DemoAccessError('invalid_label');
  const trimmed = label.trim();
  if (!trimmed || trimmed.length > TEXT.demoLabel) throw new DemoAccessError('invalid_label');
  return trimmed;
}

function cleanCode(code: unknown): string {
  const normalized = normalizeAccessCode(code);
  if (!normalized) throw new DemoAccessError('invalid_code');
  return normalized;
}

/** Creates an active code for `label`: the code the host was shown. */
export async function createAccessCode(label: unknown, code: unknown): Promise<{ codeId: string; code: string; label: string }> {
  const cleanedLabel = cleanLabel(label);
  const cleanedCode = cleanCode(code);
  const { codes } = await control();
  const made = await insertDemoCode(codes, cleanedLabel, cleanedCode);
  return { ...made, label: cleanedLabel };
}

/** Renames the visitor of code `codeId`'s copy, while still named after the old code (a copy seeded before v2.0.11). */
async function renameVisitor(conn: Connection, codeId: string, from: string | null, to: string): Promise<void> {
  if (!from) return;
  await copyDb(conn, codeId).collection('accounts').updateMany({ name: from }, { $set: { name: to } });
}

/**
 * Swap: the same copy behind `newCode`. The old code stops working and its
 * sessions end (the session counter moves on); the copy and its changes stay.
 */
export async function swapAccessCode(codeId: string, newCode: unknown): Promise<{ label: string; oldCode: string | null; code: string }> {
  if (!isCodeId(codeId)) throw new DemoAccessError('not_found');
  const code = cleanCode(newCode);
  const { codes, conn } = await control();
  const record = await codes.findOne({ code_id: codeId, status: 'active' }).lean<DemoCodeDocument>();
  if (!record) throw new DemoAccessError('not_found');
  // A first sign-in is naming the visitor after the old code right now.
  if (record.copy_state === 'seeding' || record.admin_op) throw new DemoAccessError('busy');
  let updated;
  try {
    updated = await codes.findOneAndUpdate(
      { code_id: codeId, status: 'active', lookup_hash: record.lookup_hash, admin_op: null },
      { $set: { lookup_hash: codeLookupHash(code), code_enc: encryptAccessCode(code) }, $inc: { session_counter: 1 } },
      { returnDocument: 'after' },
    ).lean<DemoCodeDocument>();
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw new DemoCodeTakenError();
    throw err;
  }
  if (!updated) throw new DemoAccessError('busy');
  const oldCode = displayCode(record.code_enc);
  await renameVisitor(conn, codeId, oldCode, code);
  return { label: record.label, oldCode, code };
}

// ── Suspend ──────────────────────────────────────────────────────────────────

const { BSON } = mongoose.mongo;

interface ArchivedCollection {
  name: string;
  docs: unknown[];
  indexes: Record<string, unknown>[];
}

const stale = (now: Date) => new Date(now.getTime() - OP_STALE_MS);
const opFree = (now: Date) => ({ $or: [{ admin_op: null }, { admin_op_at: { $lt: stale(now) } }] });

function toBuffer(value: unknown): Buffer {
  if (Buffer.isBuffer(value)) return value;
  const bytes = (value as { buffer?: Uint8Array })?.buffer;
  if (bytes instanceof Uint8Array) return Buffer.from(bytes);
  throw new Error('demo archive: unreadable data');
}

/** Every collection of code `codeId`'s copy, with its documents and index specs. */
async function dumpCopy(conn: Connection, codeId: string): Promise<ArchivedCollection[]> {
  const db = copyDb(conn, codeId);
  const infos = await db.listCollections({}, { nameOnly: true }).toArray();
  const out: ArchivedCollection[] = [];
  for (const { name } of infos) {
    if (name.startsWith('system.')) continue;
    const collection = db.collection(name);
    const [docs, indexes] = await Promise.all([collection.find({}).toArray(), collection.indexes()]);
    out.push({
      name,
      docs,
      indexes: indexes
        .filter((i) => i.name !== '_id_')
        .map(({ v: _v, ns: _ns, ...spec }: Record<string, unknown>) => spec),
    });
  }
  return out;
}

/** Waits until no first sign-in is still building code `codeId`'s copy (or gives up). */
async function waitForSeed(codes: Model<DemoCodeDocument>, codeId: string): Promise<void> {
  const deadline = Date.now() + SEED_WAIT_MS;
  while (Date.now() < deadline) {
    const r = await codes.findOne({ code_id: codeId }, { copy_state: 1 }).lean<Pick<DemoCodeDocument, 'copy_state'>>();
    if (r?.copy_state !== 'seeding') return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/**
 * Suspend: the code stops at once (sign-ins refused, its sessions end), then
 * its copy is archived and its database dropped, freeing its slot.
 *
 * The demo copy caches a code's state for a few seconds, so a request already
 * under way could still save just after the code stops: Suspend waits that
 * long (`settleMs`) before it archives. A Suspend that failed part way is
 * finished by the next one. Returns the code and its label for the toast.
 */
export async function suspendAccessCode(
  codeId: string,
  options: { now?: Date; settleMs?: number } = {},
): Promise<{ label: string; code: string | null }> {
  if (!isCodeId(codeId)) throw new DemoAccessError('not_found');
  const now = options.now ?? new Date();
  const { codes, archives, conn } = await control();
  const claimed =
    (await codes.findOneAndUpdate(
      { code_id: codeId, status: 'active', ...opFree(now) },
      {
        $set: { status: 'suspended', suspended_at: now, admin_op: 'suspending', admin_op_at: now },
        $inc: { session_counter: 1 },
      },
      { returnDocument: 'after' },
    ).lean<DemoCodeDocument>()) ??
    // A Suspend that stopped part way: its copy is still there.
    (await codes.findOneAndUpdate(
      { code_id: codeId, status: 'suspended', copy_state: { $ne: 'none' }, ...opFree(now) },
      { $set: { admin_op: 'suspending', admin_op_at: now } },
      { returnDocument: 'after' },
    ).lean<DemoCodeDocument>());
  if (!claimed) {
    const record = await codes.findOne({ code_id: codeId }).lean<DemoCodeDocument>();
    if (!record) throw new DemoAccessError('not_found');
    if (record.admin_op || record.status === 'active') throw new DemoAccessError('busy');
    // Already suspended and archived (a second click): nothing more to do.
    return { label: record.label, code: displayCode(record.code_enc) };
  }

  try {
    await new Promise((resolve) => setTimeout(resolve, options.settleMs ?? DEMO_CODE_STATE_TTL_MS + 1_000));
    await waitForSeed(codes, codeId);
    const record = (await codes.findOne({ code_id: codeId }).lean<DemoCodeDocument>())!;
    const collections = await dumpCopy(conn, codeId);
    const existing = await archives.exists({ code_id: codeId });
    // Never replace an archive with an empty one: a copy that is already gone
    // (a Suspend that dropped it, then failed) keeps the archive it has.
    if (collections.length > 0 || !existing) {
      const data = gzipSync(BSON.serialize({ collections }));
      if (data.length > ARCHIVE_MAX_BYTES) throw new DemoAccessError('too_large');
      const copy: DemoArchiveCopyState | null = collections.length
        ? {
            seeded_at: record.seeded_at ?? null,
            dates_shifted_at: record.dates_shifted_at ?? null,
            dates_offset_ms: record.dates_offset_ms ?? 0,
            dates_offset_days: record.dates_offset_days ?? 0,
            copy_bytes: record.copy_bytes ?? 0,
          }
        : null;
      await archives.replaceOne(
        { code_id: codeId },
        {
          code_id: codeId,
          archived_at: now,
          save_count: record.save_count ?? 0,
          copy,
          counts: Object.fromEntries(collections.map((c) => [c.name, c.docs.length])),
          data,
          bytes: data.length,
        },
        { upsert: true },
      );
    }
    await copyDb(conn, codeId).dropDatabase();
    await codes.updateOne(
      { code_id: codeId },
      { $set: { copy_state: 'none', copy_bytes: 0, seeding_started_at: null, admin_op: null, admin_op_at: null } },
    );
    return { label: record.label, code: displayCode(record.code_enc) };
  } catch (err) {
    // The code stays suspended, and its copy is still there (it is dropped
    // only after its archive is stored): the next Suspend finishes the job.
    await codes.updateOne({ code_id: codeId, admin_op: 'suspending' }, { $set: { admin_op: null, admin_op_at: null } }).catch(() => undefined);
    throw err;
  }
}

// ── Reactivate ───────────────────────────────────────────────────────────────

/** Puts an archive's collections back into code `codeId`'s (empty) database. */
async function restoreCopy(conn: Connection, codeId: string, data: Buffer): Promise<void> {
  const { collections } = BSON.deserialize(gunzipSync(data)) as { collections: ArchivedCollection[] };
  const db = copyDb(conn, codeId);
  for (const { name, docs, indexes } of collections) {
    const collection = db.collection(name);
    if (indexes.length) {
      await collection.createIndexes(indexes as unknown as Parameters<typeof collection.createIndexes>[0]);
    } else {
      await db.createCollection(name).catch(() => undefined);
    }
    for (let i = 0; i < docs.length; i += 500) {
      await collection.insertMany(docs.slice(i, i + 500) as Parameters<typeof collection.insertMany>[0], { ordered: true });
    }
  }
}

/**
 * Reactivate a suspended code: with its archived changes (`restore`) or on a
 * fresh copy, which the demo copy seeds at the next sign-in (`fresh`); under
 * the same code, or `newCode`. Refuses when every slot is taken.
 */
export async function reactivateAccessCode(
  codeId: string,
  choice: { data: 'restore' | 'fresh'; newCode?: unknown },
  options: { now?: Date } = {},
): Promise<{ label: string; code: string | null; data: 'restore' | 'fresh' }> {
  if (!isCodeId(codeId)) throw new DemoAccessError('not_found');
  const now = options.now ?? new Date();
  const newCode = choice.newCode === undefined || choice.newCode === null ? null : cleanCode(choice.newCode);
  const { codes, archives, conn } = await control();
  if (newCode && (await codes.exists({ lookup_hash: codeLookupHash(newCode) }))) throw new DemoCodeTakenError();
  if ((await codes.countDocuments({ status: 'active' })) >= demoSlotCap()) throw new DemoSlotsFullError();

  const record = await codes.findOneAndUpdate(
    { code_id: codeId, status: 'suspended', ...opFree(now) },
    { $set: { admin_op: 'reactivating', admin_op_at: now } },
    { returnDocument: 'after' },
  ).lean<DemoCodeDocument>();
  if (!record) {
    const exists = await codes.exists({ code_id: codeId });
    throw new DemoAccessError(exists ? 'busy' : 'not_found');
  }

  const release = () =>
    codes.updateOne({ code_id: codeId, admin_op: 'reactivating' }, { $set: { admin_op: null, admin_op_at: null } }).catch(() => undefined);
  try {
    // Whatever is left of an earlier copy goes first.
    await copyDb(conn, codeId).dropDatabase();
    let copyFields: Record<string, unknown>;
    if (choice.data === 'restore') {
      const archive = await archives.findOne({ code_id: codeId }).lean<DemoArchiveDocument>();
      if (!archive) throw new DemoAccessError('no_archive');
      if (archive.copy) {
        await restoreCopy(conn, codeId, toBuffer(archive.data));
        copyFields = {
          copy_state: 'ready',
          seeded_at: archive.copy.seeded_at,
          dates_shifted_at: archive.copy.dates_shifted_at,
          dates_offset_ms: archive.copy.dates_offset_ms,
          dates_offset_days: archive.copy.dates_offset_days,
          copy_bytes: archive.copy.copy_bytes,
          save_count: archive.save_count,
        };
      } else {
        // The code had no copy when it was suspended: nothing to restore.
        copyFields = { copy_state: 'none', seeded_at: null, save_count: archive.save_count };
      }
    } else {
      copyFields = {
        copy_state: 'none',
        seeded_at: null,
        dates_shifted_at: null,
        dates_offset_ms: 0,
        dates_offset_days: 0,
        copy_bytes: 0,
        save_count: 0,
      };
    }
    const oldCode = displayCode(record.code_enc);
    if (newCode && choice.data === 'restore') await renameVisitor(conn, codeId, oldCode, newCode);
    try {
      await codes.updateOne(
        { code_id: codeId, admin_op: 'reactivating' },
        {
          $set: {
            ...copyFields,
            ...(newCode ? { lookup_hash: codeLookupHash(newCode), code_enc: encryptAccessCode(newCode) } : {}),
            status: 'active',
            suspended_at: null,
            seeding_started_at: null,
            admin_op: null,
            admin_op_at: null,
          },
          $inc: { session_counter: 1 },
        },
      );
    } catch (err) {
      if ((err as { code?: number }).code === 11000) throw new DemoCodeTakenError();
      throw err;
    }
    return { label: record.label, code: newCode ?? oldCode, data: choice.data };
  } catch (err) {
    // The code stays suspended with its archive; a half-restored copy goes.
    await copyDb(conn, codeId).dropDatabase().catch(() => undefined);
    await release();
    throw err;
  }
}
