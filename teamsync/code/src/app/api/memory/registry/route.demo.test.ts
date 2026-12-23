import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { randomUUID } from 'crypto';
import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest, NextResponse } from 'next/server';
import { runWithRequestContext } from '@/lib/request-context';
import { setDemoCodeKeys, signInWithCode, throughFrontDoor } from '@/test-utils/demo-session';

/**
 * The Memory page in the demo copy: GET /api/memory/registry serves the
 * sample memory library preloaded into demo_base (src/demo/memory/,
 * lib/demo-base.ts, lib/memory-registry/demo.ts) through the real catalog
 * code: browse, open a memory, and compose a pack and its command. Nothing
 * reaches GitHub (the GitHub chokepoints are spied on and never called, and
 * every fetch is caught), and a write to the memory library answers the
 * demo's blocked-action refusal.
 */

const spies = vi.hoisted(() => ({
  withFreshToken: vi.fn(),
  makeGitHubClient: vi.fn(),
  hasGitHubToken: vi.fn(),
  withRegistryReader: vi.fn(),
}));

// The GitHub chokepoints the real registry path goes through: each call is
// recorded, then runs as it would (and would throw DemoDisabledError).
vi.mock('@/lib/github-app', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/github-app')>();
  return {
    ...actual,
    withFreshToken: (...args: Parameters<typeof actual.withFreshToken>) => {
      spies.withFreshToken(...args);
      return actual.withFreshToken(...args);
    },
  };
});
vi.mock('@/lib/github/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/github/client')>();
  return {
    ...actual,
    makeGitHubClient: (...args: Parameters<typeof actual.makeGitHubClient>) => {
      spies.makeGitHubClient(...args);
      return actual.makeGitHubClient(...args);
    },
  };
});
vi.mock('@/lib/github-tokens', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/github-tokens')>();
  return {
    ...actual,
    hasGitHubToken: (...args: Parameters<typeof actual.hasGitHubToken>) => {
      spies.hasGitHubToken(...args);
      return actual.hasGitHubToken(...args);
    },
  };
});
vi.mock('@/lib/memory-registry/registry', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/memory-registry/registry')>();
  return {
    ...actual,
    withRegistryReader: (...args: Parameters<typeof actual.withRegistryReader>) => {
      spies.withRegistryReader(...args);
      return actual.withRegistryReader(...args);
    },
  };
});

const outbound: string[] = [];

let mongod: MongoMemoryServer;
let client: MongoClient;
let cookie = '';
let codeId = '';

function control<T>(fn: () => Promise<T>): Promise<T> {
  return runWithRequestContext({ requestId: randomUUID(), path: '/test' }, fn);
}

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

async function call(handler: Handler, method: string, path: string): Promise<Response> {
  return throughFrontDoor(cookie, path, () =>
    handler(new NextRequest(`http://localhost${path}`, { method, headers: { cookie } }), {} as never),
  );
}

async function getRegistry(query = ''): Promise<Response> {
  const { GET } = await import('./route');
  return call(GET as unknown as Handler, 'GET', `/api/memory/registry${query}`);
}

const base = () => client.db('demo_base');

function expectNothingReachedGitHub() {
  expect(spies.withFreshToken).not.toHaveBeenCalled();
  expect(spies.makeGitHubClient).not.toHaveBeenCalled();
  expect(spies.hasGitHubToken).not.toHaveBeenCalled();
  expect(spies.withRegistryReader).not.toHaveBeenCalled();
  expect(outbound).toEqual([]);
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri('teamsync-demo-memory-test');
  process.env.JWT_SECRET = 'test-secret-demo-memory-0123456789abcdef';
  process.env.DEMO_MODE = 'true';
  setDemoCodeKeys();
  client = await MongoClient.connect(mongod.getUri());
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  // Anything that tried GitHub would go through fetch (Octokit included).
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      outbound.push(String(input));
      return new Response('{}', { status: 500 });
    }),
  );
  const { createDemoCode } = await import('@/lib/demo-codes');
  const created = await control(() => createDemoCode('Memory test'));
  codeId = created.codeId;
  cookie = await signInWithCode(created.code, '198.51.100.40');
}, 120_000);

afterEach(() => {
  expectNothingReachedGitHub();
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await client?.close();
  await mongoose.disconnect();
  await mongod?.stop();
  for (const k of ['MONGODB_URI', 'JWT_SECRET', 'DEMO_MODE', 'DEMO_CODE_HASH_KEY', 'DEMO_CODE_ENCRYPTION_KEY']) delete process.env[k];
});

