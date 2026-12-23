/// <reference types="vite/client" />
/**
 * Regression sweep: no secret ever leaves the server over HTTP.
 *
 * Discovers every API route module (import.meta.glob, so a new route is swept
 * the day it is added) and calls every exported method as a host and as the
 * account's owner, and the machine API with the owner's Bearer credential too.
 * It also renders the four server pages that read the signed-in account and
 * calls both server actions. Every account in the database carries every
 * secret field (password hash, both encrypted GitHub tokens, the old session
 * token), with real ciphertext, and the owner holds machine credentials.
 *
 * Asserted for every response body, every response header, every page prop
 * and every console line: no secret field name, no secret value, no decrypted
 * token, no machine verifier hash, and neither the JWT secret nor the token
 * encryption key. Outbound HTTP is stubbed, so nothing leaves the machine.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { randomBytes } from 'crypto';
import { inspect } from 'util';
import { SignJWT } from 'jose';
import { randomUUID } from 'crypto';

// Server actions and pages read the session through next/headers.
let pageCookie = '';
vi.mock('next/headers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/headers')>();
  const parse = () =>
    new Map(
      pageCookie
        .split(';')
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1)] as [string, string]),
    );
  return {
    ...actual,
    cookies: async () => ({
      get: (name: string) => (parse().has(name) ? { name, value: parse().get(name)! } : undefined),
      getAll: () => [...parse()].map(([name, value]) => ({ name, value })),
      has: (name: string) => parse().has(name),
      set: () => undefined,
      delete: () => undefined,
    }),
    headers: async () => new Headers(),
  };
});

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
type RouteModule = Partial<Record<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', Handler>>;

const routeLoaders = import.meta.glob<RouteModule>('./**/route.ts');
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

let mongod: MongoMemoryServer;
const ids: Record<string, string> = {};
const secretValues: string[] = [];
const SECRET_FIELD_NAMES = ['password_hash', 'github_oauth_token_enc', 'github_oauth_refresh_token_enc', 'verifier_hash'];
const logLines: string[] = [];
let accessBearer = '';
let refreshBearer = '';
const results = new Map<string, { status: number; text: string }>();

const ACCESS_PLAINTEXT = 'gho_sweepAccessTokenPlaintext0001';
const REFRESH_PLAINTEXT = 'ghr_sweepRefreshTokenPlaintext0001';

async function cookieFor(accountId: string): Promise<string> {
  const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
  const token = await new SignJWT({ sub: accountId, jti: randomUUID(), status: 'active' })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('1h')
    .sign(secret);
  return `token=${token}`;
}

/** Puts every secret back on every account (logout and unlink clear some). */
async function reseedSecrets(): Promise<void> {
  const db = mongoose.connection.db!;
  for (const who of ['host', 'owner', 'other']) {
    await db.collection('accounts').updateOne(
      { _id: new mongoose.Types.ObjectId(ids[who]) },
      { $set: { ...secretsFor(who), status: 'active' } },
    );
  }
}

const seeded: Record<string, Record<string, string>> = {};
function secretsFor(who: string): Record<string, string> {
  return seeded[who];
}

function expectClean(where: string, text: string): void {
  for (const field of SECRET_FIELD_NAMES) expect(text, `${where} names ${field}`).not.toContain(field);
  for (const value of secretValues) expect(text, `${where} carries a secret value`).not.toContain(value);
}

