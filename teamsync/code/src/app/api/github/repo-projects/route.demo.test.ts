import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { randomUUID } from 'crypto';
import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { runWithRequestContext } from '@/lib/request-context';
import { setDemoCodeKeys, signInWithCode, throughFrontDoor } from '@/test-utils/demo-session';
import { SAMPLE_REPO_FOR } from '@/demo/repos/sample';

/**
 * The repo → project lookup in the demo copy (v2.0.10 row 8, C2; the build
 * plan's acceptance hook 7): a visitor's sample repos answer with the
 * visitor's own copy of the sample projects, a repo with no project answers
 * null, and nothing reaches GitHub: the GitHub chokepoints are spied on and
 * never called, and every fetch is caught.
 */

const spies = vi.hoisted(() => ({
  withFreshToken: vi.fn(),
  checkRepoAccess: vi.fn(),
  hasGitHubToken: vi.fn(),
}));

vi.mock('@/lib/github-app', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/github-app')>();
  return {
    ...actual,
    withFreshToken: (...args: Parameters<typeof actual.withFreshToken>) => {
      spies.withFreshToken(...args);
      return actual.withFreshToken(...args);
    },
    checkRepoAccess: (...args: Parameters<typeof actual.checkRepoAccess>) => {
      spies.checkRepoAccess(...args);
      return actual.checkRepoAccess(...args);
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

const outbound: string[] = [];
let mongod: MongoMemoryServer;
let client: MongoClient;
let cookie = '';
let codeId = '';

function control<T>(fn: () => Promise<T>): Promise<T> {
  return runWithRequestContext({ requestId: randomUUID(), path: '/test' }, fn);
}

async function lookup(query: string, withCookie = true): Promise<Response> {
  const { GET } = await import('./route');
  const path = `/api/github/repo-projects${query}`;
  const c = withCookie ? cookie : '';
  return throughFrontDoor(c, path, () =>
    GET(new NextRequest(`http://localhost${path}`, { headers: c ? { cookie: c } : {} }), { params: Promise.resolve({}) }),
  );
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri('teamsync-demo-repo-projects-test');
  process.env.JWT_SECRET = 'test-secret-demo-repo-projects-0123456789';
  process.env.DEMO_MODE = 'true';
  setDemoCodeKeys();
  client = await MongoClient.connect(mongod.getUri());
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      outbound.push(String(input));
      return new Response('{}', { status: 500 });
    }),
  );
  const { createDemoCode } = await import('@/lib/demo-codes');
  const created = await control(() => createDemoCode('Repo lookup test'));
  codeId = created.codeId;
  cookie = await signInWithCode(created.code, '198.51.100.41');
}, 120_000);

afterEach(() => {
  expect(spies.withFreshToken).not.toHaveBeenCalled();
  expect(spies.checkRepoAccess).not.toHaveBeenCalled();
  expect(spies.hasGitHubToken).not.toHaveBeenCalled();
  expect(outbound).toEqual([]);
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await client?.close();
  await mongoose.disconnect();
  await mongod?.stop();
  for (const k of ['MONGODB_URI', 'JWT_SECRET', 'DEMO_MODE', 'DEMO_CODE_HASH_KEY', 'DEMO_CODE_ENCRYPTION_KEY']) delete process.env[k];
});

describe('GET /api/github/repo-projects in the demo copy', () => {
  it('answers a visitor’s sample repo with their own copy of its project, without GitHub', async () => {
    const sample = SAMPLE_REPO_FOR.tokens;
    const project = await client
      .db(`demo_code_${codeId}`)
      .collection('projects')
      .findOne({ 'github_repos.owner': sample.owner, 'github_repos.name': sample.name });
    expect(project).toBeTruthy();
    const res = await lookup(`?repo=${sample.owner}/${sample.name}&repo=teamsync-sample-co/no-such-repo`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      projects: [{ ref: project!.slug, id: String(project!._id), default_branch: 'main' }, null],
    });
  });

  it('a signed-out request gets the 401 and no lookup', async () => {
    const res = await lookup(`?repo=${SAMPLE_REPO_FOR.tokens.owner}/${SAMPLE_REPO_FOR.tokens.name}`, false);
    expect(res.status).toBe(401);
  });

  it('a refused value is the same empty 400 in the demo copy', async () => {
    const res = await lookup('?repo=../x');
    expect(res.status).toBe(400);
    expect(await res.text()).toBe('');
  });
});