describe('the GitHub spies', () => {
  it('see a call down the real registry path (a control: they would catch the route taking it)', async () => {
    const { withRegistryReader } = await import('@/lib/memory-registry/registry');
    const op = vi.fn(async () => 'read');
    await control(() =>
      withRegistryReader({ _id: new mongoose.Types.ObjectId() } as never, { owner: 'o', name: 'n', ref: 'main' }, op),
    ).catch(() => undefined);
    expect(spies.withRegistryReader).toHaveBeenCalledTimes(1);
    expect(spies.withFreshToken).toHaveBeenCalledTimes(1);
    expect(op).not.toHaveBeenCalled();
    for (const spy of Object.values(spies)) spy.mockClear();
  });
});

describe('demo_base: the sample memory library', () => {
  it('is loaded with the repos, under one version that hashes both', async () => {
    const { demoBaseVersion, bundledSnapshots, bundledMemoryRegistry, snapshotVersion, baseRepos } = await import('@/lib/demo-base');
    const v = await control(() => demoBaseVersion());
    expect(v).toBe(snapshotVersion(bundledSnapshots(), bundledMemoryRegistry()));
    expect((await base().collection('meta').findOne({ _id: 'manifest' as never }))?.v).toBe(v);

    // The repos, as before.
    expect((await control(() => baseRepos())).filter((r) => r.kind === 'sample')).toHaveLength(7);
    // The memory library: every bundled file, under the same version.
    const rows = await base().collection('memory_files').find({ v }).toArray();
    const byPath = (a: [string, unknown], b: [string, unknown]) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
    const stored = rows.map((r) => [r.path, r.content] as [string, unknown]).sort(byPath);
    const bundled = bundledMemoryRegistry().files.map((f) => [f.path, f.content] as [string, unknown]).sort(byPath);
    expect(stored).toEqual(bundled);
    expect(stored.length).toBeGreaterThan(15);
    expect(await base().collection('memory_files').countDocuments({ v: { $ne: v } })).toBe(0);
  });

  it('a change to the memory library alone changes the version', async () => {
    const { bundledSnapshots, bundledMemoryRegistry, snapshotVersion } = await import('@/lib/demo-base');
    const repos = bundledSnapshots();
    const memory = bundledMemoryRegistry();
    expect(snapshotVersion(repos, structuredClone(memory))).toBe(snapshotVersion(repos, memory));
    const edited = { ...memory, files: memory.files.map((f, i) => (i === 0 ? { ...f, content: `${f.content} ` } : f)) };
    expect(snapshotVersion(repos, edited)).not.toBe(snapshotVersion(repos, memory));
    expect(snapshotVersion(repos.slice(1), memory)).not.toBe(snapshotVersion(repos, memory));
  });

  it('is loaded again when the stored version is out of date, and the old rows go', async () => {
    const { demoBaseVersion, forgetDemoBase } = await import('@/lib/demo-base');
    const v = await control(() => demoBaseVersion());
    await base().collection('meta').updateOne({ _id: 'manifest' as never }, { $set: { v: 'stale00000000000' } });
    await base().collection('memory_files').insertOne({ v: 'stale00000000000', path: 'global/old.md', size: 1, sha: 'x', content: 'x' });
    await base().collection('memory_files').deleteMany({ v });
    forgetDemoBase();
    expect(await control(() => demoBaseVersion())).toBe(v);
    expect(await base().collection('memory_files').countDocuments({ v: 'stale00000000000' })).toBe(0);
    expect(await base().collection('memory_files').countDocuments({ v })).toBeGreaterThan(0);
    expect((await base().collection('meta').findOne({ _id: 'manifest' as never }))?.v).toBe(v);
  });
});

