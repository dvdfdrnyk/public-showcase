import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

/**
 * Plan 19-02 Task 2 — index-cache.ts coverage.
 *
 * mongodb-memory-server gives a clean per-test DB (mirrors the repo's
 * cache.test.ts / RepoCache test harness). `buildIndex` is mocked so we can
 * spy on whether/how it is called and force a throw for the best-effort test.
 */

const buildIndexMock = vi.fn();
vi.mock('./index-builder', () => ({
  buildIndex: (args: unknown) => buildIndexMock(args),
}));

let mongod: MongoMemoryServer;
let WikilinkIndex: typeof import('@/models/WikilinkIndex').default;
let ensureIndexFresh: typeof import('./index-cache').ensureIndexFresh;
let getBacklinks: typeof import('./index-cache').getBacklinks;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  // bufferCommands=false (db.ts) means model ops fail before a connection is
  // open; the test helpers (seedDoc / deleteMany) run outside ensureIndexFresh,
  // so connect explicitly up front.
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  WikilinkIndex = (await import('@/models/WikilinkIndex')).default;
  const mod = await import('./index-cache');
  ensureIndexFresh = mod.ensureIndexFresh;
  getBacklinks = mod.getBacklinks;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

beforeEach(() => {
  buildIndexMock.mockReset();
});

afterEach(async () => {
  await WikilinkIndex.deleteMany({});
});

const KEY = { owner: 'acme', name: 'vault', ref: 'main' };
const closures = { fetchTree: vi.fn(), fetchFile: vi.fn() };

async function seedDoc(over: Partial<Record<string, unknown>> = {}) {
  return WikilinkIndex.create({
    repo_owner: KEY.owner,
    repo_name: KEY.name,
    ref: KEY.ref,
    source_sha: 'X',
    built_at: new Date(),
    forward: { 'a.md': ['b.md'] },
    reverse: { 'b.md': ['a.md'] },
    entry_sha: { 'a.md': 's1' },
    oversized: false,
    ...over,
  });
}

describe('index-cache — ensureIndexFresh + getBacklinks', () => {
  it('Test 1: sha-match is a no-op (buildIndex not called)', async () => {
    await seedDoc({ source_sha: 'X' });

    const res = await ensureIndexFresh({ ...KEY, currentSha: 'X', ...closures });

    expect(buildIndexMock).not.toHaveBeenCalled();
    expect(res).toEqual({ source_sha: 'X', oversized: false });
  });

  it('Test 2: sha-mismatch rebuilds with prevIndex + upserts new maps', async () => {
    await seedDoc({ source_sha: 'X' });
    buildIndexMock.mockResolvedValue({
      forward: { 'a.md': ['c.md'] },
      reverse: { 'c.md': ['a.md'] },
      entry_sha: { 'a.md': 's2' },
      source_sha: 'Y',
      oversized: false,
    });

    const res = await ensureIndexFresh({ ...KEY, currentSha: 'Y', ...closures });

    expect(buildIndexMock).toHaveBeenCalledTimes(1);
    const passed = buildIndexMock.mock.calls[0][0] as { prevIndex?: { source_sha: string } };
    expect(passed.prevIndex?.source_sha).toBe('X');
    expect(res).toEqual({ source_sha: 'Y', oversized: false });

    const doc = await WikilinkIndex.findOne(
      { repo_owner: KEY.owner, repo_name: KEY.name, ref: KEY.ref },
    ).lean();
    expect(doc?.source_sha).toBe('Y');
    expect(doc?.forward).toEqual({ 'a.md': ['c.md'] });
  });

  it('Test 3: first build (no doc) calls buildIndex with prevIndex undefined + creates doc', async () => {
    buildIndexMock.mockResolvedValue({
      forward: {},
      reverse: {},
      entry_sha: {},
      source_sha: 'Z',
      oversized: false,
    });

    const res = await ensureIndexFresh({ ...KEY, currentSha: 'Z', ...closures });

    expect(buildIndexMock).toHaveBeenCalledTimes(1);
    const passed = buildIndexMock.mock.calls[0][0] as { prevIndex?: unknown };
    expect(passed.prevIndex).toBeUndefined();
    expect(res?.source_sha).toBe('Z');

    const doc = await WikilinkIndex.findOne(
      { repo_owner: KEY.owner, repo_name: KEY.name, ref: KEY.ref },
    ).lean();
    expect(doc).not.toBeNull();
  });

  it('Test 4: best-effort — buildIndex throw never propagates', async () => {
    await seedDoc({ source_sha: 'X' });
    buildIndexMock.mockRejectedValue(new Error('boom'));

    // Must resolve (not reject) despite the build failure.
    const res = await ensureIndexFresh({ ...KEY, currentSha: 'Y', ...closures });

    // Returns the stale doc summary or null — never throws.
    expect(res === null || res.source_sha === 'X').toBe(true);
    // The stored doc was not corrupted by the failed rebuild.
    const doc = await WikilinkIndex.findOne(
      { repo_owner: KEY.owner, repo_name: KEY.name, ref: KEY.ref },
    ).lean();
    expect(doc?.source_sha).toBe('X');
  });

  it('Test 5: getBacklinks reads the reverse map', async () => {
    await seedDoc({ reverse: { 'docs/Foo.md': ['a.md', 'b.md'] } });

    expect(await getBacklinks({ ...KEY, path: 'docs/Foo.md' })).toEqual(['a.md', 'b.md']);
    expect(await getBacklinks({ ...KEY, path: 'docs/None.md' })).toEqual([]);
    // A path naming a prototype member is just an unknown path, not a 500.
    expect(await getBacklinks({ ...KEY, path: 'constructor' })).toEqual([]);
    expect(await getBacklinks({ ...KEY, path: '__proto__' })).toEqual([]);
  });

  it('Test 6: oversized build stores + returns oversized:true', async () => {
    buildIndexMock.mockResolvedValue({
      forward: { 'a.md': ['x'] },
      reverse: { x: ['a.md'] },
      entry_sha: { 'a.md': 's1' },
      source_sha: 'BIG',
      oversized: true,
    });

    const res = await ensureIndexFresh({ ...KEY, currentSha: 'BIG', ...closures });

    expect(res?.oversized).toBe(true);
    const doc = await WikilinkIndex.findOne(
      { repo_owner: KEY.owner, repo_name: KEY.name, ref: KEY.ref },
    ).lean();
    expect(doc?.oversized).toBe(true);
  });
});