function substitute(routeKey: string): { path: string; params: Record<string, string> } {
  const params: Record<string, string> = {};
  const segments = routeKey.replace(/^\.\//, '').replace(/\/route\.ts$/, '').split('/');
  const out = segments.map((seg, i) => {
    const m = /^\[(.+)\]$/.exec(seg);
    if (!m) return seg;
    const name = m[1];
    const parent = segments[i - 1];
    let value: string;
    if (name === 'id') {
      value = parent === 'accounts' || parent === 'email-events' ? ids.owner : ids.project;
    } else {
      value = ids[name] ?? '1';
    }
    params[name] = value;
    return value;
  });
  return { path: '/api/' + out.join('/'), params };
}

const BODIES: Record<string, unknown> = {
  'PATCH ./accounts/[id]/route.ts': { tag_color: '#123456' },
  'PUT ./accounts/[id]/today/route.ts': { project_ids: [] },
  'PATCH ./auth/accounts/[id]/status/route.ts': { status: 'active' },
  'PATCH ./accounts/[id]/notifications/preferences/route.ts': { daily_digest: true },
};

async function readBody(res: Response): Promise<string> {
  const type = res.headers.get('content-type') ?? '';
  if (type.includes('text/event-stream') && res.body) {
    const reader = res.body.getReader();
    const first = await Promise.race([reader.read(), new Promise<null>((r) => setTimeout(() => r(null), 200))]);
    await reader.cancel().catch(() => undefined);
    return first && first.value ? new TextDecoder().decode(first.value) : '';
  }
  return res.text();
}

async function callRoute(
  routeKey: string,
  method: (typeof METHODS)[number],
  handler: Handler,
  identity: 'host' | 'owner' | 'owner-bearer' | 'refresh-bearer',
): Promise<void> {
  await reseedSecrets();
  const { path, params } = substitute(routeKey);
  const headers: Record<string, string> = {};
  if (identity === 'owner-bearer') headers.Authorization = `Bearer ${accessBearer}`;
  else if (identity === 'refresh-bearer') headers.Authorization = `Bearer ${refreshBearer}`;
  else headers.Cookie = await cookieFor(ids[identity]);
  const init: { method: string; headers: Record<string, string>; body?: string } = { method, headers };
  if (method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(BODIES[`${method} ${routeKey}`] ?? {});
  }
  const req = new NextRequest(`http://localhost${path}`, init);
  const where = `${method} ${path} as ${identity}`;
  let text = '';
  let status = 0;
  try {
    const res = await Promise.race([
      handler(req, { params: Promise.resolve(params) }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timed out')), 15_000)),
    ]);
    status = res.status;
    text = (await readBody(res)) + '\n' + inspect([...res.headers.entries()]);
  } catch (err) {
    // A thrown error becomes a 500 in Next; its message must be clean too.
    text = inspect(err);
  }
  results.set(`${method} ${routeKey} ${identity}`, { status, text });
  expectClean(where, text);
}

/** Every string reachable from a rendered element tree (props included), promises awaited. */
async function collectStrings(node: unknown, out: string[], seen: Set<object>, depth = 0): Promise<void> {
  if (node == null || depth > 60) return;
  if (typeof node === 'string') {
    out.push(node);
    return;
  }
  if (typeof node !== 'object') return;
  if (seen.has(node)) return;
  seen.add(node);
  if (typeof (node as { then?: unknown }).then === 'function') {
    try {
      const value = await Promise.race([node as Promise<unknown>, new Promise((r) => setTimeout(() => r(undefined), 5_000))]);
      await collectStrings(value, out, seen, depth + 1);
    } catch (err) {
      out.push(inspect(err));
    }
    return;
  }
  if (node instanceof Date) return;
  if (Buffer.isBuffer(node) || node instanceof Uint8Array) {
    out.push(Buffer.from(node).toString('hex'), Buffer.from(node).toString('base64'));
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === '_owner' || key === '_store' || key === '_debugStack' || key === '_debugTask') continue;
    out.push(key);
    await collectStrings(value, out, seen, depth + 1);
  }
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  process.env.GITHUB_OAUTH_ENC_KEY = randomBytes(32).toString('hex');
  secretValues.push(process.env.JWT_SECRET, process.env.GITHUB_OAUTH_ENC_KEY, ACCESS_PLAINTEXT, REFRESH_PLAINTEXT);

  const { connectDB } = await import('@/lib/db');
  await connectDB();
  const { encryptToken } = await import('@/lib/encryption');
  const Account = (await import('@/models/Account')).default;
  const Project = (await import('@/models/Project')).default;
  const Update = (await import('@/models/Update')).default;
  const Notification = (await import('@/models/Notification')).default;
  const { uploadToGridFS } = await import('@/lib/gridfs');
  const { mintSyntheticCredential } = await import('@/test-utils/machine');
  const MachineCredential = (await import('@/models/MachineCredential')).default;

  const people = {
    host: { name: 'Sweep Host', email: 'sweep-host@example.com', role: 'host', github_id: 9001, github_login: 'sweep-host' },
    owner: { name: 'Sweep Owner', email: 'sweep-owner@example.com', role: 'member', github_id: 9002, github_login: 'sweep-owner' },
    other: { name: 'Sweep Other', email: 'sweep-other@example.com', role: 'member', github_id: 9003, github_login: 'sweep-other' },
  };
  for (const [who, fields] of Object.entries(people)) {
    const doc = await Account.create({ ...fields, status: 'active', machine_access_opt_in: true });
    ids[who] = String(doc._id);
    seeded[who] = {
      password_hash: `sweep-password-hash-${who}`,
      github_oauth_token_enc: encryptToken(ACCESS_PLAINTEXT),
      github_oauth_refresh_token_enc: encryptToken(REFRESH_PLAINTEXT),
      token: `sweep-legacy-session-token-${who}`,
    };
    secretValues.push(...Object.values(seeded[who]));
  }
  await reseedSecrets();

  const project = await Project.create({
    title: 'Sweep Project',
    slug: 'sweep-project',
    created_by: ids.owner,
    contributors: [ids.owner],
    active_workers: [ids.owner],
    github_repos: [{ owner: 'example-org', name: 'example-repo', default_branch: 'main' }],
    classification: 'coding',
    tags: [{ slug: 'sweep', label: 'Sweep' }],
    todos: [{ _id: 'todo-1', text: 'Sweep todo' }],
  });
  ids.project = String(project._id);
  ids.projectId = ids.project;
  ids.slug = 'sweep';
  ids.todoId = 'todo-1';

  const upload = await uploadToGridFS(Buffer.from('png-bytes'), 'shot.png', 'image/png', ids.owner);
  ids.fileId = upload.file_id;
  const thread = await Update.create({
    project_id: project._id,
    date: '2026-12-14',
    source: 'manual',
    authorship: { origin: 'manual' },
    synopsis: 'Sweep thread',
    replies: [
      {
        author_id: ids.owner,
        body: 'Sweep reply',
        attachments: [{ file_id: upload.file_id, filename: 'shot.png', mime_type: 'image/png', size_bytes: 9, url: `/api/files/${upload.file_id}` }],
      },
    ],
  });
  ids.threadId = String(thread._id);
  ids.replyId = String(thread.replies[0]._id);
  const notification = await Notification.create({ recipient_id: ids.owner, type: 'thread_reply', title: 'Sweep notification', project_id: project._id });
  ids.notificationId = String(notification._id);
  ids.moduleId = 'org.example.guides';

  accessBearer = (await mintSyntheticCredential({ owner: ids.owner, tokenType: 'access' })).token;
  refreshBearer = (await mintSyntheticCredential({ owner: ids.owner, tokenType: 'refresh' })).token;
  for (const row of await MachineCredential.find({}).select('+verifier_hash').lean<{ verifier_hash: { buffer?: Uint8Array } | Buffer }[]>()) {
    const raw = Buffer.isBuffer(row.verifier_hash)
      ? row.verifier_hash
      : Buffer.from((row.verifier_hash as { buffer: Uint8Array }).buffer);
    secretValues.push(raw.toString('hex'), raw.toString('base64'));
  }

  // No request leaves the machine: every outbound call is refused.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401, headers: { 'content-type': 'application/json' } })),
  );
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logLines.push(inspect(args, { depth: 6 }));
    });
  }
}, 120_000);

