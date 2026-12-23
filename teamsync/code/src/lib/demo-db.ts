import mongoose, { type Connection, type Model, type Schema } from 'mongoose';
import { isDemoMode } from './demo';
import { getRequestContext, runWithRequestContext } from './request-context';
import { buildIndexesOnce } from './model-indexes';

/**
 * The demo copy's per-request database.
 *
 * Every access code has its own database on the demo cluster. In the demo copy
 * each model resolves, on every use, to the database of the request it runs
 * in, through the request context the front door sets (request-context.ts):
 *   - the 6 per-code models go to the code's own database (`demo_code_<id>`);
 *   - the control models (revoked tokens, the rate-limit windows, the audit
 *     log) go to `demo_control`;
 *   - any other model is refused. Nothing else is used in the demo, and a
 *     model used by mistake must fail rather than share data between codes.
 * Outside a request (a page prerendered at build time, a timer) every model is
 * refused, and so is a per-code model in a request that carries no code.
 *
 * Only the demo copy (DEMO_MODE=true when the process starts) does any of
 * this. Anywhere else scopedModel() returns the model itself, so the real copy
 * runs exactly as before.
 *
 * The demo copy opens its own connection (below) and never the default one
 * the models are compiled on, so a query that somehow bypassed this routing
 * fails on an unopened connection instead of reaching a shared database.
 *
 * A code's database keeps automatic collection and index creation off, so it
 * holds only the collections its data is written to (the seed builds their
 * indexes). `demo_control` builds its indexes automatically (the TTLs that
 * expire revoked tokens and rate windows).
 */

// Update validators on every update, as lib/db.ts sets. Every model imports
// this module, and the demo copy's connections (mongoose.createConnection
// below, and the real copy's demo-cluster connection in lib/demo-admin.ts)
// read the option from this same mongoose, so they run them too.
mongoose.set('runValidators', true);

/** The models whose data belongs to one access code (RepoChange: the copy's changes to its repos' tasks, R2-1). */
export const PER_CODE_MODELS = [
  'Account',
  'Project',
  'Update',
  'ActivityLog',
  'Notification',
  'ModuleInstall',
  'RepoChange',
] as const;

/** The models the demo copy keeps in `demo_control`, shared by all codes. */
export const CONTROL_MODELS = [
  'RevokedToken',
  'AuditLog',
  'IpRateWindow',
  'ActionRateWindow',
  'MachineRateWindow',
  'DemoCode',
  'DemoAction',
] as const;

export const DEMO_CONTROL_DB = 'demo_control';
export const CODE_DB_PREFIX = 'demo_code_';
const CODE_ID = /^[a-z0-9]{1,40}$/;

/** A model used where the demo copy has no database for it. */
export class DemoDatabaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DemoDatabaseError';
  }
}

/** Whether `value` is well-formed as an access code's internal id. */
export function isCodeId(value: unknown): value is string {
  return typeof value === 'string' && CODE_ID.test(value);
}

/** The name of an access code's own database, from the code's internal id. */
export function codeDatabaseName(codeId: string): string {
  if (!CODE_ID.test(codeId)) throw new DemoDatabaseError('demo: malformed access code id');
  return CODE_DB_PREFIX + codeId;
}

// ── The demo copy's connection ───────────────────────────────────────────────
//
// Kept on the mongoose instance, so every copy of this module that shares one
// mongoose (Next.js's bundles; mongoose is a server external) shares one
// connection, while a bundle with its own mongoose (dist-server/server.js)
// can never hand a connection from that copy to the routes.

const HOLDER = Symbol.for('teamsync.demo-db');

interface DemoDb {
  conn: Connection;
  ready: Promise<Connection>;
}