describe('GET /api/memory/registry in the demo copy', () => {
  it('browses the sample library: the same catalog the real code builds from the bundled files', async () => {
    const { DEMO_MEMORY_REGISTRY } = await import('@/demo/memory/registry');
    const { buildCatalog, fetchSubtagManifest } = await import('@/lib/memory-registry/registry');
    const files = new Map(DEMO_MEMORY_REGISTRY.files.map((f) => [f.path, f.content ?? '']));
    const readFile = async (p: string) => files.get(p) ?? null;
    const location = { owner: 'teamsync-sample-co', name: 'claude-memory-registry', ref: 'main' };
    const expected = { ...(await buildCatalog({ readFile, location, hydrate: true })), subtagManifest: await fetchSubtagManifest(readFile) };

    const res = await getRegistry();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual(JSON.parse(JSON.stringify(expected)));
    expect(body.location).toEqual(location);
    expect(body.global).toHaveLength(12);
    expect(body.presets.map((p: { key: string }) => p.key)).toEqual(['billing-service', 'harbor-mobile']);
    for (const m of body.global) expect(m.description, m.name).not.toBe('');
    expect(body.subtagManifest.subtags.length).toBeGreaterThan(0);
  });

  it('reads the library from demo_base, not from the bundle', async () => {
    const { demoBaseVersion } = await import('@/lib/demo-base');
    const v = await control(() => demoBaseVersion());
    const path = 'global/feedback_test_habits.md';
    const row = await base().collection('memory_files').findOne({ v, path });
    const edited = String(row!.content).replace(/^description: .*$/m, 'description: "Changed in demo_base"');
    await base().collection('memory_files').updateOne({ v, path }, { $set: { content: edited } });
    try {
      const body = await (await getRegistry()).json();
      expect(body.global.find((m: { name: string }) => m.name === 'test-habits').description).toBe('Changed in demo_base');
    } finally {
      await base().collection('memory_files').updateOne({ v, path }, { $set: { content: row!.content } });
    }
  });

  it('opens a memory, global or preset, and answers as the real route does for a missing or unsafe path', async () => {
    const global = await getRegistry(`?file=${encodeURIComponent('global/feedback_commit_message_style.md')}`);
    expect(global.status).toBe(200);
    const g = await global.json();
    expect(g.frontmatter.name).toBe('commit-message-style');
    expect(g.frontmatter.subtags).toEqual(['wflow', 'writ']);
    expect(g.frontmatter.body).toContain('Commit messages follow one style across the team.');

    const preset = await getRegistry(`?file=${encodeURIComponent('projects/harbor-mobile/project_harbor_mobile_offline_first.md')}`);
    expect(preset.status).toBe(200);
    expect((await preset.json()).frontmatter.body).toContain('Harbor Mobile is used in basements and plant rooms');

    const missing = await getRegistry(`?file=${encodeURIComponent('global/nothing-here.md')}`);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'memory_not_found' });

    const unsafe = await getRegistry(`?file=${encodeURIComponent('../registry.json')}`);
    expect(unsafe.status).toBe(400);
  });

  it("composes a pack from the served catalog, with the preset of the visitor's own project", async () => {
    const { composeImportCommand, computePackStamp } = await import('@/lib/memory-registry/select');
    const body = await (await getRegistry()).json();
    type Item = { id: string; name: string; version: string; scope: 'global' | 'project'; source: string };
    const globals: Item[] = body.global;
    const allGlobalIds = globals.map((m) => m.id);

    // The visitor's copy links Harbor Mobile 2.0 to the sample repo the preset is named after,
    // so the page picks that preset when the visitor picks the project.
    const project = await client.db(`demo_code_${codeId}`).collection('projects').findOne({ title: 'Harbor Mobile 2.0' });
    expect(project?.github_repos?.[0]?.name).toBe('harbor-mobile');
    const preset: Item[] = body.presets.find((p: { key: string }) => p.key === project!.github_repos[0].name).memories;

    const picked = globals.filter((m) => ['review-checklist', 'dates-in-utc'].includes(m.name));
    expect(composeImportCommand({ preset: 'harbor-mobile', globalIds: picked.map((m) => m.id), allGlobalIds }).command).toBe(
      '/teamsync:import-memory --preset harbor-mobile --globals 2,7',
    );
    expect(composeImportCommand({ preset: 'billing-service', globalIds: allGlobalIds, allGlobalIds }).command).toBe(
      '/teamsync:import-memory --preset billing-service --globals all',
    );
    expect(computePackStamp('harbor-mobile', [...(preset as never[]), ...(picked as never[])]).summary).toMatch(
      /· preset harbor-mobile \(3 mandatory\) · 2 globals$/,
    );
  });

  it('serves no write: the route has only GET', async () => {
    const route = await import('./route');
    expect(Object.keys(route).filter((k) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(k))).toEqual([]);
  });
});

describe('writes to the memory library in the demo copy', () => {
  it('are on the blocked list, as GitHub', async () => {
    const { demoBlockedActionFor } = await import('@/lib/demo-blocked');
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      for (const path of ['/api/memory', '/api/memory/registry', '/api/memory/publish', '/api/memory/registry/sync']) {
        expect([method, path, demoBlockedActionFor(method, path)]).toEqual([method, path, 'github']);
      }
    }
    expect(demoBlockedActionFor('POST', '/api/memoryless')).toBeNull();
  });

  it('answer the demo refusal, with the blocked-action toast, and never run', async () => {
    const { withAuth } = await import('@/lib/auth');
    const { DEMO_ACTION_NAMES, demoBlockedAction, demoBlockedToast } = await import('@/lib/demo');
    const handler = vi.fn(async () => NextResponse.json({ ok: true }));
    const write = withAuth(handler) as unknown as Handler;
    for (const [method, path] of [
      ['POST', '/api/memory/registry'],
      ['PUT', '/api/memory/publish'],
      ['DELETE', '/api/memory/registry'],
    ]) {
      const res = await call(write, method, path);
      expect(res.status).toBe(403);
      expect(demoBlockedAction(res)).toBe('github');
      expect(await res.json()).toEqual({ error: demoBlockedToast(DEMO_ACTION_NAMES.github), demo: true });
    }
    expect(demoBlockedToast(DEMO_ACTION_NAMES.github)).toBe('Demo copy: GitHub is switched off in the demo.');
    expect(handler).not.toHaveBeenCalled();
  });
});