afterAll(async () => {
  // Let fire-and-forget work (request logs, warmers) settle before disconnecting.
  await new Promise((r) => setTimeout(r, 500));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
  delete process.env.GITHUB_OAUTH_ENC_KEY;
});

describe('no secret leaves the server', () => {
  it(
    'every route, every method, as a host and as the owner (and the machine API by Bearer)',
    async () => {
      const keys = Object.keys(routeLoaders).sort();
      expect(keys.length).toBeGreaterThanOrEqual(80);
      const modules = new Map<string, RouteModule>();
      for (const key of keys) modules.set(key, await routeLoaders[key]());

      // Deletes last, so the seeded records survive the rest of the sweep.
      for (const pass of ['writes', 'deletes'] as const) {
        for (const key of keys) {
          const mod = modules.get(key)!;
          for (const method of METHODS) {
            if ((method === 'DELETE') !== (pass === 'deletes')) continue;
            const handler = mod[method];
            if (typeof handler !== 'function') continue;
            for (const identity of ['host', 'owner'] as const) await callRoute(key, method, handler, identity);
            if (key.startsWith('./machine/')) {
              await callRoute(key, method, handler, key === './machine/token/route.ts' ? 'refresh-bearer' : 'owner-bearer');
            }
          }
        }
      }

      // The sweep reached the routes that return account documents, and they
      // answered with real account data (so the checks above are not vacuous).
      const accountResponses: Array<[string, string]> = [
        ['GET ./accounts/route.ts', 'owner'],
        ['GET ./accounts/[id]/route.ts', 'owner'],
        ['GET ./accounts/[id]/route.ts', 'host'],
        ['PATCH ./accounts/[id]/route.ts', 'owner'],
        ['PATCH ./accounts/[id]/route.ts', 'host'],
        ['PUT ./accounts/[id]/today/route.ts', 'owner'],
        ['GET ./auth/me/route.ts', 'owner'],
        ['PATCH ./auth/accounts/[id]/status/route.ts', 'host'],
        ['GET ./machine/accounts/route.ts', 'owner-bearer'],
      ];
      for (const [route, identity] of accountResponses) {
        const result = results.get(`${route} ${identity}`);
        expect(result?.status, `${route} as ${identity}`).toBe(200);
        expect(result?.text, `${route} as ${identity}`).toContain('Sweep Owner');
      }
      expect(results.get('POST ./machine/token/route.ts refresh-bearer')?.status).toBe(200);
    },
    300_000,
  );

  it('the server pages that read the signed-in account pass no secret to the client', async () => {
    pageCookie = await cookieFor(ids.owner);
    await reseedSecrets();
    const pages: Array<[string, () => Promise<unknown>]> = [
      ['/projects', async () => (await import('@/app/projects/page')).default({ searchParams: Promise.resolve({}) } as never)],
      ['/projects/[id]', async () =>
        (await import('@/app/projects/[id]/page')).default({
          params: Promise.resolve({ id: 'sweep-project' }),
          searchParams: Promise.resolve({}),
        } as never)],
      ['/team', async () => (await import('@/app/team/page')).default()],
      ['/inbox', async () => (await import('@/app/inbox/page')).default()],
    ];
    for (const [name, render] of pages) {
      const strings: string[] = [];
      try {
        await collectStrings(await render(), strings, new Set());
      } catch (err) {
        strings.push(inspect(err));
      }
      expect(strings.length, name).toBeGreaterThan(0);
      expectClean(`page ${name}`, strings.join('\n'));
    }
  }, 120_000);

  it('the server actions return nothing secret', async () => {
    pageCookie = await cookieFor(ids.owner);
    const { setViewPreference } = await import('@/lib/actions/view-preference');
    const { setMachineAccessOptIn } = await import('@/lib/actions/machine-opt-in');
    expectClean('setViewPreference', inspect(await setViewPreference('list')));
    expectClean('setMachineAccessOptIn', inspect(await setMachineAccessOptIn(true)));
  });

  it('nothing secret reached a log line', () => {
    expect(logLines.length).toBeGreaterThan(0);
    expectClean('console output', logLines.join('\n'));
  });
});