function demoDb(): DemoDb {
  const host = mongoose as unknown as { [HOLDER]?: DemoDb };
  const existing = host[HOLDER];
  if (existing) return existing;

  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI environment variable is not set');
  const conn = mongoose.createConnection(uri, {
    bufferCommands: false,
    autoCreate: false,
    autoIndex: false,
    serverSelectionTimeoutMS: 10_000,
    socketTimeoutMS: 45_000,
  });
  const entry: DemoDb = { conn, ready: conn.asPromise() };
  host[HOLDER] = entry;
  const forget = () => {
    if (host[HOLDER] === entry) delete host[HOLDER];
  };
  // A failed first connect is retried by the next request; a closed connection
  // (mongoose.disconnect()) is replaced on next use.
  entry.ready.catch(() => {
    forget();
    conn.close().catch(() => undefined);
  });
  conn.once('close', forget);
  return entry;
}

/** The demo copy's connection, opening it if needed (connectDB awaits it). */
export function demoConnection(): Connection {
  return demoDb().conn;
}

/**
 * Opens the demo copy's connection; called by connectDB in demo mode. Then
 * builds the indexes of every control model this process has loaded on
 * `demo_control` (the TTLs that expire revoked tokens, the audit log and the
 * rate windows; lib/model-indexes.ts says why mongoose's own build can miss
 * them). A code's database gets its indexes from the seed, or from its archive
 * on Reactivate.
 */
export async function connectDemoDatabase(): Promise<void> {
  await demoDb().ready;
  const conn = controlConnection();
  const loaded = CONTROL_MODELS.filter((name) => mongoose.models[name]);
  await buildIndexesOnce(conn, loaded.map((name) => modelOn(conn, name, CONTROL_MODELS)));
}

function databaseConnection(name: string, autoIndex: boolean): Connection {
  const conn = demoConnection().useDb(name, { useCache: true });
  // useDb copies the parent's settings when it creates the connection; set
  // them here too, so a connection made before the parent finished opening
  // has them as well.
  conn.config.autoCreate = false;
  conn.config.autoIndex = autoIndex;
  return conn;
}

/** The connection for an access code's own database. */
export function codeConnection(codeId: string): Connection {
  return databaseConnection(codeDatabaseName(codeId), false);
}

/** The connection for `demo_control`. */
export function controlConnection(): Connection {
  return databaseConnection(DEMO_CONTROL_DB, true);
}

/** The size of code `codeId`'s copy in bytes (its database's data size). */
export async function copySize(codeId: string): Promise<number> {
  await connectDemoDatabase();
  const stats = await demoConnection().getClient().db(codeDatabaseName(codeId)).command({ dbStats: 1 });
  return typeof stats.dataSize === 'number' ? stats.dataSize : 0;
}

// ── Model resolution ─────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any model
type AnyModel = Model<any>;

const PER_CODE = new Set<string>(PER_CODE_MODELS);
const CONTROL = new Set<string>(CONTROL_MODELS);

/**
 * Compiles every model of `group` that this process has loaded onto `conn`,
 * once (mongoose caches them on the connection), so a query on one of them
 * that refers to another finds it on the same database.
 */
function modelOn(conn: Connection, name: string, group: readonly string[]): AnyModel {
  for (const member of group) {
    if (conn.models[member]) continue;
    const base = mongoose.models[member];
    if (base) conn.model(member, base.schema, base.collection.collectionName);
  }
  const model = conn.models[name];
  if (!model) throw new DemoDatabaseError(`demo: ${name} has no model`);
  return model;
}

/** The model `base` stands for in the current request. Throws where there is none. */
function resolve(base: AnyModel): AnyModel {
  const name = base.modelName;
  const context = getRequestContext();
  if (!context) throw new DemoDatabaseError(`demo: ${name} was used outside a request`);
  if (PER_CODE.has(name)) {
    if (!context.demoCodeId) throw new DemoDatabaseError(`demo: ${name} was used without an access code`);
    return modelOn(codeConnection(context.demoCodeId), name, PER_CODE_MODELS);
  }
  if (CONTROL.has(name)) return modelOn(controlConnection(), name, CONTROL_MODELS);
  throw new DemoDatabaseError(`demo: ${name} is not available in the demo`);
}

// Read without a request: the same on every database, and touching no data.
const CONTEXT_FREE = new Set<PropertyKey>(['modelName', 'schema', 'name', 'length']);

// Statics are bound to the resolved model, so mongoose's own code inside them
// (`this.find`, `new this()`, `this.collection`) stays on that model.
// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type -- any static
const bound = new WeakMap<object, Map<PropertyKey, { fn: Function; bound: Function }>>();

// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type -- any static
function bindTo(model: AnyModel, prop: PropertyKey, fn: Function): Function {
  let byProp = bound.get(model);
  if (!byProp) bound.set(model, (byProp = new Map()));
  const hit = byProp.get(prop);
  if (hit && hit.fn === fn) return hit.bound;
  const b = fn.bind(model);
  byProp.set(prop, { fn, bound: b });
  return b;
}

const handler: ProxyHandler<AnyModel> = {
  get(base, prop) {
    // A model is not a promise: awaiting one, or returning one from an async
    // function, must not resolve it.
    if (prop === 'then') return undefined;
    if (CONTEXT_FREE.has(prop) || (typeof prop === 'symbol' && prop !== Symbol.hasInstance)) {
      return Reflect.get(base, prop);
    }
    const model = resolve(base);
    const value: unknown = Reflect.get(model, prop, model);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type -- any static
    return typeof value === 'function' ? bindTo(model, prop, value as Function) : value;
  },
  construct(base, args) {
    return Reflect.construct(resolve(base), args);
  },
  apply(base, thisArg, args) {
    return Reflect.apply(resolve(base), thisArg, args);
  },
};

/**
 * Runs `fn` as part of the current request, but for access code `codeId`.
 * Only for the code sign-in, which learns the code from the form rather than
 * from a session: it builds the code's copy and signs the visitor in.
 */
export function runAsCode<T>(codeId: string, fn: () => T): T {
  const context = getRequestContext();
  if (!context) throw new DemoDatabaseError('demo: runAsCode was called outside a request');
  codeDatabaseName(codeId);
  return runWithRequestContext({ ...context, demoCodeId: codeId }, fn);
}

/**
 * Wraps a model so that, in the demo copy, it resolves to the request's
 * database on every use. Returns the model itself anywhere else.
 */
export function scopedModel<M extends AnyModel>(model: M): M {
  return isDemoMode() ? (new Proxy(model, handler) as M) : model;
}

/**
 * A model that exists only on the demo cluster: the access codes, the action
 * log, and a copy's changes to its repos (DemoCode, DemoAction, RepoChange).
 *
 * In the demo copy it is compiled on the default mongoose, which that copy
 * never connects, and resolves per request like any scoped model.
 *
 * The real copy never compiles it there. Its default connection is the live
 * database, and a model compiled on it creates its collection and indexes
 * there as soon as the connection opens. In the real copy any use of it
 * throws; the real copy reaches the demo cluster only through the connection
 * of its own in lib/demo-admin.ts, from DEMO_MONGODB_URI.
 */
export function demoOnlyModel<T>(name: string, schema: Schema<T>): Model<T> {
  if (isDemoMode()) return scopedModel(mongoose.models[name] ?? mongoose.model<T>(name, schema));
  return refusedModel(name) as unknown as Model<T>;
}

function refusedModel(name: string): AnyModel {
  const fail = (): never => {
    throw new DemoDatabaseError(`${name} exists only on the demo cluster (lib/demo-admin.ts in the real copy)`);
  };
  return new Proxy(function refused() {} as unknown as AnyModel, {
    get(_target, prop) {
      // Inspection (await, util.inspect, test matchers) reads nothing here.
      if (prop === 'then' || typeof prop === 'symbol') return undefined;
      if (prop === 'modelName') return name;
      return fail();
    },
    construct: fail,
    apply: fail,
  });
}
